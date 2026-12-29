import { VOICE_CAPTURE_RATE } from "@/lib/voice/constants";

export type CaptureHandlers = {
  onPcm?: (pcm: Int16Array) => void;
  onRms?: (rms: number) => void;
};

declare global {
  interface Navigator {
    audioSession?: { type: string };
  }
}

export function setIosPlayAndRecord(enabled: boolean): void {
  if (navigator.audioSession) {
    navigator.audioSession.type = enabled ? "play-and-record" : "auto";
  }
}

function openMicrophone(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
}

/**
 * Mic capture via `AudioWorklet` → 16 kHz Int16 (spec 173 §D).
 */
export class VoiceCapture {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private analyser: AnalyserNode | null = null;
  private worklet: AudioWorkletNode | null = null;
  private handlers: CaptureHandlers = {};
  private source: MediaStreamAudioSourceNode | null = null;

  get audioContext(): AudioContext | null {
    return this.ctx;
  }

  get waveformAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  setHandlers(handlers: CaptureHandlers): void {
    this.handlers = handlers;
  }

  async start(): Promise<AudioContext> {
    if (this.ctx) return this.ctx;

    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error(
        "The browser only allows the microphone on a secure page. Open Sarathy over https or on localhost.",
      );
    }
    setIosPlayAndRecord(true);
    // Made before the first await: Safari only lets a tap start audio, and by the
    // time the microphone or the speech models are ready the tap has expired.
    const ctx = new AudioContext();
    this.ctx = ctx;
    const resumed = ctx.resume();
    const stream = await openMicrophone();
    if (this.ctx !== ctx) {
      // Cancelled while the browser was still asking for permission.
      for (const t of stream.getTracks()) t.stop();
      throw new Error("Voice was cancelled");
    }
    this.stream = stream;
    await resumed;

    const source = ctx.createMediaStreamSource(stream);
    this.source = source;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    this.analyser = analyser;
    // Beside the page, not at the site's root: the dashboard can live in a folder of a
    // site (/dashboard/), where the root belongs to something else.
    const workletUrl = new URL("voice-capture-processor.js", document.baseURI).href;
    await ctx.audioWorklet.addModule(workletUrl).catch(() => {
      throw new Error("Voice could not load. Close Sarathy, open it again and retry.");
    });
    const node = new AudioWorkletNode(ctx, "voice-capture-processor");
    source.connect(node);
    node.port.onmessage = (ev: MessageEvent<{ pcm?: ArrayBuffer; rms?: number }>) => {
      if (typeof ev.data.rms === "number") {
        this.handlers.onRms?.(ev.data.rms);
      }
      if (ev.data.pcm) {
        this.handlers.onPcm?.(new Int16Array(ev.data.pcm));
      }
    };
    this.worklet = node;
    return ctx;
  }

  /** iOS can pause audio when it switches between playing and recording. */
  wake(): void {
    const state = this.ctx?.state as string | undefined;
    if (state && state !== "running" && state !== "closed") void this.ctx?.resume().catch(() => undefined);
  }

  /** Opens the microphone again in place, for one that has gone silent. */
  async reopen(): Promise<void> {
    const { ctx, worklet, analyser } = this;
    if (!ctx || !worklet || !analyser) return;
    // The old one first: a phone hands out one live microphone at a time.
    for (const t of this.stream?.getTracks() ?? []) t.stop();
    this.source?.disconnect();
    const stream = await openMicrophone();
    if (this.ctx !== ctx) {
      for (const t of stream.getTracks()) t.stop();
      return;
    }
    this.stream = stream;
    this.source = ctx.createMediaStreamSource(stream);
    this.source.connect(analyser);
    this.source.connect(worklet);
  }

  async stop(): Promise<void> {
    this.worklet?.disconnect();
    this.worklet = null;
    this.source = null;
    this.analyser = null;
    if (this.stream) {
      for (const t of this.stream.getTracks()) t.stop();
    }
    this.stream = null;
    const ctx = this.ctx;
    this.ctx = null;
    await ctx?.close().catch(() => undefined);
    setIosPlayAndRecord(false);
  }

  static captureRate(): number {
    return VOICE_CAPTURE_RATE;
  }
}
