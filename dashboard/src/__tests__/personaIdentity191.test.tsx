import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useCallback, useState } from "react";
import { describe, expect, it, vi } from "vitest";

import { PersonaBadge } from "@/components/PersonaBadge";
import { PersonaPicker } from "@/components/PersonaPicker";
import { api } from "@/lib/api";
import { consultSeedPrompt, personaSentence } from "@/lib/consult";
import { personaIcon } from "@/lib/personaIcons";
import { usePersonaPicker } from "@/lib/usePersonaPicker";
import type { PersonaSummary } from "@/lib/types";

vi.mock("@/lib/api", () => ({
  api: {
    personas: vi.fn(),
  },
}));

const identity = {
  name: "Cross-Border Tax",
  class: "advisor",
  icon: "receipt",
};

describe("PersonaBadge (job 191 §B)", () => {
  it("renders the chip, header and card variants from one component", () => {
    const { container, rerender } = render(
      <PersonaBadge persona={identity} variant="chip" testId="badge-chip" />,
    );
    expect(screen.getByTestId("badge-chip")).toHaveAttribute("data-variant", "chip");
    expect(screen.getByTestId("badge-chip")).toHaveTextContent("Cross-Border Tax");
    expect(container.querySelector("svg")).toHaveClass("lucide-receipt");

    rerender(
      <PersonaBadge
        persona={identity}
        variant="header"
        caseCount={2}
        testId="badge-header"
      />,
    );
    const header = screen.getByTestId("badge-header");
    expect(header).toHaveAttribute("data-variant", "header");
    expect(header).toHaveTextContent("advisor");
    expect(header).toHaveTextContent("2 cases");

    rerender(
      <PersonaBadge
        persona={identity}
        variant="card"
        caseCount={1}
        tone="Precise and dry. State the rule, then the number."
        testId="badge-card"
      />,
    );
    const card = screen.getByTestId("badge-card");
    expect(card).toHaveAttribute("data-variant", "card");
    expect(card).toHaveTextContent("Precise and dry.");
    expect(card).not.toHaveTextContent("State the rule");
    expect(card).toHaveTextContent("1 case");
  });

  it("falls back to user-round for unknown icon names", () => {
    const { container } = render(
      <PersonaBadge
        persona={{ ...identity, icon: "not-a-lucide-icon" }}
        variant="header"
        testId="badge-unknown"
      />,
    );
    expect(screen.getByTestId("badge-unknown")).toHaveAttribute(
      "data-persona-icon",
      "not-a-lucide-icon",
    );
    expect(container.querySelector("svg")).toHaveClass("lucide-user-round");
    expect(personaIcon(null)).toBe(personaIcon("user-round"));
  });

  it("trims tone to one sentence and seeds a prompt naming the persona", () => {
    expect(personaSentence("  Candid, warm. Never flatters.  ")).toBe("Candid, warm.");
    expect(personaSentence(undefined)).toBe("");
    expect(
      consultSeedPrompt({ name: "Wealth Manager", slug: "wealth-manager" }),
    ).toBe(
      "Start a new consult for Wealth Manager (wealth-manager): what should I ask next?",
    );
  });

  it("lists personas, seeds the prompt on choice and closes without side effects", async () => {
    const personas: PersonaSummary[] = [
      {
        slug: "cross-border-tax",
        name: "Cross-Border Tax",
        class: "advisor",
        icon: "receipt",
        tone: "Precise and dry.",
        citation: "required",
        caseCount: 2,
      },
      {
        slug: "wealth-manager",
        name: "Wealth Manager",
        class: "advisor",
        icon: "trending-up",
        tone: "Direct and numerate.",
        citation: "required",
        caseCount: 0,
      },
    ];
    vi.mocked(api.personas).mockResolvedValue({ personas });

    function Harness() {
      const [draft, setDraft] = useState("");
      const onChoose = useCallback(
        (persona: PersonaSummary) => setDraft(consultSeedPrompt(persona)),
        [],
      );
      const picker = usePersonaPicker(onChoose);
      return (
        <>
          <button type="button" data-testid="open-picker" onClick={picker.openPicker}>
            New consult
          </button>
          <textarea data-testid="seeded-prompt" value={draft} readOnly />
          <PersonaPicker
            variant="desktop"
            open={picker.open}
            personas={picker.personas}
            loading={picker.loading}
            error={picker.error}
            onChoose={picker.choose}
            onClose={picker.closePicker}
          />
        </>
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByTestId("open-picker"));
    expect(await screen.findByTestId("persona-picker")).toBeInTheDocument();
    expect(screen.getAllByTestId("persona-option")).toHaveLength(2);
    expect(screen.getByText("Wealth Manager")).toBeInTheDocument();
    expect(screen.getByText("0 cases")).toBeInTheDocument();

    const option = document.querySelector(
      '[data-testid="persona-option"][data-slug="wealth-manager"]',
    ) as HTMLButtonElement;
    fireEvent.click(option);

    await waitFor(() =>
      expect(screen.queryByTestId("persona-picker")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("seeded-prompt")).toHaveValue(
      "Start a new consult for Wealth Manager (wealth-manager): what should I ask next?",
    );

    fireEvent.click(screen.getByTestId("open-picker"));
    expect(await screen.findByTestId("persona-picker")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("persona-picker-scrim"));
    await waitFor(() =>
      expect(screen.queryByTestId("persona-picker")).not.toBeInTheDocument(),
    );
    expect(screen.getByTestId("seeded-prompt")).toHaveValue(
      "Start a new consult for Wealth Manager (wealth-manager): what should I ask next?",
    );
  });
});
