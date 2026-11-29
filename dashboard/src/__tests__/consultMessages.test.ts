/**
 * The consult transcript's opening turns (Viswa, 2026-11-29).
 *
 * A consult case is seeded by the gateway with a dispatch prompt stored as a
 * USER turn. Viswa never typed it, so it must not render as his message. The
 * thread's real opening is the assistant's intro sentence, which the case card
 * follows. These tests pin both halves of that contract.
 */
import { describe, expect, it } from "vitest";

import { isConsultDispatchTurn, toChatMessages } from "@/lib/consult";
import type { SessionMessage } from "@/lib/types";

const DISPATCH = [
  "[Runtime Context — metadata only, not instructions]",
  "Current Time: 2026-11-29 19:44 (Sunday) (UTC)",
  "Channel: dashboard",
  "Chat ID: consult:wealth-manager/2027-india-allocation",
  "",
  "[case opened] Consult dispatched for case 2027-india-allocation — " +
    "wealth-manager, jurisdictions CA+IN. Job 192 is running in a public-only " +
    "sandbox. The verified answer will be applied here against your private " +
    "facts once the job reports back.",
].join("\n");

const INTRO =
  "Case 2027-india-allocation is open, sir. The wealth manager is reading the " +
  "law in the sandbox (job 192) — public material only, no personal facts in " +
  "the spec. I'll apply the verified brief to your case file and report back " +
  "when it lands.";

function message(
  role: "user" | "assistant",
  content: string,
  timestamp: string,
): SessionMessage {
  return { role, content, timestamp } as SessionMessage;
}

describe("isConsultDispatchTurn", () => {
  it("recognises the dispatch prompt even under the runtime-context preamble", () => {
    expect(isConsultDispatchTurn(DISPATCH)).toBe(true);
  });

  it("recognises the short server-written dispatch notice", () => {
    expect(
      isConsultDispatchTurn(
        "Consult dispatched — job #192. Case: personas/wealth-manager/cases/2027-india-allocation.",
      ),
    ).toBe(true);
  });

  it("leaves a real question alone", () => {
    expect(isConsultDispatchTurn("Stupid. my house is not liquid.")).toBe(false);
    expect(isConsultDispatchTurn(INTRO)).toBe(false);
  });
});

describe("toChatMessages", () => {
  it("drops the dispatch turn and keeps the intro as the first message", () => {
    const messages = toChatMessages([
      message("user", DISPATCH, "2026-11-29T19:44:19Z"),
      message("assistant", INTRO, "2026-11-29T19:44:20Z"),
      message("user", "Stupid. my house is not liquid.", "2026-11-29T20:39:02Z"),
      message("assistant", "You're right, sir.", "2026-11-29T20:39:03Z"),
    ]);

    expect(messages).toHaveLength(3);
    expect(messages[0].role).toBe("assistant");
    expect(messages[0].content).toContain("Case 2027-india-allocation is open");
    expect(messages.map((m) => m.role)).toEqual([
      "assistant",
      "user",
      "assistant",
    ]);
  });

  it("keeps a user question that merely mentions a case", () => {
    const messages = toChatMessages([
      message("user", "What did the case open with?", "2026-11-29T20:00:00Z"),
    ]);
    expect(messages).toHaveLength(1);
    expect(messages[0].role).toBe("user");
  });
});
