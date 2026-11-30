/**
 * Cache/disk drift banner: an operator-facing admin affordance. The dashboard
 * renders transcripts from disk while the gateway caches the authoritative
 * copy; when a hand edit makes them diverge the banner must surface it and let
 * the operator choose which copy wins.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { SessionDriftBanner } from "@/components/SessionDriftBanner";
import { WS_OPEN_EVENT } from "@/lib/events";
import type { SessionDrift } from "@/lib/types";

const sessionDrift = vi.fn();
const sessionOverride = vi.fn();

vi.mock("@/lib/api", () => ({
  api: {
    sessionDrift: (...a: unknown[]) => sessionDrift(...a),
    sessionOverride: (...a: unknown[]) => sessionOverride(...a),
  },
}));

const driftReport: SessionDrift = {
  key: "consult:case",
  cached: true,
  drift: true,
  turnActive: false,
  cache: { count: 12, lastRole: "assistant", lastContent: "cache", lastTimestamp: "t2" },
  disk: { count: 11, lastRole: "assistant", lastContent: "disk", lastTimestamp: "t1" },
};

describe("SessionDriftBanner", () => {
  beforeEach(() => {
    sessionDrift.mockReset();
    sessionOverride.mockReset();
  });
  afterEach(() => vi.restoreAllMocks());

  it("renders the warning with both counts when cache and disk diverge", async () => {
    sessionDrift.mockResolvedValue(driftReport);
    render(<SessionDriftBanner sessionKey="consult:case" />);

    expect(await screen.findByTestId("session-drift-banner")).toBeInTheDocument();
    expect(screen.getByText(/have diverged/i)).toBeInTheDocument();
    expect(screen.getByText(/Cached copy: 12 messages/i)).toBeInTheDocument();
    expect(screen.getByText(/On-disk copy: 11 messages/i)).toBeInTheDocument();
    expect(screen.getByTestId("session-drift-cache-to-disk")).toBeEnabled();
    expect(screen.getByTestId("session-drift-disk-to-cache")).toBeEnabled();
  });

  it("renders nothing when there is no drift", async () => {
    sessionDrift.mockResolvedValue({ ...driftReport, drift: false });
    render(<SessionDriftBanner sessionKey="consult:case" />);
    await waitFor(() => expect(sessionDrift).toHaveBeenCalled());
    expect(screen.queryByTestId("session-drift-banner")).not.toBeInTheDocument();
  });

  it("renders nothing when the session is not cached (nothing to compare)", async () => {
    sessionDrift.mockResolvedValue({
      key: "consult:case",
      cached: false,
      drift: false,
      turnActive: false,
      disk: { count: 11, lastRole: "assistant", lastContent: "disk", lastTimestamp: "t1" },
    });
    render(<SessionDriftBanner sessionKey="consult:case" />);
    await waitFor(() => expect(sessionDrift).toHaveBeenCalled());
    expect(screen.queryByTestId("session-drift-banner")).not.toBeInTheDocument();
  });

  it("writes the cache to disk and reloads the transcript on Cache → Disk", async () => {
    sessionDrift.mockResolvedValue(driftReport);
    sessionOverride.mockResolvedValue({ ok: true, direction: "cache_to_disk", count: 12 });
    const reload = vi.fn();
    window.addEventListener(WS_OPEN_EVENT, reload);

    render(<SessionDriftBanner sessionKey="consult:case" />);
    await userEvent.click(await screen.findByTestId("session-drift-cache-to-disk"));

    await waitFor(() =>
      expect(sessionOverride).toHaveBeenCalledWith("consult:case", "cache_to_disk"),
    );
    expect(await screen.findByText(/Cache written to disk/i)).toBeInTheDocument();
    expect(reload).toHaveBeenCalled();
    window.removeEventListener(WS_OPEN_EVENT, reload);
  });

  it("disables Disk → Cache while a turn is running", async () => {
    sessionDrift.mockResolvedValue({ ...driftReport, turnActive: true });
    render(<SessionDriftBanner sessionKey="consult:case" />);

    const btn = await screen.findByTestId("session-drift-disk-to-cache");
    expect(btn).toBeDisabled();
    expect(screen.getByText(/A turn is running/i)).toBeInTheDocument();
  });

  it("surfaces the server's refusal as an error", async () => {
    sessionDrift.mockResolvedValue(driftReport);
    sessionOverride.mockRejectedValue(new Error("turn active; refusing"));
    render(<SessionDriftBanner sessionKey="consult:case" />);

    await userEvent.click(await screen.findByTestId("session-drift-disk-to-cache"));
    expect(await screen.findByText(/turn active; refusing/i)).toBeInTheDocument();
  });
});
