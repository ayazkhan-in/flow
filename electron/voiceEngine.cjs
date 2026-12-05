const path = require('path');
const fs = require('fs');
const os = require('os');

function resolveAssetBasePath() {
  const devBase = path.join(__dirname, '..');
  if (
    process.resourcesPath &&
    fs.existsSync(path.join(process.resourcesPath, 'models', 'zipformer-en', 'encoder.int8.onnx'))
  ) {
    return process.resourcesPath;
  }
  return devBase;
}

function sensitivityToVadThreshold(sensitivity = 70) {
  const clamped = Math.min(100, Math.max(1, Number(sensitivity) || 70));
  // 100 sensitivity -> 0.18 (very sensitive), 10 sensitivity -> 0.58 (strict)
  return Number((0.62 - (clamped / 100) * 0.44).toFixed(3));
}

const SAMPLE_RATE = 16000;
const VAD_WINDOW_SAMPLES = 512; // 32ms at 16kHz (required by Silero VAD)
const PREROLL_SAMPLES = 5120; // 320ms pre-roll so onset consonants are never clipped
const HANGOVER_SAMPLES = 4800; // 300ms sample-based hangover after VAD drops
const TAIL_PAD_SAMPLES = 4800; // 300ms zero-padding to flush final transducer tokens

/**
 * VoiceEngine
 * Low-latency, in-process streaming speech recognition engine built on
 * sherpa-onnx (Streaming Zipformer2 INT8 + Silero Neural VAD).
 *
 * Processes 16kHz Float32 PCM frames incrementally in ~5-15ms with zero HTTP
 * roundtrips and real-time partial word emission.
 */
class VoiceEngine {
  constructor() {
    this.sherpa = null;
    this.recognizer = null;
    this.stream = null;
    this.vad = null;

    this.isReady = false;
    this.isStarting = false;
    this.startPromise = null;
    this.lastError = null;

    this.sensitivity = 70;
    this.vadThreshold = sensitivityToVadThreshold(70);

    // Streaming audio & VAD state
    this.vadResidual = new Float32Array(0);
    this.prerollBuffer = new Float32Array(PREROLL_SAMPLES);
    this.prerollWritePos = 0;
    this.prerollFilled = 0;

    this.isSpeaking = false;
    this.inUtterance = false;
    this.silentSamplesSinceSpeech = 0;
    this.utteranceId = 1;
    this.lastEmittedText = '';

    const basePath = resolveAssetBasePath();
    this.basePath = basePath;
    this.modelDir = path.join(basePath, 'models', 'zipformer-en');
    this.encoderPath = path.join(this.modelDir, 'encoder.int8.onnx');
    this.decoderPath = path.join(this.modelDir, 'decoder.int8.onnx');
    this.joinerPath = path.join(this.modelDir, 'joiner.int8.onnx');
    this.tokensPath = path.join(this.modelDir, 'tokens.txt');
    this.vadModelPath = path.join(basePath, 'models', 'silero_vad.onnx');
  }

  hasModelFiles() {
    return (
      fs.existsSync(this.encoderPath) &&
      fs.existsSync(this.decoderPath) &&
      fs.existsSync(this.joinerPath) &&
      fs.existsSync(this.tokensPath) &&
      fs.existsSync(this.vadModelPath)
    );
  }

  getStatus() {
    return {
      available: this.hasModelFiles(),
      running: this.isReady && this.recognizer !== null && this.stream !== null,
      loading: this.isStarting,
      modelLoaded: this.hasModelFiles(),
      engineName: 'zipformer-en',
      vadReady: this.vad !== null,
      error: this.lastError,
    };
  }

  async start() {
    if (this.isReady && this.recognizer && this.stream) {
      return { success: true, message: 'Voice engine already running' };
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
      this.lastError = `Voice model files missing in ${this.modelDir}`;
      console.error('[VoiceEngine]', this.lastError);
      return { success: false, error: this.lastError };
    }

    this.isStarting = true;
    this.lastError = null;

    try {
      // Yield one tick so IPC callers / UI spin up cleanly before synchronous ONNX session creation
      await new Promise((resolve) => setImmediate(resolve));

      if (!this.sherpa) {
        this.sherpa = require('sherpa-onnx-node');
      }

      const cpuCount = os.cpus().length;
      const numThreads = Math.min(4, Math.max(2, Math.floor(cpuCount / 2)));

      const t0 = Date.now();
      this.recognizer = new this.sherpa.OnlineRecognizer({
        featConfig: {
          sampleRate: SAMPLE_RATE,
          featureDim: 80,
        },
        modelConfig: {
          transducer: {
            encoder: this.encoderPath,
            decoder: this.decoderPath,
            joiner: this.joinerPath,
          },
          tokens: this.tokensPath,
          numThreads,
          provider: 'cpu',
          modelType: 'zipformer2',
          debug: 0,
        },
        decodingMethod: 'greedy_search',
        enableEndpoint: 1,
        rule1MinTrailingSilence: 2.2,
        rule2MinTrailingSilence: 1.0,
        rule3MinUtteranceLength: 20,
      });

      this.stream = this.recognizer.createStream();
      this.vad = this._createVad(this.vadThreshold);
      this._resetAudioBuffers();

      this.isReady = true;
      this.isStarting = false;
      console.log(
        `[VoiceEngine] Streaming Zipformer2 + Silero VAD ready in ${Date.now() - t0}ms (threads=${numThreads}, vadThreshold=${this.vadThreshold})`
      );
      return { success: true };
    } catch (err) {
      console.error('[VoiceEngine] Failed to start:', err);
      this.lastError = err?.message || 'Failed to initialize voice engine';
      await this.stop();
      return { success: false, error: this.lastError };
    }
  }

  _createVad(threshold) {
    return new this.sherpa.Vad(
      {
        sileroVad: {
          model: this.vadModelPath,
          threshold,
          minSilenceDuration: 0.25,
          minSpeechDuration: 0.08,
          windowSize: VAD_WINDOW_SAMPLES,
          maxSpeechDuration: 30,
        },
        sampleRate: SAMPLE_RATE,
        numThreads: 1,
        provider: 'cpu',
        debug: 0,
      },
      30
    );
  }

  setSensitivity(sensitivity) {
    this.sensitivity = Math.min(100, Math.max(1, Number(sensitivity) || 70));
    const nextThreshold = sensitivityToVadThreshold(this.sensitivity);
    if (Math.abs(nextThreshold - this.vadThreshold) < 0.025) {
      this.vadThreshold = nextThreshold;
      return;
    }
    this.vadThreshold = nextThreshold;
    if (this.isReady && this.sherpa) {
      try {
        this.vad = this._createVad(this.vadThreshold);
        this.vadResidual = new Float32Array(0);
      } catch (err) {
        console.warn('[VoiceEngine] Failed to update VAD threshold:', err);
      }
    }
  }

  _resetAudioBuffers() {
    this.vadResidual = new Float32Array(0);
    this.prerollBuffer.fill(0);
    this.prerollWritePos = 0;
    this.prerollFilled = 0;
    this.isSpeaking = false;
    this.inUtterance = false;
    this.silentSamplesSinceSpeech = 0;
    this.lastEmittedText = '';
    this.utteranceId += 1;
  }

  resetStream() {
    if (this.recognizer && this.stream) {
      try {
        this.recognizer.reset(this.stream);
      } catch (err) {
        console.warn('[VoiceEngine] Stream reset warning:', err);
      }
    }
    if (this.vad) {
      try {
        this.vad.reset();
      } catch {}
    }
    this._resetAudioBuffers();
  }

  _appendPreroll(samples) {
    for (let i = 0; i < samples.length; i++) {
      this.prerollBuffer[this.prerollWritePos] = samples[i];
      this.prerollWritePos = (this.prerollWritePos + 1) % PREROLL_SAMPLES;
      if (this.prerollFilled < PREROLL_SAMPLES) {
        this.prerollFilled++;
      }
    }
  }

  _readPreroll() {
    if (this.prerollFilled === 0) return new Float32Array(0);
    const out = new Float32Array(this.prerollFilled);
    if (this.prerollFilled < PREROLL_SAMPLES) {
      out.set(this.prerollBuffer.subarray(0, this.prerollFilled));
    } else {
      const firstPartLen = PREROLL_SAMPLES - this.prerollWritePos;
      out.set(this.prerollBuffer.subarray(this.prerollWritePos), 0);
      out.set(this.prerollBuffer.subarray(0, this.prerollWritePos), firstPartLen);
    }
    return out;
  }

  /**
   * Feed a 16kHz Float32 PCM audio chunk and return an array of incremental
   * transcript / speech-state events (if anything changed).
   */
  pushAudio(samples16k) {
    if (!this.isReady || !this.recognizer || !this.stream || !this.vad) {
      return [];
    }
    if (!samples16k || samples16k.length === 0) {
      return [];
    }

    const tStart = performance.now();
    const events = [];

    // Combine any leftover sub-512 samples from previous call
    let combined;
    if (this.vadResidual.length > 0) {
      combined = new Float32Array(this.vadResidual.length + samples16k.length);
      combined.set(this.vadResidual, 0);
      combined.set(samples16k, this.vadResidual.length);
    } else {
      combined = samples16k;
    }

    let offset = 0;
    let speechDetectedInChunk = false;

    while (offset + VAD_WINDOW_SAMPLES <= combined.length) {
      const frame = combined.subarray(offset, offset + VAD_WINDOW_SAMPLES);
      this.vad.acceptWaveform(frame);
      // Drain internal VAD queue to avoid memory buildup (we do streaming directly via OnlineStream)
      while (!this.vad.isEmpty()) {
        this.vad.pop();
      }
      if (this.vad.isDetected()) {
        speechDetectedInChunk = true;
      }
      offset += VAD_WINDOW_SAMPLES;
    }

    this.vadResidual = offset < combined.length ? new Float32Array(combined.subarray(offset)) : new Float32Array(0);

    const prevSpeaking = this.isSpeaking;
    if (speechDetectedInChunk) {
      this.isSpeaking = true;
      this.silentSamplesSinceSpeech = 0;
    } else if (this.isSpeaking) {
      this.silentSamplesSinceSpeech += samples16k.length;
      if (this.silentSamplesSinceSpeech >= HANGOVER_SAMPLES) {
        this.isSpeaking = false;
      }
    }

    if (this.isSpeaking !== prevSpeaking) {
      events.push({
        type: 'speech-state',
        isSpeaking: this.isSpeaking,
      });
    }

    if (this.isSpeaking) {
      if (!this.inUtterance) {
        // Flush pre-roll right before current samples so initial consonants aren't cut off
        const preroll = this._readPreroll();
        if (preroll.length > 0) {
          this.stream.acceptWaveform({ samples: preroll, sampleRate: SAMPLE_RATE });
        }
        this.inUtterance = true;
      }

      this.stream.acceptWaveform({ samples: samples16k, sampleRate: SAMPLE_RATE });
      while (this.recognizer.isReady(this.stream)) {
        this.recognizer.decode(this.stream);
      }

      const result = this.recognizer.getResult(this.stream);
      const text = (result?.text || '').trim();
      const isEndpoint = this.recognizer.isEndpoint(this.stream);

      if (text && (text !== this.lastEmittedText || isEndpoint)) {
        this.lastEmittedText = text;
        events.push({
          type: 'transcript',
          utteranceId: this.utteranceId,
          text,
          isSpeaking: true,
          isEndpoint,
          latencyMs: Math.round(performance.now() - tStart),
        });
      }

      if (isEndpoint) {
        this.recognizer.reset(this.stream);
        this.lastEmittedText = '';
        this.utteranceId += 1;
        this.inUtterance = false;
      }
    } else {
      // Speech stopped and hangover elapsed: flush trailing tail tokens once and close utterance
      if (this.inUtterance) {
        this.stream.acceptWaveform({
          samples: new Float32Array(TAIL_PAD_SAMPLES),
          sampleRate: SAMPLE_RATE,
        });
        while (this.recognizer.isReady(this.stream)) {
          this.recognizer.decode(this.stream);
        }
        const finalText = (this.recognizer.getResult(this.stream)?.text || '').trim();
        if (finalText) {
          events.push({
            type: 'transcript',
            utteranceId: this.utteranceId,
            text: finalText,
            isSpeaking: false,
            isEndpoint: true,
            latencyMs: Math.round(performance.now() - tStart),
          });
        }
        this.recognizer.reset(this.stream);
        this.lastEmittedText = '';
        this.utteranceId += 1;
        this.inUtterance = false;
      }
    }

    // Always keep rolling pre-roll updated during silence (or continuously)
    this._appendPreroll(samples16k);

    return events;
  }

  async stop() {
    this.isReady = false;
    this.isStarting = false;
    this.stream = null;
    this.recognizer = null;
    this.vad = null;
    this._resetAudioBuffers();
  }
}

module.exports = { VoiceEngine };
