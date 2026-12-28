import { CloudOff, LogOut, PanelLeft, Search } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { CommandPalette } from "@/components/CommandPalette";
import { DEFAULT_SUGGESTIONS } from "@/components/GreetingState";
import { FamilyPanel } from "@/components/family/FamilyPanel";
import { JoinGate } from "@/components/family/JoinGate";
import { PausedView } from "@/components/family/PausedView";
import { Logo } from "@/components/logo";
import { NotificationControls } from "@/components/NotificationControls";
import { ToolbarSlotContext } from "@/components/SectionToolbar";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { setActiveAskThreadId, subscribeAskHistoryRequest } from "@/lib/ask";
import { historyOnly, sectionsOf, type FamilyTab } from "@/lib/family";
import { toSection, type NavSection } from "@/lib/navigation";
import { PersonContext } from "@/lib/person";
import { SECTION_ICONS } from "@/lib/sectionIcons";
import { useAccount } from "@/lib/useAccount";
import { useSidebar } from "@/lib/useSidebar";
import type { SlashCommand } from "@/lib/palette";
import type { Quote } from "@/lib/quotes";
import { applyOutbound } from "@/lib/transcript";
import {
  attachTurnSync,
  beginOptimisticTurn,
  endTurnLocal,
  noteMessageFrame,
  useTurn,
} from "@/lib/turn";
import { ThemeProvider } from "@/lib/theme";
import type {
  FollowUpSeed,
  SessionInfo,
} from "@/lib/types";
import { DASHBOARD_SESSION_KEY, resetLastSession, useLastSession } from "@/lib/useLastSession";
import { useNotificationPref } from "@/lib/useNotificationPref";
import { useNotifications } from "@/lib/useNotifications";
import type { AppNotification } from "@/lib/useNotifications";
import { cn } from "@/lib/utils";
import { attemptVoiceAwareNav, type VoiceNavPhase } from "@/lib/voice/tabLock";
import { DashboardSocket } from "@/lib/ws";
import { AskView } from "@/views/AskView";
import { ChatView, type ChatMessage } from "@/views/ChatView";
import { ConsultView } from "@/views/ConsultView";
import { FilesView } from "@/views/FilesView";
import { JobsView } from "@/views/JobsView";
import { PairView } from "@/views/PairView";
import { SessionsView } from "@/views/SessionsView";
import { SettingsView, type SettingsSegment } from "@/views/SettingsView";
import { VoiceView } from "@/views/VoiceView";

export type { ChatMessage } from "@/views/ChatView";

/** Navigation is tab-style: picking a section swaps the main content area
 *  (spec §A). Chat is the default; the rest are peer sections, not drawers.
 *
 *  Config and Status merged into ONE `settings` section (spec §B). */
export type Section = NavSection;

const SECTIONS: { id: Section; label: string }[] = [
  { id: "chat", label: "Chat" },
  { id: "ask", label: "Ask" },
  { id: "consult", label: "Consult" },
  { id: "voice", label: "Voice" },
  { id: "sessions", label: "Sessions" },
  { id: "files", label: "Files" },
  { id: "jobs", label: "Jobs" },
  { id: "family", label: "Family" },
  { id: "settings", label: "Settings" },
];

function AppInner() {
  const [socket, setSocket] = useState<DashboardSocket | null>(null);
  const { authed, person, refresh: refreshAccount, signOut: logout } = useAccount(socket);
  // Nothing picked yet means the first one: Chat for the owner, usually Ask for family.
  const [chosen, setSection] = useState<Section | null>(null);
  // A family member has only the sections switched on for them, and one can be
  // switched off while they are looking at it. The gateway refuses the rest anyway.
  const sections = useMemo(() => (person ? sectionsOf(person) : SECTIONS), [person]);
  const section = sections.find((s) => s.id === chosen)?.id ?? sections[0]?.id ?? "ask";
  const has = (tab: FamilyTab) => !person || person.tabs.includes(tab);
  const hasChat = has("chat");
  const [consultThreadKey, setConsultThreadKey] = useState<string | null>(null);
  const [settingsSegment, setSettingsSegment] = useState<SettingsSegment>("form");
  const [transcriptKey, setTranscriptKey] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  /**
   * Notification text handed to the composer by "Reply" (spec 126 §D). The
   * nonce changes per Reply so the same notification twice re-seeds the composer.
   */
  const [followUpSeed, setFollowUpSeed] = useState<FollowUpSeed | null>(null);
  // `streaming` is DERIVED from the server-owned turn state (spec 127 §C.1) —
  // both SPAs read it from the shared module so a missed terminal frame can no
  // longer strand the spinner/Stop button.
  const { streaming } = useTurn();
  const [openFile, setOpenFile] = useState<string | null>(null);
  const [unread, setUnread] = useState<Partial<Record<Section, number>>>({});
  const [voiceNavPhase, setVoiceNavPhase] = useState<VoiceNavPhase>("idle");
  const [navShake, setNavShake] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [toolbarSlot, setToolbarSlot] = useState<HTMLElement | null>(null);
  const sidebar = useSidebar();
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  // Kept warm for SessionsView deep-links / socket refresh; greeting chips no
  // longer read this list (spec 175 §A).
  const [, setSessions] = useState<SessionInfo[]>([]);
  const socketRef = useRef<DashboardSocket | null>(null);
  const lastUserMessageRef = useRef<string>("");
  const sectionRef = useRef<Section>("chat");
  const busyRef = useRef(false);
  const messagesRef = useRef<HTMLDivElement>(null);
  sectionRef.current = section;

  // Handle token in URL (for deep links from Telegram, etc.)
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const token = urlParams.get("token");
    if (token) {
      localStorage.setItem("sarathy_token", token);
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // Deep links via hash: #/jobs/<id>
  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash;
      if (hash.startsWith("#/jobs/")) {
        const id = parseInt(hash.slice(7), 10);
        if (!isNaN(id)) {
          setSection("jobs");
          window.dispatchEvent(new CustomEvent("sarathy:open-job", { detail: { id } }));
        }
      }
      const params = new URLSearchParams(window.location.search);
      if (toSection(params.get("section"))?.section === "consult") {
        setConsultThreadKey(params.get("thread"));
        setSection("consult");
      }
    };
    handleHashChange();
    window.addEventListener("hashchange", handleHashChange);
    return () => window.removeEventListener("hashchange", handleHashChange);
  }, []);

  // Global Cmd+K / Ctrl+K.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const { loading: loadingHistory, error: historyError } = useLastSession(
    authed === true && hasChat,
    setMessages,
  );

  // Tab navigation: swap the main area and clear that section's unread badge.
  const selectSection = useCallback((next: Section) => {
    setSection((prev) => (prev === next ? prev : next));
    if (next !== "consult") setConsultThreadKey(null);
    setUnread((prev) => ({ ...prev, [next]: 0 }));
  }, []);

  const requestSection = useCallback(
    (next: Section) => {
      if (!sections.some((s) => s.id === next)) return;
      if (!attemptVoiceAwareNav(voiceNavPhase, next)) {
        toast.message("End the voice session first");
        setNavShake(true);
        window.setTimeout(() => setNavShake(false), 400);
        return;
      }
      setTranscriptKey(null);
      selectSection(next);
    },
    [sections, voiceNavPhase, selectSection],
  );

  // The Ask canvas's history button asks for the Sessions surface (job 150
  // §C): the Ask history lives there, behind its `Chats / Asks` switch.
  useEffect(
    () => subscribeAskHistoryRequest(() => requestSection("sessions")),
    [requestSection],
  );

  /**
   * Where a notification frame (or an old link) wants to go.
   *
   * `config` and `status` are the OLD ids of the two surfaces that merged
   * into Settings: they land on the segment they used to be. An unknown id
   * is ignored — it must never blank the main area.
   */
  const navigate = useCallback(
    (tab: string | undefined | null) => {
      const target = toSection(tab);
      if (!target) return;
      if (target.section === "settings") {
        setSettingsSegment(target.settingsSegment ?? "form");
      }
      requestSection(target.section);
    },
    [requestSection],
  );

  const { notifications, unreadIds, markAllRead, markRead } = useNotifications(socket, {
    navigateTo: (tab) => navigate(tab),
    onMarkAllRead: () => setUnread({}),
  });

  const { enabled: notificationsEnabled, setEnabled: setNotificationsEnabled } =
    useNotificationPref();

  // Commands for the palette + `/` autocomplete, sourced from the backend.
  const refreshCommands = useCallback(() => {
    api
      .commands()
      .then((res) => setCommands(res.commands ?? []))
      .catch(() => setCommands([]));
  }, []);

  const refreshSessions = useCallback(() => {
    api
      .sessions()
      .then((res) => setSessions(res.sessions ?? []))
      .catch(() => setSessions([]));
  }, []);

  useEffect(() => {
    if (authed !== true || !hasChat) return;
    refreshCommands();
    refreshSessions();
  }, [authed, hasChat, refreshCommands, refreshSessions]);

  useEffect(() => {
    if (!authed) return;
    const socket = new DashboardSocket();
    socketRef.current = socket;
    setSocket(socket);

    const unsubNotif = socket.onNotification((n) => {
      const t = toSection(n.payload.tab);
      if (t && t.section !== sectionRef.current) {
        setUnread((prev) => ({ ...prev, [t.section]: (prev[t.section] ?? 0) + 1 }));
      }
    });

    const unsubscribe = socket.onMessage((m) => {
      // Accept only the dashboard console pair. The previous `||`-style check
      // let ANY chatId named "console" and ANY dashboard chat through.
      if (m.channel !== "dashboard" || m.chatId !== "console") return;

      const md = (m.metadata || {}) as Record<string, unknown>;

      // Keep the shared turn state in lockstep with the transcript: this is
      // what derives `streaming` (spec 127 §C.1).
      noteMessageFrame(m);

      // Out-of-band command acks (/stop, /steer, /btw) are their own message and
      // must not disturb the running turn's bubble.
      if (md._notice) {
        setMessages((prev) => applyOutbound(prev, m));
        return;
      }

      if (md._final) {
        setMessages((prev) => applyOutbound(prev, m));
        refreshSessions();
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
  }, [authed, hasChat, refreshSessions]);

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
      // Optimistic: show live state immediately, before the first frame lands.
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

  const handleNewChat = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      await api.sessionNew(DASHBOARD_SESSION_KEY);
      resetLastSession();
      setMessages([]);
      endTurnLocal();
      setOpenFile(null);
      setTranscriptKey(null);
      refreshSessions();
      toast.success("Session archived · new chat started");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to archive session");
    } finally {
      busyRef.current = false;
    }
  }, [refreshSessions]);

  /**
   * "Reply" on a notification (spec 126 §D).
   *
   * Quotes the notification into the CURRENT console session: the item lands as
   * a quote chip on the composer and the reply is added as the next turn of the
   * conversation already open. The quote travels with the next message as
   * `quotes`, so the notification is genuine prior context the model can read.
   *
   * It deliberately does NOT archive the session or start a new one — replying
   * is a continuation of what the user was doing, and silently throwing the
   * live session away (the old behavior) lost that context.
   *
   * Nothing is sent on the user's behalf: the chip is placed and the composer
   * focused, so they write the actual question.
   */
  const handleNotificationReply = useCallback(
    (n: AppNotification) => {
      setFollowUpSeed({
        text: [n.title, n.body].filter(Boolean).join("\n"),
        nonce: Date.now(),
      });
      requestSection("chat");
    },
    [requestSection],
  );

  /** The seed is one-shot: ChatView reports it applied so it can't re-inject. */
  const clearFollowUpSeed = useCallback(() => setFollowUpSeed(null), []);

  /**
   * "Open as new thread" from the Sessions tab (job 132 §C).
   *
   * Carries a past conversation's last question into the composer as a quote
   * chip — the same seeding path a notification "Reply" uses — so the model
   * reads it as genuine prior context. Nothing is sent on the user's behalf,
   * and the live session is NOT archived: they may be mid-conversation here.
   */
  const handleOpenThread = useCallback(
    (text: string) => {
      if (!text.trim()) return;
      setFollowUpSeed({ text, nonce: Date.now() });
      requestSection("chat");
    },
    [requestSection],
  );

  /**
   * Open an Ask research thread in the Ask canvas (spec §C).
   *
   * The Asks list lives in Sessions, the thread lives in the Ask canvas — the
   * pointer between them is the shared module, so the canvas restores the
   * thread (its turns, its sources and its research timeline) when it mounts.
   */
  const handleOpenAskThread = useCallback(
    (threadId: string) => {
      setActiveAskThreadId(threadId);
      requestSection("ask");
    },
    [requestSection],
  );

  const handleStop = useCallback(async () => {
    await api.stopChat();
    endTurnLocal();
  }, []);

  const handleOpenFile = useCallback(
    (path: string) => {
      setOpenFile(path);
      requestSection("files");
    },
    [requestSection],
  );

  const handleRegenerate = useCallback(async () => {
    const lastUserMsg = lastUserMessageRef.current;
    if (!lastUserMsg || streaming) return;
    setMessages((prev) => [...prev, { role: "user", content: lastUserMsg }]);
    beginOptimisticTurn();
    await api.sendChat(lastUserMsg);
  }, [streaming]);

  // A command picked in the palette is sent as a normal slash message.
  const runCommand = useCallback(
    (command: string) => {
      requestSection("chat");
      void handleSend(command);
    },
    [handleSend, requestSection],
  );

  // Spec 175 §A: never seed greeting chips from session `preview` (raw message
  // text produced garbage labels like "[Runtime Context — metadata only").
  // Desktop shows the curated DEFAULT_SUGGESTIONS, identical to mobile.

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
      className="standalone-fix flex h-dvh overflow-hidden"
      data-testid="app-shell"
    >
      {/* ------------------------------------------------------------ left rail */}
      {sidebar.drawerOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
          onClick={sidebar.closeDrawer}
          data-testid="sidebar-scrim"
        />
      ) : null}
      <aside
        id="sidebar"
        className={cn(
          // safe-top: the rail spans the full viewport height, so on iPad/notch
          // devices its top row collided with the status bar.
          "safe-top safe-bottom w-60 shrink-0 flex-col overflow-y-auto border-r bg-sidebar md:w-56",
          // In a narrow window it slides over the page instead of squeezing it.
          "max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:shadow-xl",
          sidebar.drawerOpen ? "sidebar-in max-md:flex" : "max-md:hidden",
          sidebar.docked ? "md:flex" : "md:hidden",
        )}
        data-testid="left-rail"
      >
        {person ? null : (
          <div className="flex items-center gap-1 px-2 pb-2">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1 justify-start"
              onClick={() => {
                sidebar.closeDrawer();
                setPaletteOpen(true);
              }}
            >
              <Search className="size-4" />
              <span className="flex-1 text-left">Search</span>
              <kbd className="rounded border border-border px-1 text-[10px]">⌘K</kbd>
            </Button>
          </div>
        )}

        <nav
          className={cn("space-y-0.5 px-2", navShake && "nav-shake motion-reduce:animate-none")}
          data-testid="section-nav"
        >
          {sections.map(({ id, label }) => {
            const Icon = SECTION_ICONS[id];
            return (
              <Button
                key={id}
                variant="ghost"
                size="sm"
                onClick={() => {
                  sidebar.closeDrawer();
                  requestSection(id);
                }}
                aria-current={section === id ? "page" : undefined}
                data-testid={`nav-${id}`}
                className={cn(
                  "w-full justify-start gap-2.5 px-2.5 text-[13px] transition-colors motion-reduce:transition-none font-normal hover:bg-foreground/5 hover:text-foreground",
                  section === id && "bg-foreground/10 font-medium hover:bg-foreground/10",
                )}
              >
                <Icon className="size-4" />
                <span className="flex-1 text-left">{label}</span>
                {unread[id] ? (
                  <span className="rounded-full bg-destructive px-1.5 text-[10px] font-semibold text-destructive-foreground">
                    {unread[id]}
                  </span>
                ) : null}
              </Button>
            );
          })}
        </nav>

        {/* Branding sits at the BOTTOM (spec 125 §C2), below the nav's Status
            button: the mascot + title used to collide with the safe area up
            top, and the space below the nav was dead anyway. `mt-auto` pins it
            to the bottom of whatever height the rail has. */}
        <div
          className="mt-auto flex items-center gap-3 border-t border-border/60 px-4 py-5"
          data-testid="rail-branding"
        >
          <Logo size={44} />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-lg font-bold tracking-tight">Sarathy</span>
            <span className="truncate text-[11px] text-muted-foreground">
              {person ? person.name : "Viswa's AI assistant"}
            </span>
          </div>
        </div>

        {/* Recent conversations were removed (spec §B): the rail is Search,
            section nav, and the branding block. Sessions live in the Sessions
            tab now. */}
      </aside>

      {/* ---------------------------------------------------------------- main */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* top bar */}
        {/* One line at every width, same discipline as the mobile header: the
            row never wraps and labels drop to icons as space runs out. At the
            `md` breakpoint the rail claims ~180px, so a 768px viewport leaves
            only ~590px for this bar — "Notifications" used to wrap one letter
            per line and blow the header up to 181px. */}
        <header
          className="safe-top flex min-h-14 flex-nowrap items-center gap-1 border-b px-3 pb-2"
          data-testid="desktop-header"
        >
          <Button
            variant="ghost"
            size="icon"
            onClick={sidebar.toggle}
            className="shrink-0 text-muted-foreground"
            aria-label="Sidebar"
            aria-expanded={sidebar.narrow ? sidebar.drawerOpen : sidebar.docked}
            aria-controls="sidebar"
            title="Show or hide the sidebar (⌘B)"
          >
            <PanelLeft className="size-[1.125rem]" />
          </Button>

          <h1 className="min-w-0 flex-1 truncate px-1 text-base font-semibold">
            {sections.find((s) => s.id === section)?.label}
          </h1>

          <div ref={setToolbarSlot} className="flex min-w-0 items-center" />
          {person ? null : (
            <NotificationControls
              enabled={notificationsEnabled}
              onEnabledChange={setNotificationsEnabled}
              notifications={notifications}
              unreadIds={unreadIds}
              onMarkAllRead={markAllRead}
              onMarkRead={markRead}
              onNavigate={(tab) => navigate(tab)}
              onReply={(n) => void handleNotificationReply(n)}
            />
          )}
          <ThemeToggle compact />

          <div className="hidden items-center gap-2 md:flex">
            {/* Not a dead label: the session this surface is talking to. */}
            {person ? null : (
            <span
              className="hidden max-w-[12rem] truncate text-xs text-muted-foreground 2xl:inline"
              title={transcriptKey ?? DASHBOARD_SESSION_KEY}
              data-testid="session-badge"
            >
              {transcriptKey ?? DASHBOARD_SESSION_KEY}
            </span>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={logout}
              aria-label="Log out"
              title="Log out"
            >
              <LogOut className="size-4" />
            </Button>
          </div>
        </header>

        {/* Tab-style main area: activating a section swaps this region. `key`
            re-mounts it per section so the entry transition (job 132 §E) runs
            on every switch instead of only the first paint. */}
        <ToolbarSlotContext.Provider value={toolbarSlot}>
        <div
          key={section}
          className="section-in min-h-0 flex-1 overflow-hidden"
          data-testid="main-content"
        >
          {section === "chat" && (
            <>
              {historyError && (
                <div
                  data-testid="history-error"
                  className="flex items-center gap-2 border-b border-border bg-destructive/10 px-4 py-1.5 text-xs text-destructive"
                >
                  <CloudOff className="size-3.5 shrink-0" />
                  <span>
                    Could not load conversation history: {historyError}
                  </span>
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
                suggestions={DEFAULT_SUGGESTIONS}
                messagesRef={messagesRef}
                followUpSeed={followUpSeed}
                onFollowUpSeedConsumed={clearFollowUpSeed}
              />
            </>
          )}

          {section === "ask" && (
            <div className="h-full overflow-y-auto">
              <AskView />
            </div>
          )}

          {section === "consult" && (
            // The chat in here belongs to one consult, not to the window.
            <ToolbarSlotContext.Provider value={null}>
              <ConsultView
                initialThreadKey={consultThreadKey}
                onOpenFiles={handleOpenFile}
                socket={socket}
              />
            </ToolbarSlotContext.Provider>
          )}

          {section === "voice" && (
            <VoiceView onNavPhaseChange={setVoiceNavPhase} />
          )}

          {section === "sessions" && (
            <SessionsView
              initialKey={transcriptKey}
              onOpenThread={hasChat ? handleOpenThread : undefined}
              onOpenAskThread={handleOpenAskThread}
              only={historyOnly(person)}
            />
          )}

          {section === "files" && (
            <div className="h-full overflow-y-auto">
              <FilesView initialFile={openFile} />
            </div>
          )}

          {section === "jobs" && (
            <div className="h-full">
              <JobsView />
            </div>
          )}

          {section === "family" && <FamilyPanel variant="desktop" />}

          {section === "settings" && (
            <SettingsView
              segment={settingsSegment}
              onSegmentChange={setSettingsSegment}
              onLoggedOut={logout}
              variant="desktop"
            />
          )}
        </div>
        </ToolbarSlotContext.Provider>
      </main>


      {person ? null : (
        <CommandPalette
          open={paletteOpen}
          onOpenChange={setPaletteOpen}
          onRun={runCommand}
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
        <AppInner />
      </JoinGate>
    </ThemeProvider>
  );
}