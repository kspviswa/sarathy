import {
  MIC_DEAD_MS,
  MIC_REPORT_MS,
  VOICE_CAPTURE_TIMEOUT_MS,
  VOICE_CLIENT_STT_TIMEOUT_MS,
  VOICE_CAPTURE_RATE,
  VOICE_DEFAULT_STT,
  VOICE_DEFAULT_VOICE,
  VOICE_PREROLL_MS,
  VOICE_STT_MODE,
  VOICE_WS_OPEN_TIMEOUT_MS,
  type VoiceSttMode,
} from "@/lib/voice/constants";
import { playVoiceReadyChime } from "@/lib/voice/chime";
import { VoiceCapture } from "@/lib/voice/capture";
import { PcmPlaybackScheduler } from "@/lib/voice/pcmPlayback";
import { EnergyVad, NO_SIGNAL } from "@/lib/voice/vad";
import { VoiceSocket } from "@/lib/voice/voiceSocket";
import { shrutiModelUrl } from "@/lib/voice/urls";

export type VoiceUiPhase = "idle" | "preparing" | "live" | "ending";

export type PrepStepStatus = "pending" | "running" | "done" | "failed";

/** What is happening right now, in the order a turn goes through it. */
export type VoiceActivity = "listening" | "hearing" | "thinking" | "speaking";

export type VoiceEngineCallbacks = {
  onPhase?: (phase: VoiceUiPhase) => void;
  onPrep?: (step: string, status: PrepStepStatus) => void;
  /** What you are saying; `final` once the sentence is complete. */
  onHeard?: (text: string, final: boolean) => void;
  /** Sarathy's whole answer so far. */
  onAnswer?: (text: string) => void;
  onActivity?: (activity: VoiceActivity) => void;
  onTool?: (hint: string) => void;
  onError?: (message: string) => void;
};

type Whistle = Awaited<ReturnType<typeof import("cactus-needle/browser").createWhistle>>;

function resolveSttMode(): VoiceSttMode {
  const env = import.meta.env.VITE_SPIKE_MODE as string | undefined;
  if (env === "server_stt") return "server_stt";
  if (env === "client_stt") return "client_stt";
  return VOICE_STT_MODE;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms}ms`)),
      ms,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/** The browser's own names for a refused or missing microphone, in plain words. */
export function microphoneError(error: unknown): Error {
  const name = (error as { name?: string } | null)?.name;
  if (name === "NotAllowedError") {
    return new Error("Sarathy may not use the microphone. Allow it in the browser's settings for this page.");
  }
  if (name === "NotFoundError") return new Error("No microphone found. Connect one and start again.");
  if (name === "NotReadableError") return new Error("Another app is using the microphone.");
  return error instanceof Error ? error : new Error(String(error));
}

/**
 * One voice conversation: microphone → gateway → speech, and back to listening
 * (spec 173).
 */
export class VoiceEngine {
  private socket = new VoiceSocket();
  private capture = new VoiceCapture();
  private playback: PcmPlaybackScheduler | null = null;
  private vad = new EnergyVad();
  private callbacks: VoiceEngineCallbacks = {};
  private phase: VoiceUiPhase = "idle";
  /** What the gateway last said it was doing; the page adds what it hears and plays. */
  private remote: "listening" | "thinking" = "listening";
  private activity: VoiceActivity | null = null;
  private preroll: Int16Array[] = [];
  private utterancePcm: Int16Array[] = [];
  private whistle: Whistle | null = null;
  private microphone: Promise<AudioContext> | null = null;
  private sttMode = resolveSttMode();
  private unsub: (() => void)[] = [];
  private lastSound = 0;
  private lastReport = 0;
  private loudest = 0;
  private reopened = 0;
  /** One try per answer: with nobody talking, some microphones are silent for real. */
  private mayReopen = true;

  get navPhase(): VoiceUiPhase {
    return this.phase;
  }

  setCallbacks(cb: VoiceEngineCallbacks): void {
    this.callbacks = cb;
  }

  /** The sound to draw: Sarathy's voice while it speaks, yours otherwise. */
  get analyser(): AnalyserNode | null {
    return this.playback?.isPlaying ? this.playback.analyser : this.capture.waveformAnalyser;
  }

  private setPhase(next: VoiceUiPhase): void {
    this.phase = next;
    this.callbacks.onPhase?.(next);
  }

  private updateActivity(): void {
    if (this.phase !== "live") return;
    // The gateway finishes sending long before the last sentence has been heard.
    const next: VoiceActivity = this.vad.isSpeaking
      ? "hearing"
      : this.playback?.isPlaying
        ? "speaking"
        : this.remote;
    if (next === this.activity) return;
    this.activity = next;
    this.callbacks.onActivity?.(next);
  }

  private fail(error: unknown): void {
    if (this.phase === "idle") return;
    this.callbacks.onError?.(error instanceof Error ? error.message : String(error));
    void this.teardown();
  }

  private wireSocket(): void {
    this.unsub.push(
      this.socket.onClose(() => this.fail("The connection to Sarathy was lost.")),
      this.socket.onJson((frame) => {
        switch (frame.type) {
          case "prep":
            this.callbacks.onPrep?.(
              String(frame.step ?? ""),
              String(frame.status ?? "running") as PrepStepStatus,
            );
            return;
          case "ready":
            void this.onReady().catch((e) => this.fail(e));
            return;
          case "partial":
            if (frame.is_final) {
              this.vad.sentenceEnded();
              this.updateActivity();
            }
            this.callbacks.onHeard?.(String(frame.text ?? ""), Boolean(frame.is_final));
            return;
          case "text":
            this.callbacks.onAnswer?.(String(frame.text ?? ""));
            return;
          case "state":
            this.remote = frame.state === "thinking" ? "thinking" : "listening";
            this.updateActivity();
            return;
          case "tool":
            this.remote = "thinking";
            this.callbacks.onTool?.(String(frame.hint || frame.name || ""));
            this.updateActivity();
            return;
          case "error": {
            const message = String(frame.message ?? "Voice error");
            if (this.phase === "preparing") this.fail(message);
            else this.callbacks.onError?.(message);
            return;
          }
          case "ended":
            void this.teardown();
        }
      }),
      this.socket.onBinary((pcm) => this.playback?.enqueueInt16(pcm)),
    );
  }

  private async loadClientStt(): Promise<void> {
    if (this.sttMode !== "client_stt") return;
    const { createWhistle } = await import("cactus-needle/browser");
    this.whistle = await createWhistle({ model: shrutiModelUrl() });
  }

  private waitForSocketOpen(): Promise<void> {
    let off = () => {};
    const open = new Promise<void>((resolve) => {
      off = this.socket.onOpen(resolve);
    });
    return withTimeout(open, VOICE_WS_OPEN_TIMEOUT_MS, "Connecting to Sarathy").finally(() => off());
  }

  private async onReady(): Promise<void> {
    const ctx = await (this.microphone ?? this.capture.start());
    const playback = new PcmPlaybackScheduler(ctx);
    playback.onPlaying = (playing) => {
      if (!playing) {
        this.lastSound = this.lastReport = performance.now();
        this.loudest = 0;
        this.mayReopen = true;
      }
      this.updateActivity();
    };
    this.playback = playback;
    await playVoiceReadyChime(ctx);
    if (this.phase === "idle") return; // ended during the chime
    this.setPhase("live");
    this.remote = "listening";
    this.updateActivity();

    this.vad.setHandlers({
      onBargeIn: () => {
        this.playback?.stopAll();
        this.socket.sendJson({ type: "stop_turn" });
      },
      onSpeech: (ev, ts) => {
        this.socket.sendJson({ type: ev, ts });
        if (ev === "speech_start") {
          for (const block of this.preroll) this.sendBlock(block);
          this.preroll = [];
        } else {
          void this.finalizeUtterance();
        }
        this.updateActivity();
      },
    });
    const keep = Math.ceil((VOICE_PREROLL_MS / 1000) * VOICE_CAPTURE_RATE);
    this.capture.setHandlers({
      onPcm: (pcm) => {
        if (this.vad.isSpeaking) {
          this.sendBlock(pcm);
          return;
        }
        this.preroll.push(pcm);
        while (this.preroll.length * pcm.length > keep) this.preroll.shift();
      },
      onRms: (rms) => {
        if (rms > NO_SIGNAL) this.lastSound = performance.now();
        this.loudest = Math.max(this.loudest, rms);
        this.vad.processRms(rms, Boolean(this.playback?.isPlaying));
      },
    });
    this.lastSound = this.lastReport = performance.now();
    this.mayReopen = true;
    this.reopened = 0;
    const watch = setInterval(() => this.watchMicrophone(), 500);
    this.unsub.push(() => clearInterval(watch));
  }

  /** iOS can leave the microphone silent after an answer has been played. */
  private watchMicrophone(): void {
    this.capture.wake();
    if (this.playback?.isPlaying || this.vad.isSpeaking) return;
    const now = performance.now();
    if (this.mayReopen && now - this.lastSound > MIC_DEAD_MS) {
      this.mayReopen = false;
      this.reopened += 1;
      void this.capture.reopen().catch((e) => this.fail(microphoneError(e)));
    }
    if (now - this.lastReport < MIC_REPORT_MS) return;
    this.lastReport = now;
    const { room, needs } = this.vad.levels;
    this.socket.sendJson({ type: "mic", loudest: this.loudest, room, needs, reopened: this.reopened });
    this.loudest = 0;
  }

  private sendBlock(pcm: Int16Array): void {
    if (this.sttMode === "server_stt") this.socket.sendPcm(pcm);
    else this.utterancePcm.push(pcm);
  }

  private pcmToFloat(chunks: Int16Array[]): Float32Array {
    const out = new Float32Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const chunk of chunks) for (const v of chunk) out[at++] = v / 32768;
    return out;
  }

  /** Recognition in the browser; with the gateway's, `speech_end` says it all. */
  private async finalizeUtterance(): Promise<void> {
    const audio = this.pcmToFloat(this.utterancePcm);
    this.utterancePcm = [];
    if (!this.whistle || audio.length === 0) return;
    try {
      const result = await this.whistle.transcribe({ samples: audio, sampleRate: VOICE_CAPTURE_RATE });
      const text = result.text.trim();
      if (text) this.socket.sendJson({ type: "partial", text, is_final: true });
    } catch (e) {
      this.callbacks.onError?.(e instanceof Error ? e.message : String(e));
    }
  }

  /** Must be called from the tap itself, see `VoiceCapture.start`. */
  async activate(): Promise<void> {
    if (this.phase !== "idle") return;
    this.setPhase("preparing");
    this.activity = null;
    this.callbacks.onPrep?.("mic", "running");
    const microphone = withTimeout(this.capture.start(), VOICE_CAPTURE_TIMEOUT_MS, "The microphone")
      .catch((e) => {
        throw microphoneError(e);
      });
    this.microphone = microphone;
    this.wireSocket();
    this.socket.connect();
    try {
      await Promise.all([
        microphone.then(() => this.callbacks.onPrep?.("mic", "done")),
        this.waitForSocketOpen(),
        withTimeout(this.loadClientStt(), VOICE_CLIENT_STT_TIMEOUT_MS, "Speech recognition"),
      ]);
      this.socket.sendJson({
        type: "start",
        voice: VOICE_DEFAULT_VOICE,
        stt: VOICE_DEFAULT_STT,
        mode: this.sttMode,
        stt_mode: this.sttMode,
      });
    } catch (e) {
      this.fail(e);
    }
  }

  /** Ends the conversation, or gives up on starting one. */
  async endSession(): Promise<void> {
    if (this.phase === "idle") return;
    this.socket.sendJson({ type: "cancel", reason: "end_session" });
    await this.teardown();
  }

  async teardown(): Promise<void> {
    for (const u of this.unsub) u();
    this.unsub = [];
    this.whistle = null;
    this.microphone = null;
    this.capture.setHandlers({});
    this.playback?.stopAll();
    this.playback = null;
    this.vad.reset();
    this.preroll = [];
    this.utterancePcm = [];
    this.socket.disconnect();
    this.setPhase("idle");
    await this.capture.stop();
  }
}
