/**
 * The image steps of a turn, read from the phases the gateway narrates.
 *
 * The gateway sends one line of text per phase because Telegram prints it as is.
 * Here the same line becomes a state, so the page can draw progress instead of
 * repeating an emoji and the word "VLM".
 */
export type ImageStage = "preparing" | "looking" | "done";

export interface ImagePhase {
  stage: ImageStage;
  /** Which image, counted from 1, when several are handled one by one. */
  index: number;
  total: number;
}

const PATTERNS: [RegExp, ImageStage][] = [
  [/Preparing (?:(\d+) images|image)…?$/u, "preparing"],
  [/Sending image(?: (\d+)\/(\d+))? to VLM…?$/u, "looking"],
  [/Image description received(?: (\d+)\/(\d+))?$/u, "done"],
];

export function imagePhase(hint: string): ImagePhase | null {
  const text = hint.trim();
  for (const [pattern, stage] of PATTERNS) {
    const m = pattern.exec(text);
    if (!m) continue;
    if (stage === "preparing") return { stage, index: 1, total: Number(m[1] ?? 1) };
    return { stage, index: Number(m[1] ?? 1), total: Number(m[2] ?? 1) };
  }
  return null;
}

/** Whether every image has been read, not only the latest one. */
export function imagesFinished(phase: ImagePhase): boolean {
  return phase.stage === "done" && phase.index >= phase.total;
}

/** 0 to 1. Preparing counts as a first tenth so the bar is never empty while busy. */
export function imageProgress(phase: ImagePhase): number {
  if (phase.stage === "preparing") return 0.1;
  const finished = phase.stage === "done" ? phase.index : phase.index - 0.5;
  return Math.min(1, finished / phase.total);
}

export function imageLabel(phase: ImagePhase): string {
  const many = phase.total > 1;
  if (phase.stage === "preparing") return many ? `Preparing ${phase.total} images` : "Preparing image";
  if (imagesFinished(phase)) return many ? `Looked at ${phase.total} images` : "Looked at the image";
  // Between two images the next one is already on its way.
  const current = phase.stage === "done" ? phase.index + 1 : phase.index;
  return many ? `Looking at image ${current} of ${phase.total}` : "Looking at the image";
}

/** Splits a turn's hints into the latest image phase and everything else. */
export function splitImageHints(hints: string[]): { image: ImagePhase | null; rest: string[] } {
  let image: ImagePhase | null = null;
  const rest = hints.filter((hint) => {
    const phase = imagePhase(hint);
    if (phase) image = phase;
    return !phase;
  });
  return { image, rest };
}
