import { Check, LoaderCircle, Mic, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { VoiceWaveform } from "@/components/VoiceWaveform";
import { EmojiText } from "@/lib/emojiIcons";
import { useFollowScroll } from "@/lib/useFollowScroll";
import { cn } from "@/lib/utils";
import { PREP_STEP_LABELS, PREP_STEPS } from "@/lib/voice/constants";
import type { VoiceNavPhase } from "@/lib/voice/tabLock";
import {
  VoiceEngine,
  type PrepStepStatus,
  type VoiceActivity,
  type VoiceUiPhase,
} from "@/lib/voice/voiceEngine";

export type VoiceSessionVariant = "desktop" | "mobile";

export interface VoiceSessionProps {
  variant: VoiceSessionVariant;
  onNavPhaseChange?: (phase: VoiceNavPhase) => void;
}

interface Line {
  from: "you" | "sarathy";
  text: string;
  /** Still being said. */
  open: boolean;
}

const ACTIVITY_LABEL: Record<VoiceActivity, string> = {
  listening: "Listening",
  hearing: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

/** Replaces the line being said by `from`, or starts one. */
export function sayLine(lines: Line[], from: Line["from"], text: string, open: boolean): Line[] {
  if (!text.trim()) return lines;
  const last = lines.at(-1);
  const kept = last?.from === from && last.open ? lines.slice(0, -1) : lines;
  // Once you speak, whatever Sarathy was saying is over.
  return [...kept.map((l) => (l.open ? { ...l, open: false } : l)), { from, text, open }];
}

export function VoiceSession({ variant, onNavPhaseChange }: VoiceSessionProps) {
  const engineRef = useRef<VoiceEngine | null>(null);
  const [phase, setPhase] = useState<VoiceUiPhase>("idle");
  const [prep, setPrep] = useState<Record<string, PrepStepStatus>>({});
  const [lines, setLines] = useState<Line[]>([]);
  const [activity, setActivity] = useState<VoiceActivity | null>(null);
  const [tool, setTool] = useState("");
  const [error, setError] = useState("");
  const isMobile = variant === "mobile";

  useEffect(() => {
    onNavPhaseChange?.(phase);
  }, [phase, onNavPhaseChange]);

  useEffect(() => {
    const engine = new VoiceEngine();
    engineRef.current = engine;
    engine.setCallbacks({
      onPhase: (next) => {
        setPhase(next);
        if (next === "idle") setActivity(null);
      },
      onPrep: (step, status) => setPrep((prev) => ({ ...prev, [step]: status })),
      onHeard: (text, final) => setLines((l) => sayLine(l, "you", text, !final)),
      onAnswer: (text) => setLines((l) => sayLine(l, "sarathy", text, true)),
      onActivity: (next) => {
        setActivity(next);
        if (next !== "thinking") setTool("");
      },
      onTool: setTool,
      onError: setError,
    });
    return () => {
      void engine.endSession();
      engineRef.current = null;
    };
  }, []);

  const start = useCallback(() => {
    setPrep({});
    setLines([]);
    setError("");
    void engineRef.current?.activate();
  }, []);
  const end = useCallback(() => void engineRef.current?.endSession(), []);
  const getAnalyser = useCallback(() => engineRef.current?.analyser ?? null, []);
  const { ref: scrollRef, onScroll } = useFollowScroll(lines);

  const live = phase === "live";
  const title = live && activity ? ACTIVITY_LABEL[activity] : phase === "preparing" ? "Getting ready" : "Voice";

  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col items-center gap-6", isMobile ? "px-4 py-5" : "px-8 py-8")}
      data-testid="voice-session"
    >
      {lines.length > 0 ? (
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="min-h-0 w-full max-w-3xl flex-1 overflow-y-auto"
          data-testid="voice-transcript"
        >
          <ol className="flex min-h-full flex-col justify-end gap-3 text-base leading-relaxed">
            {lines.map((line, i) => (
              <li
                key={i}
                data-from={line.from}
                className={cn(
                  "whitespace-pre-wrap break-words",
                  line.from === "you"
                    ? "max-w-[80%] self-end rounded-[1.25rem] bg-primary px-4 py-2 text-primary-foreground"
                    : "self-start",
                  line.from === "you" && line.open && "opacity-70",
                )}
              >
                <EmojiText text={line.text} />
              </li>
            ))}
          </ol>
        </div>
      ) : (
        <div className="flex-1" />
      )}

      <div className="flex w-full max-w-xl shrink-0 flex-col items-center gap-3 text-center">
        <VoiceWaveform
          activity={activity}
          getAnalyser={getAnalyser}
          className={lines.length > 0 ? "h-24" : "h-36"}
        />
        <p className="text-lg font-semibold" role="status" data-testid="voice-activity">
          {title}
        </p>
        {phase === "preparing" ? (
          <ul className="flex flex-col gap-1.5 text-left text-sm" data-testid="voice-prep-steps">
            {PREP_STEPS.map((step) => (
              <li
                key={step}
                className="flex items-center gap-2 text-muted-foreground"
                data-testid={`voice-prep-${step}`}
                data-status={prep[step] ?? "pending"}
              >
                {prep[step] === "done" ? (
                  <Check className="size-4 text-primary" aria-label="Ready" />
                ) : (
                  <LoaderCircle
                    className={cn("size-4", prep[step] ? "animate-spin motion-reduce:animate-none" : "opacity-40")}
                    aria-hidden="true"
                  />
                )}
                {PREP_STEP_LABELS[step]}
              </li>
            ))}
          </ul>
        ) : (
          <p className="min-h-5 max-w-md text-pretty text-sm text-muted-foreground">
            {live ? (
              tool ? (
                <EmojiText text={tool} />
              ) : activity === "speaking" ? (
                "Start talking to interrupt"
              ) : null
            ) : error ? null : (
              "Speak, and Sarathy answers out loud."
            )}
          </p>
        )}
        {error ? (
          <p className="max-w-md text-pretty text-sm text-destructive" role="alert" data-testid="voice-error">
            {error}
          </p>
        ) : null}
      </div>

      {phase === "idle" ? (
        <Button size="lg" className="rounded-full px-6" data-testid="voice-activate" onClick={start}>
          <Mic className="size-4" />
          {lines.length > 0 || error ? "Start again" : "Start talking"}
        </Button>
      ) : (
        <Button
          variant={live ? "destructive" : "secondary"}
          size="lg"
          className="rounded-full px-6"
          data-testid="voice-end-session"
          onClick={end}
        >
          <X className="size-4" />
          {live ? "End" : "Cancel"}
        </Button>
      )}
      {/* Until there is a conversation above it, the control sits in the middle. */}
      {lines.length === 0 ? <div className="flex-1" /> : null}
    </div>
  );
}
