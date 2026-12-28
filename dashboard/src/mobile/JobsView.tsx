import { Loader2, ChevronLeft, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { JobDetail } from "@/components/JobDetail";
import { JobList } from "@/components/JobStatus";
import { SectionToolbar } from "@/components/SectionToolbar";
import { usePerson } from "@/lib/person";
import { api } from "@/lib/api";
import type { Job, JobDetailResponse } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function JobsView() {
  const person = usePerson();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedJob, setSelectedJob] = useState<JobDetailResponse | null>(
    null,
  );
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pendingJobIdRef = useRef<number | null>(null);

  const fetchJobs = async () => {
    try {
      const res = await api.jobs();
      setJobs(res.jobs);

      if (pendingJobIdRef.current) {
        const jobId = pendingJobIdRef.current;
        const job = res.jobs.find((j) => j.id === jobId);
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

  useEffect(() => {
    fetchJobs();
    intervalRef.current = setInterval(fetchJobs, 10000);

    const handleOpenJob = (event: CustomEvent<{ id: number }>) => {
      const jobId = event.detail.id;
      if (jobs.length > 0) {
        const job = jobs.find((j) => j.id === jobId);
        if (job) {
          openJob(jobId);
        }
      } else {
        pendingJobIdRef.current = jobId;
      }
    };

    window.addEventListener("sarathy:open-job", handleOpenJob as EventListener);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
      window.removeEventListener(
        "sarathy:open-job",
        handleOpenJob as EventListener,
      );
    };
  }, [jobs]);

  useEffect(() => {
    if (selectedJob) {
      const handleNotification = () => fetchJobs();
      window.addEventListener("sarathy:notification", handleNotification);
      return () =>
        window.removeEventListener("sarathy:notification", handleNotification);
    }
  }, [selectedJob]);

  if (selectedJob) {
    return (
      <div className="flex h-full min-w-0 flex-col" data-testid="mobile-jobs">
        <div className="flex items-center justify-between gap-2 border-b py-1.5 pl-2 pr-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={closeDetail}
            className="gap-1"
          >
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
    <div className="flex h-full min-w-0 flex-col" data-testid="mobile-jobs">
      <SectionToolbar barClassName="flex items-center justify-end border-b px-2 py-1">
        <Button
          variant="ghost"
          size="icon"
          onClick={fetchJobs}
          disabled={loading}
          aria-label="Refresh"
          title="Refresh"
          className="size-9 text-muted-foreground"
        >
          <RefreshCw className={cn("size-[1.125rem]", loading && "animate-spin")} />
        </Button>
      </SectionToolbar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <p className="text-sm font-medium">No jobs yet</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              {person
                ? "When Sarathy is working on something longer, you can follow it here."
                : "Ask Sarathy in chat to do something longer, and you can follow it here."}
            </p>
          </div>
        ) : (
          <JobList jobs={jobs} onOpen={(id) => void openJob(id)} />
        )}
      </div>
    </div>
  );
}
