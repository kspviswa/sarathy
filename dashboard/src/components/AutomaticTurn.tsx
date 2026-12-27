import { StatusMark } from "@/components/StatusMark";
import type { AutomaticTurnInfo } from "@/lib/automaticTurn";

/** Stands in for a turn that woke Sarathy up without anybody typing. */
export function AutomaticTurn({ turn }: { turn: AutomaticTurnInfo }) {
  return (
    <div className="flex justify-center py-1" data-testid="automatic-turn">
      <StatusMark tone={turn.ok ? "good" : "bad"} className="whitespace-normal text-muted-foreground">
        {turn.text}
      </StatusMark>
    </div>
  );
}
