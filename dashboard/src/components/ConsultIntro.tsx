import { Clock3, Loader2 } from "lucide-react";

import { PersonaBadge } from "@/components/PersonaBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  fallbackPersonaIdentity,
  consultThreadTitle,
} from "@/lib/consult";
import type {
  ConsultCaseDetail,
  ConsultJobRow,
  ConsultThread,
} from "@/lib/types";

/** Date + time in the reader's own timezone, with a date-only fallback. */
export function formatConsultOpened(raw: string | null | undefined): string {
  if (!raw) return "—";
  const trimmed = raw.trim();
  // `opened: 2026-11-29` from case.md has no clock time. Check it BEFORE Date:
  // a bare ISO date is a valid Date (UTC midnight), which would invent a time
  // in the reader's local timezone (spec 193 §D.14).
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  const date = new Date(trimmed);
  if (!Number.isNaN(date.getTime())) {
    return date.toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }
  return raw;
}

function statusLabel(job: ConsultJobRow | null, detail: ConsultCaseDetail | null): string {
  if (job?.status) return job.status.replace(/_/g, " ");
  return detail?.case?.status || "open";
}

function PersonaCell({
  thread,
  detail,
}: {
  thread: ConsultThread | null;
  detail: ConsultCaseDetail | null;
}) {
  const slug = thread?.persona || detail?.case?.persona || "";
  const identity = fallbackPersonaIdentity(slug);
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <PersonaBadge persona={identity} variant="chip" testId="consult-intro-persona-badge" />
      <span className="text-xs capitalize text-muted-foreground">{identity.class}</span>
    </span>
  );
}

/**
 * Turn zero of a consult thread (spec 193 §D). Shared by both SPAs: the desktop
 * and mobile ConsultSurface pass it as `leading` to their own ChatView, so the
 * card lives in the ONE transcript scroll pane rather than a header pane.
 */
export function ConsultIntro({
  thread,
  detail,
  hasAnswer = false,
}: {
  thread: ConsultThread | null;
  detail: ConsultCaseDetail | null;
  hasAnswer?: boolean;
}) {
  const meta = detail?.case;
  const job = detail?.job ?? null;
  const title = thread ? consultThreadTitle(thread) : meta?.title || meta?.case_id || "Consult";
  const identity = fallbackPersonaIdentity(thread?.persona || meta?.persona || "");
  const status = statusLabel(job, detail);
  const completed = job?.status === "completed" || status === "completed" || status === "answered";

  return (
    <Card data-testid="consult-intro" className="w-full overflow-hidden">
      <CardHeader className="border-b bg-muted/30 px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <span className="truncate">{identity.name}</span>
          <span aria-hidden="true">·</span>
          <span className="truncate text-muted-foreground">{title}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="px-4 py-3">
        <table className="w-full table-fixed border-collapse text-left text-sm">
          <tbody>
            <tr className="border-b last:border-0">
              <th scope="row" className="w-28 py-2 pr-3 align-top font-medium text-muted-foreground">
                Opened
              </th>
              <td data-testid="consult-intro-opened" className="break-words py-2">
                {formatConsultOpened(job?.created_at || meta?.opened)}
              </td>
            </tr>
            <tr className="border-b last:border-0">
              <th scope="row" className="w-28 py-2 pr-3 align-top font-medium text-muted-foreground">
                Persona
              </th>
              <td data-testid="consult-intro-persona" className="break-words py-2">
                <PersonaCell thread={thread} detail={detail} />
              </td>
            </tr>
            <tr className="border-b last:border-0">
              <th scope="row" className="w-28 py-2 pr-3 align-top font-medium text-muted-foreground">
                Question
              </th>
              <td data-testid="consult-intro-question" className="whitespace-pre-wrap break-words py-2">
                {meta?.question || thread?.topic || "—"}
              </td>
            </tr>
            <tr className="border-b last:border-0">
              <th scope="row" className="w-28 py-2 pr-3 align-top font-medium text-muted-foreground">
                Job
              </th>
              <td data-testid="consult-intro-job" className="break-words py-2">
                {job ? (
                  <a
                    href={`#/jobs/${job.id}`}
                    className="text-primary underline decoration-dotted underline-offset-2"
                  >
                    #{job.id}
                  </a>
                ) : (
                  "—"
                )}
                {job?.title ? (
                  <span className="ml-2 text-xs text-muted-foreground">{job.title}</span>
                ) : null}
              </td>
            </tr>
            <tr className="last:border-0">
              <th scope="row" className="w-28 py-2 pr-3 align-top font-medium text-muted-foreground">
                Status
              </th>
              <td data-testid="consult-intro-status" className="py-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs capitalize">
                  {status === "running" && <Loader2 className="size-3 animate-spin" />}
                  {status}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        <p
          data-testid="consult-intro-note"
          className="mt-3 flex items-center gap-1.5 border-t pt-3 text-xs text-muted-foreground"
        >
          <Clock3 className="size-3.5 shrink-0" />
          {completed && hasAnswer
            ? "Answer ready."
            : "The research agent is running. Come back soon for updates."}
        </p>
      </CardContent>
    </Card>
  );
}

export default ConsultIntro;
