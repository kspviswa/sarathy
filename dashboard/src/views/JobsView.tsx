import { ChevronLeft } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { JobDetail } from "@/components/JobDetail";
import { JobList, jobStatusLabel } from "@/components/JobStatus";
import { usePerson } from "@/lib/person";
import { api } from "@/lib/api";
import type { Job, JobDetailResponse } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const STATUS_ORDER = [
  "running",
  "needs_input",
  "paused",
  "planned",
  "completed",
  "verified",
  "failed",
  "cancelled",
  "superseded",
];

export function JobsView() {
  const person = usePerson();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<string>("all");
  const [selectedJob, setSelectedJob] = useState<JobDetailResponse | null>(null);
  const pendingJobIdRef = useRef<number | null>(null);

  const fetchJobs = async () => {
    try {
      const res = await api.jobs();
      setJobs(res.jobs);

      // Check if there's a pending job ID to open
      if (pendingJobIdRef.current) {
        const jobId = pendingJobIdRef.current;
        const job = res.jobs.find(j => j.id === jobId);
        if (job) {
          await openJob(jobId);
        }
        pendingJobIdRef.current = null;
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load jobs");
    } finally {
      setLoading(false);
    }
  };

  const openJob = async (id: number) => {
    try {
      const detail = await api.job(id);
      setSelectedJob(detail);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to load job");
    } finally {
      }
  };

  const closeDetail = () => {
    setSelectedJob(null);
  };

  // Fetch once on mount; refresh only via push notifications, no polling.
  useEffect(() => {
    fetchJobs();

    // Listen for deep link events
    const handleOpenJob = (event: CustomEvent<{ id: number }>) => {
      const jobId = event.detail.id;
      if (jobs.length > 0) {
        const job = jobs.find(j => j.id === jobId);
        if (job) {
          openJob(jobId);
        }
      } else {
        // Jobs not loaded yet, store for later
        pendingJobIdRef.current = jobId;
      }
    };

    // Refresh on WS push notification, not on a timer
    const handleNotification = () => fetchJobs();

    window.addEventListener("sarathy:open-job", handleOpenJob as EventListener);
    window.addEventListener("sarathy:notification", handleNotification);
    return () => {
      window.removeEventListener("sarathy:open-job", handleOpenJob as EventListener);
      window.removeEventListener("sarathy:notification", handleNotification);
    };
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    jobs.forEach(j => {
      counts[j.status] = (counts[j.status] || 0) + 1;
    });
    return counts;
  }, [jobs]);

  const filteredJobs = useMemo(() => {
    if (filter === "all") return jobs;
    return jobs.filter(j => j.status === filter);
  }, [jobs, filter]);

  if (selectedJob) {
    return (
      <div className="flex h-full min-w-0 flex-col">
        <div className="flex items-center justify-between gap-2 border-b py-1.5 pl-2 pr-4">
          <Button variant="ghost" size="sm" onClick={closeDetail} className="gap-1">
            <ChevronLeft className="size-4" />
            Jobs
          </Button>
          <span className="text-sm text-muted-foreground">#{selectedJob.job.id}</span>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <JobDetail detail={selectedJob} />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-col">
      {jobs.length > 0 ? (
        <div className="flex flex-wrap gap-1 border-b px-4 py-2" role="group" aria-label="Show jobs">
          {["all", ...STATUS_ORDER.filter((s) => statusCounts[s])].map((status) => (
            <Button
              key={status}
              variant={filter === status ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={filter === status}
              className={cn(filter !== status && "text-muted-foreground")}
              onClick={() => setFilter(filter === status ? "all" : status)}
            >
              {status === "all" ? "All" : jobStatusLabel(status)}
              <span className="tabular-nums opacity-70">
                {status === "all" ? jobs.length : statusCounts[status]}
              </span>
            </Button>
          ))}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <span className="text-sm text-muted-foreground">Loading jobs…</span>
          </div>
        ) : filteredJobs.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center">
            {jobs.length === 0 ? (
              <>
                <p className="text-sm font-medium">No jobs yet</p>
                <p className="mt-1 max-w-xs text-sm text-muted-foreground">
                  {person
                    ? "When Sarathy is working on something longer, you can follow it here."
                    : "Ask Sarathy in chat to do something longer, and you can follow it here."}
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No jobs in this state</p>
            )}
          </div>
        ) : (
          <JobList jobs={filteredJobs} onOpen={(id) => void openJob(id)} />
        )}
      </div>
    </div>
  );
}
