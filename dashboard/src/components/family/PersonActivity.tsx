import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { AskTurnCard } from "@/components/ask/AskTurnCard";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { readAskTurns, type AskTurn } from "@/lib/ask";
import type { FamilyMember, FamilyThread } from "@/lib/family";
import { cleanRenderedContent } from "@/lib/messageText";
import { relativeTime } from "@/lib/relativeTime";
import { sessionTitle } from "@/lib/sessions";
import { visibleTranscriptMessages } from "@/lib/transcript";
import type { FileNode, SessionInfo, SessionMessage } from "@/lib/types";
import { cn } from "@/lib/utils";

/*
 * What a person did, for the owner to read. Nothing here can change it.
 */

/** Load once per key, with a way to try again. */
function useLoaded<T>(load: () => Promise<T>, key: string | number | null) {
  const [state, setState] = useState<{ key: typeof key; data?: T; error?: string }>({ key });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    load()
      .then((data) => current && setState({ key, data }))
      .catch(
        (err) =>
          current &&
          setState({ key, error: err instanceof Error ? err.message : "The gateway did not answer" }),
      );
    return () => {
      current = false;
    };
    // `load` is a new function each render; `key` says when it loads something else.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { data: state.data, error: state.error, retry };
}

function Waiting({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
      <span>Could not load this: {error}</span>
      <Button size="sm" variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  ) : (
    <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" /> Loading…
    </p>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-2 text-sm text-muted-foreground">{children}</p>;
}

function Row({
  title,
  detail,
  mark,
  testId,
  onOpen,
}: {
  title: string;
  detail: string;
  mark?: string;
  testId: string;
  onOpen: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-testid={testId}
        className="flex min-h-14 w-full items-center gap-3 py-2.5 text-left transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm font-medium">{title}</span>
          <span className="block text-xs text-muted-foreground">{detail}</span>
        </span>
        {mark ? (
          <span className="shrink-0 rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {mark}
          </span>
        ) : null}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}

function Reading({
  back,
  onBack,
  children,
}: {
  back: string;
  onBack: () => void;
  children: ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onBack}
        className="-ml-1.5 mb-4 inline-flex h-9 items-center gap-0.5 rounded-md pr-2 text-sm text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft className="size-5" aria-hidden />
        {back}
      </button>
      {children}
    </div>
  );
}

export function PersonQuestions({
  person,
  isMobile,
}: {
  person: FamilyMember;
  isMobile: boolean;
}) {
  const [open, setOpen] = useState<FamilyThread | null>(null);
  // A new question while this is open brings the list up to date.
  const { data, error, retry } = useLoaded(
    () => api.family.threads(person.id),
    person.lastAsked ?? 0,
  );

  if (open)
    return (
      <Reading back="All questions" onBack={() => setOpen(null)}>
        <Answers person={person} thread={open} isMobile={isMobile} />
      </Reading>
    );
  if (!data) return <Waiting error={error} retry={retry} />;
  if (data.threads.length === 0) return <Empty>{person.name} has not asked anything yet.</Empty>;
  return (
    <ul className="divide-y border-y" data-testid="family-threads">
      {data.threads.map((thread) => (
        <Row
          key={thread.id}
          title={thread.title}
          detail={`${thread.turnCount} ${thread.turnCount === 1 ? "question" : "questions"}, ${relativeTime(thread.updatedAt)}`}
          mark={thread.deleted ? "Deleted" : undefined}
          testId="family-thread"
          onOpen={() => setOpen(thread)}
        />
      ))}
    </ul>
  );
}

function Answers({
  person,
  thread,
  isMobile,
}: {
  person: FamilyMember;
  thread: FamilyThread;
  isMobile: boolean;
}) {
  const { data, error, retry } = useLoaded<AskTurn[]>(
    () => api.family.thread(person.id, thread.id).then((res) => readAskTurns(res.turns)),
    `${thread.id} ${person.lastAsked}`,
  );
  if (!data) return <Waiting error={error} retry={retry} />;
  return (
    <div className="flex flex-col gap-8" data-testid="family-thread-open">
      {data.map((turn) => (
        <AskTurnCard
          key={turn.id}
          turn={turn}
          streaming={false}
          isMobile={isMobile}
          alwaysShowActions
          readOnly
        />
      ))}
    </div>
  );
}

export function PersonChats({ person }: { person: FamilyMember }) {
  const [open, setOpen] = useState<SessionInfo | null>(null);
  const { data, error, retry } = useLoaded(async () => {
    const [live, past] = await Promise.all([
      api.family.chats(person.id),
      api.family.pastChats(person.id),
    ]);
    const all = [...live.sessions, ...past.sessions];
    const when = (s: SessionInfo) => s.updated_at ?? s.created_at ?? "";
    return all.sort((a, b) => when(b).localeCompare(when(a)));
  }, person.id);

  if (open)
    return (
      <Reading back="All chats" onBack={() => setOpen(null)}>
        <Transcript person={person} chat={open} />
      </Reading>
    );
  if (!data) return <Waiting error={error} retry={retry} />;
  if (data.length === 0) return <Empty>{person.name} has not chatted yet.</Empty>;
  return (
    <ul className="divide-y border-y" data-testid="family-chats">
      {data.map((chat) => (
        <Row
          key={chat.id ?? chat.key}
          title={chat.topic || chat.preview ? sessionTitle(chat) : "Current chat"}
          detail={relativeTime(chat.updated_at ?? chat.created_at)}
          testId="family-chat"
          onOpen={() => setOpen(chat)}
        />
      ))}
    </ul>
  );
}

function Transcript({ person, chat }: { person: FamilyMember; chat: SessionInfo }) {
  const { data, error, retry } = useLoaded<{ messages: SessionMessage[] }>(
    () =>
      chat.id ? api.family.pastChat(person.id, chat.id) : api.family.chat(person.id, chat.key),
    chat.id ?? chat.key,
  );
  if (!data) return <Waiting error={error} retry={retry} />;
  const messages = visibleTranscriptMessages(data.messages);
  if (messages.length === 0) return <Empty>Nothing was said in this chat.</Empty>;
  return (
    <div className="flex flex-col gap-4 text-[15px] leading-relaxed">
      {messages.map((m, i) => (
        <div
          key={i}
          className={cn(
            m.role === "user"
              ? "max-w-[82%] self-end rounded-[1.25rem] bg-primary px-4 py-2.5 text-primary-foreground"
              : "max-w-full self-start",
          )}
        >
          <MarkdownBubble content={cleanRenderedContent(m.content)} onPrimary={m.role === "user"} />
          {m.media?.length ? (
            <p className="mt-1 text-xs opacity-80">
              {m.media.length === 1 ? "1 attachment" : `${m.media.length} attachments`}
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Every file with its folder in front: a person has few, so a tree is no help. */
function flat(nodes: FileNode[]): FileNode[] {
  return nodes.flatMap((n) => (n.type === "dir" ? flat(n.children ?? []) : [n]));
}

function fileSize(bytes = 0): string {
  if (bytes < 1024) return `${bytes} bytes`;
  return bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function PersonFiles({ person }: { person: FamilyMember }) {
  const [open, setOpen] = useState<FileNode | null>(null);
  const { data, error, retry } = useLoaded(() => api.family.files(person.id), person.id);

  if (open)
    return (
      <Reading back="All files" onBack={() => setOpen(null)}>
        <h3 className="mb-3 break-all text-base font-semibold">{open.path}</h3>
        <FileText person={person} path={open.path} />
      </Reading>
    );
  if (!data) return <Waiting error={error} retry={retry} />;
  const files = flat(data.tree);
  if (files.length === 0) return <Empty>{person.name} has no files yet.</Empty>;
  return (
    <ul className="divide-y border-y" data-testid="family-files">
      {files.map((file) => (
        <Row
          key={file.path}
          title={file.path}
          detail={fileSize(file.size)}
          testId="family-file"
          onOpen={() => setOpen(file)}
        />
      ))}
    </ul>
  );
}

function FileText({ person, path }: { person: FamilyMember; path: string }) {
  const { data, error, retry } = useLoaded(() => api.family.file(person.id, path), path);
  if (!data) return <Waiting error={error} retry={retry} />;
  return /\.(md|markdown)$/i.test(path) ? (
    <MarkdownBubble content={data.content} />
  ) : (
    <pre className="overflow-x-auto rounded-lg bg-muted p-4 text-[13px]">{data.content}</pre>
  );
}
