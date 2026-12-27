import { FileText, Loader2, ChevronLeft, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { JobList, JobStatus } from "@/components/JobStatus";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { api } from "@/lib/api";
import type { Job, JobDetailResponse, JobEvent } from "@/lib/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

const LEVEL_COLORS: Record<string, string> = {
  info: "text-muted-foreground",
  warn: "text-warning",
  error: "text-destructive",
  action: "text-info",
};

function formatDate(ts: string): string {
  try {
    return new Date(ts).toLocaleString();
  } catch {
    return ts;
  }
}

function formatRelativeTime(ts: string): string {
  try {
    const diff = Date.now() - new Date(ts).getTime();
    const mins = Math.floor(diff / 60000);
    const hours = Math.floor(diff / 3600000);
    const days = Math.floor(diff / 86400000);
    if (mins < 1) return "just now";
    if (mins < 60) return `${mins}m ago`;
    if (hours < 24) return `${hours}h ago`;
    return `${days}d ago`;
  } catch {
    return ts;
  }
}

export function JobsView() {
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

  const levelBadge = (level: string) => (
    <Badge
      variant="outline"
      className={cn("text-xs", LEVEL_COLORS[level] || "text-muted-foreground")}
    >
      {level}
    </Badge>
  );

  if (selectedJob) {
    return (
      <div className="flex h-full flex-col" data-testid="mobile-jobs">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={closeDetail}
            className="gap-1"
          >
            <ChevronLeft className="size-4" />
            Jobs
          </Button>
          <span className="text-sm font-medium">Job #{selectedJob.job.id}</span>
        </div>
        <div className="flex-1 overflow-y-auto p-4">
          <div className="space-y-4">
            <Card>
              <div className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-semibold">
                      {selectedJob.job.title}
                    </h2>
                    <div className="flex items-center gap-2 mt-1">
                      <JobStatus job={selectedJob.job} />
                      <span className="text-xs text-muted-foreground">
                        {selectedJob.job.kind}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-muted-foreground">Repo</span>
                    <p className="font-mono text-xs truncate">
                      {selectedJob.job.repo || "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Model</span>
                    <p className="font-mono text-xs truncate">
                      {selectedJob.job.model || "—"}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Created</span>
                    <p className="font-mono text-xs">
                      {formatDate(selectedJob.job.created_at)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-foreground">Updated</span>
                    <p className="font-mono text-xs">
                      {formatDate(selectedJob.job.updated_at)}
                    </p>
                  </div>
                  {selectedJob.job.closed_at && (
                    <div>
                      <span className="text-muted-foreground">Closed</span>
                      <p className="font-mono text-xs">
                        {formatDate(selectedJob.job.closed_at)}
                      </p>
                    </div>
                  )}
                  <div>
                    <span className="text-muted-foreground">Events</span>
                    <p className="font-mono text-xs">
                      {selectedJob.job.event_count}
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            <Card>
              <div className="p-4">
                <h3 className="font-medium mb-3">Events</h3>
                {selectedJob.events.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No events</p>
                ) : (
                  <ul className="space-y-2">
                    {selectedJob.events.map((event: JobEvent) => (
                      <li
                        key={event.id}
                        className="flex flex-col gap-1 p-3 bg-muted/50 rounded-lg border"
                      >
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-mono text-muted-foreground">
                            {formatDate(event.ts)}
                          </span>
                          <span className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">
                            {event.event_type}
                          </span>
                          {levelBadge(event.level)}
                          <span className="text-muted-foreground">
                            {formatRelativeTime(event.ts)}
                          </span>
                        </div>
                        <p className="text-sm ml-6">{event.message}</p>
                        {event.payload && (
                          <details className="ml-6">
                            <summary className="text-xs text-muted-foreground cursor-pointer">
                              Payload
                            </summary>
                            <pre className="mt-1 text-xs bg-background p-2 rounded overflow-auto">
                              {JSON.stringify(event.payload, null, 2)}
                            </pre>
                          </details>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </Card>

            {selectedJob.spec_text && (
              <Card>
                <div className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-medium">Spec</h3>
                    <FileText className="size-4 text-muted-foreground" />
                  </div>
                  <ScrollArea className="h-64">
                    <div className="p-3" data-testid="job-spec">
                      <MarkdownBubble content={selectedJob.spec_text} />
                    </div>
                  </ScrollArea>
                </div>
              </Card>
            )}

            {selectedJob.result_text && (
              <Card>
                <div className="p-4">
                  <div className="flex items-center justify-between mb-2">
                    <h3 className="font-medium">Result</h3>
                    <FileText className="size-4 text-muted-foreground" />
                  </div>
                  <ScrollArea className="h-64">
                    <div className="p-3" data-testid="job-result">
                      <MarkdownBubble content={selectedJob.result_text} />
                    </div>
                  </ScrollArea>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" data-testid="mobile-jobs">
      <div className="border-b px-4 py-3">
        <div className="flex items-center justify-between">
          <h1 className="text-base font-semibold">Jobs</h1>
          <Button
            variant="ghost"
            size="sm"
            onClick={fetchJobs}
            disabled={loading}
            className="gap-1"
          >
            <RefreshCw className={cn("size-4", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex items-center justify-center h-full">
            <Loader2 className="size-6 animate-spin text-muted-foreground" />
          </div>
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-center">
            <p className="text-sm font-medium">No jobs yet</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              Ask Sarathy in chat to do something longer, and you can follow it here.
            </p>
          </div>
        ) : (
          <JobList jobs={jobs} onOpen={(id) => void openJob(id)} />
        )}
      </div>
    </div>
  );
}
