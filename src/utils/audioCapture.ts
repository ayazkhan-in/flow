/**
 * Audio Capture & Lightweight Voice Activity Detection (VAD)
 * Runs in the browser / renderer process.
 * Captures 16kHz mono audio from selected microphone.
 * Uses AnalyserNode for ultra-responsive 60fps volume metering.
 * Performs real-time energy-based VAD with dynamic background noise tracking.
 * Generates WAV chunks for Whisper.cpp speech recognition.
 */

export interface AudioCaptureCallbacks {
  onAudioLevel?: (level: number) => void;
  onSpeechStateChange?: (isSpeaking: boolean) => void;
  onAudioChunk?: (wavBuffer: Uint8Array) => void;
  onError?: (error: string) => void;
}

export class AudioCapture {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private muteNode: GainNode | null = null;

  // Concurrency & Cancellation tracking
  private currentSessionId: number = 0;
  private isStarting: boolean = false;
  private isRunning: boolean = false;
  private isSpeaking: boolean = false;
  private silenceTimer: number | null = null;
  private meterRafId: number | null = null;

  // Audio buffering for speech chunks (16kHz mono)
  private speechBuffer: Float32Array[] = [];
  private totalBufferedSamples: number = 0;

  // VAD parameters
  public vadThreshold: number = 0.022; // Baseline RMS threshold for speech
  public silenceHangoverMs: number = 320; // Pause duration before silence is declared
  public maxChunkDurationMs: number = 950; // Continuous speech chunk duration (~1s for fast real-time updates)
  public minChunkDurationMs: number = 280; // Min speech duration before sending
  private smoothedRms: number = 0;
  private noiseFloor: number = 0.012; // Dynamic ambient noise floor tracking

  private callbacks: AudioCaptureCallbacks = {};

  constructor(callbacks: AudioCaptureCallbacks = {}) {
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: AudioCaptureCallbacks) {
    this.callbacks = { ...this.callbacks, ...callbacks };
  }

  /**
   * Enumerate available microphone devices with guaranteed labels
   */
  public static async getMicrophones(): Promise<MediaDeviceInfo[]> {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        return [];
      }

      // Check if device labels are already accessible without opening a mic stream
      let devices = await navigator.mediaDevices.enumerateDevices();
      const hasLabels = devices.some((d) => d.kind === 'audioinput' && d.label.length > 0);

      // Only request temporary permission if labels are not accessible yet
      if (!hasLabels && navigator.mediaDevices.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
          stream.getTracks().forEach((t) => {
            try {
              t.stop();
              t.enabled = false;
            } catch {}
          });
          devices = await navigator.mediaDevices.enumerateDevices();
        } catch (permErr) {
          console.warn('[AudioCapture] Mic permission check:', permErr);
        }
      }

      return devices.filter((d) => d.kind === 'audioinput');
    } catch (err) {
      console.warn('[AudioCapture] Could not enumerate devices:', err);
      return [];
    }
  }

  /**
   * Start microphone audio capture with real-time VAD & 60fps metering
   * Completely immune to rapid on/off toggling and race conditions.
   */
  public async start(deviceId?: string): Promise<boolean> {
    const sessionId = ++this.currentSessionId;
    this.isStarting = true;
    this.cleanupNodesAndStreams();

    try {
      let stream: MediaStream | null = null;
      // Disabling echoCancellation, noiseSuppression, and autoGainControl
      // prevents Windows CoreAudio from activating eCommunications VoIP mode,
      // which causes Windows to muffle background audio (Spotify, games).
      const audioConstraints: MediaTrackConstraints = {
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      };

      if (deviceId) {
        audioConstraints.deviceId = { ideal: deviceId };
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraints,
          video: false,
        });
      } catch (deviceErr) {
        // Fall back to default microphone with non-VoIP constraints
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
            video: false,
          });
        } catch (strictErr) {
          // If platform refuses non-VoIP constraints, fall back to standard audio
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
        }
      }

      // If stop() was called or a new start() was triggered while getUserMedia was awaiting
      if (sessionId !== this.currentSessionId || !this.isStarting) {
        if (stream) {
          stream.getTracks().forEach((track) => {
            try {
              track.stop();
              track.enabled = false;
            } catch {}
          });
        }
        return false;
      }

      this.mediaStream = stream;

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      // Use standard system sample rate for 100% stability on Windows WASAPI,
      // resampleTo16k will convert to 16kHz for Whisper
      this.audioContext = new AudioCtx();

      if (this.audioContext.state === 'suspended') {
        try {
          await this.audioContext.resume();
        } catch {}
      }

      // Check again if cancelled during resume
      if (sessionId !== this.currentSessionId || !this.isStarting) {
        this.cleanupNodesAndStreams();
        return false;
      }

      const inputSampleRate = this.audioContext.sampleRate;
      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

      // Dedicated AnalyserNode for instant 60fps visual intensity metering
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.3;
      this.sourceNode.connect(this.analyserNode);

      // Buffer size: 2048 gives ~46-128ms per block
      this.processorNode = this.audioContext.createScriptProcessor(2048, 1, 1);

      this.speechBuffer = [];
      this.totalBufferedSamples = 0;
      this.isSpeaking = false;
      this.isRunning = true;
      this.isStarting = false;
      this.smoothedRms = 0;
      this.noiseFloor = 0.015;

      this.processorNode.onaudioprocess = (e) => {
        if (!this.isRunning || sessionId !== this.currentSessionId) return;

        const inputData = e.inputBuffer.getChannelData(0);
        // Resample to 16kHz for Whisper
        const samples16k = inputSampleRate === 16000
          ? new Float32Array(inputData)
          : this.resampleTo16k(inputData, inputSampleRate);

        this.processAudioBlock(samples16k);

        // Mute output buffer to guarantee no loopback or feedback
        const outputData = e.outputBuffer.getChannelData(0);
        outputData.fill(0);
      };

      this.sourceNode.connect(this.processorNode);

      // Connect through a zero-gain node to keep processor active without speaker output
      this.muteNode = this.audioContext.createGain();
      this.muteNode.gain.value = 0;
      this.processorNode.connect(this.muteNode);
      this.muteNode.connect(this.audioContext.destination);

      // Start real-time 60fps meter loop
      this.startMeterLoop(sessionId);

      return true;
    } catch (err: any) {
      if (sessionId === this.currentSessionId) {
        this.isStarting = false;
        console.error('[AudioCapture] Error accessing microphone:', err);
        this.callbacks.onError?.(err.message || 'Microphone access denied');
      }
      return false;
    }
  }

  private startMeterLoop(sessionId: number) {
    if (!this.analyserNode) return;
    const dataArray = new Uint8Array(this.analyserNode.frequencyBinCount);
    let lastEmitTime = 0;
    let lastEmittedLevel = -1;

    const checkLevel = (now: number) => {
      if (!this.isRunning || sessionId !== this.currentSessionId || !this.analyserNode) return;

      // Throttle visual metering to ~24fps to keep UI & Electron IPC snappy
      if (now - lastEmitTime >= 42) {
        this.analyserNode.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rawRms = Math.sqrt(sumSquares / dataArray.length);

        // Smooth RMS for visual display
        this.smoothedRms = rawRms > this.smoothedRms
          ? this.smoothedRms * 0.45 + rawRms * 0.55
          : this.smoothedRms * 0.8 + rawRms * 0.2;

        // Track ambient room noise
        this.noiseFloor = this.noiseFloor * 0.985 + rawRms * 0.015;
        if (rawRms < this.noiseFloor) this.noiseFloor = rawRms;

        // Calculate effective speech signal above ambient noise
        const effectiveLevel = Math.max(0, this.smoothedRms - this.noiseFloor * 1.2);
        const visualLevel = Math.min(1.0, Math.pow(effectiveLevel * 14, 0.85));

        if (
          Math.abs(visualLevel - lastEmittedLevel) >= 0.02 ||
          (visualLevel === 0 && lastEmittedLevel !== 0)
        ) {
          lastEmittedLevel = visualLevel;
          this.callbacks.onAudioLevel?.(visualLevel);
        }
        lastEmitTime = now;
      }

      this.meterRafId = requestAnimationFrame(checkLevel);
    };

    this.meterRafId = requestAnimationFrame(checkLevel);
  }

  private processAudioBlock(samples: Float32Array) {
    let sumSquares = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSquares += samples[i] * samples[i];
    }
    const rawRms = Math.sqrt(sumSquares / samples.length);

    // Dynamic threshold: requires voice signal to clearly exceed room noise floor
    const dynamicThreshold = Math.max(this.vadThreshold, this.noiseFloor * 2.5 + 0.014);
    const isAboveThreshold = rawRms > dynamicThreshold;

    if (isAboveThreshold) {
      if (this.silenceTimer !== null) {
        window.clearTimeout(this.silenceTimer);
        this.silenceTimer = null;
      }

      if (!this.isSpeaking) {
        this.isSpeaking = true;
        this.callbacks.onSpeechStateChange?.(true);
      }

      // Accumulate speech samples (cap buffer at 15 seconds to bound memory)
      if (this.totalBufferedSamples < 16000 * 15) {
        this.speechBuffer.push(new Float32Array(samples));
        this.totalBufferedSamples += samples.length;
      }

      // In continuous speech, emit chunk when max duration reached
      const bufferedDurationMs = (this.totalBufferedSamples / 16000) * 1000;
      if (bufferedDurationMs >= this.maxChunkDurationMs) {
        this.emitChunk(true); // Keep trailing overlap
      }
    } else {
      if (this.isSpeaking && this.silenceTimer === null) {
        // Start silence hangover timer
        this.silenceTimer = window.setTimeout(() => {
          this.isSpeaking = false;
          this.callbacks.onSpeechStateChange?.(false);
          this.silenceTimer = null;

          // Emit speech chunk on pause
          const bufferedDurationMs = (this.totalBufferedSamples / 16000) * 1000;
          if (bufferedDurationMs >= this.minChunkDurationMs) {
            this.emitChunk(false);
          } else {
            this.speechBuffer = [];
            this.totalBufferedSamples = 0;
          }
        }, this.silenceHangoverMs);
      }

      // Keep slight audio buffer while in silence hangover
      if (this.isSpeaking) {
        this.speechBuffer.push(new Float32Array(samples));
        this.totalBufferedSamples += samples.length;
      }
    }
  }

  private emitChunk(keepOverlap: boolean) {
    if (this.totalBufferedSamples === 0) return;

    // Concatenate all float samples in buffer
    const merged = new Float32Array(this.totalBufferedSamples);
    let offset = 0;
    for (const chunk of this.speechBuffer) {
      merged.set(chunk, offset);
      offset += chunk.length;
    }

    // Convert to 16-bit PCM WAV
    const wavBuffer = this.createWavBuffer(merged, 16000);
    this.callbacks.onAudioChunk?.(wavBuffer);

    if (keepOverlap) {
      // Keep last 250ms (4000 samples) for overlap context
      const overlapSamples = Math.min(4000, merged.length);
      const overlap = merged.subarray(merged.length - overlapSamples);
      this.speechBuffer = [new Float32Array(overlap)];
      this.totalBufferedSamples = overlapSamples;
    } else {
      this.speechBuffer = [];
      this.totalBufferedSamples = 0;
    }
  }

  /**
   * Resample arbitrary input sample rate to 16,000Hz
   */
  private resampleTo16k(input: Float32Array, inputRate: number): Float32Array {
    if (input.length === 0 || inputRate <= 0) {
      return new Float32Array(0);
    }
    const ratio = inputRate / 16000;
    const newLength = Math.max(1, Math.round(input.length / ratio));
    const result = new Float32Array(newLength);

    for (let i = 0; i < newLength; i++) {
      const srcIndex = i * ratio;
      const lower = Math.floor(srcIndex);
      const upper = Math.min(lower + 1, input.length - 1);
      const fraction = srcIndex - lower;
      result[i] = input[lower] * (1 - fraction) + input[upper] * fraction;
    }

    return result;
  }

  /**
   * Convert Float32Array PCM samples (-1.0 to 1.0) into a 16-bit Mono WAV Uint8Array
   */
  private createWavBuffer(samples: Float32Array, sampleRate: number = 16000): Uint8Array {
    const numSamples = samples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    // RIFF chunk descriptor
    this.writeString(view, 0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    this.writeString(view, 8, 'WAVE');

    // fmt sub-chunk
    this.writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true); // AudioFormat (1 for PCM)
    view.setUint16(22, 1, true); // NumChannels (1 mono)
    view.setUint32(24, sampleRate, true); // SampleRate
    view.setUint32(28, sampleRate * 2, true); // ByteRate
    view.setUint16(32, 2, true); // BlockAlign
    view.setUint16(34, 16, true); // BitsPerSample

    // data sub-chunk
    this.writeString(view, 36, 'data');
    view.setUint32(40, numSamples * 2, true);

    // Write 16-bit PCM samples
    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Uint8Array(buffer);
  }

  private writeString(view: DataView, offset: number, string: string) {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  }

  public stop() {
    this.currentSessionId++;
    this.isStarting = false;
    this.isRunning = false;
    this.isSpeaking = false;
    this.cleanupNodesAndStreams();
    this.callbacks.onAudioLevel?.(0);
    this.callbacks.onSpeechStateChange?.(false);
  }

  private cleanupNodesAndStreams() {
    if (this.meterRafId !== null) {
      cancelAnimationFrame(this.meterRafId);
      this.meterRafId = null;
    }

    if (this.silenceTimer !== null) {
      window.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    if (this.processorNode) {
      try {
        this.processorNode.onaudioprocess = null;
        this.processorNode.disconnect();
      } catch {}
      this.processorNode = null;
    }

    if (this.muteNode) {
      try {
        this.muteNode.disconnect();
      } catch {}
      this.muteNode = null;
    }

    if (this.analyserNode) {
      try {
        this.analyserNode.disconnect();
      } catch {}
      this.analyserNode = null;
    }

    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch {}
      this.sourceNode = null;
    }

    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((track) => {
        try {
          track.stop();
          track.enabled = false;
        } catch {}
      });
      this.mediaStream = null;
    }

    if (this.audioContext) {
      try {
        if (this.audioContext.state !== 'closed') {
          this.audioContext.close().catch(() => {});
        }
      } catch {}
      this.audioContext = null;
    }

    this.speechBuffer = [];
    this.totalBufferedSamples = 0;
  }
}
