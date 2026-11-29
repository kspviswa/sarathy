import { AlertCircle, ArrowLeft, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { ConsultAnswer } from "@/components/ConsultAnswer";
import { PersonaBadge } from "@/components/PersonaBadge";
import { Button } from "@/components/ui/button";
import {
  consultThreadTitle,
  fallbackPersonaIdentity,
} from "@/lib/consult";
import type { Quote } from "@/lib/quotes";
import type {
  ConsultBrief,
  ConsultCaseDetail,
  ConsultThreadGroup,
} from "@/lib/types";
import type { ChatMessage } from "@/views/ChatView";
import { cn } from "@/lib/utils";

export interface ConsultChatProps {
  messages: ChatMessage[];
  streaming: boolean;
  loading: boolean;
  onSend: (
    content: string,
    media?: string[],
    replyTo?: string | null,
    replyToContent?: string,
    quotes?: Quote[],
  ) => Promise<void>;
  onStop: () => Promise<void>;
  onNewConsult: () => void;
  onOpenFile: (path: string) => void;
  /**
   * The case answer, rendered at the bottom of the transcript so it scrolls
   * with the thread — the consult home Viswa asked for. The chat shell decides
   * where to place it (after the message list, inside the same scroll area).
   */
  footer?: ReactNode;
}

export function ConsultSurface({
  variant,
  groups,
  error,
  selectedKey,
  onSelect,
  detail,
  detailLoading,
  brief,
  briefLoading,
  messages,
  transcriptLoading,
  sending,
  onSend,
  onStop,
  onOpenFiles,
  onNewConsult,
  renderChat,
}: {
  variant: "desktop" | "mobile";
  groups: ConsultThreadGroup[];
  error: string | null;
  selectedKey: string | null;
  onSelect: (key: string | null) => void;
  detail: ConsultCaseDetail | null;
  detailLoading: boolean;
  brief: ConsultBrief | null;
  briefLoading: boolean;
  messages: ChatMessage[];
  transcriptLoading: boolean;
  sending: boolean;
  onSend: ConsultChatProps["onSend"];
  onStop: () => Promise<void>;
  onOpenFiles: (path: string) => void;
  onNewConsult: () => void;
  renderChat: (props: ConsultChatProps) => ReactNode;
}) {
  const isMobile = variant === "mobile";
  const selected = groups
    .flatMap((group) => group.threads)
    .find((thread) => thread.key === selectedKey) ?? null;

  const back = (
    <Button
      variant="ghost"
      size="sm"
      data-testid="consult-back"
      onClick={() => onSelect(null)}
      className="shrink-0"
    >
      <ArrowLeft className="size-4" />
      <span className="hidden sm:inline">All cases</span>
    </Button>
  );

  const newConsult = (
    <Button
      variant="outline"
      size="sm"
      data-testid="consult-new"
      onClick={onNewConsult}
      className="shrink-0"
    >
      <Plus className="size-4" />
      <span className="hidden sm:inline">New consult</span>
    </Button>
  );

  const list = error ? (
    <div
      data-testid="consult-error"
      className="flex items-start gap-2 px-3 py-3 text-xs text-destructive"
    >
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      {error}
    </div>
  ) : groups.length === 0 ? (
    <div data-testid="consult-empty" className="px-4 py-8 text-sm text-muted-foreground">
      Consult threads appear when Sarathy delegates research for a case.
    </div>
  ) : (
    <div data-testid="consult-thread-list" className="flex flex-col gap-3 p-2">
      {groups.map((group) => {
        const persona = group.personaMeta ?? fallbackPersonaIdentity(group.persona);
        const header = (
          <PersonaBadge
            persona={persona}
            variant="header"
            caseCount={group.threads.length}
            testId="consult-persona-header"
          />
        );
        return (
          <section key={group.persona} data-testid="consult-thread-group">
            <div
              className={cn(
                "min-w-0 px-2 py-1.5",
                isMobile && "sticky top-0 z-10 bg-background/95 backdrop-blur",
              )}
            >
              {header}
            </div>
            <div className="flex flex-col gap-1">
              {group.threads.map((thread) => (
                <button
                  key={thread.key}
                  data-testid="consult-thread"
                  data-key={thread.key}
                  onClick={() => onSelect(thread.key)}
                  className={cn(
                    "flex w-full min-w-0 flex-col gap-1 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent",
                    thread.key === selectedKey && "bg-accent text-accent-foreground",
                  )}
                >
                  <span className="truncate text-sm font-medium">
                    {consultThreadTitle(thread)}
                  </span>
                  <PersonaBadge
                    persona={persona}
                    variant="chip"
                    testId="consult-thread-persona"
                  />
                  <span className="truncate text-xs text-muted-foreground">
                    {thread.topic || thread.preview || thread.updated_at || thread.key}
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );

  const answer = (
    <ConsultAnswer
      thread={selected}
      detail={detail}
      brief={brief}
      loading={detailLoading || briefLoading}
      onOpenFile={onOpenFiles}
    />
  );

  const main = selectedKey ? (
    <div className="flex min-h-0 flex-1 flex-col">
      {isMobile && <div className="border-b px-2 py-1">{back}</div>}
      {renderChat({
        messages,
        streaming: sending,
        loading: transcriptLoading,
        onSend,
        onStop,
        onNewConsult,
        onOpenFile: onOpenFiles,
        footer: answer,
      })}
    </div>
  ) : (
    <div data-testid="consult-thread-placeholder" className="flex flex-1 items-center justify-center px-6 text-center text-sm text-muted-foreground">
      {groups.length === 0
        ? "Consult threads appear when Sarathy delegates research for a case."
        : "Select a case to read its thread."}
    </div>
  );

  return (
    <div
      data-testid="consult-view"
      className={cn(
        "flex min-h-0",
        isMobile ? "h-full flex-col overflow-y-auto" : "h-full flex-row",
      )}
    >
      {(!isMobile || !selectedKey) && (
        <aside
          data-testid="consult-thread-rail"
          className={cn(
            "min-h-0",
            isMobile
              ? "w-full overflow-visible"
              : "w-72 shrink-0 overflow-y-auto border-r",
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
            <span className="text-sm font-semibold">Consult threads</span>
            {!isMobile && newConsult}
          </div>
          {list}
        </aside>
      )}
      <div data-testid="consult-main" className="flex min-w-0 flex-1 flex-col">
        {isMobile && <div className="border-b px-2 py-1">{newConsult}</div>}
        {main}
      </div>
    </div>
  );
}
