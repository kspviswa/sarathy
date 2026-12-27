import { ALargeSmall } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The surface you type on, the same in both shells. Text, formatting and actions
 * share one box that lights up as a whole, so nothing around the text looks like a
 * separate control panel.
 */
export function ComposerBox({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-input bg-card transition-[border-color,box-shadow] focus-within:border-primary/50 focus-within:ring-3 focus-within:ring-primary/15",
        className,
      )}
      data-testid="composer-box"
      {...props}
    />
  );
}

/** Text inside a {@link ComposerBox}: the box draws the frame and the focus ring. */
export const COMPOSER_TEXT =
  "resize-none overflow-y-auto border-0 bg-transparent px-4 py-3 focus-visible:ring-0";

/** Shows or hides the formatting tools; most messages never need them. */
export function FormatToggle({
  open,
  onToggle,
  className,
}: {
  open: boolean;
  onToggle: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label="Formatting"
      aria-expanded={open}
      title="Formatting"
      data-testid="composer-format-toggle"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground",
        open && "bg-foreground/10 text-foreground",
        className,
      )}
    >
      <ALargeSmall className="size-5" />
    </button>
  );
}
