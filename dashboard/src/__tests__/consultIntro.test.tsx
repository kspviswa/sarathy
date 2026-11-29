import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ConsultIntro, formatConsultOpened } from "@/components/ConsultIntro";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ChatView as DesktopChatView } from "@/views/ChatView";
import { ChatView as MobileChatView } from "@/mobile/ChatView";
import type { ConsultCaseDetail, ConsultThread } from "@/lib/types";

const thread: ConsultThread = {
  key: "consult:cross-border-tax/2027-departure",
  persona: "cross-border-tax",
  case_id: "2027-departure",
  topic: "Canada departure",
  updated_at: "2026-11-29T10:00:00Z",
  messageCount: 1,
  preview: "What are the exit steps?",
  case: {
    case_id: "2027-departure",
    persona: "cross-border-tax",
    title: "Canada departure",
    status: "open",
    opened: "2026-11-29",
    jurisdictions: ["CA", "IN"],
  },
};

const detail: ConsultCaseDetail = {
  case: { ...thread.case, question: "What exactly must we do before leaving Canada?" },
  advice: [],
  sourcesCount: 0,
  casePath: "personas/cross-border-tax/cases/2027-departure",
  job: {
    id: 4142,
    status: "running",
    title: "CONSULT: departure steps",
    created_at: "2026-11-29T10:01:00Z",
    updated_at: "2026-11-29T10:02:00Z",
  },
};

describe("ConsultIntro", () => {
  it("renders the opened time, persona, verbatim question, job link and status", () => {
    render(<ConsultIntro thread={thread} detail={detail} />);
    const card = screen.getByTestId("consult-intro");
    expect(within(card).getByTestId("consult-intro-opened")).toHaveTextContent("2026");
    expect(within(card).getByTestId("consult-intro-persona")).toHaveTextContent(
      "Cross Border Tax",
    );
    expect(within(card).getByTestId("consult-intro-question")).toHaveTextContent(
      "What exactly must we do before leaving Canada?",
    );
    expect(within(card).getByTestId("consult-intro-job")).toHaveTextContent("#4142");
    expect(within(card).getByTestId("consult-intro-job").querySelector("a")).toHaveAttribute(
      "href",
      "#/jobs/4142",
    );
    expect(within(card).getByTestId("consult-intro-status")).toHaveTextContent("running");
    expect(within(card).getByTestId("consult-intro-note")).toHaveTextContent(
      "The research agent is running. Come back soon for updates.",
    );
  });

  it("switches the closing line when the answer is ready", () => {
    render(
      <ConsultIntro
        thread={thread}
        detail={{
          ...detail,
          job: { ...detail.job!, status: "completed" },
        }}
        hasAnswer
      />,
    );
    expect(screen.getByTestId("consult-intro-note")).toHaveTextContent("Answer ready.");
  });

  it("keeps a date-only opened value as a date", () => {
    expect(formatConsultOpened("2026-11-29")).toBe("2026-11-29");
    expect(formatConsultOpened(null)).toBe("—");
  });
});

describe("both ChatView shells with leading content", () => {
  const base = {
    messages: [],
    streaming: false,
    onSend: vi.fn(async () => {}),
    onStop: vi.fn(async () => {}),
    onNewChat: vi.fn(),
  };

  it("desktop puts leading inside the one transcript and suppresses the greeting", () => {
    render(
      <TooltipProvider>
        <DesktopChatView
          {...base}
          leading={<div data-testid="probe-leading">Turn zero</div>}
        />
      </TooltipProvider>,
    );
    expect(screen.queryByTestId("greeting-state")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("message-list")).getByTestId("probe-leading")).toBeInTheDocument();
    expect(screen.getByTestId("message-list").parentElement).toHaveClass("overflow-y-auto");
  });

  it("mobile puts leading inside the one transcript and suppresses the greeting", () => {
    render(
      <TooltipProvider>
        <MobileChatView
          {...base}
          leading={<div data-testid="probe-leading">Turn zero</div>}
        />
      </TooltipProvider>,
    );
    expect(screen.queryByTestId("greeting-state")).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId("mobile-message-list")).getByTestId("probe-leading"),
    ).toBeInTheDocument();
    expect(screen.getByTestId("mobile-message-list").parentElement).toHaveClass("overflow-y-auto");
  });
});
