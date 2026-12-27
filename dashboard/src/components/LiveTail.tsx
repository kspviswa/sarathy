import { ArrowUpToLine } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** Enough to fill the window at any width; the rest has already scrolled away. */
const TAIL_CHARS = 600;

/** The end of a Markdown draft as plain words: half-written syntax would flicker. */
export function tailText(text: string): string {
  return text
    .slice(-TAIL_CHARS)
    .replace(/```\w*|[*`]+|^#+ /gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * The newest lines of something still being written. New text comes in at the
 * bottom and older lines fade out at the top, so it can be watched without growing.
 */
export function LiveTail({ text, onOpen }: { text: string; onOpen: () => void }) {
  const tail = tailText(text);
  if (!tail) return null;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label="Show everything"
      data-testid="live-tail"
      className="live-tail flex max-h-[4.5rem] w-full flex-col justify-end overflow-hidden text-left text-xs leading-6 text-muted-foreground"
    >
      <span className="block whitespace-pre-line break-words">{tail}</span>
    </button>
  );
}

/**
 * The full text in a window of its own. While it is being written the window follows
 * the end, until the reader scrolls up. One button closes it from anywhere, so a long
 * text never has to be scrolled back.
 */
export function FollowPanel({
  live,
  follow,
  onCollapse,
  className,
  children,
  testId,
}: {
  live: boolean;
  /** Changes whenever there is more to show. */
  follow: unknown;
  onCollapse: () => void;
  className?: string;
  children: React.ReactNode;
  testId?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(live);
  const [long, setLong] = useState(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setLong(el.scrollHeight > el.clientHeight + 8);
    if (live && following.current) el.scrollTop = el.scrollHeight;
  }, [follow, live]);

  // Code blocks and fonts settle after the text does.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => setLong(el.scrollHeight > el.clientHeight + 8));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const onScroll = useCallback(() => {
    const el = ref.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }, []);

  return (
    <div className="relative">
      <div
        ref={ref}
        onScroll={onScroll}
        className={cn("max-h-[50vh] overflow-y-auto overscroll-contain", long && "pb-10", className)}
        data-testid={testId}
      >
        {children}
      </div>
      {long && (
        <button
          type="button"
          onClick={onCollapse}
          data-testid="follow-panel-collapse"
          className="absolute bottom-2 right-3 inline-flex h-8 items-center gap-1.5 rounded-full border bg-card px-3 text-xs font-medium text-foreground shadow-md transition-colors hover:bg-accent"
        >
          <ArrowUpToLine className="size-3.5" aria-hidden="true" />
          Collapse
        </button>
      )}
    </div>
  );
}
