import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import React, { useEffect } from "react";

vi.mock("@/lib/api", () => ({
  api: {
    me: vi.fn().mockResolvedValue({ ok: true }),
    sendChat: vi.fn().mockResolvedValue({ ok: true }),
    sendChatFull: vi.fn().mockResolvedValue({ ok: true }),
    sendChatWithMedia: vi.fn().mockResolvedValue({ ok: true }),
    stopChat: vi.fn().mockResolvedValue({ ok: true }),
    logout: vi.fn().mockResolvedValue({ ok: true }),
    uploadMedia: vi.fn().mockResolvedValue({ ok: true, path: "/tmp/a.png" }),
    status: vi
      .fn()
      .mockResolvedValue({ version: "0.5.0", gateway: { running: true }, channels: [] }),
    sessions: vi.fn().mockResolvedValue({ sessions: [] }),
    session: vi.fn().mockResolvedValue({ key: "", createdAt: "", messages: [] }),
    sessionsArchive: vi.fn().mockResolvedValue({ sessions: [] }),
    sessionArchive: vi
      .fn()
      .mockResolvedValue({ id: "", key: "", channel: "", createdAt: "", messages: [] }),
    sessionNew: vi.fn().mockResolvedValue({ ok: true }),
    workspaceTree: vi.fn().mockResolvedValue({ root: "/ws", tree: [] }),
    readFile: vi.fn().mockResolvedValue({ path: "/ws/a.txt", content: "hello" }),
    writeFile: vi.fn().mockResolvedValue({ ok: true }),
    getConfig: vi.fn().mockResolvedValue({}),
    putConfig: vi.fn().mockResolvedValue({ ok: true, restartRequired: false }),
    providers: vi.fn().mockResolvedValue({ providers: [], active: "" }),
    modalities: vi.fn().mockResolvedValue({
      main: { provider: "", model: "" },
      local: { provider: "", model: "" },
      image: { provider: "", model: "" },
      active: "",
    }),
    usageSummary: vi.fn().mockResolvedValue({ available: false }),
    pushKey: vi.fn().mockResolvedValue({ publicKey: "test", available: false }),
    pushSubscribe: vi.fn().mockResolvedValue({ ok: true, count: 0 }),
    pushUnsubscribe: vi.fn().mockResolvedValue({ ok: true, count: 0 }),
    commands: vi.fn().mockResolvedValue({ commands: [] }),
    sessionFooter: vi.fn().mockResolvedValue(null),
  },
  getToken: vi.fn(() => "test-token"),
  setToken: vi.fn(),
  clearToken: vi.fn(),
  AuthError: class AuthError extends Error {},
}));

vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), {
    error: vi.fn(),
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    message: vi.fn(),
  }),
  Toaster: () => null,
}));

vi.mock("@/lib/theme", () => ({
  ThemeProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useTheme: () => ({ theme: "dark", resolved: "dark", setTheme: vi.fn() }),
}));

vi.mock("@/lib/ws", () => ({
  DashboardSocket: vi.fn().mockImplementation(function () {
    return {
      connect: vi.fn(),
      disconnect: vi.fn(),
      onMessage: vi.fn(() => vi.fn()),
      onNotification: vi.fn(() => vi.fn()),
    };
  }),
}));

vi.mock("@/components/logo", () => ({
  Logo: ({ size }: { size?: number }) => <div data-testid="logo" data-size={size} />,
}));

vi.mock("@/lib/useLastSession", () => ({
  useLastSession: (_authed: boolean, setMessages: (m: unknown[]) => void) => {
    useEffect(() => {
      setMessages([]);
    }, []);
    return false;
  },
  resetLastSession: vi.fn(),
  DASHBOARD_SESSION_KEY: "dashboard:console",
}));

/** The notification centre's "go to X" hook — captured so a deep link can
 *  be simulated (the shell routes it through `toSection()`). */
const nav = vi.hoisted(() => ({
  navigateTo: null as null | ((tab: string) => void),
}));

vi.mock("@/lib/useNotifications", () => ({
  useNotifications: vi.fn(
    (
      _socket: unknown,
      opts?: { navigateTo?: (tab: string) => void },
    ) => {
      if (opts?.navigateTo) nav.navigateTo = opts.navigateTo;
      return {
        notifications: [],
        unreadCount: 0,
        unreadIds: [],
        isUnread: () => false,
        markAllRead: vi.fn(),
        markRead: vi.fn(),
        remove: vi.fn(),
        clearAll: vi.fn(),
      };
    },
  ),
}));

vi.mock("@/lib/useNotificationPref", () => ({
  useNotificationPref: vi.fn(() => ({ enabled: true, setEnabled: vi.fn() })),
}));

import MobileApp from "@/mobile/App";
import { toSection } from "@/lib/navigation";

/** Opens More and returns its sheet. */
async function openMore() {
  const more = await screen.findByTestId("mobile-tab-more");
  await act(async () => {
    fireEvent.click(more);
    await Promise.resolve();
  });
  return screen.getByTestId("mobile-more-sheet");
}

describe("Mobile nav: four tabs and More, nothing dropped", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    nav.navigateTo = null;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reaches all nine sections, four on the bar and five behind More", async () => {
    render(<MobileApp />);
    const bar = await screen.findByTestId("mobile-tabbar");
    expect(bar.className).toContain("safe-bottom");
    expect(
      within(bar)
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["Chat", "Ask", "Consult", "Voice", "More"]);

    const sheet = await openMore();
    expect(within(sheet).getAllByRole("listitem").map((row) => row.textContent)).toEqual([
      "Jobs",
      "Settings",
      "Sessions",
      "Files",
      "Family",
    ]);
  });

  it("closes the sheet without leaving the section", async () => {
    render(<MobileApp />);
    await openMore();
    fireEvent.click(screen.getByLabelText("Close more"));
    expect(screen.queryByTestId("mobile-more-sheet")).not.toBeInTheDocument();

    await openMore();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("mobile-more-sheet")).not.toBeInTheDocument();
    expect(screen.getByTestId("mobile-tab-chat")).toHaveAttribute("aria-current", "page");
  });

  it.each([
    ["sessions", "mobile-sessions", "Sessions"],
    ["files", "mobile-files", "Files"],
  ])("opens %s from More and names it in the title bar", async (id, view, title) => {
    render(<MobileApp />);
    await openMore();
    expect(screen.queryByTestId(view)).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByTestId(`mobile-tab-${id}`));
      await Promise.resolve();
    });
    expect(screen.getByTestId(view)).toBeInTheDocument();
    expect(screen.getByTestId("mobile-header")).toHaveTextContent(title);
    expect(screen.queryByTestId("mobile-more-sheet")).not.toBeInTheDocument();
  });

  it("the old tab ids still land somewhere sensible", () => {
    // Config and Status merged into Settings (spec §B).
    expect(toSection("status")?.section).toBe("settings");
    expect(toSection("status")?.settingsSegment).toBe("status");
    expect(toSection("config")?.section).toBe("settings");
    expect(toSection("config")?.settingsSegment).toBe("form");

    // Sessions and Files are TABS again (spec §A, Run 2).
    expect(toSection("voice")?.section).toBe("voice");
    expect(toSection("sessions")?.section).toBe("sessions");
    expect(toSection("files")?.section).toBe("files");

    // An unknown id is ignored, never a blank screen.
    expect(toSection("does-not-exist")).toBeNull();
    expect(toSection(undefined)).toBeNull();
  });

  it("a notification asking for sessions or files lands on the tab", async () => {
    render(<MobileApp />);
    await screen.findByTestId("mobile-tabbar");

    expect(nav.navigateTo).toBeTypeOf("function");

    await act(async () => {
      nav.navigateTo?.("sessions");
      await Promise.resolve();
    });
    expect(screen.getByTestId("mobile-sessions")).toBeInTheDocument();

    await act(async () => {
      nav.navigateTo?.("files");
      await Promise.resolve();
    });
    expect(screen.getByTestId("mobile-files")).toBeInTheDocument();

    // `config` / `status` land on the Settings tab (its own segment).
    await act(async () => {
      nav.navigateTo?.("status");
      await Promise.resolve();
    });
    await openMore();
    expect(screen.getByTestId("mobile-tab-settings")).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("the Sessions drawer still opens from the Chat header (extra shortcut)", async () => {
    render(<MobileApp />);
    await screen.findByTestId("mobile-tabbar");

    expect(screen.queryByTestId("mobile-sessions-drawer")).not.toBeInTheDocument();

    const toggle = await screen.findByTestId("mobile-sessions-drawer-toggle");
    await act(async () => {
      fireEvent.click(toggle);
      await Promise.resolve();
    });

    expect(screen.getByTestId("mobile-sessions-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-sessions-drawer-panel")).toBeInTheDocument();
    // The archive browser is inside it.
    expect(screen.getByTestId("mobile-sessions")).toBeInTheDocument();
  });

  it("the Files sheet still opens from the attachment picker (extra shortcut)", async () => {
    render(<MobileApp />);
    await screen.findByTestId("mobile-tabbar");

    expect(screen.queryByTestId("mobile-files-sheet")).not.toBeInTheDocument();

    // The attach button opens the attachment source sheet.
    const attach = screen.getByLabelText("Attach file");
    await act(async () => {
      fireEvent.click(attach);
      await Promise.resolve();
    });
    expect(screen.getByTestId("mobile-attach-sheet")).toBeInTheDocument();

    // "Browse workspace files" opens the full-screen Files sheet.
    await act(async () => {
      fireEvent.click(screen.getByTestId("mobile-attach-files"));
      await Promise.resolve();
    });

    expect(screen.getByTestId("mobile-files-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-files")).toBeInTheDocument();
  });
});
