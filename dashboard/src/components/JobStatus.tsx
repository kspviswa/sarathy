import { StatusMark, type Tone } from "@/components/StatusMark";
import { formatLastSeen } from "@/lib/devices";
import type { Job } from "@/lib/types";

const TONES: Record<string, Tone> = {
  running: "busy",
  needs_input: "attention",
  completed: "good",
  verified: "good",
  failed: "bad",
};

/** "needs_input" reads "Needs input". */
export function jobStatusLabel(status: string): string {
  const words = status.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function jobTone(status: string): Tone {
  return TONES[status] ?? "quiet";
}

/**
 * A job's state, the same in both shells. The gateway marks a job that says it is
 * running but has gone silent; showing that as "Running" would be untrue.
 */
export function JobStatus({ job }: { job: Pick<Job, "status" | "stalled"> }) {
  if (job.stalled) return <StatusMark tone="attention">Stalled, no recent activity</StatusMark>;
  return <StatusMark tone={jobTone(job.status)}>{jobStatusLabel(job.status)}</StatusMark>;
}

/** The job list, one component for both shells: state on the side, or on top on a phone. */
export function JobList({ jobs, onOpen }: { jobs: Job[]; onOpen: (id: number) => void }) {
  return (
    <ul className="divide-y border-b">
      {jobs.map((job) => (
        <li key={job.id}>
          <button
            type="button"
            onClick={() => onOpen(job.id)}
            className="flex w-full flex-col gap-1.5 px-4 py-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:flex-row-reverse md:items-baseline md:justify-between md:gap-6"
          >
            <span className="flex shrink-0 items-center justify-between gap-4 text-xs text-muted-foreground md:flex-col md:items-end md:gap-0.5">
              <span className="text-foreground">
                <JobStatus job={job} />
              </span>
              <span className="whitespace-nowrap">
                {formatLastSeen(Date.parse(job.updated_at) / 1000)}
              </span>
            </span>
            <span className="min-w-0">
              <h3 className="line-clamp-2 text-sm font-medium leading-snug">{job.title}</h3>
              <span className="mt-0.5 line-clamp-2 text-xs text-muted-foreground md:line-clamp-1">
                <span className="tabular-nums">#{job.id}</span>{" "}
                {job.last_event?.message || "Nothing reported yet"}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
