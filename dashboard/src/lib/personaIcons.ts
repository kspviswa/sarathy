import {
  Briefcase,
  Compass,
  Receipt,
  Stethoscope,
  TrendingUp,
  UserRound,
  type LucideIcon,
} from "lucide-react";

const PERSONA_ICONS: Record<string, LucideIcon> = {
  receipt: Receipt,
  stethoscope: Stethoscope,
  "trending-up": TrendingUp,
  compass: Compass,
  briefcase: Briefcase,
  "user-round": UserRound,
};

export function personaIcon(name: string | undefined | null): LucideIcon {
  if (!name) return UserRound;
  return PERSONA_ICONS[name.toLowerCase()] ?? UserRound;
}
