const path = require('path');
const fs = require('fs');
const { Worker } = require('worker_threads');

function resolveAssetBasePath() {
  const devBase = path.join(__dirname, '..');
  if (
    process.resourcesPath &&
    fs.existsSync(path.join(process.resourcesPath, 'models', 'tinyasr', 'en-ru-uk.tzf')) &&
    fs.existsSync(path.join(process.resourcesPath, 'vendor', 'tinyasr', 'tinyasr.wasm'))
  ) {
    return process.resourcesPath;
  }
  return devBase;
}

/**
 * VoiceEngine
 * Streaming speech recognition powered by Telegram's tinyASR (INT4 WebAssembly + built-in Silero VAD).
 * Runs inside a dedicated worker thread pool so the Electron main process and UI never block.
 */
class VoiceEngine {
  constructor() {
    this.worker = null;
    this.isReady = false;
    this.isStarting = false;
    this.startPromise = null;
    this.lastError = null;
    this.activeScript = '';
    this.threads = 1;
    this.wasmName = '';
    this.onEvent = null;

    const basePath = resolveAssetBasePath();
    this.basePath = basePath;
    this.wasmDir = path.join(basePath, 'vendor', 'tinyasr');
    this.modelDir = path.join(basePath, 'models', 'tinyasr');
    this.modelPath = path.join(this.modelDir, 'en-ru-uk.tzf');
    this.vadModelPath = path.join(this.modelDir, 'silero_vad.onnx');
  }

  hasModelFiles() {
    const hasWasm =
      fs.existsSync(path.join(this.wasmDir, 'tinyasr-mt-relaxed.wasm')) ||
      fs.existsSync(path.join(this.wasmDir, 'tinyasr-relaxed.wasm')) ||
      fs.existsSync(path.join(this.wasmDir, 'tinyasr.wasm'));
    return hasWasm && fs.existsSync(this.modelPath) && fs.existsSync(this.vadModelPath);
  }

  setEventListener(listener) {
    this.onEvent = typeof listener === 'function' ? listener : null;
  }

  getStatus() {
    return {
      available: this.hasModelFiles(),
      running: this.isReady && this.worker !== null,
      loading: this.isStarting,
      modelLoaded: this.hasModelFiles(),
      engineName: 'tinyasr',
      vadReady: this.isReady,
      threads: this.threads,
      error: this.lastError,
    };
  }

  async start(scriptText) {
    if (typeof scriptText === 'string') {
      this.activeScript = scriptText;
    }
    if (this.isReady && this.worker) {
      if (typeof scriptText === 'string') {
        this.worker.postMessage({ type: 'context', context: this.activeScript });
      }
      return { success: true, message: 'tinyASR already running' };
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
    if (!this.hasModelFiles()) {
      this.lastError = `tinyASR model or WASM files missing in ${this.modelDir}`;
      console.error('[VoiceEngine]', this.lastError);
      return { success: false, error: this.lastError };
    }

    this.isStarting = true;
    this.lastError = null;

    return new Promise((resolve) => {
      const workerPath = path.join(__dirname, 'tinyasrWorker.cjs');
      let settled = false;

      const finish = (result) => {
        if (settled) return;
        settled = true;
        this.isStarting = false;
        resolve(result);
      };

      const worker = new Worker(workerPath, {
        workerData: {
          role: 'engine',
          wasmDir: this.wasmDir,
          modelPath: this.modelPath,
          vadPath: this.vadModelPath,
        },
      });
      this.worker = worker;

      worker.on('message', (msg) => {
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'ready') {
          this.isReady = true;
          this.threads = msg.threads || 1;
          this.wasmName = msg.wasm || '';
          console.log(
            `[VoiceEngine] tinyASR v${msg.version} ready in ${msg.loadMs}ms (${this.wasmName}, threads=${this.threads})`
          );
          if (this.activeScript) {
            worker.postMessage({ type: 'context', context: this.activeScript });
          }
          finish({ success: true });
          return;
        }

        if (msg.type === 'events' && Array.isArray(msg.events)) {
          if (!this.onEvent) return;
          for (const ev of msg.events) {
            this.onEvent({
              ...ev,
              sessionId: msg.sessionId,
              latencyMs: msg.latencyMs,
            });
          }
          return;
        }

        if (msg.type === 'error') {
          const errMsg = msg.error || 'tinyASR error';
          console.error('[VoiceEngine]', errMsg);
          this.lastError = errMsg;
          if (!this.isReady) {
            this.stop().catch(() => {});
            finish({ success: false, error: errMsg });
          } else if (this.onEvent) {
            this.onEvent({ type: 'error', error: errMsg });
          }
        }
      });

      worker.on('error', (err) => {
        const errMsg = err?.message || 'tinyASR worker crashed';
        console.error('[VoiceEngine] Worker error:', err);
        this.lastError = errMsg;
        if (this.worker === worker) {
          this.worker = null;
          this.isReady = false;
        }
        if (!settled) {
          finish({ success: false, error: errMsg });
        } else if (this.onEvent) {
          this.onEvent({ type: 'error', error: errMsg });
        }
      });

      worker.on('exit', (code) => {
        if (this.worker === worker) {
          this.worker = null;
          this.isReady = false;
        }
        if (!settled) {
          finish({ success: false, error: `tinyASR worker exited early (code ${code})` });
        }
      });
    });
  }

  setScriptContext(scriptText) {
    this.activeScript = typeof scriptText === 'string' ? scriptText : '';
    if (this.isReady && this.worker) {
      this.worker.postMessage({ type: 'context', context: this.activeScript });
    }
  }

  resetStream(scriptText) {
    if (typeof scriptText === 'string') {
      this.activeScript = scriptText;
    }
    if (this.isReady && this.worker) {
      this.worker.postMessage({ type: 'reset', context: this.activeScript });
    }
  }

  pushAudio(samples16k) {
    if (!this.isReady || !this.worker || !samples16k || samples16k.length === 0) {
      return;
    }
    // Copy into an owned Float32Array and transfer its buffer for zero-overhead IPC to the worker.
    const owned = new Float32Array(samples16k);
    this.worker.postMessage({ type: 'audio', samples: owned }, [owned.buffer]);
  }

  async stop() {
    this.isReady = false;
    this.isStarting = false;
    const worker = this.worker;
    this.worker = null;
    if (!worker) return;

    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        worker.terminate().catch(() => {});
        resolve();
      }, 1500);

      worker.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });

      try {
        worker.postMessage({ type: 'stop' });
      } catch {
        clearTimeout(timer);
        worker.terminate().catch(() => {});
        resolve();
      }
    });
  }
}

module.exports = { VoiceEngine };
