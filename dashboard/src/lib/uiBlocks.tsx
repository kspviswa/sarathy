/**
 * openUI adapter (LIGHT half) — chat-side plumbing that must NOT pull the
 * openUI runtime into the main bundle.
 *
 * The renderer + parser are heavy (d3, katex, radix, the whole widget catalog).
 * They live in `./openuiRenderer`, which is loaded on demand: {@link UIBlock} is
 * a `React.lazy` boundary, so a message with no UI block never downloads it.
 *
 * This module therefore imports NO `@openuidev/*` package. The modules allowed
 * to touch openUI directly are `./openuiRenderer` and `./openuiTheme` (enforced
 * by `src/__tests__/uiBlocks.test.tsx`).
 *
 * ## Behaviour contract
 *
 * A reply is rendered as a typed UI block ONLY when it actually contains a
 * fenced openUI block ({@link hasOpenUIBlock}). Everything else — including
 * every pure-text reply and any reply whose only fenced code is a normal
 * language block — renders as ordinary markdown, exactly as before openUI
 * existed. The UI path can never turn a text reply into a blank bubble: the
 * lazy renderer is wrapped in {@link UIBlockBoundary}, so a chunk that fails to
 * load or a widget that throws while rendering falls back to showing the raw
 * block source — it never propagates up and unmounts the app.
 */
import { Component, Suspense, type ReactNode } from "react";

import { splitFencedBlocks } from "@/lib/fencedBlocks";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

/** Action types a rendered block can raise. Mirrors the library enum. */
export const CONTINUE_CONVERSATION = "continue_conversation";
export const OPEN_URL = "open_url";

export interface UIBlockAction {
  type: string;
  params: Record<string, unknown>;
  humanFriendlyMessage: string;
}

export interface UIBlockProps {
  source: string;
  isStreaming?: boolean;
  onSend?: (message: string) => void;
  onAction?: (event: UIBlockAction) => void;
}

/**
 * Allow only absolute http(s) URLs.
 *
 * Returns null for anything else (`javascript:`, `data:`, `vbscript:`,
 * relative or malformed). A `javascript:` href is a stored-XSS vector even
 * without raw-HTML rendering, so links are gated on this.
 */
export function sanitizeUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Reject control characters that can smuggle a scheme past URL parsing.
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  return parsed.toString();
}

/** Extract the fenced block(s), fences stripped. */
export function extractUIBlocks(text: string): string {
  return splitFencedBlocks(text)
    .filter((block) => block.kind === "openui")
    .map((block) => block.text)
    .join("\n");
}

/** Prose with fenced regions removed — rendered alongside a UI block. */
export function extractProse(text: string): string[] {
  return splitFencedBlocks(text)
    .filter((block) => block.kind === "prose")
    .map((block) => block.text);
}

/**
 * Cheap, dependency-free check for "does this reply contain an openUI block?".
 *
 * True for a fence tagged `openui-lang`/`openui`, or any fence whose body
 * defines `root =`. This is the gate that decides whether to load the heavy
 * renderer at all, so it must stay allocation-light and never import openUI.
 */
export function hasOpenUIBlock(text: string | null | undefined): boolean {
  return splitFencedBlocks(text).some((block) => block.kind === "openui");
}

const LazyOpenUIBlock = lazyWithRetry<UIBlockProps>(
  () => import("./openuiRenderer"),
);

/**
 * Per-message error boundary around the openUI renderer.
 *
 * A widget that fails to load or throws while rendering must NEVER take the
 * conversation down with it — an uncaught render error unmounts the whole React
 * tree (blank screen). Instead we fall back to showing the block's raw source,
 * exactly as an unparseable block does, so the message still reads.
 *
 * The boundary resets when `source` changes: a message that failed mid-stream
 * gets another chance once more of it arrives.
 */
class UIBlockBoundary extends Component<
  { children: ReactNode; source: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    console.warn("[openui] widget failed to render; showing source instead", error);
  }

  componentDidUpdate(prev: { source: string }): void {
    if (this.state.failed && prev.source !== this.props.source) {
      this.setState({ failed: false });
    }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const raw = extractUIBlocks(this.props.source) || this.props.source;
    if (!raw) return null;
    return (
      <pre
        data-testid="ui-block-raw"
        className="mt-1 overflow-x-auto rounded-lg border border-border bg-muted/40 p-3 text-[11px] text-muted-foreground"
      >
        {raw}
      </pre>
    );
  }
}

/**
 * Render a UI block. The heavy renderer is fetched on first use; until it
 * arrives (or if the chunk fails to load) nothing extra is shown, which keeps
 * a text reply intact. Any failure inside — load or render — degrades to the
 * block's raw source via {@link UIBlockBoundary} rather than crashing the app.
 */
export function UIBlock(props: UIBlockProps) {
  return (
    <UIBlockBoundary source={props.source}>
      <Suspense fallback={null}>
        <LazyOpenUIBlock {...props} />
      </Suspense>
    </UIBlockBoundary>
  );
}
