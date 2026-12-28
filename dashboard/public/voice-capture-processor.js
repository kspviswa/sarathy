/**
 * Device audio → 16 kHz Int16 in 20 ms blocks for /ws/voice (spec 173 §D).
 * Loaded as an AudioWorklet — keep this file in `public/` so the URL is stable.
 *
 * The browser calls process() every 128 samples, under 3 ms. The pause detector
 * counts time in blocks, so the block length is fixed here and nowhere else.
 */
const BLOCK = 320; // 20 ms at 16 kHz

class VoiceCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.ratio = sampleRate / 16000;
    this.phase = 0;
    this.sum = 0;
    this.count = 0;
    this.block = new Int16Array(BLOCK);
    this.filled = 0;
    this.energy = 0;
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i += 1) {
      // Averaging the samples in between keeps high sounds from folding into speech.
      this.sum += ch[i];
      this.count += 1;
      this.phase += 1;
      if (this.phase < this.ratio) continue;
      this.phase -= this.ratio;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = 0;
      this.count = 0;
      this.energy += v * v;
      this.block[this.filled] = v * 32767;
      this.filled += 1;
      if (this.filled === BLOCK) {
        const pcm = this.block.slice().buffer;
        this.port.postMessage({ pcm, rms: Math.sqrt(this.energy / BLOCK) }, [pcm]);
        this.filled = 0;
        this.energy = 0;
      }
    }
    return true;
  }
}

registerProcessor("voice-capture-processor", VoiceCaptureProcessor);
