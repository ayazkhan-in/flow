const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const http = require('http');

/**
 * WhisperManager
 * Manages the Whisper.cpp background process for local speech recognition.
 * Encapsulated behind a clean interface so the engine can be swapped
 * with sherpa-onnx or another backend in the future without changing the app logic.
 */
class WhisperManager {
  constructor() {
    this.serverProcess = null;
    this.port = 58482;
    this.host = '127.0.0.1';
    this.isReady = false;
    this.isStarting = false;
    this.lastError = null;

    // Resolve paths
    const basePath = path.join(__dirname, '..');
    this.binPath = path.join(basePath, 'bin', 'Release', 'whisper-server.exe');
    this.cliPath = path.join(basePath, 'bin', 'Release', 'whisper-cli.exe');

    // Prefer tiny.en for real-time speech synchronization (~150-250ms latency vs 800ms)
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

  setModel(modelName = 'tiny') {
    const basePath = path.join(__dirname, '..');
    const targetPath = path.join(basePath, 'models', `ggml-${modelName}.en.bin`);
    if (fs.existsSync(targetPath)) {
      const needRestart = this.modelPath !== targetPath && (this.isReady || this.serverProcess);
      this.modelPath = targetPath;
      this.modelName = modelName;
      if (needRestart) {
        this.stop();
        return this.start();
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

    if (this.isStarting) {
      // Wait for existing start operation
      for (let i = 0; i < 30; i++) {
        await new Promise((r) => setTimeout(r, 200));
        if (this.isReady) return { success: true };
      }
    }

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

    try {
      const os = require('os');
      const cpuCount = os.cpus().length;
      const threads = Math.min(8, Math.max(4, cpuCount > 6 ? 8 : 4));

      console.log(`[WhisperManager] Launching whisper-server (${this.modelName}) on ${this.host}:${this.port} with ${threads} threads...`);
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

      this.serverProcess = spawn(this.binPath, args, {
        cwd: path.dirname(this.binPath),
        windowsHide: true,
      });

      this.serverProcess.stdout.on('data', (data) => {
        const msg = data.toString();
        // console.log('[Whisper Server]', msg);
      });

      this.serverProcess.stderr.on('data', (data) => {
        const msg = data.toString();
        // console.warn('[Whisper Server Err]', msg);
      });

      this.serverProcess.on('error', (err) => {
        console.error('[Whisper Server Error]', err);
        this.lastError = err.message;
        this.isReady = false;
        this.isStarting = false;
      });

      this.serverProcess.on('exit', (code, signal) => {
        console.log(`[Whisper Server] Process exited with code ${code}, signal ${signal}`);
        this.isReady = false;
        this.isStarting = false;
        this.serverProcess = null;
      });

      // Poll until server is ready
      let healthy = false;
      for (let attempt = 0; attempt < 40; attempt++) {
        await new Promise((resolve) => setTimeout(resolve, 250));
        try {
          healthy = await this.checkHealth();
          if (healthy) break;
        } catch (e) {
          // Keep polling
        }
      }

      this.isStarting = false;
      if (healthy) {
        this.isReady = true;
        console.log('[WhisperManager] Whisper server is ready for inference!');
        return { success: true };
      } else {
        this.stop();
        this.lastError = 'Whisper server failed to respond within timeout';
        return { success: false, error: this.lastError };
      }
    } catch (err) {
      this.isStarting = false;
      this.lastError = err.message;
      return { success: false, error: err.message };
    }
  }

  checkHealth() {
    return new Promise((resolve) => {
      const req = http.get(`http://${this.host}:${this.port}/`, { timeout: 1000 }, (res) => {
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
    if (!this.isReady || !this.serverProcess) {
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
      const boundary = '----WebKitFormBoundary' + Math.random().toString(36).substring(2);
      const crlf = '\r\n';

      const postDataParts = [
        Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="temperature"${crlf}${crlf}0.0${crlf}`),
      ];

      if (prompt && prompt.trim()) {
        postDataParts.push(
          Buffer.from(`--${boundary}${crlf}Content-Disposition: form-data; name="prompt"${crlf}${crlf}${prompt.trim()}${crlf}`)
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
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          responseBody += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(responseBody);
            resolve(parsed.text || '');
          } catch (e) {
            // If response is raw text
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
    if (this.serverProcess) {
      try {
        this.serverProcess.kill('SIGTERM');
      } catch (e) {
        try {
          this.serverProcess.kill('SIGKILL');
        } catch (e2) {}
      }
      this.serverProcess = null;
    }
  }
}

module.exports = { WhisperManager };
