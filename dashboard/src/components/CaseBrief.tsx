import { FileText, Loader2, ShieldCheck } from "lucide-react";
import { useState } from "react";

import { FilePreview } from "@/components/FilePreview";
import { Button } from "@/components/ui/button";
import { consultArtifactCount, consultThreadTitle } from "@/lib/consult";
import type {
  ConsultBrief,
  ConsultCaseDetail,
  ConsultThread,
} from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * The case brief — the Consult tab's answer to "show me the case, not a folder".
 *
 * Viswa's contract for this tab (2026-11-29): the Consult tab is the consult
 * home. The advice documents and the evidence behind them are rendered IN the
 * thread, so he never has to hunt the Files tab for the substance of a case.
 * The old "Open case files" button pointed at a DIRECTORY, which the workspace
 * file endpoint rejects — clicking it landed in the Files tab with an error.
 *
 * Rendering rules come from `lib/filePreview.ts`: advice markdown renders as
 * markdown, never as raw text.
 */
export function CaseBrief({
  thread,
  detail,
  brief,
  loading,
  variant,
  onOpenFile,
}: {
  thread: ConsultThread | null;
  detail: ConsultCaseDetail | null;
  brief: ConsultBrief | null;
  loading: boolean;
  variant: "desktop" | "mobile";
  onOpenFile: (path: string) => void;
}) {
  const isMobile = variant === "mobile";
  const [showEvidence, setShowEvidence] = useState(false);
  const casePath = detail?.casePath?.replace(/\/+$/, "") ?? "";
  const advice = brief?.advice ?? [];
  const sources = brief?.sources ?? [];
  const meta = detail?.case;

  const jurisdictions = meta?.jurisdictions?.length
    ? meta.jurisdictions.join(", ")
    : meta?.markets?.length
      ? meta.markets.join(", ")
      : "No jurisdictions";

  return (
    <div
      data-testid="consult-case-brief"
      className="flex min-h-0 flex-col gap-2 border-b px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span data-testid="consult-case-summary" className="text-sm font-semibold">
          {thread ? consultThreadTitle(thread) : "No case selected"}
        </span>
        {meta?.status && (
          <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{meta.status}</span>
        )}
        <span className="text-xs text-muted-foreground">
          {jurisdictions}
          {meta?.opened ? ` · opened ${meta.opened}` : ""}
          {` · ${consultArtifactCount(detail)} artifacts`}
        </span>
      </div>

      {loading && !brief ? (
        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          Loading the brief…
        </div>
      ) : advice.length === 0 && sources.length === 0 ? (
        <div className="py-1 text-xs text-muted-foreground">
          No advice filed yet. The consult brief lands here when the job reports back.
        </div>
      ) : (
        <div
          className={cn(
            "min-h-0",
            isMobile ? "flex flex-col gap-2" : "max-h-[42vh] overflow-y-auto pr-1",
          )}
        >
          {advice.map((file, index) => (
            <details
              key={file.name}
              data-testid="consult-advice"
              open={index === 0 && !isMobile}
              className="rounded-lg border bg-card"
            >
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm font-medium">
                <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 truncate">{file.name}</span>
              </summary>
              <div className="border-t px-3 py-2">
                {file.content ? (
                  <FilePreview
                    path={file.name}
                    content={file.content}
                    onOpenFile={
                      casePath ? () => onOpenFile(`${casePath}/advice/${file.name}`) : undefined
                    }
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">Could not read this file.</p>
                )}
              </div>
            </details>
          ))}

          {sources.length > 0 && (
            <div className="rounded-lg border bg-card">
              <button
                type="button"
                data-testid="consult-evidence-toggle"
                onClick={() => setShowEvidence((value) => !value)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm font-medium"
              >
                <ShieldCheck className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">
                  Evidence · {sources.length} source{sources.length === 1 ? "" : "s"}
                </span>
                <span className="text-xs text-muted-foreground">
                  {showEvidence ? "Hide" : "Show"}
                </span>
              </button>
              {showEvidence && (
                <div className="border-t">
                  <ul className="divide-y">
                    {sources.map((source, index) => (
                      <li
                        key={source.id ?? `${source.url ?? "source"}-${index}`}
                        className="flex min-w-0 flex-col gap-0.5 px-3 py-2"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          {source.id && (
                            <span className="shrink-0 rounded bg-primary/10 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary">
                              {source.id}
                            </span>
                          )}
                          <span className="min-w-0 truncate text-sm">
                            {source.title || source.authority || source.url || "Untitled source"}
                          </span>
                        </div>
                        <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          {source.authority && <span className="truncate">{source.authority}</span>}
                          {source.effective && <span className="truncate">· {source.effective}</span>}
                          {source.url && (
                            <a
                              href={source.url}
                              target="_blank"
                              rel="noreferrer"
                              className="min-w-0 truncate underline decoration-dotted"
                            >
                              {source.url}
                            </a>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {casePath && (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            size="sm"
            data-testid="consult-open-files"
            className="h-7 px-2 text-xs"
            onClick={() => onOpenFile(`${casePath}/case.md`)}
          >
            Open case.md
          </Button>
        </div>
      )}
    </div>
  );
}
