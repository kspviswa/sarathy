import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  ConsultIntro,
  consultIntroNote,
  formatConsultOpened,
} from "@/components/ConsultIntro";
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
    status: "dispatched",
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
  intro: {
    case_id: "2027-departure",
    persona: "cross-border-tax",
    status: "dispatched",
    opened: "2026-11-29",
    job: 4142,
    job_status: "running",
    jurisdictions: ["CA", "IN"],
    body: "Exit-tax status card body from intro.md.",
  },
};

describe("ConsultIntro", () => {
  it("renders the opened time, persona, verbatim question, job link and status from intro.md", () => {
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
    expect(within(card).getByTestId("consult-intro-body")).toHaveTextContent(
      "Exit-tax status card body from intro.md.",
    );
    expect(within(card).getByTestId("consult-intro-note")).toHaveTextContent(
      "The research agent is running.",
    );
    expect(card.textContent).not.toContain("Come back soon for updates.");
  });

  it("omits the footer note when the case is answered", () => {
    render(
      <ConsultIntro
        thread={thread}
        detail={{
          ...detail,
          intro: { ...detail.intro!, status: "answered", job_status: "completed" },
          job: { ...detail.job!, status: "completed" },
        }}
      />,
    );
    expect(screen.queryByTestId("consult-intro-note")).not.toBeInTheDocument();
  });

  it("says not dispatched yet when open with no job", () => {
    render(
      <ConsultIntro
        thread={thread}
        detail={{
          ...detail,
          job: null,
          intro: {
            status: "open",
            opened: "2026-11-29",
            body: "Opened, not dispatched.",
          },
        }}
      />,
    );
    expect(screen.getByTestId("consult-intro-note")).toHaveTextContent("Not dispatched yet.");
  });

  it("keeps a date-only opened value as a date", () => {
    expect(formatConsultOpened("2026-11-29")).toBe("2026-11-29");
    expect(formatConsultOpened(null)).toBe("—");
  });

  it("maps intro status to the footer note", () => {
    expect(consultIntroNote({ status: "open" }, null)).toBe("Not dispatched yet.");
    expect(consultIntroNote({ status: "dispatched", job: 1, job_status: "running" }, null)).toBe(
      "The research agent is running.",
    );
    expect(consultIntroNote({ status: "answered" }, null)).toBeNull();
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
