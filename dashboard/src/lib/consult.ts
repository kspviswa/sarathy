import type { ChatMessage } from "@/views/ChatView";
import type {
  ConsultSource,
  ConsultThread,
  ConsultThreadGroup,
  PersonaIdentity,
  SessionMessage,
} from "@/lib/types";
import { cleanRenderedContent } from "@/lib/messageText";

export function parseConsultKey(key: string | null | undefined): {
  persona: string;
  caseId: string;
} | null {
  if (!key) return null;
  const [prefix, rest] = key.split(":", 2);
  if (prefix !== "consult" || !rest) return null;
  const [persona, caseId] = rest.split("/", 2);
  if (!persona || !caseId) return null;
  return { persona, caseId };
}

export function consultKey(persona: string, caseId: string): string {
  return `consult:${persona}/${caseId}`;
}

export function groupConsultThreads(threads: ConsultThread[]): ConsultThreadGroup[] {
  const byPersona = new Map<string, ConsultThread[]>();
  for (const thread of threads) {
    const list = byPersona.get(thread.persona) ?? [];
    list.push(thread);
    byPersona.set(thread.persona, list);
  }
  return Array.from(byPersona, ([persona, group]) => ({
    persona,
    threads: group.sort(
      (a, b) => (b.updated_at ?? "").localeCompare(a.updated_at ?? ""),
    ),
  })).sort((a, b) => a.persona.localeCompare(b.persona));
}

/**
 * A consult "dispatch" turn is the gateway's own bookkeeping — the prompt that
 * woke the agent for a case, or the notice that a job was dispatched. It is
 * stored as a USER turn, but the person never typed it (Viswa, 2026-11-29):
 * seeing it as his own bubble is a lie about the transcript. The case's real
 * opening is the assistant's intro message that follows it, so the dispatch
 * turn is dropped at render time — the stored session is untouched.
 */
const CONSULT_DISPATCH_TURN =
  /^(?:\[case opened\]|\[consult follow-up\]|consult dispatched\b|\[case opened\]\s*consult dispatched\b)/i;

export function isConsultDispatchTurn(content: string): boolean {
  return CONSULT_DISPATCH_TURN.test(cleanRenderedContent(content).trim());
}

export function toChatMessages(messages: SessionMessage[]): ChatMessage[] {
  return messages
    .filter(
      (message) =>
        !(message.role === "user" && isConsultDispatchTurn(message.content)),
    )
    .map((message, index) => ({
      role: message.role === "user" ? "user" : "assistant",
      content: message.content,
      timestamp: message.timestamp,
      turnId: message.turn_id,
      media: message.media,
      quotes: message.quotes as ChatMessage["quotes"],
      bubbleId: message.turn_id ?? `${message.timestamp ?? ""}-${index}`,
    }));
}

/**
 * Strip a leading YAML frontmatter block from a markdown document.
 *
 * `answer.md` opens with a `---` … `---` block carrying case metadata
 * (case, persona, job, artifacts). That block is machine bookkeeping — it must
 * never render as the opening of the answer (Viswa, 2026-11-30: "the entire
 * case history pasted again"). Only a block at the very start is stripped; a
 * `---` horizontal rule later in the body is left untouched.
 */
export function stripFrontmatter(markdown: string): string {
  const text = markdown ?? "";
  const match = /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/.exec(text);
  if (!match) return text;
  return text.slice(match[0].length);
}

export function consultThreadTitle(thread: ConsultThread): string {
  return thread.case?.title || thread.topic || thread.case_id;
}

export function consultArtifactCount(
  detail: { advice: string[]; sourcesCount: number } | null,
): number {
  if (!detail) return 0;
  return detail.advice.length + detail.sourcesCount;
}

export function consultCaseDirectory(thread: ConsultThread): string {
  return `personas/${thread.persona}/cases/${thread.case_id}`;
}

/**
 * Parse `sources.jsonl` — one JSON object per line. Malformed lines are
 * skipped rather than failing the whole brief: a truncated final line should
 * cost one citation, not the evidence panel.
 */
export function parseConsultSources(raw: string): ConsultSource[] {
  const sources: ConsultSource[] = [];
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        sources.push(parsed as ConsultSource);
      }
    } catch {
      // A malformed line is not fatal — keep the citations we can read.
    }
  }
  return sources;
}

export function fallbackPersonaIdentity(slug: string): PersonaIdentity {
  return {
    name: slug
      .replace(/-/g, " ")
      .replace(/\b\w/g, (char) => char.toUpperCase()),
    class: "advisor",
    icon: "user-round",
  };
}

export function personaSentence(tone: string | undefined | null): string {
  const text = (tone ?? "").trim();
  if (!text) return "";
  return text.split(/(?<=[.!?])\s+/)[0]?.trim() ?? text;
}

/**
 * The picker only seeds a prompt. It never creates a consult thread —
 * thread creation stays job-driven in backend.py `resolve_consult_session`.
 */
export function consultSeedPrompt(persona: { name: string; slug: string }): string {
  return `Start a new consult for ${persona.name} (${persona.slug}): what should I ask next?`;
}
