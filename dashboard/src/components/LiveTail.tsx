import { ArrowUpToLine } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** Enough to fill the window at any width; the rest has already scrolled away. */
const TAIL_CHARS = 600;

/**
 * Where the shown part starts. Only ever just after a line break: cutting inside a
 * line would wrap every line below it differently each time a word arrives.
 */
export function tailStart(text: string): number {
  if (text.length <= TAIL_CHARS) return 0;
  return text.lastIndexOf("\n", text.length - TAIL_CHARS) + 1;
}

/** The end of a Markdown draft as plain words: half-written syntax would flicker. */
export function tailText(text: string): string {
  return text
    .slice(tailStart(text))
    .replace(/```\w*|[*`]+|^#+ ?/gm, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

/**
 * The newest lines of something still being written, in a window that never changes
 * height. Each new line glides the older ones up, where they dissolve.
 */
export function LiveTail({ text, onOpen }: { text: string; onOpen: () => void }) {
  const boxRef = useRef<HTMLButtonElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const last = useRef({ start: -1, shift: 0 });
  const tail = tailText(text);
  const start = tailStart(text);

  const place = useCallback((from: number) => {
    const box = boxRef.current;
    const el = textRef.current;
    if (!box || !el) return;
    const shift = Math.max(0, el.offsetHeight - box.clientHeight);
    // Lines dropped off the far end moved nothing the reader can see, so no glide.
    const glide = from === last.current.start && shift >= last.current.shift;
    el.style.transition = glide ? "" : "none";
    el.style.transform = `translateY(${-shift}px)`;
    box.dataset.full = shift > 0 ? "true" : "false";
    last.current = { start: from, shift };
  }, []);

  useLayoutEffect(() => place(start), [tail, start, place]);

  // A turned phone wraps the same words onto other lines.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => place(-1));
    observer.observe(box);
    return () => observer.disconnect();
  }, [place]);

  return (
    <button
      ref={boxRef}
      type="button"
      onClick={onOpen}
      aria-label="Show everything"
      data-testid="live-tail"
      className="live-tail block h-[4.5rem] w-full overflow-hidden text-left align-top text-xs leading-6 text-muted-foreground"
    >
      <span ref={textRef} className="live-tail-text block whitespace-pre-line break-words">
        {tail}
      </span>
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
