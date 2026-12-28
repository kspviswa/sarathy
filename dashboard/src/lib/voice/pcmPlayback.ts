import { VOICE_PLAYBACK_RATE } from "@/lib/voice/constants";

/** Plays 24 kHz mono Int16 sentence after sentence without a gap (spec 173 §A). */
export class PcmPlaybackScheduler {
  /** What is being spoken, for the waveform. */
  readonly analyser: AnalyserNode;
  /** Called when speech starts and when the last sentence has been heard. */
  onPlaying?: (playing: boolean) => void;
  private cursor = 0;
  private sources = new Set<AudioBufferSourceNode>();

  constructor(private ctx: AudioContext) {
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.connect(ctx.destination);
  }

  get isPlaying(): boolean {
    return this.sources.size > 0;
  }

  enqueueInt16(pcm: ArrayBuffer): void {
    const samples = new Int16Array(pcm);
    if (samples.length === 0) return;
    const floats = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i += 1) floats[i] = samples[i]! / 32768;
    const buffer = this.ctx.createBuffer(1, floats.length, VOICE_PLAYBACK_RATE);
    buffer.copyToChannel(floats, 0);

    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser);
    const startAt = Math.max(this.ctx.currentTime, this.cursor);
    src.start(startAt);
    this.cursor = startAt + buffer.duration;
    this.sources.add(src);
    if (this.sources.size === 1) this.onPlaying?.(true);
    src.onended = () => {
      if (this.sources.delete(src) && this.sources.size === 0) this.onPlaying?.(false);
    };
  }

  stopAll(): void {
    const playing = [...this.sources];
    this.sources.clear();
    this.cursor = 0;
    for (const src of playing) {
      try {
        src.stop();
      } catch {
        /* already ended */
      }
    }
    if (playing.length > 0) this.onPlaying?.(false);
  }
}
