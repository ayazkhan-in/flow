/**
 * Dedicated AudioWorklet processor for zero-jank, real-time 16kHz mono PCM streaming.
 * Applies a DC-blocking high-pass filter, continuous-phase resamples to 16kHz,
 * and emits 1024-sample (64ms) Float32Array frames off the main UI thread.
 */
class FlowCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = 16000;
    this.chunkSize = (options && options.processorOptions && options.processorOptions.chunkSize) || 1024;
    this.outBuffer = new Float32Array(this.chunkSize);
    this.outCount = 0;

    // Continuous fractional phase for seamless resampling across render quanta
    this.srcPhase = 0;
    this.prevSample = 0;

    // 1st-order DC-blocking high-pass filter state
    this.hpPrevIn = 0;
    this.hpPrevOut = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel || channel.length === 0) return true;

    const inputRate = sampleRate;
    const ratio = inputRate / this.targetRate;

    if (inputRate === this.targetRate) {
      for (let i = 0; i < channel.length; i++) {
        const x = channel[i];
        const y = x - this.hpPrevIn + 0.995 * this.hpPrevOut;
        this.hpPrevIn = x;
        this.hpPrevOut = y;

        this.outBuffer[this.outCount++] = y;
        if (this.outCount >= this.chunkSize) {
          const completed = this.outBuffer;
          this.port.postMessage(completed, [completed.buffer]);
          this.outBuffer = new Float32Array(this.chunkSize);
          this.outCount = 0;
        }
      }
      return true;
    }

    // Continuous linear interpolation across 128-sample AudioWorklet quanta
    let pos = this.srcPhase;
    const len = channel.length;

    while (pos < len) {
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = idx === 0 && pos < 1 ? this.prevSample : channel[Math.max(0, idx)];
      const s1 = channel[Math.min(len - 1, idx + 1)];
      const raw = idx < 0 ? s0 * (1 - frac) + channel[0] * frac : s0 * (1 - frac) + s1 * frac;

      const y = raw - this.hpPrevIn + 0.995 * this.hpPrevOut;
      this.hpPrevIn = raw;
      this.hpPrevOut = y;

      this.outBuffer[this.outCount++] = y;
      if (this.outCount >= this.chunkSize) {
        const completed = this.outBuffer;
        this.port.postMessage(completed, [completed.buffer]);
        this.outBuffer = new Float32Array(this.chunkSize);
        this.outCount = 0;
      }

      pos += ratio;
    }

    this.prevSample = channel[len - 1];
    this.srcPhase = pos - len;
    return true;
  }
}

registerProcessor('flow-capture-processor', FlowCaptureProcessor);
