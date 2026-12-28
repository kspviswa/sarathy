import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

import { api } from "@/lib/api";
import { WS_OPEN_EVENT } from "@/lib/events";
import { usePerson } from "@/lib/person";
import type { SessionDrift } from "@/lib/types";

/**
 * Cache/disk drift banner (shared by both SPAs).
 *
 * The dashboard reads transcripts from DISK, while the gateway's authoritative
 * copy lives in its LRU cache. A hand edit of the jsonl makes the two diverge.
 * This banner surfaces the divergence and lets the operator pick the winner —
 * "Cache → Disk" writes the in-memory copy over the file, "Disk → Cache" makes
 * the gateway adopt the file. The operator takes the final call; nothing is
 * resolved automatically.
 *
 * "Disk → Cache" is refused while a turn is running: a reload would drop the
 * in-flight messages the turn has appended in memory. The button is disabled
 * and the reason is stated.
 *
 * After a successful override the banner fires {@link WS_OPEN_EVENT}, which the
 * transcript loader already listens to — so the visible transcript reloads from
 * the winning copy without a page refresh.
 */
export function SessionDriftBanner({
  sessionKey,
  onResolved,
}: {
  sessionKey: string;
  /** Optional extra callback after a successful override (the reload fires regardless). */
  onResolved?: () => void;
}) {
  const [drift, setDrift] = useState<SessionDrift | null>(null);
  const [busy, setBusy] = useState<null | "cache_to_disk" | "disk_to_cache">(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  // Repairing a session's file is the owner's business.
  const person = usePerson();

  const refresh = useCallback(async () => {
    if (person) return;
    try {
      const d = await api.sessionDrift(sessionKey);
      setDrift(d);
    } catch {
      // Drift detection is advisory — a failure must never break the transcript.
      setDrift(null);
    }
  }, [sessionKey, person]);

  useEffect(() => {
    setNote(null);
    setError(null);
    void refresh();
    const onOpen = () => void refresh();
    window.addEventListener(WS_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WS_OPEN_EVENT, onOpen);
  }, [refresh]);

  // Clear the success note after a few seconds so it does not linger.
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 5000);
    return () => clearTimeout(t);
  }, [note]);

  const resolve = useCallback(
    async (direction: "cache_to_disk" | "disk_to_cache") => {
      setBusy(direction);
      setError(null);
      setNote(null);
      try {
        const res = await api.sessionOverride(sessionKey, direction);
        setNote(
          direction === "cache_to_disk"
            ? `Cache written to disk (${res.count} messages).`
            : `Disk reloaded into cache (${res.count} messages).`,
        );
        await refresh();
        // The transcript loader listens for this event; reload from the winner.
        window.dispatchEvent(new CustomEvent(WS_OPEN_EVENT));
        onResolved?.();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      } finally {
        setBusy(null);
      }
    },
    [sessionKey, refresh, onResolved],
  );

  const showDrift = Boolean(drift?.cached && drift?.drift);
  if (!showDrift && !note && !error) return null;

  const cacheCount = drift?.cache?.count ?? 0;
  const diskCount = drift?.disk.count ?? 0;
  const turnActive = Boolean(drift?.turnActive);

  return (
    <div
      role="alert"
      data-testid="session-drift-banner"
      className="mx-4 mt-2 flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm"
    >
      {showDrift ? (
        <>
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 size-4 shrink-0 text-amber-500"
              aria-hidden
            />
            <div className="min-w-0">
              <p className="font-medium text-amber-700 dark:text-amber-300">
                Cache and disk have diverged for this session
              </p>
              <p className="text-muted-foreground">
                Cached copy: {cacheCount} messages · On-disk copy: {diskCount}{" "}
                messages.{" "}
                {turnActive
                  ? "A turn is running — “Disk → Cache” is disabled until it finishes."
                  : "Choose which copy should win."}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="session-drift-cache-to-disk"
              disabled={busy !== null}
              onClick={() => void resolve("cache_to_disk")}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              Cache → Disk
            </button>
            <button
              type="button"
              data-testid="session-drift-disk-to-cache"
              disabled={busy !== null || turnActive}
              title={
                turnActive
                  ? "A turn is running; reloading disk would drop in-flight messages"
                  : undefined
              }
              onClick={() => void resolve("disk_to_cache")}
              className="inline-flex items-center gap-1.5 rounded-md border border-amber-500/40 bg-background px-2.5 py-1 font-medium text-foreground transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              Disk → Cache
            </button>
            {busy ? (
              <Loader2
                className="size-4 animate-spin text-muted-foreground"
                aria-label="Applying"
              />
            ) : null}
          </div>
        </>
      ) : null}

      {error ? (
        <p className="text-red-600 dark:text-red-400" role="status">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="text-emerald-600 dark:text-emerald-400" role="status">
          {note}
        </p>
      ) : null}
    </div>
  );
}
