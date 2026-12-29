import { BARGE_IN_MS } from "@/lib/voice/constants";

/** Tells speech from silence by loudness, one 20 ms block at a time. */
export type VadSpeechEvent = "speech_start" | "speech_end";

export interface EnergyVadOptions {
  /** Loudness (RMS, 0–1) that counts as speech in a quiet room. */
  speechThreshold?: number;
  /** How long speech must last before it counts; a click or a cough does not. */
  startMs?: number;
  /** Ms of silence before `speech_end`: longer than the pause between two words. */
  endSilenceMs?: number;
  /** Ms of sustained speech that interrupts an answer being spoken. */
  bargeInMs?: number;
  /** Higher than `speechThreshold`: some of the answer leaks into the microphone. */
  bargeThreshold?: number;
  frameMs?: number;
  now?: () => number;
}

const DEFAULTS: Required<EnergyVadOptions> = {
  speechThreshold: 0.006,
  startMs: 60,
  endSilenceMs: 800,
  bargeInMs: BARGE_IN_MS,
  bargeThreshold: 0.04,
  frameMs: 20,
  now: () => performance.now(),
};

/** Speech must be this much louder than the room. */
const OVER_ROOM = 2.5;

/**
 * Fainter sound still counts when it rises and falls as a voice does; a fan is steady.
 * A phone can turn its microphone down after it has played an answer.
 */
const FAINT_OVER_ROOM = 1.7;
const FAINT_BLOCKS = 8;
const FAINT_WINDOW = 25;
const FAINT_SWING = 1.35;

/** Sound this much quieter than the voice just heard is the room, not the voice. */
const UNDER_VOICE = 0.3;

/** A microphone that is still opening sends pure zeros; they say nothing of the room. */
export const NO_SIGNAL = 1e-5;

export class EnergyVad {
  private opts: Required<EnergyVadOptions>;
  private speaking = false;
  private loudMs = 0;
  private silenceMs = 0;
  /** Loudness of the room: falls quickly, rises slowly, so speech barely moves it. */
  private room: number | null = null;
  /** Average loudness of the voice, and of what follows it, in this sentence. */
  private voice = 0;
  private after = 0;
  private recent: number[] = [];
  /** This sentence was noticed by its movement: it stays that close to the room. */
  private faint = false;
  private onSpeech?: (ev: VadSpeechEvent, ts: number) => void;
  private onBargeIn?: (ts: number) => void;

  constructor(options: EnergyVadOptions = {}) {
    this.opts = { ...DEFAULTS, ...options };
  }

  /** What it takes for a word to be noticed now, for the gateway's log. */
  get levels(): { room: number; needs: number } {
    const room = this.room ?? 0;
    return { room, needs: Math.max(this.opts.speechThreshold, room * OVER_ROOM) };
  }

  get isSpeaking(): boolean {
    return this.speaking;
  }

  setHandlers(handlers: {
    onSpeech?: (ev: VadSpeechEvent, ts: number) => void;
    onBargeIn?: (ts: number) => void;
  }): void {
    this.onSpeech = handlers.onSpeech;
    this.onBargeIn = handlers.onBargeIn;
  }

  reset(): void {
    this.speaking = false;
    this.loudMs = 0;
    this.silenceMs = 0;
    this.room = null;
    this.voice = 0;
    this.after = 0;
    this.recent = [];
  }

  /** The gateway heard the sentence end first; what still sounds is the room. */
  sentenceEnded(): void {
    if (this.speaking) this.settle();
  }

  private settle(): void {
    this.speaking = false;
    // Learned from what was left once the voice stopped, so it is not taken for speech.
    if (this.after > 0) this.room = this.after;
    this.recent = [];
    this.silenceMs = 0;
    this.loudMs = 0;
    this.voice = 0;
    this.after = 0;
  }

  /** A voice too quiet to stand out at once, but moving as only a voice does. */
  private faintVoice(rms: number): boolean {
    this.recent.push(rms);
    if (this.recent.length > FAINT_WINDOW) this.recent.shift();
    const floor = Math.max(this.opts.speechThreshold, (this.room ?? 0) * FAINT_OVER_ROOM);
    const over = this.recent.filter((r) => r >= floor);
    return over.length >= FAINT_BLOCKS && Math.max(...over) >= Math.min(...over) * FAINT_SWING;
  }

  /** One block's loudness. `playbackActive` while an answer is being spoken. */
  processRms(rms: number, playbackActive: boolean): void {
    const { frameMs, speechThreshold, bargeThreshold, startMs, bargeInMs, endSilenceMs } = this.opts;
    const ts = Math.round(this.opts.now());
    if (!playbackActive && rms > NO_SIGNAL) {
      const room = this.room ?? rms;
      const pace = rms < room ? 0.2 : this.speaking ? 0.0005 : 0.002;
      this.room = room + (rms - room) * pace;
    }
    const base = playbackActive && !this.speaking ? bargeThreshold : speechThreshold;
    const over = this.speaking && this.faint ? FAINT_OVER_ROOM : OVER_ROOM;
    const loud = rms >= Math.max(base, (this.room ?? 0) * over, this.voice * UNDER_VOICE);

    if (this.speaking) {
      if (loud) this.voice += (rms - this.voice) * 0.1;
      this.after = this.after ? this.after + (rms - this.after) * 0.1 : rms;
      this.silenceMs = loud ? 0 : this.silenceMs + frameMs;
      if (this.silenceMs >= endSilenceMs) {
        this.settle();
        this.onSpeech?.("speech_end", ts);
      }
      return;
    }

    this.loudMs = loud ? this.loudMs + frameMs : 0;
    const faint = !playbackActive && this.faintVoice(rms);
    const plain = this.loudMs >= (playbackActive ? bargeInMs : startMs);
    if (!plain && !faint) return;
    this.faint = !plain;
    this.speaking = true;
    this.voice = rms;
    this.recent = [];
    this.silenceMs = 0;
    this.loudMs = 0;
    if (playbackActive) this.onBargeIn?.(ts);
    this.onSpeech?.("speech_start", ts);
  }
}
