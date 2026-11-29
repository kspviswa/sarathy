import { FileText, Loader2, Paperclip } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { MarkdownBubble } from "@/components/MarkdownBubble";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { parseConsultSources } from "@/lib/consult";
import { SafeLink } from "@/lib/markdown";
import type { ConsultArtifact, ConsultSource } from "@/lib/types";

const KINDS = [
  { kind: "agent", label: "Agent produced", testId: "consult-artifacts-tab-agent" },
  { kind: "synthesized", label: "Synthesized", testId: "consult-artifacts-tab-synthesized" },
  { kind: "sources", label: "Sources", testId: "consult-artifacts-tab-sources" },
] as const;

/** Workspace-relative `jobs/...` paths stay as-is; case paths are case-relative.
 *  Spec 193 §F. */
export function artifactReadPath(artifact: ConsultArtifact, casePath: string): string {
  const path = artifact.path.replace(/^\/+/, "");
  if (path.startsWith("jobs/")) return path;
  return `${casePath.replace(/\/+$/, "")}/${path}`;
}

function SourceTable({ sources }: { sources: ConsultSource[] }) {
  if (sources.length === 0) {
    return <p className="text-sm text-muted-foreground">No source rows were filed.</p>;
  }
  return (
    <table className="w-full border-collapse text-left text-sm" data-testid="consult-artifacts-sources">
      <thead>
        <tr className="border-b text-xs uppercase tracking-wide text-muted-foreground">
          <th className="py-2 pr-2">Title</th>
          <th className="py-2 pr-2">Authority</th>
          <th className="py-2">URL</th>
        </tr>
      </thead>
      <tbody>
        {sources.map((source, index) => (
          <tr key={`${source.url ?? index}`} className="border-b last:border-0" data-testid="consult-artifacts-source-row">
            <td className="break-words py-2 pr-2">{source.title || "—"}</td>
            <td className="break-words py-2 pr-2">{source.authority || "—"}</td>
            <td className="break-all py-2">
              {source.url ? <SafeLink href={source.url}>{source.url}</SafeLink> : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * Artifacts button + modal for the answer turn (spec 193 §F). Shared by both
 * shells through ConsultAnswer. Artifacts open INLINE here — the reading flow
 * never navigates to the Files tab.
 */
export function ConsultArtifacts({
  artifacts,
  casePath,
}: {
  artifacts: ConsultArtifact[];
  casePath: string;
}) {
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<ConsultArtifact | null>(null);
  const [content, setContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const present = useMemo(
    () => KINDS.filter(({ kind }) => artifacts.some((artifact) => artifact.kind === kind)),
    [artifacts],
  );

  useEffect(() => {
    if (!open || !selected) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setContent(null);
    void api
      .readFile(artifactReadPath(selected, casePath))
      .then((file) => {
        if (!cancelled) setContent(file.content);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : "Could not read artifact");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, selected, casePath]);

  if (present.length === 0) return null;

  const sources = selected?.kind === "sources" ? parseConsultSources(content ?? "") : [];

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        data-testid="consult-artifacts-button"
        onClick={() => setOpen(true)}
        className="h-7 shrink-0 px-2 text-xs"
      >
        <Paperclip className="size-3.5" />
        Artifacts
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          data-testid="consult-artifacts-modal"
          className="flex max-h-[85vh] w-[calc(100vw-1rem)] max-w-2xl flex-col overflow-hidden"
        >
          <DialogHeader>
            <DialogTitle>Artifacts</DialogTitle>
            <DialogDescription>Open a document in place — no Files tab round trip.</DialogDescription>
          </DialogHeader>
          <Tabs defaultValue={present[0].kind} className="flex min-h-0 flex-1 flex-col">
            <TabsList className="w-full justify-start overflow-x-auto">
              {present.map(({ kind, label, testId }) => (
                <TabsTrigger
                  key={kind}
                  value={kind}
                  data-testid={testId}
                  onClick={() => {
                    setSelected(null);
                    setContent(null);
                    setError(null);
                  }}
                >
                  {label}
                </TabsTrigger>
              ))}
            </TabsList>
            {present.map(({ kind }) => (
              <TabsContent
                key={kind}
                value={kind}
                className="min-h-0 flex-1 space-y-3 overflow-y-auto"
              >
                <div className="flex flex-col gap-1">
                  {artifacts
                    .filter((artifact) => artifact.kind === kind)
                    .map((artifact, index) => (
                      <button
                        key={`${artifact.path}-${index}`}
                        type="button"
                        data-testid="consult-artifact-item"
                        onClick={() => setSelected(artifact)}
                        className="flex items-center gap-2 rounded-md border px-2 py-2 text-left text-sm hover:bg-accent"
                      >
                        <FileText className="size-4 shrink-0 text-muted-foreground" />
                        <span className="min-w-0 break-words">{artifact.label || artifact.path}</span>
                      </button>
                    ))}
                </div>
                {selected?.kind === kind ? (
                  <div className="rounded-md border p-3">
                    {loading ? (
                      <div
                        data-testid="consult-artifacts-loading"
                        className="flex items-center gap-2 text-sm text-muted-foreground"
                      >
                        <Loader2 className="size-4 animate-spin" />
                        Loading artifact…
                      </div>
                    ) : error ? (
                      <p data-testid="consult-artifacts-error" className="text-sm text-destructive">
                        {error}
                      </p>
                    ) : content === null ? (
                      <p className="text-sm text-muted-foreground">Select a document above.</p>
                    ) : selected.kind === "sources" ? (
                      <SourceTable sources={sources} />
                    ) : (
                      <div data-testid="consult-artifacts-content" data-chat-body="">
                        <MarkdownBubble content={content} />
                      </div>
                    )}
                  </div>
                ) : null}
              </TabsContent>
            ))}
          </Tabs>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default ConsultArtifacts;
