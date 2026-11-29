import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/api", () => ({
  api: {
    consultThreads: vi.fn(),
    consultCase: vi.fn(),
    session: vi.fn(),
    sendChatFull: vi.fn(),
    stopChat: vi.fn(),
    sessions: vi.fn(),
    sessionFooter: vi.fn(),
    commands: vi.fn(),
    readFile: vi.fn(),
  },
}));

vi.mock("@/views/ChatView", () => ({
  ChatView: ({
    messages,
    onSend,
    onNewChat,
  }: {
    messages: { content: string }[];
    onSend: (
      content: string,
      media?: string[],
      replyTo?: string | null,
      replyToContent?: string,
      quotes?: { text: string; source_role?: string }[],
    ) => Promise<void>;
    onNewChat: () => void;
  }) => (
    <div data-testid="desktop-chat">
      {messages.map((message, index) => (
        <div key={index}>{message.content}</div>
      ))}
      <button
        data-testid="desktop-send"
        onClick={() =>
          onSend("follow-up", [], null, "prior answer", [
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
  ),
}));

vi.mock("@/mobile/ChatView", () => ({
  ChatView: ({
    messages,
    onSend,
    onNewChat,
  }: {
    messages: { content: string }[];
    onSend: (
      content: string,
      media?: string[],
      replyTo?: string | null,
      replyToContent?: string,
      quotes?: { text: string; source_role?: string }[],
    ) => Promise<void>;
    onNewChat: () => void;
  }) => (
    <div data-testid="mobile-chat">
      {messages.map((message, index) => (
        <div key={index}>{message.content}</div>
      ))}
      <button
        data-testid="mobile-send"
        onClick={() =>
          onSend("follow-up", [], null, "prior answer", [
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
  ),
}));

import { ConsultView as DesktopConsultView } from "@/views/ConsultView";
import { ConsultView as MobileConsultView } from "@/mobile/ConsultView";
import { api } from "@/lib/api";

const KEY = "consult:cross-border-tax/2027-departure";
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

const priorMessages = [
  {
    role: "user",
    content: "What should we do before leaving Canada?",
    timestamp: "2026-11-29T09:59:00Z",
    turn_id: "turn-1",
  },
  {
    role: "assistant",
    content: "File the departure return and confirm residency dates.",
    timestamp: "2026-11-29T10:00:00Z",
    turn_id: "turn-1",
  },
];

function configureApi() {
  vi.mocked(api.consultThreads).mockResolvedValue({
    threads,
    groups: [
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
    ],
  });
  vi.mocked(api.consultCase).mockResolvedValue({
    case: threads[0].case,
    advice: ["2026-11-29.md"],
    sourcesCount: 2,
    casePath: "personas/cross-border-tax/cases/2027-departure",
  });
  vi.mocked(api.session)
    .mockResolvedValueOnce({ messages: priorMessages, turn: { active: false } } as never)
    .mockResolvedValueOnce({
      messages: [
        ...priorMessages,
        { role: "user", content: "follow-up", turn_id: "turn-2" },
        { role: "assistant", content: "Here is the follow-up.", turn_id: "turn-2" },
      ],
      turn: { active: false },
    } as never);
  vi.mocked(api.readFile).mockImplementation(async (path: string) => {
    if (path.endsWith("/advice/2026-11-29.md")) {
      return {
        path,
        content: "# Departure brief\n\nFile the **departure return** first.",
      };
    }
    if (path.endsWith("/answer.md")) {
      return {
        path,
        content:
          "# What this means\n\nFile the **departure return** first [1].",
      };
    }
    if (path.endsWith("/sources.jsonl")) {
      return {
        path,
        content:
          '{"id":"S1","title":"CRA departure guide","url":"https://canada.ca/departure"}\n',
      };
    }
    return { path, content: "" };
  });
  vi.mocked(api.sendChatFull).mockResolvedValue({ ok: true });
  vi.mocked(api.stopChat).mockResolvedValue({ ok: true });
}

beforeEach(() => {
  vi.clearAllMocks();
  configureApi();
});

describe("Consult tab — both shells", () => {
  it("groups desktop threads by persona and reuses the existing transcript renderer", async () => {
    const onNewConsult = vi.fn();
    const onOpenFiles = vi.fn();
    render(
      <DesktopConsultView onNewConsult={onNewConsult} onOpenFiles={onOpenFiles} />,
    );

    expect(await screen.findAllByTestId("consult-thread-group")).toHaveLength(2);
    expect(screen.getAllByText("Cross-Border Tax").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("consult-persona-header")[0]).toHaveTextContent(
      "Cross-Border Tax",
    );
    expect(
      within(screen.getAllByTestId("consult-thread")[0]).getByTestId(
        "consult-thread-persona",
      ),
    ).toHaveTextContent("Cross-Border Tax");
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);

    await waitFor(() =>
      expect(screen.getByTestId("desktop-chat")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("consult-case-summary")).toHaveTextContent(
      "Canada departure",
    );
    expect(
      screen.getByText("File the departure return and confirm residency dates."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("desktop-chat-new"));
    expect(onNewConsult).toHaveBeenCalledWith(threads[0]);

    fireEvent.click(screen.getByTestId("consult-open-files"));
    expect(onOpenFiles).toHaveBeenCalledWith(
      "personas/cross-border-tax/cases/2027-departure/case.md",
    );
  });

  it("restores a deep-linked thread without a manual click", async () => {
    render(
      <DesktopConsultView
        initialThreadKey={KEY}
        onNewConsult={vi.fn()}
        onOpenFiles={vi.fn()}
      />,
    );

    expect(await screen.findByTestId("desktop-chat")).toBeInTheDocument();
    expect(api.consultThreads).toHaveBeenCalled();
    expect(api.session).toHaveBeenCalledWith(KEY);
    expect(screen.getByTestId("consult-case-summary")).toHaveTextContent(
      "Canada departure",
    );
  });

  it("sends a quoted follow-up into the selected consult session", async () => {
    render(<DesktopConsultView onNewConsult={vi.fn()} onOpenFiles={vi.fn()} />);
    expect((await screen.findAllByTestId("consult-thread")).length).toBe(2);
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);
    await waitFor(() =>
      expect(screen.getByTestId("desktop-send")).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByTestId("desktop-send"));

    await waitFor(() =>
      expect(api.sendChatFull).toHaveBeenCalledWith(
        expect.objectContaining({
          content: "follow-up",
          sessionKey: KEY,
          quotes: [{ text: "prior answer", source_role: "assistant" }],
        }),
      ),
    );
  });

  it("shows the follow-up in the transcript immediately, before the server replies", async () => {
    // The composer must never swallow the words until the turn starts — a
    // consult turn can take a while, and a thread that looks empty reads as a
    // broken send. The optimistic bubble lands at once and is replaced by the
    // server transcript when it arrives.
    render(<DesktopConsultView onNewConsult={vi.fn()} onOpenFiles={vi.fn()} />);
    expect((await screen.findAllByTestId("consult-thread")).length).toBe(2);
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);
    await waitFor(() =>
      expect(screen.getByTestId("desktop-send")).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByTestId("desktop-send"));

    const chat = screen.getByTestId("desktop-chat");
    expect(within(chat).getAllByText("follow-up").length).toBeGreaterThan(0);
  });

  it("declares the same controls on mobile and returns from case to list", async () => {
    render(<MobileConsultView onNewConsult={vi.fn()} onOpenFiles={vi.fn()} />);

    expect((await screen.findAllByTestId("consult-thread")).length).toBe(2);
    expect(screen.getByTestId("consult-new")).toBeInTheDocument();
    expect(screen.getAllByTestId("consult-persona-header")[0]).toHaveTextContent(
      "Cross-Border Tax",
    );
    expect(
      within(screen.getAllByTestId("consult-thread")[0]).getByTestId(
        "consult-thread-persona",
      ),
    ).toHaveTextContent("Cross-Border Tax");
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);

    await waitFor(() =>
      expect(screen.getByTestId("mobile-chat")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("consult-case-summary")).toHaveTextContent(
      "Canada departure",
    );
    expect(screen.queryByTestId("consult-thread-list")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId("consult-back"));
    expect(await screen.findByTestId("consult-thread-list")).toBeInTheDocument();
    expect(screen.queryByTestId("mobile-chat")).not.toBeInTheDocument();
  });

  it("renders the applied answer with citations and sources in the thread", async () => {
    render(<DesktopConsultView onNewConsult={vi.fn()} onOpenFiles={vi.fn()} />);
    expect((await screen.findAllByTestId("consult-thread")).length).toBe(2);
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);

    // The answer is fetched by name, alongside the evidence list.
    await waitFor(() =>
      expect(api.readFile).toHaveBeenCalledWith(
        "personas/cross-border-tax/cases/2027-departure/answer.md",
      ),
    );
    expect(api.readFile).toHaveBeenCalledWith(
      "personas/cross-border-tax/cases/2027-departure/sources.jsonl",
    );

    // The answer renders as markdown — bold, not literal asterisks — and the
    // [1] marker becomes a citation pill pointing at the source.
    const answer = await screen.findByTestId("consult-answer-markdown");
    expect(within(answer).getByText("departure return").tagName).toBe("STRONG");
    const pill = within(answer).getByTestId("consult-citation-1");
    expect(pill).toHaveAttribute("href", "https://canada.ca/departure");

    // The evidence is present as source cards, not a folder hunt.
    expect(screen.getByTestId("consult-sources")).toHaveTextContent(
      "Sources (1)",
    );
    expect(screen.getByText("CRA departure guide")).toBeInTheDocument();
  });

  it("keeps the answer OUTSIDE the chat transcript's scroll area", async () => {
    // Regression guard (2026-11-29): the answer was once rendered as a footer
    // INSIDE the chat's scroll area. A 2,000px answer pushed the conversation
    // up and the auto-scroll pinned to the answer's tail, so a follow-up the
    // user just typed landed above the fold and looked unsent. The answer must
    // be a bounded sibling ABOVE the transcript, never a child of it.
    render(<DesktopConsultView onNewConsult={vi.fn()} onOpenFiles={vi.fn()} />);
    expect((await screen.findAllByTestId("consult-thread")).length).toBe(2);
    fireEvent.click(screen.getAllByTestId("consult-thread")[0]);

    const pane = await screen.findByTestId("consult-answer-pane");
    const chat = screen.getByTestId("desktop-chat");
    expect(pane).toBeInTheDocument();
    expect(within(pane).getByTestId("consult-answer")).toBeInTheDocument();
    // The transcript must not own the answer.
    expect(within(chat).queryByTestId("consult-answer")).not.toBeInTheDocument();
  });
});
