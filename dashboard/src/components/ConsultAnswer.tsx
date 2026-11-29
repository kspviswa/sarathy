import { ChevronDown, ChevronUp, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import type { Components } from "react-markdown";

import { AskSources } from "@/components/ask/AskSources";
import { CodeBlock } from "@/components/CodeBlock";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { ASK_CITE_PREFIX, preprocessAskCitations, type AskSource } from "@/lib/ask";
import {
  consultArtifactCount,
  consultThreadTitle,
} from "@/lib/consult";
import { MD_COMPONENTS, SafeLink } from "@/lib/markdown";
import type {
  ConsultBrief,
  ConsultCaseDetail,
  ConsultSource,
  ConsultThread,
} from "@/lib/types";

/**
 * The Consult answer — the case's "What it means for you", rendered the way
 * Ask mode renders an answer.
 *
 * Viswa's contract (2026-11-29): the Consult tab is the consult home. He does
 * not want to hunt the Files tab for the substance of a case. The final answer
 * is presented with each statement backed by the consult's evidence as markdown
 * footnotes — the same `[n]` citation pills Ask mode uses. He reads the summary
 * directly, clicks a source to learn more, and asks follow-ups in the chat
 * input below.
 *
 * LAYOUT CONTRACT (2026-11-29, second pass): this card is a SIBLING ABOVE the
 * chat transcript, never a child of it. A long answer (2,000px+) placed inside
 * the transcript's scroll area pushed the conversation up and the auto-scroll
 * pinned to the answer's tail — so a follow-up the user just typed landed above
 * the fold and looked like it had not been sent. The answer owns its own
 * bounded, scrollable pane; the transcript below stays a clean chat.
 *
 * The answer is `answer.md` in the case directory — the verified brief already
 * applied to the personal facts. When a case has not been applied yet, the
 * latest advice brief stands in so the thread still shows the substance.
 */

/** The numeric citation index of a source — `S12` → 12, or its position. */
function sourceIndex(source: ConsultSource, position: number): number {
  const digits = (source.id ?? "").replace(/\D/g, "");
  const parsed = digits ? Number(digits) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : position + 1;
}

/**
 * Consult sources → the Ask source shape, so the same card renderer works.
 * The authority is used as the domain label when the URL has no host we can
 * parse; the cards fall back to the parsed host anyway.
 */
export function toAskSources(sources: ConsultSource[]): AskSource[] {
  return sources.map((source, position) => {
    const idx = sourceIndex(source, position);
    return {
      idx,
      title: source.title || source.authority || source.url || "Untitled source",
      url: source.url ?? "",
      domain: source.authority ?? "",
    };
  });
}

export function ConsultAnswer({
  thread,
  detail,
  brief,
  loading,
  onOpenFile,
  defaultCollapsed = false,
}: {
  thread: ConsultThread | null;
  detail: ConsultCaseDetail | null;
  brief: ConsultBrief | null;
  loading: boolean;
  onOpenFile: (path: string) => void;
  /**
   * Start collapsed. The mobile shell opens the answer as a single header row:
   * the phone's composer is tall, so a 34vh answer pane leaves the transcript
   * almost no room. The reader taps "Show" when they want the substance.
   */
  defaultCollapsed?: boolean;
}) {
  const meta = detail?.case;
  const sources = brief?.sources ?? [];
  const askSources = useMemo(() => toAskSources(sources), [sources]);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  // The applied answer wins; the newest advice brief is the fallback so a case
  // that has not been applied yet still shows its substance.
  const answer = useMemo(() => {
    const applied = brief?.answer?.trim();
    if (applied) return applied;
    return brief?.advice?.[0]?.content?.trim() ?? "";
  }, [brief]);

  const jurisdictions = meta?.jurisdictions?.length
    ? meta.jurisdictions.join(", ")
    : meta?.markets?.length
      ? meta.markets.join(", ")
      : "No jurisdictions";

  const components = useMemo<Components>(
    () => ({
      ...MD_COMPONENTS,
      a: ({ href, children, ...props }) => {
        const match =
          typeof href === "string"
            ? new RegExp(`^${ASK_CITE_PREFIX}(\\d{1,3})$`).exec(href)
            : null;

        if (!match) {
          return (
            <SafeLink href={href} {...props}>
              {children}
            </SafeLink>
          );
        }

        const idx = Number(match[1]);
        const source = askSources.find((item) => item.idx === idx);
        if (!source) {
          return <span>{`[${idx}]`}</span>;
        }

        return (
          <a
            href={source.url}
            target="_blank"
            rel="noreferrer noopener"
            data-testid={`consult-citation-${idx}`}
            title={source.title}
            className="mx-0.5 rounded bg-primary/10 px-1 text-[0.8em] font-semibold text-primary no-underline hover:bg-primary/20"
          >
            {`[${idx}]`}
          </a>
        );
      },
      code: ({ children, className, ...props }) => {
        const isBlock = className?.startsWith("language-");
        if (isBlock) {
          return <CodeBlock className={className}>{String(children)}</CodeBlock>;
        }
        return (
          <code className={className} {...props}>
            {children}
          </code>
        );
      },
    }),
    [askSources],
  );

  const casePath = detail?.casePath?.replace(/\/+$/, "") ?? "";

  return (
    <div data-testid="consult-answer" className="flex flex-col">
      {/* ------------------------------------------------------ sticky header */}
      <div className="sticky top-0 z-10 flex items-center justify-between gap-2 border-b bg-background/95 px-3 py-2 backdrop-blur">
        <div className="flex min-w-0 items-center gap-2">
          <span
            data-testid="consult-case-summary"
            className="truncate text-sm font-semibold"
          >
            {thread ? consultThreadTitle(thread) : "No case selected"}
          </span>
          {meta?.status && (
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {meta.status}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {casePath && (
            <button
              type="button"
              data-testid="consult-open-files"
              className="text-xs text-muted-foreground underline decoration-dotted hover:text-foreground"
              onClick={() => onOpenFile(`${casePath}/case.md`)}
            >
              Open case.md
            </button>
          )}
          <button
            type="button"
            data-testid="consult-answer-toggle"
            aria-expanded={!collapsed}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => setCollapsed((value) => !value)}
          >
            {collapsed ? (
              <>
                <ChevronDown className="size-3.5" />
                Show answer
              </>
            ) : (
              <>
                <ChevronUp className="size-3.5" />
                Hide
              </>
            )}
          </button>
        </div>
      </div>

      {!collapsed && (
        <div className="flex flex-col gap-4 px-3 py-3">
          <div className="text-xs text-muted-foreground">
            {jurisdictions}
            {meta?.opened ? ` · opened ${meta.opened}` : ""}
            {` · ${consultArtifactCount(detail)} artifacts`}
          </div>

          {/* -------------------------------------------------------- answer */}
          {loading && !answer ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              Loading the answer…
            </div>
          ) : answer ? (
            <div data-testid="consult-answer-markdown" data-chat-body="">
              <MarkdownBubble
                content={preprocessAskCitations(answer)}
                components={components}
              />
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">
              No answer filed yet. The brief lands here when the consult reports back.
            </div>
          )}

          {/* ------------------------------------------------------- sources */}
          {askSources.length > 0 && (
            <div className="flex flex-col gap-2" data-testid="consult-sources">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
                Sources ({askSources.length})
              </h3>
              <AskSources sources={askSources} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default ConsultAnswer;
