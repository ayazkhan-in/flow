const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const os = require('os');
const crypto = require('crypto');

function resolveAssetBasePath() {
  const devBase = path.join(__dirname, '..');
  if (
    process.resourcesPath &&
    (fs.existsSync(path.join(process.resourcesPath, 'bin', 'Release', 'whisper-server.exe')) ||
      fs.existsSync(path.join(process.resourcesPath, 'models')))
  ) {
    return process.resourcesPath;
  }
  return devBase;
}

function findFreePort(host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, host, () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

/**
 * WhisperManager
 * Manages the Whisper.cpp background process for local speech recognition.
 */
class WhisperManager {
  constructor() {
    this.serverProcess = null;
    this.port = 0;
    this.host = '127.0.0.1';
    this.isReady = false;
    this.isStarting = false;
    this.startPromise = null;
    this.lastError = null;
    this.stderrTail = '';

    const basePath = resolveAssetBasePath();
    this.basePath = basePath;
    this.binPath = path.join(basePath, 'bin', 'Release', 'whisper-server.exe');
    this.cliPath = path.join(basePath, 'bin', 'Release', 'whisper-cli.exe');

    // Prefer tiny.en for real-time speech synchronization
    const tinyModelPath = path.join(basePath, 'models', 'ggml-tiny.en.bin');
    const baseModelPath = path.join(basePath, 'models', 'ggml-base.en.bin');
    if (fs.existsSync(tinyModelPath)) {
      this.modelPath = tinyModelPath;
      this.modelName = 'tiny';
    } else {
      this.modelPath = baseModelPath;
      this.modelName = 'base';
    }
  }

  async setModel(modelName = 'tiny') {
    if (!['tiny', 'base'].includes(modelName)) {
      return { success: false, error: 'Unsupported Whisper model' };
    }
    const targetPath = path.join(this.basePath, 'models', `ggml-${modelName}.en.bin`);
    if (fs.existsSync(targetPath)) {
      const needRestart = this.modelPath !== targetPath && (this.isReady || this.serverProcess);
      this.modelPath = targetPath;
      this.modelName = modelName;
      if (needRestart) {
        await this.stop();
        return await this.start();
      }
      return { success: true };
    }
    return { success: false, error: `Model file not found: ${targetPath}` };
  }

  getStatus() {
    return {
      available: fs.existsSync(this.binPath) && fs.existsSync(this.modelPath),
      running: this.isReady && this.serverProcess !== null,
      loading: this.isStarting,
      modelLoaded: fs.existsSync(this.modelPath),
      modelName: this.modelName || (this.modelPath.includes('tiny') ? 'tiny' : 'base'),
      port: this.port,
      error: this.lastError,
    };
  }

  async start() {
    if (this.isReady && this.serverProcess) {
      return { success: true, message: 'Whisper server already running' };
    }

    if (this.startPromise) {
      return this.startPromise;
    }

    this.startPromise = this._startInternal().finally(() => {
      this.startPromise = null;
    });
    return this.startPromise;
  }

  async _startInternal() {
    if (!fs.existsSync(this.binPath)) {
      this.lastError = `Whisper binary not found at: ${this.binPath}`;
      console.error('[WhisperManager]', this.lastError);
      return { success: false, error: this.lastError };
    }

    if (!fs.existsSync(this.modelPath)) {
      this.lastError = `Whisper model not found at: ${this.modelPath}`;
      console.error('[WhisperManager]', this.lastError);
      return { success: false, error: this.lastError };
    }

    this.isStarting = true;
    this.lastError = null;
    this.stderrTail = '';

    try {
      this.port = await findFreePort(this.host);
      const cpuCount = os.cpus().length;
      const threads = Math.min(8, Math.max(4, cpuCount > 6 ? 8 : 4));

      console.log(
        `[WhisperManager] Launching whisper-server (${this.modelName}) on ${this.host}:${this.port} with ${threads} threads...`
      );
      const args = [
        '-m', this.modelPath,
        '--port', String(this.port),
        '--host', this.host,
        '-t', String(threads),
        '--best-of', '1',
        '--beam-size', '1',
        '--no-timestamps',
        '-nth', '0.65',
        '-fa',
      ];

      const proc = spawn(this.binPath, args, {
        cwd: path.dirname(this.binPath),
        windowsHide: true,
      });
      this.serverProcess = proc;

      proc.stdout.on('data', () => {});

      proc.stderr.on('data', (data) => {
        const chunk = data.toString();
        this.stderrTail = (this.stderrTail + chunk).slice(-1000);
      });

      proc.on('error', (err) => {
        console.error('[Whisper Server Error]', err);
        this.lastError = err.message;
        this.isReady = false;
        this.isStarting = false;
      });

      proc.on('exit', (code, signal) => {
        console.log(`[Whisper Server] Process exited with code ${code}, signal ${signal}`);
        if (this.serverProcess === proc) {
          this.isReady = false;
          this.isStarting = false;
          this.serverProcess = null;
          if (code !== 0 && code !== null && !this.lastError) {
            this.lastError = `Whisper server exited unexpectedly (code ${code})`;
          }
        }
      });

      // Poll until server is ready (bail out early if process already exited)
      let healthy = false;
      for (let attempt = 0; attempt < 40; attempt++) {
        if (!this.serverProcess || this.serverProcess !== proc) break;
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (!this.serverProcess || this.serverProcess !== proc) break;
        try {
          healthy = await this.checkHealth();
          if (healthy) break;
        } catch {
          // Keep polling
        }
      }

      this.isStarting = false;
      if (healthy && this.serverProcess === proc) {
        this.isReady = true;
        console.log('[WhisperManager] Whisper server is ready for inference!');
        return { success: true };
      } else {
        await this.stop();
        if (!this.lastError) {
          this.lastError = 'Whisper server failed to respond within timeout';
        }
        return { success: false, error: this.lastError };
      }
    } catch (err) {
      this.isStarting = false;
      this.lastError = err.message;
      await this.stop();
      return { success: false, error: err.message };
    }
  }

  checkHealth() {
    if (!this.port) return Promise.resolve(false);
    return new Promise((resolve) => {
      const req = http.get(`http://${this.host}:${this.port}/`, { timeout: 1000 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200 || res.statusCode === 404);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    });
  }

  async transcribe(audioWavBuffer, prompt = '') {
    if (!this.isReady || !this.serverProcess || !this.port) {
      return {
        success: false,
        notLoaded: true,
        error: 'Whisper model is not loaded yet',
        text: '',
        latencyMs: 0,
      };
    }

    const startTime = Date.now();
    try {
      const text = await this.sendInferenceRequest(audioWavBuffer, prompt);
      const latencyMs = Date.now() - startTime;
      return {
        success: true,
        text: text.trim(),
        latencyMs,
      };
    } catch (err) {
      console.error('[WhisperManager Transcribe Error]', err);
      return {
        success: false,
        error: err.message,
        text: '',
        latencyMs: Date.now() - startTime,
      };
    }
  }

  sendInferenceRequest(wavBuffer, prompt = '') {
    return new Promise((resolve, reject) => {
      const boundary = '----FlowWhisperBoundary' + crypto.randomBytes(16).toString('hex');
      const crlf = '\r\n';
      const sanitizedPrompt = typeof prompt === 'string'
        ? prompt.replace(/[\r\n]+/g, ' ').trim().slice(0, 512)
        : '';

      const postDataParts = [
        Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="temperature"${crlf}${crlf}0.0${crlf}`),
      ];

      if (sanitizedPrompt) {
        postDataParts.push(
          Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="prompt"${crlf}${crlf}${sanitizedPrompt}${crlf}`)
        );
      }

      postDataParts.push(
        Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="file"; filename="audio.wav"${crlf}Content-Type: audio/wav${crlf}${crlf}`),
        Buffer.isBuffer(wavBuffer) ? wavBuffer : Buffer.from(wavBuffer),
        Buffer.from(`${crlf}--${boundary}--${crlf}`)
      );

      const postData = Buffer.concat(postDataParts);

      const options = {
        hostname: this.host,
        port: this.port,
        path: '/inference',
        method: 'POST',
        headers: {
          'Content-Type': `multipart/form-data; boundary=${boundary}`,
          'Content-Length': postData.length,
        },
        timeout: 10000,
      };

      const req = http.request(options, (res) => {
        let responseBody = '';
        let totalBytes = 0;
        const maxBytes = 1024 * 1024; // 1MB response guard
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          totalBytes += Buffer.byteLength(chunk, 'utf8');
          if (totalBytes <= maxBytes) {
            responseBody += chunk;
          }
        });
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            return reject(new Error(`Whisper server HTTP ${res.statusCode}`));
          }
          try {
            const parsed = JSON.parse(responseBody);
            resolve(typeof parsed.text === 'string' ? parsed.text : '');
          } catch {
            resolve(responseBody);
          }
        });
      });

      req.on('error', (err) => reject(err));
      req.on('timeout', () => {
        req.destroy();
        reject(new Error('Inference request timed out'));
      });

      req.write(postData);
      req.end();
    });
  }

  stop() {
    this.isReady = false;
    this.isStarting = false;
    const proc = this.serverProcess;
    this.serverProcess = null;
    if (!proc) return Promise.resolve();

    return new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };

      proc.once('exit', done);
      setTimeout(done, 1500);

      try {
        proc.kill('SIGTERM');
      } catch {
        try {
          proc.kill('SIGKILL');
        } catch {}
        done();
      }
    });
  }
}

module.exports = { WhisperManager };
