/** Build-time STT path (spike runner updates after Phase 0 gate). */
export type VoiceSttMode = "server_stt" | "client_stt";
export const VOICE_STT_MODE: VoiceSttMode = "server_stt";

export const VOICE_CAPTURE_RATE = 16_000;
export const VOICE_PLAYBACK_RATE = 24_000;
export const VOICE_DEFAULT_VOICE = "juno";
export const VOICE_DEFAULT_STT = "shruti-en";
export const VOICE_TAMIL_STT = "shruti-tamil";

/** Sustained speech energy before barge-in fires (spec 173 §F). */
export const BARGE_IN_MS = 250;

export const PREP_STEP_LABELS: Record<string, string> = {
  mic: "Microphone",
  tts: "Sarathy's voice",
  stt: "Speech recognition",
};

export const PREP_STEPS = ["mic", "tts", "stt"] as const;

/** A microphone this long without any sound at all has stopped working. */
export const MIC_DEAD_MS = 1_500;
/** How often the gateway's log is told what the microphone hears while waiting. */
export const MIC_REPORT_MS = 5_000;

/** Sound from just before speech was noticed, so a sentence keeps its first word. */
export const VOICE_PREROLL_MS = 400;

/** Bounds every network/model/mic step in the activation chain (spec 174). */
export const VOICE_WS_OPEN_TIMEOUT_MS = 15_000;
export const VOICE_CLIENT_STT_TIMEOUT_MS = 120_000;
export const VOICE_CAPTURE_TIMEOUT_MS = 30_000;
