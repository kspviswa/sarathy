import { cleanRenderedContent } from "@/lib/messageText";

/**
 * Work that ends in the background wakes Sarathy with a message written by the
 * gateway. It is stored as a "user" turn, so the transcript used to show it, with
 * its instructions to the model, as if the person had typed it.
 *
 * Written by `ChannelManager._init_clients` and `SubagentManager._announce_result`.
 */
export interface AutomaticTurnInfo {
  text: string;
  ok: boolean;
}

const CLIENT = /^\[Work on a client ended\] (\S+) on (\S+), ID \S+, state ([\w-]+)\. Read it with node_job/;
const SUBAGENT = /^\[Subagent '(.+)' (completed successfully|failed)\]\n\nTask: /;

const ENDINGS: Record<string, string> = {
  completed: "finished",
  failed: "failed",
  canceled: "was stopped",
};

export function automaticTurn(role: string, content: string): AutomaticTurnInfo | null {
  if (role !== "user" || !/\[(Work on a client|Subagent)/.test(content)) return null;
  const text = cleanRenderedContent(content);

  const client = CLIENT.exec(text);
  if (client) {
    const [, tool, node, state] = client;
    return {
      text: `${tool} on ${node} ${ENDINGS[state] ?? `ended (${state})`}`,
      ok: state === "completed",
    };
  }
  const subagent = SUBAGENT.exec(text);
  if (subagent) {
    const ok = subagent[2] !== "failed";
    return { text: `Background task "${subagent[1]}" ${ok ? "finished" : "failed"}`, ok };
  }
  return null;
}
