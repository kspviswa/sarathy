import {
  Brain,
  CircleCheck,
  CircleX,
  LoaderCircle,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";
import {
  reactionFor,
  type ReactionIcon,
  type ReactionState,
} from "@/lib/reactions";

/** lucide-react components keyed by the icon names in `reactions.ts`. */
const ICONS: Record<ReactionIcon, LucideIcon> = {
  "loader-circle": LoaderCircle,
  brain: Brain,
  wrench: Wrench,
  "circle-check": CircleCheck,
  "circle-x": CircleX,
};

/** The small reaction chip rendered under the streaming message. */
export function ReactionChip({
  state,
  elapsedMs,
  tokens,
  className,
}: {
  state: ReactionState;
  elapsedMs?: number;
  tokens?: number;
  className?: string;
}) {
  const view = reactionFor(state);
  const Icon = ICONS[view.icon];

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[11px] text-muted-foreground",
        view.live && "animate-pulse",
        className,
      )}
      data-testid="reaction-chip"
      data-state={state}
      role="status"
      aria-live="polite"
    >
      <Icon
        className="size-3 shrink-0"
        aria-hidden="true"
        data-testid="reaction-icon"
        data-icon={view.icon}
      />
      <span>{view.label}</span>
      {elapsedMs !== undefined && elapsedMs > 0 && (
        <span className="tabular-nums opacity-70" data-testid="reaction-elapsed">
          {(elapsedMs / 1000).toFixed(1)}s
        </span>
      )}
      {tokens !== undefined && tokens > 0 && (
        <span className="tabular-nums opacity-70" data-testid="reaction-tokens">
          {tokens} tkn
        </span>
      )}
    </span>
  );
}