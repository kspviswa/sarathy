import { useEffect, useState } from "react";

import { AskThreadList } from "@/components/ask/AskThreadList";
import { TabStrip } from "@/components/ui/tab-strip";
import {
  getAskListMode,
  setAskListMode,
  subscribeAskListMode,
  type AskListMode,
} from "@/lib/ask";
import { cn } from "@/lib/utils";

const MODES: { id: AskListMode; label: string }[] = [
  { id: "chats", label: "Chats" },
  { id: "asks", label: "Asks" },
];

/**
 * The Sessions surface — a `Chats / Asks` switch.
 *
 * Complaint #6 was "clubbing history on the same ask tab is ugly and
 * idiotic": the Ask canvas used to carry its own history rail. The history
 * moved here instead, next to the chat history it belongs with.
 *
 * ONE component, so the desktop Sessions tab and the mobile Sessions drawer
 * offer exactly the same two lists.
 *
 * Which list is showing lives in the shared Ask module: the Ask canvas's
 * history button selects the Asks list from there, so the history is one
 * icon away from a cold Ask tab (job 150 §C).
 */
export function SessionsPanel({
  chats,
  onOpenAsk,
  only,
  className,
  testId,
}: {
  /** The chat archive browser — the existing SessionsView content. */
  chats: React.ReactNode;
  /** Open an Ask thread in the Ask canvas. */
  onOpenAsk: (threadId: string) => void;
  /** Just one of the two lists, for a family member who has only one. */
  only?: AskListMode;
  className?: string;
  testId?: string;
}) {
  const [picked, setMode] = useState<AskListMode>(() => getAskListMode());
  const mode = only ?? picked;

  useEffect(() => subscribeAskListMode(() => setMode(getAskListMode())), []);

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)} data-testid={testId}>
      {only ? null : (
        <TabStrip
          tabs={MODES}
          active={mode}
          onSelect={(id) => {
            setAskListMode(id);
            setMode(id);
          }}
          label="Session list"
          testId="sessions-mode-toggle"
          tabTestId={(id) => `sessions-mode-${id}`}
        />
      )}

      <div className="min-h-0 flex-1 overflow-hidden" data-testid="sessions-mode-content">
        {mode === "chats" ? chats : <AskThreadList onOpenThread={onOpenAsk} />}
      </div>
    </div>
  );
}

export default SessionsPanel;
