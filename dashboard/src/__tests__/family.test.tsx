import { createHash } from "node:crypto";

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DesktopApp from "@/App";
import { FamilyPanel } from "@/components/family/FamilyPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { setToken, clearToken } from "@/lib/api";
import {
  guessDeviceName,
  historyOnly,
  inviteCode,
  inviteLink,
  sectionsOf,
  type FamilyMember,
  type Person,
} from "@/lib/family";
import { qrCode } from "@/lib/qr";
import MobileApp from "@/mobile/App";

const priya = (over: Partial<Person> = {}): Person => ({
  id: "priya",
  name: "Priya",
  tabs: ["ask"],
  paused: false,
  ...over,
});

const member = (over: Partial<FamilyMember> = {}): FamilyMember => ({
  ...priya(),
  city: "Chennai",
  note: "",
  dailyLimit: 50,
  usedToday: 0,
  questions: 0,
  lastAsked: null,
  devices: [],
  ...over,
});

type Reply = { status?: number; body: unknown };
/** Every request the page made, as "METHOD /path". */
let calls: string[] = [];
let bodies: Record<string, unknown> = {};
let replies: Record<string, Reply | (() => Reply)> = {};

class QuietSocket {
  static OPEN = 1;
  static CONNECTING = 0;
  static all: QuietSocket[] = [];
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  constructor() {
    QuietSocket.all.push(this);
  }
  send() {}
  close() {}
}

beforeEach(() => {
  calls = [];
  bodies = {};
  replies = {};
  QuietSocket.all = [];
  localStorage.clear();
  vi.stubGlobal("WebSocket", QuietSocket);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split("?")[0];
      const call = `${init?.method ?? "GET"} ${path}`;
      calls.push(call);
      if (init?.body) bodies[call] = JSON.parse(String(init.body));
      const found = replies[call];
      const reply = typeof found === "function" ? found() : (found ?? { body: {} });
      return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 });
    }),
  );
});
afterEach(() => {
  clearToken();
  window.history.replaceState({}, "", "/");
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function signedInAs(person: Person | null) {
  setToken("t");
  replies["GET /api/auth/me"] = { body: { deviceId: "d", deviceName: "x", version: "1", person } };
  replies["GET /api/ask/threads"] = { body: { threads: [] } };
  replies["GET /api/ask/groups"] = { body: { groups: [] } };
}

/** What a device with only Ask may call. Anything else is refused by the gateway. */
const ASK_ONLY = /\/api\/(auth\/|ask|notifications|devices)/;

describe("a family member's app", () => {
  it("on the desktop is only Ask and History, and calls nothing it would be refused", async () => {
    signedInAs(priya());
    render(<DesktopApp />);
    const nav = await screen.findByTestId("section-nav");
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Ask",
      "History",
    ]);
    expect(screen.queryByText("Search")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("nav-sessions"));
    // Only their questions: the Chats list would be refused.
    await screen.findByTestId("sessions-mode-content");
    expect(screen.queryByTestId("sessions-mode-toggle")).not.toBeInTheDocument();
    expect(calls.filter((c) => !ASK_ONLY.test(c))).toEqual([]);
  });

  it("on the phone has two tabs and no More, with a way to sign out", async () => {
    signedInAs(priya());
    render(<MobileApp />);
    const bar = await screen.findByTestId("mobile-tabbar");
    expect(within(bar).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Ask",
      "History",
    ]);
    expect(screen.getByLabelText("Log out")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-commands-trigger")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("mobile-tab-sessions"));
    await screen.findByTestId("sessions-mode-content");
    expect(calls.filter((c) => !ASK_ONLY.test(c))).toEqual([]);
  });

  it("follows a switch the owner flips, without a reload", async () => {
    signedInAs(priya());
    render(<DesktopApp />);
    await screen.findByTestId("nav-ask");
    signedInAs(priya({ tabs: ["ask", "files"] }));
    act(() => QuietSocket.all.at(-1)?.onmessage?.({ data: '{"type":"access"}' }));
    expect(await screen.findByTestId("nav-files")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("nav-files"));
    signedInAs(priya());
    act(() => QuietSocket.all.at(-1)?.onmessage?.({ data: '{"type":"access"}' }));
    // The open section went away, so it must not stay on screen.
    await waitFor(() => expect(screen.queryByTestId("nav-files")).not.toBeInTheDocument());
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Ask");
  });

  it("opens on Ask even for someone who has Chat too, and History on their questions", async () => {
    signedInAs(priya({ tabs: ["ask", "chat", "sessions"] }));
    render(<MobileApp />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Ask");
    fireEvent.click(screen.getByTestId("mobile-tab-sessions"));
    expect(await screen.findByTestId("sessions-mode-asks")).toHaveAttribute("aria-selected", "true");
  });

  it("shows a paused person that it is off, and nothing else", async () => {
    signedInAs(priya({ paused: true }));
    render(<MobileApp />);
    expect(await screen.findByTestId("paused-view")).toHaveTextContent("Priya");
    expect(screen.queryByTestId("mobile-tabbar")).not.toBeInTheDocument();
  });

  it("leaves the owner's app as it was, plus Family", async () => {
    signedInAs(null);
    render(
      <TooltipProvider>
        <DesktopApp />
      </TooltipProvider>,
    );
    const nav = await screen.findByTestId("section-nav");
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual([
      "Chat",
      "Ask",
      "Consult",
      "Voice",
      "Sessions",
      "Files",
      "Jobs",
      "Family",
      "Settings",
    ]);
  });
});

describe("which sections a person has", () => {
  it("gives History with Ask or Sessions, limited to the half they have", () => {
    const ids = (tabs: Person["tabs"]) => sectionsOf(priya({ tabs })).map((s) => s.id);
    expect(ids(["ask"])).toEqual(["ask", "sessions"]);
    expect(ids(["chat"])).toEqual(["chat"]);
    expect(ids(["jobs", "voice", "chat", "sessions"])).toEqual(["chat", "voice", "sessions", "jobs"]);
    expect(historyOnly(priya())).toBe("asks");
    expect(historyOnly(priya({ tabs: ["chat", "sessions"] }))).toBe("chats");
    expect(historyOnly(priya({ tabs: ["ask", "sessions"] }))).toBeUndefined();
    expect(historyOnly(null)).toBeUndefined();
  });
});

describe("opening an invite link", () => {
  function reloads() {
    const reload = vi.fn();
    vi.stubGlobal("location", {
      ...window.location,
      hash: "#join=abcdefgh1234",
      pathname: "/",
      search: "",
      host: "x",
      protocol: "http:",
      reload,
    });
    return reload;
  }

  it("signs the device in with nothing to type", async () => {
    const reload = reloads();
    replies["POST /api/auth/pair"] = { body: { token: "new", deviceId: "d" } };
    render(<MobileApp />);
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(bodies["POST /api/auth/pair"]).toMatchObject({ invite: "abcdefgh1234" });
    expect(localStorage.getItem("sarathy_token")).toBe("new");
    expect(calls.filter((c) => c.includes("pair"))).toHaveLength(1);
  });

  it("says so when the link was already used", async () => {
    const reload = reloads();
    replies["POST /api/auth/pair"] = { status: 401, body: { error: "x" } };
    render(<DesktopApp />);
    expect(await screen.findByRole("alert")).toHaveTextContent("already used");
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not take over a device that is already signed in, unless told to", async () => {
    setToken("owner");
    const reload = reloads();
    replies["POST /api/auth/pair"] = { body: { token: "new", deviceId: "d" } };
    render(<DesktopApp />);
    const use = await screen.findByRole("button", { name: "Use the link here" });
    expect(calls).toEqual([]);
    expect(localStorage.getItem("sarathy_token")).toBe("owner");
    fireEvent.click(use);
    await waitFor(() => expect(reload).toHaveBeenCalled());
  });

  it("keeps the code out of what is sent when a page is fetched", () => {
    const link = inviteLink("abcdefgh1234", "http://home:1");
    expect(new URL(link).pathname + new URL(link).search).toBe("/");
    expect(inviteCode(link)).toBe("abcdefgh1234");
    expect(inviteCode("sara-1234-5678")).toBeNull();
  });

  it("names an iPad an iPad, though it says it is a Mac", () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
    expect(guessDeviceName(mac, 5)).toBe("iPad");
    expect(guessDeviceName(mac, 0)).toBe("Mac");
  });
});

describe("the owner's Family section", () => {
  const list = (people: FamilyMember[]) => {
    replies["GET /api/family"] = { body: { people, tabs: ["ask", "chat", "jobs"] } };
  };

  it("goes straight from a name to a link and a code to scan", async () => {
    list([]);
    replies["POST /api/family"] = () => (list([member()]), { body: { person: member() } });
    replies["POST /api/family/priya/invite"] = {
      body: { code: "abcdefgh1234", expiresAt: Date.now() / 1000 + 86400 },
    };
    render(<FamilyPanel variant="mobile" />);
    fireEvent.click(await screen.findByRole("button", { name: "Add a person" }));
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Priya" } });
    fireEvent.click(screen.getByRole("button", { name: "Add and get a link" }));
    const invite = await screen.findByTestId("family-invite");
    expect(invite).toHaveTextContent("#join=abcdefgh1234");
    expect(within(invite).getByRole("img")).toBeInTheDocument();
  });

  it("offers only the switches the gateway says are ready, and sends the whole set", async () => {
    list([member()]);
    replies["PATCH /api/family/priya"] = { body: { person: member() } };
    render(<FamilyPanel variant="desktop" />);
    fireEvent.click(await screen.findByTestId("family-person-priya"));
    expect(screen.getByRole("switch", { name: /^Ask/ })).toBeChecked();
    expect(screen.queryByRole("switch", { name: /^Voice/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: /^Chat/ }));
    await waitFor(() =>
      expect(bodies["PATCH /api/family/priya"]).toEqual({ tabs: ["ask", "chat"] }),
    );
  });

  it("shows a question with its answer, still there after they deleted it", async () => {
    list([member({ questions: 1, lastAsked: Date.now() })]);
    const thread = { id: "t1", title: "Best time to plant curry leaves?", updatedAt: Date.now(), turnCount: 1, deleted: true };
    replies["GET /api/family/priya/ask/threads"] = { body: { threads: [thread] } };
    replies["GET /api/family/priya/ask/threads/t1"] = {
      body: {
        thread,
        turns: [{ id: "a", query: thread.title, answer: "Early in the monsoon.", sourcesList: [], steps: [], createdAt: 1 }],
      },
    };
    render(<FamilyPanel variant="desktop" />);
    fireEvent.click(await screen.findByTestId("family-person-priya"));
    const row = await screen.findByTestId("family-thread");
    expect(row).toHaveTextContent("Deleted");
    fireEvent.click(row);
    expect(await screen.findByText("Early in the monsoon.")).toBeInTheDocument();
    // Reading only: nothing that would ask in their name.
    expect(screen.queryByTestId("ask-action-reply")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ask-action-rewrite")).not.toBeInTheDocument();
  });
});

describe("QR codes", () => {
  // Both patterns were read back correctly with Apple's Vision decoder.
  it.each([
    ["hi", 21, "81240590f3a630b0"],
    [`https://sarathy.tail1234.ts.net/#join=${"k".repeat(43)}`, 37, "c2f29863984a3ac9"],
  ])("draws the code that was checked with a real reader: %s", (text, size, hash) => {
    const code = qrCode(text);
    expect(code).toHaveLength(size);
    const bits = code.map((row) => row.map(Number).join("")).join("\n");
    expect(createHash("sha256").update(bits).digest("hex").slice(0, 16)).toBe(hash);
  });
});
