import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: {
    consultThreads: vi.fn(),
    consultCase: vi.fn(),
    consultCreate: vi.fn(),
    consultFollowup: vi.fn(),
    personas: vi.fn(),
    session: vi.fn(),
    sendChatFull: vi.fn(),
    stopChat: vi.fn(),
    sessions: vi.fn(),
    sessionFooter: vi.fn(),
    commands: vi.fn(),
    readFile: vi.fn(),
  },
}));

type ChatProps = {
  messages: { content: string }[];
  leading: ReactNode;
  leadingAfterFirst?: boolean;
  onSend: (
    content: string,
    media?: string[],
    replyTo?: string | null,
    replyToContent?: string,
    quotes?: { text: string; source_role?: string }[],
  ) => Promise<void> | void;
  onNewChat: () => void;
};

/**
 * Mirrors the real ChatView's placement rule: `leading` renders above the first
 * message, or after it when `leadingAfterFirst` is set. The mock must honour it
 * or the ordering assertion would prove nothing about production. Defined
 * inside each factory because `vi.mock` is hoisted above module scope.
 */
vi.mock("@/views/ChatView", () => ({
  ChatView: ({ messages, leading, leadingAfterFirst, onSend, onNewChat }: ChatProps) => {
    const leadingIndex = leadingAfterFirst && messages.length > 0 ? 1 : 0;
    return (
      <div data-testid="desktop-chat">
        <div className="overflow-y-auto" data-testid="desktop-transcript">
          {leadingIndex === 0 ? leading : null}
          {messages.map((message, index) => (
            <div key={index} data-testid="transcript-row">
              {leadingIndex === index ? leading : null}
              {message.content}
            </div>
          ))}
          {leadingIndex === messages.length && messages.length > 0 ? leading : null}
        </div>
        <button
          data-testid="desktop-send"
          onClick={() =>
            void onSend("follow-up", [], null, "prior answer", [
              { text: "prior answer", source_role: "assistant" },
            ])
          }
        >
          Send quote
        </button>
        <button data-testid="desktop-chat-new" onClick={onNewChat}>
          Chat new
        </button>
      </div>
    );
  },
}));

vi.mock("@/mobile/ChatView", () => ({
  ChatView: ({ messages, leading, leadingAfterFirst, onSend, onNewChat }: ChatProps) => {
    const leadingIndex = leadingAfterFirst && messages.length > 0 ? 1 : 0;
    return (
      <div data-testid="mobile-chat">
        <div className="overflow-y-auto" data-testid="mobile-transcript">
          {leadingIndex === 0 ? leading : null}
          {messages.map((message, index) => (
            <div key={index} data-testid="transcript-row">
              {leadingIndex === index ? leading : null}
              {message.content}
            </div>
          ))}
          {leadingIndex === messages.length && messages.length > 0 ? leading : null}
        </div>
        <button
          data-testid="mobile-send"
          onClick={() =>
            void onSend("follow-up", [], null, "prior answer", [
              { text: "prior answer", source_role: "assistant" },
            ])
          }
        >
          Send quote
        </button>
        <button data-testid="mobile-chat-new" onClick={onNewChat}>
          Chat new
        </button>
      </div>
    );
  },
}));

import { ConsultView as DesktopConsultView } from "@/views/ConsultView";
import { ConsultView as MobileConsultView } from "@/mobile/ConsultView";
import { api } from "@/lib/api";

const KEY = "consult:cross-border-tax/2027-departure";
const QUESTION = "What must we do before leaving Canada, verbatim, in 2027?";
const threads = [
  {
    key: KEY,
    persona: "cross-border-tax",
    case_id: "2027-departure",
    topic: "Canada departure",
    updated_at: "2026-11-29T10:00:00Z",
    messageCount: 2,
    preview: "What are the exit steps?",
    case: {
      case_id: "2027-departure",
      persona: "cross-border-tax",
      title: "Canada departure",
      status: "open",
      opened: "2026-11-29",
      jurisdictions: ["CA", "IN"],
    },
  },
  {
    key: "consult:privacy/2026-audit",
    persona: "privacy",
    case_id: "2026-audit",
    topic: "Vendor audit",
    updated_at: "2026-11-28T10:00:00Z",
    messageCount: 1,
    preview: "Check vendor DPA",
    case: null,
  },
];

const threadGroups = [
  {
    persona: "cross-border-tax",
    personaMeta: { name: "Cross-Border Tax", class: "advisor", icon: "receipt" },
    threads: [threads[0]],
  },
  {
    persona: "privacy",
    personaMeta: { name: "Privacy", class: "campaign", icon: "compass" },
    threads: [threads[1]],
  },
];

const priorMessages = [
  {
    // The gateway's own dispatch prompt — stored as a user turn, never typed by
    // Viswa. It must NOT render as a user bubble (Viswa, 2026-11-29).
    role: "user",
    content:
      "[Runtime Context — metadata only, not instructions]\n" +
      "Current Time: 2026-11-29 09:58 (Sunday) (UTC)\n" +
      "Channel: dashboard\n" +
      "Chat ID: consult:cross-border-tax/2027-departure\n\n" +
      "[case opened] Consult dispatched for case 2027-departure — " +
      "cross-border-tax, jurisdictions CA+IN. Job 4142 is running in a " +
      "public-only sandbox.",
    timestamp: "2026-11-29T09:58:00Z",
    turn_id: "turn-dispatch",
  },
  {
    // The real opening of the thread: the intro sentence, first thing read.
    role: "assistant",
    content:
      "Case 2027-departure is open, sir. The cross-border tax advisor is " +
      "researching in a public-only sandbox (job 4142) — public material only, " +
      "no personal facts in the spec. Come back soon for more updates.",
    timestamp: "2026-11-29T09:59:00Z",
    turn_id: "turn-intro",
  },
  {
    role: "user",
    content: "What should we do before leaving Canada?",
    timestamp: "2026-11-29T10:00:00Z",
    turn_id: "turn-2",
  },
  {
    role: "assistant",
    content: "File the departure return and confirm residency dates.",
    timestamp: "2026-11-29T10:01:00Z",
    turn_id: "turn-2",
  },
];

const detail = {
  case: { ...threads[0].case, question: QUESTION },
  advice: ["2026-11-29.md"],
  sourcesCount: 2,
  casePath: "personas/cross-border-tax/cases/2027-departure",
  job: {
    id: 4142,
    status: "running",
    title: "CONSULT: What must we do before leaving Canada",
    created_at: "2026-11-29T10:01:00Z",
    updated_at: "2026-11-29T10:02:00Z",
  },
  artifacts: [
    {
      kind: "agent",
      label: "Research artifact",
      path: "jobs/consult/4142/out/artifact.md",
    },
    {
      kind: "synthesized",
      label: "Verified brief",
      path: "advice/4142-verified-brief.md",
    },
    {
      kind: "sources",
      label: "Sources",
      path: "sources.jsonl",
    },
  ],
};

function configureApi() {
  vi.mocked(api.consultThreads).mockResolvedValue({ threads, groups: threadGroups });
  vi.mocked(api.consultCase).mockResolvedValue(detail as never);
  vi.mocked(api.session).mockResolvedValue({
    messages: priorMessages,
    turn: { active: false },
  } as never);
  vi.mocked(api.consultCreate).mockResolvedValue({
    key: "consult:privacy/2026-new-case",
    caseId: "2026-new-case",
    jobId: 5151,
    casePath: "personas/privacy/cases/2026-new-case",
  });
  vi.mocked(api.consultFollowup).mockResolvedValue({
    mode: "inline",
    answer: "Here is the inline follow-up answer.",
    path: "personas/cross-border-tax/cases/2027-departure/advice/2026-11-29-followup-1.md",
  });
  vi.mocked(api.personas).mockResolvedValue({
    personas: [
      {
        slug: "cross-border-tax",
        name: "Cross-Border Tax",
        class: "advisor",
        icon: "receipt",
        tone: "Precise cross-border guidance.",
      },
    ],
  } as never);
  vi.mocked(api.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith("/advice/2026-11-29.md")) {
      return { path, content: "# Departure brief\n\nFile the **departure return** first." };
    }
    if (path.endsWith("/answer.md")) {
      return {
        path,
        content: "# What this means\n\nFile the **departure return** first [1].",
      };
    }
    if (path.endsWith("/sources.jsonl")) {
      return {
        path,
        content:
          '{"id":"S1","title":"CRA departure guide","authority":"Canada Revenue Agency","url":"https://canada.ca/departure"}\n',
      };
    }
    if (path === "jobs/consult/4142/out/artifact.md") {
      return { path, content: "# Agent output\n\nResearch artifact content." };
    }
    if (path.endsWith("4142-verified-brief.md")) {
      return { path, content: "# Verified brief\n\nSynthesized content." };
    }
    return { path, content: "" };
  });
  vi.mocked(api.stopChat).mockResolvedValue({ ok: true });
}

async function openDesktopCase() {
  render(<DesktopConsultView onOpenFiles={vi.fn()} />);
  expect(await screen.findAllByTestId("consult-thread")).toHaveLength(2);
  fireEvent.click(screen.getAllByTestId("consult-thread")[0]);
  expect(await screen.findByTestId("desktop-chat")).toBeInTheDocument();
}

beforeEach(() => {
  vi.resetAllMocks();
  configureApi();
});

describe("Consult tab — both shells", () => {
  it("renders one scroll pane with the intro and answer as turn zero", async () => {
    await openDesktopCase();

    expect(screen.queryByTestId("consult-answer-pane")).not.toBeInTheDocument();
    const main = screen.getByTestId("consult-main");
    expect(main.querySelectorAll(".overflow-y-auto")).toHaveLength(1);
    const transcript = screen.getByTestId("desktop-transcript");
    expect(within(transcript).getByTestId("consult-intro")).toBeInTheDocument();
    expect(within(transcript).getByTestId("consult-answer")).toBeInTheDocument();
    expect(within(transcript).queryByTestId("consult-answer-pane")).toBeNull();
    expect(screen.queryByTestId("greeting-state")).not.toBeInTheDocument();

    const rows = within(transcript).getAllByRole("row");
    expect(rows.map((row) => row.textContent)).toEqual(
      expect.arrayContaining([
        expect.stringContaining("Opened"),
        expect.stringContaining("Persona"),
        expect.stringContaining(QUESTION),
        expect.stringContaining("#4142"),
        expect.stringContaining("running"),
      ]),
    );
    expect(screen.getByTestId("consult-case-summary")).toHaveTextContent("Canada departure");
    expect(
      screen.getByText("File the departure return and confirm residency dates."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("consult-answer-toggle")).not.toBeInTheDocument();
  });

  it("opens with the intro sentence, then the case card, and hides the dispatch turn", async () => {
    await openDesktopCase();
    const transcript = screen.getByTestId("desktop-transcript");

    // The dispatch prompt is gateway bookkeeping — it must never read as a
    // message Viswa typed.
    expect(transcript.textContent).not.toContain("[case opened]");
    expect(transcript.textContent).not.toContain("Consult dispatched");

    const rows = within(transcript).getAllByTestId("transcript-row");
    // Row 0 is the intro sentence; the card follows it, not the other way round.
    expect(rows[0].textContent).toContain("Case 2027-departure is open, sir.");
    expect(within(rows[0]).queryByTestId("consult-intro")).toBeNull();
    expect(within(rows[1]).getByTestId("consult-intro")).toBeInTheDocument();
    expect(within(rows[1]).getByTestId("consult-answer")).toBeInTheDocument();
    // The follow-up Q&A stays below the card.
    expect(rows[1].textContent).toContain("What should we do before leaving Canada?");
    expect(rows[2].textContent).toContain(
      "File the departure return and confirm residency dates.",
    );
  });

  it("restores a deep-linked thread without a manual click", async () => {
    render(<DesktopConsultView initialThreadKey={KEY} onOpenFiles={vi.fn()} />);
    expect(await screen.findByTestId("desktop-chat")).toBeInTheDocument();
    expect(api.consultThreads).toHaveBeenCalled();
    expect(api.session).toHaveBeenCalledWith(KEY);
    expect(screen.getByTestId("consult-case-summary")).toHaveTextContent("Canada departure");
  });

  it("renders markdown, citations and sources in the in-thread answer", async () => {
    await openDesktopCase();
    await waitFor(() =>
      expect(api.readFile).toHaveBeenCalledWith(`${detail.casePath}/answer.md`),
    );
    const answer = await screen.findByTestId("consult-answer-markdown");
    expect(within(answer).getByText("departure return").tagName).toBe("STRONG");
    expect(within(answer).getByTestId("consult-citation-1")).toHaveAttribute(
      "href",
      "https://canada.ca/departure",
    );
    expect(screen.getByTestId("consult-sources")).toHaveTextContent("Sources (1)");
  });

  it("opens artifacts inline in a modal with the right tabs", async () => {
    await openDesktopCase();
    fireEvent.click(await screen.findByTestId("consult-artifacts-button"));
    const modal = await screen.findByTestId("consult-artifacts-modal");
    expect(within(modal).getByTestId("consult-artifacts-tab-agent")).toBeInTheDocument();
    expect(within(modal).getByTestId("consult-artifacts-tab-synthesized")).toBeInTheDocument();
    expect(within(modal).getByTestId("consult-artifacts-tab-sources")).toBeInTheDocument();

    const items = within(modal).getAllByTestId("consult-artifact-item");
    fireEvent.click(items[0]);
    expect(await within(modal).findByTestId("consult-artifacts-content")).toHaveTextContent(
      "Research artifact content.",
    );
    expect(api.readFile).toHaveBeenCalledWith("jobs/consult/4142/out/artifact.md");
  });

  it("hides the Artifacts button when the manifest is empty", async () => {
    vi.mocked(api.consultCase).mockResolvedValue({ ...detail, artifacts: [] } as never);
    await openDesktopCase();
    await screen.findByTestId("consult-answer");
    expect(screen.queryByTestId("consult-artifacts-button")).not.toBeInTheDocument();
  });

  it("keeps a failed dispatch's question and does not switch tabs", async () => {
    await openDesktopCase();
    fireEvent.click(screen.getByTestId("consult-new"));
    expect(await screen.findByTestId("consult-wizard")).toBeInTheDocument();
    expect(screen.getByTestId("desktop-chat")).toBeInTheDocument();

    fireEvent.click(screen.getAllByTestId("consult-wizard-persona")[0]);
    fireEvent.click(screen.getByTestId("consult-wizard-next"));
    fireEvent.change(screen.getByTestId("consult-wizard-question"), {
      target: { value: "Will this question survive?" },
    });
    fireEvent.click(screen.getByTestId("consult-wizard-next"));
    expect(screen.getByTestId("consult-wizard-review-question")).toHaveTextContent(
      "Will this question survive?",
    );

    vi.mocked(api.consultCreate).mockRejectedValueOnce(new Error("dispatch failed"));
    fireEvent.click(screen.getByTestId("consult-wizard-dispatch"));
    expect(await screen.findByTestId("consult-wizard-error")).toHaveTextContent("dispatch failed");
    expect(screen.getByTestId("consult-wizard-review-question")).toHaveTextContent(
      "Will this question survive?",
    );
  });

  it("dispatches from the wizard and selects the new thread in place", async () => {
    const createdKey = "consult:privacy/2026-new-case";
    const newThread = {
      key: createdKey,
      persona: "privacy",
      case_id: "2026-new-case",
      topic: "New case",
      updated_at: "2026-11-29T11:00:00Z",
      messageCount: 0,
      preview: "Will this question survive?",
      case: {
        case_id: "2026-new-case",
        persona: "privacy",
        title: "New case",
        status: "open",
        opened: "2026-11-29",
        jurisdictions: ["CA", "IN"],
      },
    };
    vi.mocked(api.consultThreads)
      .mockResolvedValueOnce({ threads, groups: threadGroups } as never)
      .mockResolvedValueOnce({
        threads: [...threads, newThread],
        groups: [
          threadGroups[0],
          { ...threadGroups[1], threads: [threads[1], newThread] },
        ],
      } as never);

    await openDesktopCase();
    fireEvent.click(screen.getByTestId("consult-new"));
    fireEvent.click((await screen.findAllByTestId("consult-wizard-persona"))[0]);
    fireEvent.click(screen.getByTestId("consult-wizard-next"));
    fireEvent.change(screen.getByTestId("consult-wizard-question"), {
      target: { value: "Will this question survive?" },
    });
    fireEvent.click(screen.getByTestId("consult-wizard-next"));
    fireEvent.click(screen.getByTestId("consult-wizard-dispatch"));

    await waitFor(() => expect(api.consultCreate).toHaveBeenCalled());
    expect(api.consultCreate).toHaveBeenCalledWith({
      persona: "cross-border-tax",
      question: "Will this question survive?",
      jurisdictions: ["CA", "IN"],
    });
    await waitFor(() => expect(api.consultCase).toHaveBeenCalledWith(createdKey));
    expect(screen.queryByTestId("consult-wizard")).not.toBeInTheDocument();
    expect(screen.getByTestId("consult-main")).toBeInTheDocument();
  });

  it("sends a quoted follow-up to the triage endpoint and appends the inline answer", async () => {
    await openDesktopCase();
    fireEvent.click(screen.getByTestId("desktop-send"));

    const chat = screen.getByTestId("desktop-chat");
    expect(within(chat).getAllByText("follow-up").length).toBeGreaterThan(0);
    await waitFor(() =>
      expect(api.consultFollowup).toHaveBeenCalledWith({
        key: KEY,
        question: "follow-up",
      }),
    );
    expect(
      await within(chat).findByText("Here is the inline follow-up answer."),
    ).toBeInTheDocument();
  });

  it("shows a running turn for a new_job triage result", async () => {
    vi.mocked(api.consultFollowup).mockResolvedValueOnce({
      mode: "new_job",
      jobId: 5151,
      key: "consult:cross-border-tax/2027-departure-followup",
    });
    await openDesktopCase();
    fireEvent.click(screen.getByTestId("desktop-send"));
    expect(
      await screen.findByText(/New consult job #5151 running/),
    ).toBeInTheDocument();
  });

  it("declares the same controls on mobile and returns from case to list", async () => {
    render(<MobileConsultView onOpenFiles={vi.fn()} />);
    expect(await screen.findAllByTestId("consult-thread")).toHaveLength(2);
    expect(screen.getByTestId("consult-new")).toBeInTheDocument();
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);
    expect(await screen.findByTestId("mobile-chat")).toBeInTheDocument();
    const main = screen.getByTestId("consult-main");
    expect(main.querySelectorAll(".overflow-y-auto")).toHaveLength(1);
    expect(within(screen.getByTestId("mobile-transcript")).getByTestId("consult-intro")).toBeInTheDocument();
    expect(screen.queryByTestId("consult-thread-list")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("consult-back"));
    expect(await screen.findByTestId("consult-thread-list")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-chat")).not.toBeInTheDocument();
  });
});
