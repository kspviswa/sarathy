import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/lib/uiBlocks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/uiBlocks")>(
    "@/lib/uiBlocks",
  );
  return {
    ...actual,
    UIBlock: ({
      onSend,
    }: {
      source: string;
      onSend?: (message: string) => void;
    }) => (
      <div data-testid="ui-block-mock">
        <button type="button" onClick={() => onSend?.("widget follow-up")}>
          Widget action
        </button>
      </div>
    ),
  };
});

import { ConsultAnswer } from "@/components/ConsultAnswer";

const WIDGET = [
  "```openui-lang",
  "root = Stack([t])",
  't = TextContent("Widget body[2]")',
  "```",
].join("\n");

const SOURCE = {
  idx: 1,
  title: "Income Tax Act",
  url: "https://example.com/tax",
  domain: "example.com",
};

function props(answer: string, onSend?: (message: string) => void) {
  return {
    thread: { key: "consult:tax/case", topic: "Tax case" } as never,
    detail: {
      case: { status: "open", jurisdictions: ["India"], opened: "2026-11-30" },
      casePath: "cases/tax",
      artifacts: [],
      advice: [],
      sourcesCount: 0,
    } as never,
    brief: {
      answer,
      advice: [],
      sources: [SOURCE],
    } as never,
    loading: false,
    onOpenFile: vi.fn(),
    onSend,
  };
}

describe("ConsultAnswer openUI parity", () => {
  it("renders prose, citation pills and one UIBlock for an openUI answer", () => {
    render(
      <ConsultAnswer
        {...props(`What it means for you[1]\n\n${WIDGET}`)}
      />,
    );

    const prose = screen.getByTestId("consult-answer-markdown");
    expect(prose).toHaveTextContent("What it means for you");
    expect(screen.getByTestId("consult-citation-1")).toHaveAttribute(
      "href",
      SOURCE.url,
    );
    expect(screen.queryByTestId("consult-citation-2")).toBeNull();
    expect(screen.getByTestId("consult-answer-block")).toContainElement(
      screen.getByTestId("ui-block-mock"),
    );
    expect(prose.textContent).not.toContain("root = Stack");
  });

  it("renders no block and no extra wrapper for a plain answer", () => {
    render(<ConsultAnswer {...props("A plain consult answer.")} />);
    expect(screen.queryByTestId("consult-answer-block")).toBeNull();
    expect(screen.getByTestId("consult-answer-markdown")).toHaveTextContent(
      "A plain consult answer.",
    );
  });

  it("wires a widget button to onSend", () => {
    const onSend = vi.fn();
    render(<ConsultAnswer {...props(`Summary[1]\n\n${WIDGET}`, onSend)} />);
    fireEvent.click(screen.getByRole("button", { name: "Widget action" }));
    expect(onSend).toHaveBeenCalledWith("widget follow-up");
  });
});
