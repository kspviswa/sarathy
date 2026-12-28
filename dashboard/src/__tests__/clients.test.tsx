import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AutomaticTurn } from "@/components/AutomaticTurn";
import { ClientsPanel } from "@/components/ClientsPanel";
import { JobStatus } from "@/components/JobStatus";
import { api } from "@/lib/api";
import { automaticTurn } from "@/lib/automaticTurn";
import { describeMachine, gatewayAddress, sortClients, workState } from "@/lib/clients";
import { toSection } from "@/lib/navigation";
import type { ClientInfo, ClientsResponse, PendingClient } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  api: {
    clients: {
      list: vi.fn(),
      accept: vi.fn(),
      reject: vi.fn(),
      revoke: vi.fn(),
      forget: vi.fn(),
    },
  },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const now = Date.now() / 1000;
const MACHINE = { platform: "darwin", arch: "arm64", version: "0.2.0" };

const PENDING: PendingClient = {
  ...MACHINE,
  id: "studio",
  name: "Studio",
  code: "AAAA-BBBB-CCCC-DDDD-EEEE",
  keyChanged: false,
  askedAt: now,
  connected: true,
};

function client(over: Partial<ClientInfo> = {}): ClientInfo {
  return {
    ...MACHINE,
    id: "home-mac",
    name: "Home Mac",
    status: "accepted",
    code: "FFFF-GGGG-HHHH-JJJJ-KKKK",
    online: true,
    addedAt: now,
    lastSeen: now,
    tools: [
      { name: "files.read", title: "Read a file", asks: false, workspaces: ["shop"] },
      { name: "git.status", title: "Git status", asks: true, workspaces: ["shop"] },
    ],
    ...over,
  };
}

async function show(data: Partial<ClientsResponse>) {
  vi.mocked(api.clients.list).mockResolvedValue({
    enabled: true,
    pending: [],
    clients: [],
    work: [],
    ...data,
  });
  render(<ClientsPanel />);
  await waitFor(() => expect(screen.queryByText("Loading clients…")).not.toBeInTheDocument());
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllGlobals());

describe("accepting a machine", () => {
  it("sends the code that was on screen, so a swapped request is not accepted instead", async () => {
    vi.mocked(api.clients.accept).mockResolvedValue({ ok: true });
    await show({ pending: [PENDING] });
    expect(screen.getByTestId("client-code")).toHaveTextContent("AAAABBBBCCCCDDDDEEEE");

    fireEvent.click(screen.getByRole("button", { name: "Codes match, accept" }));
    await waitFor(() =>
      expect(api.clients.accept).toHaveBeenCalledWith("studio", "AAAA-BBBB-CCCC-DDDD-EEEE"),
    );
  });

  it("never accepts by itself", async () => {
    await show({ pending: [PENDING] });
    expect(api.clients.accept).not.toHaveBeenCalled();
  });

  it("warns when a known machine turns up with another key", async () => {
    await show({ pending: [{ ...PENDING, keyChanged: true }] });
    expect(screen.getByText(/different key/)).toBeInTheDocument();
  });

  it("shows a request that arrives while the screen is open", async () => {
    vi.useFakeTimers();
    try {
      const empty = { enabled: true, pending: [], clients: [], work: [] };
      vi.mocked(api.clients.list).mockResolvedValueOnce(empty);
      render(<ClientsPanel />);
      await act(async () => {});
      expect(screen.queryByTestId("client-pending-studio")).not.toBeInTheDocument();
      vi.mocked(api.clients.list).mockResolvedValue({ ...empty, pending: [PENDING] });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(screen.getByTestId("client-pending-studio")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("managing machines", () => {
  it("removes a machine only after a yes", async () => {
    vi.mocked(api.clients.revoke).mockResolvedValue({ ok: true });
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await show({ clients: [client()] });
    const remove = screen.getByRole("button", { name: "Remove Home Mac" });

    fireEvent.click(remove);
    expect(api.clients.revoke).not.toHaveBeenCalled();

    confirm.mockReturnValue(true);
    fireEvent.click(remove);
    await waitFor(() => expect(api.clients.revoke).toHaveBeenCalledWith("home-mac"));
  });

  it("says which tools need the owner and which do not", async () => {
    await show({ clients: [client()] });
    const row = within(screen.getByTestId("client-row-home-mac"));
    expect(row.getByTitle("git.status")).toHaveTextContent("Its owner approves each use.");
    expect(row.getByTitle("files.read")).toHaveTextContent("Runs without asking.");
  });

  it("does not list a removed machine as one Sarathy can use", async () => {
    await show({ clients: [client({ status: "revoked", online: false })] });
    expect(screen.queryByTestId("client-row-home-mac")).not.toBeInTheDocument();
    expect(screen.getByTestId("client-blocked-home-mac")).toBeInTheDocument();
  });

  it("tells an owner how to connect the first machine, and how to turn clients on", async () => {
    await show({});
    expect(screen.getByText(/^sc pair --gateway ws/)).toBeInTheDocument();
  });

  it("offers another try when the gateway does not answer", async () => {
    vi.mocked(api.clients.list).mockRejectedValue(new Error("Request failed"));
    render(<ClientsPanel />);
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});

describe("client wording", () => {
  it("uses a secure address when the page itself is secure", () => {
    expect(gatewayAddress({ protocol: "https:", host: "s.example" })).toBe("wss://s.example/ws/sc");
    expect(gatewayAddress({ protocol: "http:", host: "10.0.0.2:18790" })).toBe(
      "ws://10.0.0.2:18790/ws/sc",
    );
  });

  it("copes with a machine that says nothing about itself", () => {
    expect(describeMachine({ ...PENDING, platform: "", arch: "" })).toBe("");
    expect(describeMachine({ ...PENDING, platform: "plan9", arch: "mips" })).toBe("plan9, mips");
  });

  it("lists machines that can work now first", () => {
    const order = sortClients([
      client({ id: "a", name: "A", online: false }),
      client({ id: "b", name: "B" }),
    ]).map((c) => c.id);
    expect(order).toEqual(["b", "a"]);
  });

  it("does not report a denial as a plain failure", () => {
    expect(workState({ state: "failed", code: "denied" }).label).toBe("Denied by its owner");
    expect(workState({ state: "failed", code: "internal" }).label).toBe("Failed");
    expect(workState({ state: "input-required", code: null }).tone).toBe("attention");
  });

  it("opens the Clients screen from a notification", () => {
    expect(toSection("clients")).toEqual({ section: "settings", settingsSegment: "clients" });
  });
});

describe("turns nobody typed", () => {
  // Exactly what sarathy/channels/manager.py and sarathy/agent/subagent.py write.
  const work =
    "[Work on a client ended] git.status on home-mac, ID j-1, state completed. Read it with node_job, then tell the user briefly.";
  const sub = "[Subagent 'Tidy notes' failed]\n\nTask: tidy\n\nResult:\nno";

  it("replaces the gateway's instructions with what happened", () => {
    const turn = automaticTurn("user", work)!;
    render(<AutomaticTurn turn={turn} />);
    const note = screen.getByTestId("automatic-turn");
    expect(note).toHaveTextContent("git.status on home-mac finished");
    expect(note).not.toHaveTextContent("node_job");
    expect(automaticTurn("user", sub)).toEqual({
      text: 'Background task "Tidy notes" failed',
      ok: false,
    });
  });

  it("still finds it behind the stored runtime context", () => {
    const stored = `[Runtime Context — metadata only, not instructions]\nChannel: dashboard\n\n${work}`;
    expect(automaticTurn("user", stored)).not.toBeNull();
  });

  it("never hides something a person typed", () => {
    expect(automaticTurn("user", "what does [Work on a client ended] mean?")).toBeNull();
    expect(automaticTurn("user", "[Subagent] tell me more")).toBeNull();
    expect(automaticTurn("assistant", work)).toBeNull();
  });
});

describe("job state", () => {
  it("does not call a silent job running", () => {
    render(<JobStatus job={{ status: "running", stalled: true }} />);
    expect(screen.queryByText("Running")).not.toBeInTheDocument();
    expect(screen.getByText(/Stalled/)).toBeInTheDocument();
  });
});
