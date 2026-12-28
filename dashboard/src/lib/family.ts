import type { NavSection } from "./navigation";
import type { AskTurn } from "./ask";

/** The tabs that can be given to a family member, as the gateway names them. */
export type FamilyTab = "ask" | "chat" | "voice" | "sessions" | "files" | "jobs";

/** The family member using this device. The owner has none. */
export interface Person {
  id: string;
  name: string;
  tabs: FamilyTab[];
  paused: boolean;
}

/** A family member as the owner sees them. */
export interface FamilyMember extends Person {
  city: string;
  note: string;
  /** Questions a day; 0 is no limit. */
  dailyLimit: number;
  usedToday: number;
  questions: number;
  lastAsked: number | null;
  devices: { id: string; name: string; lastSeen: number | null }[];
}

export type FamilyChange = Partial<
  Pick<FamilyMember, "name" | "city" | "note" | "tabs" | "dailyLimit" | "paused">
>;

export interface FamilyThread {
  id: string;
  title: string;
  updatedAt: number;
  turnCount: number;
  /** They deleted it. Only the owner still sees it. */
  deleted: boolean;
}

export interface FamilyThreadDetail {
  thread: FamilyThread;
  turns: AskTurn[];
}

/** What each switch gives, in the owner's words. */
export const TAB_INFO: Record<FamilyTab, { label: string; gives: string }> = {
  ask: { label: "Ask", gives: "Questions answered from the web, with their own history" },
  chat: { label: "Chat", gives: "Chats with Sarathy, which remembers things about them" },
  voice: { label: "Voice", gives: "The same as Chat, spoken" },
  sessions: { label: "Sessions", gives: "Their own past chats" },
  files: { label: "Files", gives: "A folder of their own" },
  jobs: { label: "Jobs", gives: "Your jobs, to look at only" },
};

/** The places a family member can go. The owner's shells list their own. */
export function sectionsOf(person: Person): { id: NavSection; label: string }[] {
  const has = (tab: FamilyTab) => person.tabs.includes(tab);
  const sections: { id: NavSection; label: string }[] = [];
  for (const tab of ["ask", "chat", "voice"] as const) {
    if (has(tab)) sections.push({ id: tab, label: TAB_INFO[tab].label });
  }
  // Questions already asked belong to Ask, with or without the Sessions tab.
  if (has("ask") || has("sessions")) sections.push({ id: "sessions", label: "History" });
  if (has("files")) sections.push({ id: "files", label: "Files" });
  if (has("jobs")) sections.push({ id: "jobs", label: "Jobs" });
  return sections;
}

/** Which history a person has, when it is only one of the two. */
export function historyOnly(person: Person | null): "asks" | "chats" | undefined {
  if (!person) return undefined;
  if (!person.tabs.includes("sessions")) return "asks";
  return person.tabs.includes("ask") ? undefined : "chats";
}

/** The code sits after the `#`, so it is never sent to a server or into its log. */
export function inviteLink(code: string, origin = window.location.origin): string {
  return `${origin}/#join=${code}`;
}

/** The invite code in an address or in pasted text, if there is one. */
export function inviteCode(text: string): string | null {
  return /#join=([\w-]{8,})/.exec(text)?.[1] ?? null;
}

/** What to call this device in the owner's list. */
export function guessDeviceName(ua = navigator.userAgent, touch = navigator.maxTouchPoints): string {
  if (/iPhone/.test(ua)) return "iPhone";
  // An iPad says it is a Mac, but a Mac has no touch screen.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch > 1)) return "iPad";
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? "Android phone" : "Android tablet";
  if (/Macintosh/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "Windows PC";
  return "Device";
}
