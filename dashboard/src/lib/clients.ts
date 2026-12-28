import type { Tone } from "@/components/StatusMark";
import type { ClientInfo, ClientPlatform, ClientWork } from "./types";

/**
 * Wording and ordering for Settings, Clients. Both shells render the same
 * `<ClientsPanel>`; the parts worth testing on their own live here.
 */

const PLATFORMS: Record<string, string> = {
  darwin: "macOS",
  linux: "Linux",
  windows: "Windows",
};

const ARCHS: Record<string, string> = {
  arm64: "64-bit ARM",
  amd64: "64-bit Intel or AMD",
};

/** "macOS, 64-bit ARM", leaving out whatever the machine did not say. */
export function describeMachine(client: ClientPlatform): string {
  return [
    PLATFORMS[client.platform] ?? client.platform,
    ARCHS[client.arch] ?? client.arch,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The address a machine gives to `sc pair`. Under /ws, so a proxy that already passes the
 *  dashboard's own connection on needs nothing more. */
export function gatewayAddress(
  location: Pick<Location, "protocol" | "host"> = window.location,
): string {
  return `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/sc`;
}

/** Accepted machines first, then online before offline, then by name. */
export function sortClients(clients: ClientInfo[]): ClientInfo[] {
  const rank = (c: ClientInfo) => (c.status !== "accepted" ? 2 : c.online ? 0 : 1);
  return [...clients].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

const WORK: Record<string, { label: string; tone: Tone }> = {
  submitted: { label: "Sent", tone: "busy" },
  running: { label: "Running", tone: "busy" },
  "input-required": { label: "Waiting for approval on the machine", tone: "attention" },
  completed: { label: "Completed", tone: "good" },
  failed: { label: "Failed", tone: "bad" },
  canceled: { label: "Stopped", tone: "quiet" },
};

/** Why the machine did not do it, for the reasons its owner can act on. */
const REASONS: Record<string, string> = {
  denied: "Denied by its owner",
  expired: "Nobody approved it in time",
  disabled: "Tool is turned off there",
  scope_violation: "Outside the allowed folders",
  busy: "Machine was busy",
};

export function workState(work: Pick<ClientWork, "state" | "code">): {
  label: string;
  tone: Tone;
} {
  const known = WORK[work.state] ?? { label: work.state, tone: "quiet" as Tone };
  const reason = work.state === "failed" && work.code ? REASONS[work.code] : undefined;
  return reason ? { ...known, label: reason } : known;
}
