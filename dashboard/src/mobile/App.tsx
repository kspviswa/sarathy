import { CloudOff, Folder, LogOut, Search, X, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CommandPalette } from "@/components/CommandPalette";
import { FamilyPanel } from "@/components/family/FamilyPanel";
import { JoinGate } from "@/components/family/JoinGate";
import { PausedView } from "@/components/family/PausedView";
import { NotificationControls } from "@/components/NotificationControls";
import { ToolbarSlotContext } from "@/components/SectionToolbar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import type { FollowUpSeed } from "@/lib/types";
import { setActiveAskThreadId, subscribeAskHistoryRequest } from "@/lib/ask";
import { historyOnly, sectionsOf, type FamilyTab } from "@/lib/family";
import { toSection, type NavSection } from "@/lib/navigation";
import { PersonContext } from "@/lib/person";
import { SECTION_ICONS } from "@/lib/sectionIcons";
import { attemptVoiceAwareNav, type VoiceNavPhase } from "@/lib/voice/tabLock";
import type { Quote } from "@/lib/quotes";
import type { SlashCommand } from "@/lib/palette";
import { ThemeProvider } from "@/lib/theme";
import { useAccount } from "@/lib/useAccount";
import { useLastSession, resetLastSession, DASHBOARD_SESSION_KEY } from "@/lib/useLastSession";
import { applyOutbound } from "@/lib/transcript";
import {
  attachTurnSync,
  beginOptimisticTurn,
  endTurnLocal,
  noteMessageFrame,
  useTurn,
} from "@/lib/turn";
import { useNotificationPref } from "@/lib/useNotificationPref";
import { useNotifications, type AppNotification } from "@/lib/useNotifications";
import { DashboardSocket } from "@/lib/ws";
import type { ChatMessage as ChatMessageT } from "@/views/ChatView";
import { PairView } from "@/views/PairView";
import { SettingsView, type SettingsSegment } from "@/views/SettingsView";
import { AskView } from "./AskView";
import { ChatView } from "./ChatView";
import { ConsultView } from "./ConsultView";
import { FilesView } from "./FilesView";
import { JobsView } from "./JobsView";
import { TabBar } from "./TabBar";
import { SessionsView } from "./SessionsView";
import { VoiceView } from "./VoiceView";

/** Every section of the desktop is here too; `TabBar` decides which go under More. */
type Tab = NavSection;

const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "chat", label: "Chat", icon: SECTION_ICONS.chat },
  { id: "ask", label: "Ask", icon: SECTION_ICONS.ask },
  { id: "consult", label: "Consult", icon: SECTION_ICONS.consult },
  { id: "voice", label: "Voice", icon: SECTION_ICONS.voice },
  { id: "jobs", label: "Jobs", icon: SECTION_ICONS.jobs },
  { id: "settings", label: "Settings", icon: SECTION_ICONS.settings },
  { id: "sessions", label: "Sessions", icon: SECTION_ICONS.sessions },
  { id: "files", label: "Files", icon: SECTION_ICONS.files },
  { id: "family", label: "Family", icon: SECTION_ICONS.family },
];

/** The Files sheet: closed, or open at a path (`null` = the workspace root). */
interface FilesSheet {
  open: boolean;
  path: string | null;
}

function MobileAppInner() {
  const [socket, setSocket] = useState<DashboardSocket | null>(null);
  const { authed, person, refresh: refreshAccount, signOut: logout } = useAccount(socket);
  const [chosen, setTab] = useState<Tab | null>(null);
  // A family member has only the sections switched on for them (see the desktop shell).
  const sections = useMemo(
    () =>
      person ? sectionsOf(person).map((s) => ({ ...s, icon: SECTION_ICONS[s.id] })) : TABS,
    [person],
  );
  const tab = sections.find((s) => s.id === chosen)?.id ?? sections[0]?.id ?? "ask";
  const has = (id: FamilyTab) => !person || person.tabs.includes(id);
  const hasChat = has("chat");
  const [consultThreadKey, setConsultThreadKey] = useState<string | null>(null);
  const [settingsSegment, setSettingsSegment] = useState<SettingsSegment>("form");
  const [messages, setMessages] = useState<ChatMessageT[]>([]);
  // `streaming` is DERIVED from the server-owned turn state (spec 127 §C.1) via
  // the shared module, so a missed terminal frame no longer strands the UI.
  const { streaming } = useTurn();
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [voiceNavPhase, setVoiceNavPhase] = useState<VoiceNavPhase>("idle");
  const [navShake, setNavShake] = useState(false);
  const [unread, setUnread] = useState<Partial<Record<Tab, number>>>({});
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [followUpSeed, setFollowUpSeed] = useState<FollowUpSeed | null>(null);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const socketRef = useRef<DashboardSocket | null>(null);
  const lastUserMessageRef = useRef<string>("");
  const tabRef = useRef<Tab>("chat");
  const busyRef = useRef(false);
  tabRef.current = tab;

  // The Sessions drawer and the Files sheet (spec §A).
  //
  // They are NOT the only route any more — Sessions and Files are tabs again
  // (Viswa: *"I didn't ask you to drop anything"*) — they stay as extra
  // shortcuts: the Chat header's History button and the attachment picker's
  // "Browse workspace files" row.
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [filesSheet, setFilesSheet] = useState<FilesSheet>({ open: false, path: null });

  // The title bar's place for the open section's own buttons.
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);

  // Handle token in URL (for deep links from Telegram, etc.)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get("token");
    if (token) {
      localStorage.setItem("sarathy_token", token);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  /**
   * Deep links: `#/jobs/<id>` and `#/files/<path>`.
   *
   * Files is a tab again (spec §A), so the deep link switches to the Files
   * tab and opens the file it names.
   */
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith("#/jobs/")) {
        const idStr = hash.slice(7);
        const id = parseInt(idStr, 10);
        if (!isNaN(id)) {
          setTab("jobs");
          window.dispatchEvent(new CustomEvent("sarathy:open-job", { detail: { id } }));
        }
        return;
      }
      if (hash.startsWith("#/files/")) {
        const path = decodeURIComponent(hash.slice("#/files/".length));
        setOpenFile(path || null);
        setTab("files");
      }
      const params = new URLSearchParams(window.location.search);
      if (toSection(params.get("section"))?.section === "consult") {
        setConsultThreadKey(params.get("thread"));
        setTabAllowed("consult");
      }
    };

    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Escape closes the drawer and the sheet.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSessionsOpen(false);
      setFilesSheet((prev) => ({ ...prev, open: false }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The Ask canvas's history button asks for the Sessions surface (job 150
  // §C): the Ask history lives there, behind its `Chats / Asks` switch.
  useEffect(
    () =>
      subscribeAskHistoryRequest(() => {
        setTab("sessions");
        setSessionsOpen(false);
      }),
    [],
  );

  // Commands for the palette + `/` autocomplete, sourced from the backend
  // (parity with the desktop App: the registry is the single source of truth).
  const refreshCommands = useCallback(async () => {
    // Defensive: degrade to an empty list if the endpoint is missing.
    if (typeof api.commands !== "function") return;
    api
      .commands()
      .then((res) => setCommands(res.commands ?? []))
      .catch(() => setCommands([]));
  }, []);

  useEffect(() => {
    if (authed !== true || !hasChat) return;
    refreshCommands();
  }, [authed, hasChat, refreshCommands]);

  const { loading: loadingHistory, error: historyError } = useLastSession(
    authed === true && hasChat,
    setMessages,
  );

  const setTabAllowed = useCallback(
    (next: Tab) => {
      if (!attemptVoiceAwareNav(voiceNavPhase, next)) {
        toast.message("End the voice session first");
        setNavShake(true);
        window.setTimeout(() => setNavShake(false), 400);
        return;
      }
      setTab(next);
      if (next !== "consult") setConsultThreadKey(null);
      setUnread((prev) => ({ ...prev, [next]: 0 }));
    },
    [voiceNavPhase],
  );

  /**
   * Where a notification frame (or an old link) wants to go.
   *
   * `sessions` and `files` are TABS again (spec §A), so they land on the tab.
   * `config` and `status` are the OLD ids of the two surfaces that merged
   * into Settings — they land on the segment they used to be. An unknown id
   * is ignored: it must never blank the app.
   */
  const navigate = useCallback((tabId: string | undefined | null) => {
    const target = toSection(tabId);
    if (!target) return;

    if (target.section === "settings") {
      setSettingsSegment(target.settingsSegment ?? "form");
      setTab("settings");
      return;
    }
    if (target.section === "chat") setTabAllowed("chat");
    else if (target.section === "ask") setTabAllowed("ask");
    else if (target.section === "consult") setTabAllowed("consult");
    else if (target.section === "voice") setTabAllowed("voice");
    else if (target.section === "jobs") setTabAllowed("jobs");
    else if (target.section === "sessions") setTabAllowed("sessions");
    else if (target.section === "files") setTabAllowed("files");
    else if (target.section === "family") setTabAllowed("family");
  }, [setTabAllowed]);

  const { notifications, unreadIds, markAllRead, markRead, remove, clearAll } =
    useNotifications(socket, {
      navigateTo: (tabId) => navigate(tabId),
      onMarkAllRead: () => setUnread({}),
    });

  const { enabled: notificationsEnabled, setEnabled: setNotificationsEnabled } =
    useNotificationPref();

  useEffect(() => {
    if (authed !== true) return;
    const socket = new DashboardSocket();
    socketRef.current = socket;
    setSocket(socket);
    const unsubNotif = socket.onNotification((n) => {
      const t = n.payload.tab as Tab | undefined;
      if (t && t !== tabRef.current) {
        setUnread((prev) => ({ ...prev, [t]: (prev[t] ?? 0) + 1 }));
      }
    });
    const unsubscribe = socket.onMessage((m) => {
      if (m.channel !== "dashboard" || m.chatId !== "console") return;
      const md = (m.metadata || {}) as Record<string, unknown>;

      // Keep the shared turn state in lockstep with the transcript (spec §C.1).
      noteMessageFrame(m);

      // Out-of-band command acks (/stop, /steer, /btw): their own bubble.
      if (md._notice) {
        setMessages((prev) => applyOutbound(prev, m));
        return;
      }

      setMessages((prev) => applyOutbound(prev, m));
    });

    // Reconcile server turn state on (re)connect and on tab resume (spec §C.2/§C.3).
    const detachTurn = hasChat ? attachTurnSync(socket) : undefined;

    socket.connect();
    return () => {
      detachTurn?.();
      unsubNotif();
      unsubscribe();
      socket.disconnect();
      socketRef.current = null;
      setSocket(null);
    };
  }, [authed, hasChat]);

  const handleSend = useCallback(
    async (
      content: string,
      media?: string[],
      replyTo?: string | null,
      replyToContent?: string,
      quotes?: Quote[],
    ) => {
      lastUserMessageRef.current = content;
      setMessages((prev) => [
        ...prev,
        { role: "user", content, media, replyTo, replyToContent, quotes },
      ]);
      beginOptimisticTurn();
      await api.sendChatFull({
        content,
        ...(media?.length ? { media } : {}),
        replyTo: replyTo ?? null,
        ...(quotes?.length ? { quotes } : {}),
      });
    },
    [],
  );

  /**
   * "Reply" on a notification (spec 126 §D) — mobile parity with the desktop
   * App. Quotes the notification into the CURRENT console session (the item
   * becomes a quote chip on the composer and the reply is added as the next
   * turn of the open conversation); it does NOT archive the session or start a
   * new one. Nothing is sent on the user's behalf.
   */
  const handleNotificationReply = useCallback((n: AppNotification) => {
    setFollowUpSeed({
      text: [n.title, n.body].filter(Boolean).join("\n"),
      nonce: Date.now(),
    });
    setTab("chat");
  }, []);

  /** The seed is one-shot: ChatView reports it applied so it can't re-inject. */
  const clearFollowUpSeed = useCallback(() => setFollowUpSeed(null), []);

  /**
   * "Open as new thread" from the Sessions list (job 132 §C) — carries a past
   * conversation's last question into the composer as a quote chip, exactly as
   * a notification "Reply" does. Nothing is sent on the user's behalf.
   */
  const handleOpenThread = useCallback((text: string) => {
    if (!text.trim()) return;
    setFollowUpSeed({ text, nonce: Date.now() });
    setTab("chat");
    setSessionsOpen(false);
  }, []);

  /**
   * Open an Ask research thread in the Ask canvas (spec §C).
   */
  const handleOpenAskThread = useCallback((threadId: string) => {
    setActiveAskThreadId(threadId);
    setTab("ask");
    setSessionsOpen(false);
  }, []);

  const handleNewChat = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await api.sessionNew(DASHBOARD_SESSION_KEY);
      resetLastSession();
      setMessages([]);
      endTurnLocal();
      setOpenFile(null);
      toast.success("Session archived · new chat started");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to archive session");
    } finally {
      busyRef.current = false;
    }
  }, []);

  const handleStop = useCallback(async () => {
    await api.stopChat();
    endTurnLocal();
  }, []);

  /** A file link in a chat message opens the Files tab at that path. */
  const handleOpenFile = useCallback((path: string) => {
    setOpenFile(path);
    setTab("files");
  }, []);

  const handleRegenerate = useCallback(async () => {
    const lastUserMsg = lastUserMessageRef.current;
    if (!lastUserMsg || streaming) return;
    setMessages((prev) => [...prev, { role: "user", content: lastUserMsg }]);
    beginOptimisticTurn();
    await api.sendChat(lastUserMsg);
  }, [streaming]);

  if (authed === null) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <div className="animate-pulse text-sm text-muted-foreground">Connecting…</div>
      </div>
    );
  }

  if (!authed) {
    return <PairView onPaired={() => void refreshAccount()} />;
  }

  if (person && (person.paused || sections.length === 0)) {
    return <PausedView name={person.name} onRetry={() => void refreshAccount()} />;
  }

  return (
    <PersonContext.Provider value={person}>
    <div
      className="standalone-fix flex min-h-dvh flex-col overflow-hidden"
      data-testid="mobile-app"
    >
      {/* One title bar: the section's name, its own buttons, then the app's. */}
      <header
        className="safe-top shrink-0 border-b bg-sidebar"
        data-testid="mobile-header"
      >
        <div className="flex h-12 flex-nowrap items-center justify-between gap-2 pl-4 pr-2">
        <h1 className="min-w-0 truncate text-[17px] font-semibold tracking-tight">
          {sections.find((t) => t.id === tab)?.label}
        </h1>
        <div className="flex shrink-0 items-center text-xs text-muted-foreground">
          <div ref={setToolbarSlot} className="flex items-center" />
          {person ? (
            <>
              {/* No Settings for them, so its two things they need are here. */}
              <ThemeToggle compact />
              <Button variant="ghost" size="icon" onClick={logout} aria-label="Log out">
                <LogOut className="size-4" />
              </Button>
            </>
          ) : (
            <>
              <button
                onClick={() => setPaletteOpen(true)}
                className="inline-flex size-9 items-center justify-center rounded-lg transition-colors hover:bg-accent hover:text-foreground"
                aria-label="Commands"
                title="Commands"
                data-testid="mobile-commands-trigger"
              >
                <Search className="size-[1.125rem]" />
              </button>
              <NotificationControls
                enabled={notificationsEnabled}
                onEnabledChange={setNotificationsEnabled}
                notifications={notifications}
                unreadIds={unreadIds}
                onMarkAllRead={markAllRead}
                onMarkRead={markRead}
                onDelete={remove}
                onClearAll={clearAll}
                swipeToDismiss
                onReply={(n) => void handleNotificationReply(n)}
                onNavigate={(tabId) => navigate(tabId)}
              />
            </>
          )}
        </div>
        </div>
      </header>

      {/* `key` re-mounts the content area per tab so the entry transition
          (job 132 §E) runs on every switch, not only the first paint. */}
      <ToolbarSlotContext.Provider value={toolbarSlot}>
      <main key={tab} className="section-in min-h-0 flex-1 overflow-y-auto">
        {tab === "chat" && (
          <>
            {historyError && (
              <div
                data-testid="history-error"
                className="flex items-center gap-2 border-b border-border bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
              >
                <CloudOff className="size-3.5 shrink-0" />
                <span>Could not load conversation history: {historyError}</span>
              </div>
            )}
            <ChatView
              messages={messages}
              streaming={streaming}
              loading={loadingHistory}
              onSend={handleSend}
              onStop={handleStop}
              onNewChat={handleNewChat}
              onOpenFile={handleOpenFile}
              onRegenerate={handleRegenerate}
              commands={commands}
              sessionKey={DASHBOARD_SESSION_KEY}
              followUpSeed={followUpSeed}
              onFollowUpSeedConsumed={clearFollowUpSeed}
              onOpenSessions={has("sessions") ? () => setSessionsOpen(true) : undefined}
              onBrowseFiles={
                has("files") ? () => setFilesSheet({ open: true, path: null }) : undefined
              }
            />
          </>
        )}
        {tab === "ask" && <AskView />}
        {tab === "consult" && (
            <ToolbarSlotContext.Provider value={null}>
              <ConsultView
                initialThreadKey={consultThreadKey}
                onOpenFiles={(path) => setFilesSheet({ open: true, path })}
                socket={socket}
              />
            </ToolbarSlotContext.Provider>
        )}
        {tab === "voice" && <VoiceView onNavPhaseChange={setVoiceNavPhase} />}
        {tab === "jobs" && <JobsView />}
        {tab === "sessions" && (
          <div className="h-full overflow-hidden">
            <SessionsView
              onOpenThread={hasChat ? handleOpenThread : undefined}
              onOpenAskThread={handleOpenAskThread}
              only={historyOnly(person)}
            />
          </div>
        )}
        {tab === "files" && (
          <div className="h-full overflow-hidden">
            <FilesView initialFile={openFile} />
          </div>
        )}
        {tab === "family" && <FamilyPanel variant="mobile" />}
        {tab === "settings" && (
          <SettingsView
            segment={settingsSegment}
            onSegmentChange={setSettingsSegment}
            onLoggedOut={logout}
            variant="mobile"
          />
        )}
      </main>
      </ToolbarSlotContext.Provider>

      {/* ------------------------------------------------- Sessions drawer */}
      {sessionsOpen && (
        <div className="fixed inset-0 z-40" data-testid="mobile-sessions-drawer">
          <button
            type="button"
            aria-label="Close sessions"
            data-testid="mobile-sessions-drawer-scrim"
            onClick={() => setSessionsOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/60"
          />
          <div
            className="absolute inset-y-0 left-0 flex w-[88%] max-w-sm flex-col bg-background shadow-xl"
            data-testid="mobile-sessions-drawer-panel"
          >
            <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
              <h2 className="text-base font-semibold">Sessions</h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close sessions"
                onClick={() => setSessionsOpen(false)}
              >
                <X className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-hidden">
              <SessionsView
                onOpenThread={hasChat ? handleOpenThread : undefined}
                onOpenAskThread={handleOpenAskThread}
              only={historyOnly(person)}
              />
            </div>
          </div>
        </div>
      )}

      {/* ----------------------------------------------------- Files sheet */}
      {filesSheet.open && (
        <div
          className="fixed inset-0 z-40 flex flex-col bg-background"
          data-testid="mobile-files-sheet"
        >
          <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
            <h2 className="flex items-center gap-2 text-base font-semibold">
              <Folder className="size-4" />
              Files
            </h2>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Close files"
              onClick={() => setFilesSheet({ open: false, path: null })}
            >
              <X className="size-4" />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden">
            <FilesView initialFile={filesSheet.path ?? openFile} />
          </div>
        </div>
      )}

      <TabBar
        tabs={sections}
        active={tab}
        unread={unread}
        onSelect={setTabAllowed}
        shake={navShake}
      />

      {person ? null : (
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onRun={(command) => {
            setTab("chat");
            void handleSend(command);
          }}
        />
      )}
    </div>
    </PersonContext.Provider>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <JoinGate>
        <MobileAppInner />
      </JoinGate>
    </ThemeProvider>
  );
}
