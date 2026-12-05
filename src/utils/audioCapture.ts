/**
 * Real-Time Audio Capture & Metering
 * Runs in the browser / renderer process.
 * Streams 16kHz mono Float32 PCM frames (64ms = 1024 samples) via AudioWorklet
 * (with automatic ScriptProcessor fallback) for ultra-low-latency streaming ASR.
 * Uses AnalyserNode for smooth visual VU metering without main-thread audio dropouts.
 */

export interface AudioCaptureCallbacks {
  onAudioLevel?: (level: number) => void;
  onSpeechStateChange?: (isSpeaking: boolean) => void;
  onAudioSamples?: (samples16k: Float32Array) => void;
  onError?: (error: string) => void;
}

const TARGET_SAMPLE_RATE = 16000;
const STREAM_CHUNK_SAMPLES = 1024; // 64ms at 16kHz (2 x 512 Silero VAD windows)

export class AudioCapture {
  private audioContext: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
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

  // Fallback resampler state (when AudioWorklet is unavailable)
  private fallbackOutBuffer: Float32Array = new Float32Array(STREAM_CHUNK_SAMPLES);
  private fallbackOutCount: number = 0;
  private fallbackPhase: number = 0;
  private fallbackPrevSample: number = 0;
  private hpPrevIn: number = 0;
  private hpPrevOut: number = 0;

  // Local VAD threshold (used for EditorView mic test preview; prompter uses Silero VAD)
  public vadThreshold: number = 0.022;
  private smoothedRms: number = 0;
  private noiseFloor: number = 0.01;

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

      let devices = await navigator.mediaDevices.enumerateDevices();
      const hasLabels = devices.some((d) => d.kind === 'audioinput' && d.label.length > 0);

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
   * Start microphone audio capture with AudioWorklet streaming & VU metering.
   * Immune to rapid on/off toggling and race conditions.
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
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
            video: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
        }
      }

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
      this.audioContext = new AudioCtx({ latencyHint: 'interactive' });

      if (this.audioContext.state === 'suspended') {
        try {
          await this.audioContext.resume();
        } catch {}
      }

      if (sessionId !== this.currentSessionId || !this.isStarting) {
        this.cleanupNodesAndStreams();
        return false;
      }

      this.sourceNode = this.audioContext.createMediaStreamSource(this.mediaStream);

      // Dedicated AnalyserNode for smooth VU metering
      this.analyserNode = this.audioContext.createAnalyser();
      this.analyserNode.fftSize = 256;
      this.analyserNode.smoothingTimeConstant = 0.25;
      this.sourceNode.connect(this.analyserNode);

      this.isSpeaking = false;
      this.isRunning = true;
      this.isStarting = false;
      this.smoothedRms = 0;
      this.noiseFloor = 0.01;
      this.fallbackOutBuffer = new Float32Array(STREAM_CHUNK_SAMPLES);
      this.fallbackOutCount = 0;
      this.fallbackPhase = 0;
      this.fallbackPrevSample = 0;
      this.hpPrevIn = 0;
      this.hpPrevOut = 0;

      // Only attach PCM streaming graph if caller consumes audio samples
      if (this.callbacks.onAudioSamples) {
        this.muteNode = this.audioContext.createGain();
        this.muteNode.gain.value = 0;
        this.muteNode.connect(this.audioContext.destination);

        let workletAttached = false;
        if (this.audioContext.audioWorklet) {
          try {
            await this.audioContext.audioWorklet.addModule('./audio-capture-worklet.js');
            if (!this.isRunning || sessionId !== this.currentSessionId) {
              this.cleanupNodesAndStreams();
              return false;
            }
            const node = new AudioWorkletNode(this.audioContext, 'flow-capture-processor', {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              channelCount: 1,
              processorOptions: { chunkSize: STREAM_CHUNK_SAMPLES },
            });
            node.port.onmessage = (event) => {
              if (!this.isRunning || sessionId !== this.currentSessionId) return;
              const chunk = event.data;
              if (chunk instanceof Float32Array && chunk.length > 0) {
                this.callbacks.onAudioSamples?.(chunk);
              }
            };
            this.sourceNode.connect(node);
            node.connect(this.muteNode);
            this.workletNode = node;
            workletAttached = true;
          } catch (workletErr) {
            console.warn('[AudioCapture] AudioWorklet unavailable, using ScriptProcessor fallback:', workletErr);
          }
        }

        if (!workletAttached) {
          const inputSampleRate = this.audioContext.sampleRate;
          this.processorNode = this.audioContext.createScriptProcessor(1024, 1, 1);
          this.processorNode.onaudioprocess = (e) => {
            if (!this.isRunning || sessionId !== this.currentSessionId) return;
            const inputData = e.inputBuffer.getChannelData(0);
            this.processFallbackAudio(inputData, inputSampleRate);
            e.outputBuffer.getChannelData(0).fill(0);
          };
          this.sourceNode.connect(this.processorNode);
          this.processorNode.connect(this.muteNode);
        }
      }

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

  private processFallbackAudio(channel: Float32Array, inputRate: number) {
    const len = channel.length;
    if (len === 0 || inputRate <= 0) return;

    const ratio = inputRate / TARGET_SAMPLE_RATE;
    let pos = this.fallbackPhase;

    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = idx === 0 && pos < 1 ? this.fallbackPrevSample : channel[Math.max(0, idx)];
      const s1 = channel[Math.min(len - 1, idx + 1)];
      const raw = s0 * (1 - frac) + s1 * frac;

      const y = raw - this.hpPrevIn + 0.995 * this.hpPrevOut;
      this.hpPrevIn = raw;
      this.hpPrevOut = y;

      this.fallbackOutBuffer[this.fallbackOutCount++] = y;
      if (this.fallbackOutCount >= STREAM_CHUNK_SAMPLES) {
        this.callbacks.onAudioSamples?.(this.fallbackOutBuffer);
        this.fallbackOutBuffer = new Float32Array(STREAM_CHUNK_SAMPLES);
        this.fallbackOutCount = 0;
      }

      pos += ratio;
    }

    this.fallbackPrevSample = channel[len - 1];
    this.fallbackPhase = pos - len;
  }

  private startMeterLoop(sessionId: number) {
    if (!this.analyserNode) return;
    const dataArray = new Uint8Array(this.analyserNode.frequencyBinCount);
    let lastEmitTime = 0;
    let lastEmittedLevel = -1;

    const checkLevel = (now: number) => {
      if (!this.isRunning || sessionId !== this.currentSessionId || !this.analyserNode) return;

      if (now - lastEmitTime >= 40) {
        this.analyserNode.getByteTimeDomainData(dataArray);

        let sumSquares = 0;
        for (let i = 0; i < dataArray.length; i++) {
          const normalized = (dataArray[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rawRms = Math.sqrt(sumSquares / dataArray.length);

        // Smooth RMS for crisp visual display
        this.smoothedRms = rawRms > this.smoothedRms
          ? this.smoothedRms * 0.4 + rawRms * 0.6
          : this.smoothedRms * 0.78 + rawRms * 0.22;

        // Track ambient noise floor ONLY when quiet so continuous speech never raises the floor
        if (rawRms < this.noiseFloor) {
          this.noiseFloor = this.noiseFloor * 0.85 + rawRms * 0.15;
        } else if (rawRms < this.noiseFloor * 1.6) {
          this.noiseFloor = this.noiseFloor * 0.992 + rawRms * 0.008;
        }

        const effectiveLevel = Math.max(0, this.smoothedRms - this.noiseFloor * 1.25);
        const visualLevel = Math.min(1.0, Math.pow(effectiveLevel * 15, 0.82));

        // Optional local speech state notification (e.g. EditorView mic test preview)
        if (this.callbacks.onSpeechStateChange) {
          const speechThresh = Math.max(this.vadThreshold, this.noiseFloor * 2.2 + 0.012);
          if (rawRms > speechThresh) {
            if (this.silenceTimer !== null) {
              window.clearTimeout(this.silenceTimer);
              this.silenceTimer = null;
            }
            if (!this.isSpeaking) {
              this.isSpeaking = true;
              this.callbacks.onSpeechStateChange(true);
            }
          } else if (this.isSpeaking && this.silenceTimer === null) {
            this.silenceTimer = window.setTimeout(() => {
              this.isSpeaking = false;
              this.silenceTimer = null;
              this.callbacks.onSpeechStateChange?.(false);
            }, 280);
          }
        }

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

    if (this.workletNode) {
      try {
        this.workletNode.port.onmessage = null;
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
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
  }
}
