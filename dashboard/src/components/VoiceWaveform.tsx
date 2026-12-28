import { useEffect, useRef } from "react";

import type { VoiceActivity } from "@/lib/voice/voiceEngine";
import { cn } from "@/lib/utils";

const BAR = 4;
const GAP = 4;
/** Speech lives below about 5 kHz; the rest of the spectrum would leave flat bars. */
const TOP_HZ = 5000;
/** Rumble, below any voice; the middle of the wave would lie flat. */
const BOTTOM_HZ = 120;

/**
 * Loudness per bar, 0 to 1, low sounds first. Bands get wider towards the top, as
 * hearing does, so vowels do not all land in the first bar.
 */
export function voiceBands(bins: Uint8Array, binHz: number, count: number): number[] {
  const low = Math.max(1, Math.round(BOTTOM_HZ / binHz));
  const top = Math.min(bins.length, Math.max(low + 1, Math.round(TOP_HZ / binHz)));
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor(low + (top - low) * (i / count) ** 1.6);
    const to = Math.max(from + 1, Math.floor(low + (top - low) * ((i + 1) / count) ** 1.6));
    let sum = 0;
    for (let b = from; b < to; b += 1) sum += bins[b] ?? 0;
    // Quiet rooms still measure a little; start above it.
    return Math.max(0, sum / (to - from) / 255 - 0.18) / 0.82;
  });
}

/**
 * The sound of the conversation: your voice while you talk, Sarathy's while it
 * answers, read from the real audio. The middle carries the low sounds and both
 * sides mirror it. While Sarathy thinks a slow swell passes through instead.
 */
export function VoiceWaveform({
  activity,
  getAnalyser,
  className,
}: {
  /** Null before a conversation starts. */
  activity: VoiceActivity | null;
  getAnalyser?: () => AnalyserNode | null;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const latest = useRef({ activity, getAnalyser });
  latest.current = { activity, getAnalyser };

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let heights: number[] = [];
    let bins = new Uint8Array(0);
    let raf = 0;

    const draw = (now: number) => {
      raf = requestAnimationFrame(draw);
      const { activity: state, getAnalyser: source } = latest.current;
      const scale = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
        canvas.width = Math.round(width * scale);
        canvas.height = Math.round(height * scale);
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);

      const half = Math.max(1, Math.floor((width + GAP) / (BAR + GAP) / 2));
      let target: number[] = [];
      const analyser = state && state !== "thinking" ? source?.() : null;
      if (analyser) {
        if (bins.length !== analyser.frequencyBinCount) bins = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(bins);
        target = voiceBands(bins, analyser.context.sampleRate / analyser.fftSize, half);
      } else if (state === "thinking" && !still) {
        target = Array.from({ length: half }, (_, i) => 0.1 + 0.1 * Math.sin(now / 260 - i / 3));
      }

      ctx.fillStyle = getComputedStyle(canvas).color;
      ctx.beginPath();
      heights = Array.from({ length: half }, (_, i) => {
        const was = heights[i] ?? 0;
        const want = target[i] ?? 0;
        // Up at once, down slowly: the eye reads that as sound.
        const level = was + (want - was) * (want > was ? 0.55 : 0.14);
        const h = Math.max(BAR, level * (1 - 0.45 * (i / half)) * height);
        const right = width / 2 + GAP / 2 + i * (BAR + GAP);
        ctx.roundRect(right, (height - h) / 2, BAR, h, BAR / 2);
        ctx.roundRect(width - right - BAR, (height - h) / 2, BAR, h, BAR / 2);
        return level;
      });
      ctx.fill();
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-testid="voice-waveform"
      data-activity={activity ?? "off"}
      className={cn(
        "block w-full transition-colors duration-300",
        activity === "speaking" || activity === "hearing" ? "text-primary" : "text-foreground/35",
        className,
      )}
    />
  );
}
