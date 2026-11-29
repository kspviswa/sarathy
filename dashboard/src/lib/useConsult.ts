import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { api } from "@/lib/api";
import {
  groupConsultThreads,
  parseConsultSources,
  toChatMessages,
} from "@/lib/consult";
import type { Quote } from "@/lib/quotes";
import type {
  ConsultBrief,
  ConsultCaseDetail,
  ConsultThread,
  ConsultThreadGroup,
} from "@/lib/types";
import type { ChatMessage } from "@/views/ChatView";

const POLL_INTERVAL_MS = 500;
const POLL_ATTEMPTS = 40;

export function useConsult(initialKey: string | null = null) {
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
  const mounted = useRef(true);
  const messagesRef = useRef<ChatMessage[]>([]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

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
   * document's full text plus the evidence list. The case API returns advice
   * NAMES only, so the contents come through the workspace file endpoint; the
   * case directory is already a workspace-relative path. The thread is the
   * consult home: Viswa should never have to hunt the Files tab for these.
   */
  const loadBrief = useCallback(async (caseDetail: ConsultCaseDetail | null) => {
    if (!caseDetail?.casePath) {
      setBrief(null);
      return;
    }
    setBriefLoading(true);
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
      // The applied answer is the case's own summary — the brief already
      // applied to the personal facts. It is optional: a case that has only
      // the raw brief still renders, with the latest brief as the answer.
      let answer = "";
      try {
        const file = await api.readFile(`${base}/answer.md`);
        answer = file.content;
      } catch {
        answer = "";
      }
      if (!mounted.current) return;
      setBrief({
        advice,
        sources: parseConsultSources(sourcesRaw),
        sourcesRaw,
        answer,
      });
    } finally {
      if (mounted.current) setBriefLoading(false);
    }
  }, []);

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
      setDetailLoading(false);
      setTranscriptLoading(false);
      void loadBrief(caseDetail);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedKey, loadBrief]);

  const selectThread = useCallback((key: string | null) => {
    setSelectedKey(key);
  }, []);

  const sendFollowUp = useCallback(
    async (
      content: string,
      media?: string[],
      replyTo?: string | null,
      _replyToContent?: string,
      quotes?: Quote[],
    ) => {
      if (!selectedKey) return;
      const key = selectedKey;
      const baseline = messagesRef.current.length;
      // Show the follow-up immediately — a consult turn can take a while to
      // start, and a composer that swallows the words until the server answers
      // reads as a broken thread. The optimistic bubble is replaced by the
      // server transcript as soon as it contains the message.
      const optimistic: ChatMessage = {
        role: "user",
        content,
        quotes,
        bubbleId: `consult-local-${Date.now()}`,
      };
      setMessages((prev) => [...prev, optimistic]);
      setSending(true);
      try {
        await api.sendChatFull({
          content,
          media,
          replyTo,
          quotes,
          sessionKey: key,
        });
        for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt += 1) {
          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
          if (!mounted.current || selectedKey !== key) return;
          try {
            const session = await api.session(key);
            if (!mounted.current || selectedKey !== key) return;
            const next = toChatMessages(session.messages ?? []);
            // Until the server transcript carries the follow-up, keep the
            // optimistic bubble so the thread never blinks empty.
            if (next.length >= baseline + 1) setMessages(next);
            if (next.length > baseline && (!session.turn || !session.turn.active)) {
              break;
            }
          } catch {
            break;
          }
        }
        await loadThreads();
      } catch (err) {
        // The send failed — drop the optimistic bubble so the thread tells the
        // truth, and let the caller surface the error.
        if (mounted.current) {
          setMessages((prev) => prev.filter((m) => m !== optimistic));
        }
        throw err;
      } finally {
        if (mounted.current) setSending(false);
      }
    },
    [loadThreads, selectedKey],
  );

  const stop = useCallback(async () => {
    if (!selectedKey) return;
    await api.stopChat(selectedKey);
  }, [selectedKey]);

  const selectedThread = useMemo(
    () => threads.find((thread) => thread.key === selectedKey) ?? null,
    [selectedKey, threads],
  );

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
    messages,
    transcriptLoading,
    sending,
    sendFollowUp,
    stop,
    refresh: loadThreads,
  };
}
