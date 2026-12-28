import { JobStatus } from "@/components/JobStatus";
import { ReadingSection } from "@/components/ReadingSection";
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
    <div className="flex min-w-0 max-w-5xl flex-col gap-6 px-4 py-5 [overflow-wrap:anywhere] md:px-6" data-testid="job-detail">
      <header className="flex flex-col gap-2">
        <h2 className="text-pretty text-xl font-semibold leading-snug">{job.title}</h2>
        <JobStatus job={job} />
        <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-1.5 text-sm">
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

      {detail.spec_text ? (
        <ReadingSection title="What was asked" content={detail.spec_text} testId="job-spec" />
      ) : null}

      {detail.result_text ? (
        <ReadingSection title="Result" content={detail.result_text} defaultOpen testId="job-result" />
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
                    <pre className="whitespace-pre-wrap rounded-lg bg-foreground/5 p-2">
                      {JSON.stringify(event.payload, null, 2)}
                    </pre>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
