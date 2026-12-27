import { FileText } from "lucide-react";

import { JobStatus } from "@/components/JobStatus";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { Collapsible } from "@/components/ui/collapsible";
import type { JobDetailResponse, JobEvent } from "@/lib/types";
import { cn } from "@/lib/utils";

const when = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function formatWhen(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : when.format(date);
}

/** One job, in both shells: what it is, what it wrote, then how it went. */
export function JobDetail({ detail }: { detail: JobDetailResponse }) {
  const { job, events } = detail;
  const facts: [string, string | null | undefined][] = [
    ["Repository", job.repo],
    ["Model", job.model],
    ["Created", formatWhen(job.created_at)],
    ["Updated", formatWhen(job.updated_at)],
    ["Closed", job.closed_at ? formatWhen(job.closed_at) : null],
  ];
  return (
    <div className="flex max-w-3xl flex-col gap-8 px-4 py-5 md:px-6" data-testid="job-detail">
      <header className="flex flex-col gap-2">
        <h2 className="text-pretty text-xl font-semibold leading-snug">{job.title}</h2>
        <JobStatus job={job} />
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="min-w-0 break-words">{value}</dd>
              </div>
            ))}
        </dl>
      </header>

      {detail.result_text ? (
        <section data-testid="job-result">
          <h3 className="mb-2 text-base font-semibold">Result</h3>
          <MarkdownBubble content={detail.result_text} />
        </section>
      ) : null}

      <section>
        <h3 className="mb-2 text-base font-semibold">Activity</h3>
        {events.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing reported yet</p>
        ) : (
          <ol className="divide-y">
            {events.map((event: JobEvent) => (
              <li key={event.id} className="flex flex-col gap-0.5 py-2.5">
                <p
                  className={cn(
                    "text-sm",
                    event.level === "error" && "text-destructive",
                    event.level === "warning" && "font-medium",
                  )}
                >
                  {event.message || event.event_type}
                </p>
                <p className="text-xs text-muted-foreground">
                  <time dateTime={event.ts}>{formatWhen(event.ts)}</time>, {event.event_type}
                </p>
                {event.payload ? (
                  <details className="text-xs text-muted-foreground">
                    <summary className="cursor-pointer py-1">Details</summary>
                    <pre className="overflow-auto rounded-lg bg-foreground/5 p-2">
                      {JSON.stringify(event.payload, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>

      {detail.spec_text ? (
        <Collapsible
          title={
            <span className="inline-flex items-center gap-1.5">
              <FileText className="size-4" /> What was asked
            </span>
          }
        >
          <div data-testid="job-spec">
            <MarkdownBubble content={detail.spec_text} />
          </div>
        </Collapsible>
      ) : null}
    </div>
  );
}
