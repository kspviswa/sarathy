import {
  AudioLines,
  Folder,
  History,
  House,
  ListChecks,
  MessageCircle,
  Settings,
  Telescope,
  UsersRound,
  type LucideIcon,
} from "lucide-react";

import type { NavSection } from "@/lib/navigation";

/**
 * One icon per section, the same wherever the section is named. Each says what
 * the section is for and none looks like its neighbour: Chat and Consult used to
 * be two speech bubbles, and Voice shared its microphone with dictation.
 */
export const SECTION_ICONS: Record<NavSection, LucideIcon> = {
  chat: MessageCircle,
  ask: Telescope,
  consult: UsersRound,
  voice: AudioLines,
  sessions: History,
  files: Folder,
  jobs: ListChecks,
  family: House,
  settings: Settings,
};
