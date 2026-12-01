import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "@/lib/api";
import {
  groupConsultThreads,
  parseConsultSources,
  stripFrontmatter,
  toChatMessages,
} from "@/lib/consult";
import { applyOutbound } from "@/lib/transcript";
import type { DashboardSocket } from "@/lib/ws";
import type { Quote } from "@/lib/quotes";
import type {
  ConsultBrief,
  ConsultCaseDetail,
  ConsultThread,
  ConsultThreadGroup,
} from "@/lib/types";
import type { ChatMessage } from "@/views/ChatView";

/** The old turn poll is 500 ms / 40 attempts; a consult JOB runs for minutes,
 *  so completion polling uses a gentler 3 s cadence (≈20 min at 400 attempts)
 *  and suspends entirely while the tab is hidden (spec 193 §E.16/17). */
const COMPLETION_POLL_MS = 3000;
const COMPLETION_POLL_ATTEMPTS = 400;

export function useConsult(
  initialKey: string | null = null,
  socket: DashboardSocket | null = null,
) {
  const [threads, setThreads] = useState<ConsultThread[]>([]);
  const [groups, setGroups] = useState<ConsultThreadGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(initialKey);
  const [detail, setDetail] = useState<ConsultCaseDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [brief, setBrief] = useState<ConsultBrief | null>(null);
  const [briefLoading, setBriefLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [transcriptLoading, setTranscriptLoading] = useState(false);
  const [sending, setSending] = useState(false);
  /** Live socket frames for the selected consult session — the streaming
   *  assistant bubble and its thinking/progress, applied on top of the polled
   *  transcript. Cleared when the turn's `_final` lands and the transcript is
   *  refreshed. */
  const [liveMessages, setLiveMessages] = useState<ChatMessage[] | null>(null);
  const [liveStreaming, setLiveStreaming] = useState(false);
  const mounted = useRef(true);
  const messagesRef = useRef<ChatMessage[]>([]);
  const selectedKeyRef = useRef<string | null>(initialKey);
  const briefRef = useRef<ConsultBrief | null>(null);
  /** Set by the operator's Stop button; the follow-up wait loop checks it and
   *  bails so the UI settles immediately instead of hanging on the poll. */
  const stopRef = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    selectedKeyRef.current = selectedKey;
  }, [selectedKey]);

  useEffect(() => {
    briefRef.current = brief;
  }, [brief]);

  /**
   * Live streaming for the selected consult session. The dashboard socket
   * broadcasts every frame the gateway emits; the consult tab filters to its
   * own session key and folds the frames into a `liveMessages` overlay so the
   * thinking pane and the streaming assistant bubble appear in real time —
   * exactly as the main chat renders them. The polled transcript stays the
   * authority for the final answer; the overlay is cleared when the wait loop
   * lands the final message.
   */
  useEffect(() => {
    if (!socket || !selectedKey) return;
    const key = selectedKey;
    const unsubscribe = socket.onMessage((m) => {
      if (m.channel !== "dashboard" || m.chatId !== key) return;
      const md = (m.metadata || {}) as Record<string, unknown>;
      const final = Boolean(md._final);
      setLiveStreaming(!final);
      setLiveMessages((prev) => applyOutbound(prev ?? messagesRef.current, m));
    });
    return () => {
      unsubscribe();
      setLiveStreaming(false);
      setLiveMessages(null);
    };
  }, [socket, selectedKey]);

  const loadThreads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api.consultThreads();
      const list = response.threads ?? [];
      if (!mounted.current) return;
      setThreads(list);
      setGroups(response.groups ?? groupConsultThreads(list));
    } catch (err) {
      if (mounted.current) {
        setError(err instanceof Error ? err.message : "Could not load consult threads");
      }
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  /**
   * Fetch the case brief the Consult tab renders in the thread — each advice
   * document's full text plus the evidence list and the applied `answer.md`.
   * `silent` keeps the completion poller from flashing a loading state into
   * the answer the reader is already looking at.
   */
  const loadBrief = useCallback(
    async (caseDetail: ConsultCaseDetail | null, silent = false): Promise<ConsultBrief | null> => {
      if (!caseDetail?.casePath) {
        setBrief(null);
        return null;
      }
      if (!silent) setBriefLoading(true);
      const base = caseDetail.casePath.replace(/\/+$/, "");
      try {
        const advice = await Promise.all(
          caseDetail.advice.map(async (name) => {
            try {
              const file = await api.readFile(`${base}/advice/${name}`);
              return { name, content: file.content };
            } catch {
              return { name, content: "" };
            }
          }),
        );
        let sourcesRaw = "";
        try {
          const file = await api.readFile(`${base}/sources.jsonl`);
          sourcesRaw = file.content;
        } catch {
          sourcesRaw = "";
        }
        let answer = "";
        try {
          const file = await api.readFile(`${base}/answer.md`);
          answer = stripFrontmatter(file.content);
        } catch {
          answer = "";
        }
        const next: ConsultBrief = {
          advice,
          sources: parseConsultSources(sourcesRaw),
          sourcesRaw,
          answer,
        };
        if (mounted.current) setBrief(next);
        return next;
      } finally {
        if (!silent && mounted.current) setBriefLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (!selectedKey) {
      setDetail(null);
      setBrief(null);
      setMessages([]);
      return;
    }
    let cancelled = false;
    setDetail(null);
    setMessages([]);
    setDetailLoading(true);
    setTranscriptLoading(true);
    void Promise.all([
      api.consultCase(selectedKey).catch(() => null),
      api.session(selectedKey).catch(() => null),
    ]).then(([caseDetail, session]) => {
      if (cancelled || !mounted.current) return;
      setDetail(caseDetail);
      setMessages(toChatMessages(session?.messages ?? []));
      setLiveMessages(null);
      setDetailLoading(false);
      setTranscriptLoading(false);
      void loadBrief(caseDetail);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedKey, loadBrief]);

  /** Re-read the case + transcript while its job runs. The answer lands as an
   *  assistant message in `session.jsonl` (and as `answer.md` for the
   *  artifacts panel) — never as a pinned turn-zero (spec 200 §G). */
  useEffect(() => {
    const job = detail?.job;
    if (!selectedKey || !job || job.status !== "running") return;
    let cancelled = false;
    const key = selectedKey;
    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const [fresh, session] = await Promise.all([
          api.consultCase(key),
          api.session(key).catch(() => null),
        ]);
        if (cancelled || !mounted.current) return;
        setDetail(fresh);
        if (session) setMessages(toChatMessages(session.messages ?? []));
        await loadBrief(fresh, true);
      } catch {
        /* a transient read failure must not stop the poller */
      }
    };
    const timer = window.setInterval(() => void poll(), COMPLETION_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [selectedKey, detail?.job?.id, detail?.job?.status, loadBrief]);

  const selectThread = useCallback((key: string | null) => {
    setSelectedKey(key);
  }, []);

  /**
   * Wait for the follow-up's result on the same thread. Sarathy may answer
   * inline (a new assistant message in the transcript) or dispatch a brief
   * (a new `answer.md`). Whichever lands first wins; the operator's Stop
   * button breaks the wait immediately.
   */
  const waitForFollowup = useCallback(
    async (
      key: string,
      baselineAssistant: number,
      baselineAnswer: string,
    ): Promise<
      | { kind: "message"; text: string }
      | { kind: "answer"; text: string }
      | { kind: "stopped" }
      | { kind: "timeout" }
    > => {
      for (let attempt = 0; attempt < COMPLETION_POLL_ATTEMPTS; attempt += 1) {
        if (stopRef.current) return { kind: "stopped" };
        await new Promise((resolve) => setTimeout(resolve, COMPLETION_POLL_MS));
        if (!mounted.current || selectedKeyRef.current !== key) return { kind: "timeout" };
        if (stopRef.current) return { kind: "stopped" };
        if (document.visibilityState !== "visible") continue;
        // 1. An inline answer lands as a new assistant message in the transcript.
        try {
          const session = await api.session(key);
          const assistants = toChatMessages(session?.messages ?? []).filter(
            (message) => message.role === "assistant" && message.content?.trim(),
          );
          if (assistants.length > baselineAssistant) {
            return { kind: "message", text: assistants[assistants.length - 1].content };
          }
        } catch {
          /* keep polling — the transcript read is best-effort */
        }
        // 2. A dispatched brief lands as a new answer.md.
        try {
          const fresh = await api.consultCase(key);
          const next = await loadBrief(fresh, true);
          if (next?.answer?.trim() && next.answer !== baselineAnswer) {
            setDetail(fresh);
            setBrief(next);
            return { kind: "answer", text: next.answer };
          }
        } catch {
          /* keep polling — the dispatch is still running */
        }
      }
      return { kind: "timeout" };
    },
    [loadBrief],
  );

  const sendFollowUp = useCallback(
    async (
      content: string,
      _media?: string[],
      _replyTo?: string | null,
      _replyToContent?: string,
      quotes?: Quote[],
    ) => {
      if (!selectedKey) return;
      const key = selectedKey;
      const optimistic: ChatMessage = {
        role: "user",
        content,
        quotes,
        bubbleId: `consult-local-${Date.now()}`,
      };
      // Show the follow-up immediately; the server files the same question in
      // the consult transcript (spec 193 §G.25/26).
      setMessages((prev) => [...prev, optimistic]);
      setSending(true);
      stopRef.current = false;
      try {
        // Baseline the transcript and the answer so the wait can tell what is
        // NEW. The server appends the raw question to the transcript before it
        // wakes Sarathy, so the assistant count is the stable signal.
        const baselineSession = await api.session(key).catch(() => null);
        const baselineAssistant = toChatMessages(baselineSession?.messages ?? []).filter(
          (message) => message.role === "assistant" && message.content?.trim(),
        ).length;
        const baselineAnswer = briefRef.current?.answer ?? "";

        const result = await api.consultFollowup({ key, question: content });
        if (!mounted.current || selectedKeyRef.current !== key) return;

        if (result.mode === "inline") {
          // The server answered synchronously — show it and refresh.
          setMessages((prev) => [
            ...prev,
            {
              role: "assistant",
              content: result.answer,
              bubbleId: `consult-inline-${Date.now()}`,
            },
          ]);
          const fresh = await api.consultCase(key).catch(() => null);
          if (fresh) {
            setDetail(fresh);
            void loadBrief(fresh, true);
          }
        } else {
          // A legacy "new_job" response already knows a job was cut; show the
          // running bubble. "drafting" means Sarathy is still triaging — the
          // thinking indicator is enough, no placeholder bubble.
          if (result.mode === "new_job") {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `New consult job #${result.jobId} running. [Open job](#/jobs/${result.jobId})`,
                bubbleId: `consult-running-${Date.now()}`,
              },
            ]);
          }
          // Sarathy decides: answer inline, or dispatch a brief. Wait for
          // whichever lands first — a new transcript message or a new answer.
          const outcome = await waitForFollowup(key, baselineAssistant, baselineAnswer);
          if (!mounted.current || selectedKeyRef.current !== key) return;
          // The wait loop is the authority for the final answer — drop the live
          // streaming overlay so the transcript's settled message shows.
          setLiveMessages(null);
          setLiveStreaming(false);
          if (outcome.kind === "message") {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: outcome.text,
                bubbleId: `consult-inline-${Date.now()}`,
              },
            ]);
            const fresh = await api.consultCase(key).catch(() => null);
            if (fresh) {
              setDetail(fresh);
              void loadBrief(fresh, true);
            }
          } else if (outcome.kind === "answer") {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: outcome.text,
                bubbleId: `consult-job-answer-${Date.now()}`,
              },
            ]);
          } else if (outcome.kind === "stopped") {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: "Stopped.",
                bubbleId: `consult-stopped-${Date.now()}`,
              },
            ]);
          } else {
            setMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content:
                  "No answer came back in time. The brief may still be running — check the case.",
                bubbleId: `consult-timeout-${Date.now()}`,
              },
            ]);
          }
        }
        await loadThreads();
      } catch (err) {
        // The send failed — drop the optimistic bubble so the thread tells the
        // truth, and let the caller surface the error.
        if (mounted.current) {
          setMessages((prev) => prev.filter((message) => message !== optimistic));
        }
        throw err;
      } finally {
        if (mounted.current) setSending(false);
      }
    },
    [loadThreads, loadBrief, selectedKey, waitForFollowup],
  );

  const stop = useCallback(async () => {
    // Break the wait loop first so the UI settles even if the network call
    // hangs; then ask the gateway to cancel the running turn.
    stopRef.current = true;
    if (mounted.current) setSending(false);
    if (selectedKey) {
      try {
        await api.stopChat(selectedKey);
      } catch {
        /* the local stop already cleared the UI */
      }
    }
  }, [selectedKey]);

  const selectedThread = useMemo(
    () => threads.find((thread) => thread.key === selectedKey) ?? null,
    [selectedKey, threads],
  );

  /** The transcript's settled messages, overlaid by the live socket frames
   *  while a turn is streaming. */
  const displayMessages = liveMessages ?? messages;
  const streaming = sending || liveStreaming;

  return {
    threads,
    groups,
    loading,
    error,
    selectedKey,
    selectedThread,
    selectThread,
    detail,
    detailLoading,
    brief,
    briefLoading,
    refreshBrief: () => loadBrief(detail),
    messages: displayMessages,
    transcriptLoading,
    sending,
    streaming,
    sendFollowUp,
    stop,
    refresh: loadThreads,
  };
}
