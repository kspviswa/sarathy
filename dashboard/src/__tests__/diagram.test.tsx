import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";

const diagramState = vi.hoisted(() => ({ shouldThrow: false }));

vi.mock("@/lib/diagramRenderer", () => ({
  default: () => {
    if (diagramState.shouldThrow) {
      throw new Error("lazy chunk failed");
    }
    return <div data-testid="diagram-renderer-stub">renderer stub</div>;
  },
}));

import {
  extractMermaidBlocks,
  hasMermaidBlock,
  MermaidDiagram,
} from "@/lib/diagram";

const DIAGRAM = "```mermaid\ngraph TD\n  A-->B\n```";

describe("diagram light module", () => {
  it("detects only closed mermaid fences", () => {
    expect(hasMermaidBlock(`Intro\n${DIAGRAM}`)).toBe(true);
    expect(hasMermaidBlock("```openui-lang\nroot = Stack([])\n```")).toBe(false);
    expect(hasMermaidBlock("```python\ngraph TD\n```")).toBe(false);
    expect(hasMermaidBlock("```mermaid\ngraph TD")).toBe(false);
  });

  it("extracts mermaid bodies only", () => {
    const text = `Before\n\n${DIAGRAM}\n\n\`\`\`openui-lang\nroot = Stack([])\n\`\`\`\n\nAfter`;
    expect(extractMermaidBlocks(text)).toEqual(["graph TD\n  A-->B"]);
  });

  it("lazy-loads the heavy renderer", async () => {
    diagramState.shouldThrow = false;
    render(<MermaidDiagram source="graph TD\n  A-->B" />);
    expect(await screen.findByTestId("diagram-renderer-stub")).toBeInTheDocument();
  });

  it("falls back to raw source when the renderer throws", async () => {
    diagramState.shouldThrow = true;
    try {
      render(<MermaidDiagram source={DIAGRAM} />);
      const error = await screen.findByTestId("mermaid-error");
      expect(error).toHaveTextContent("Diagram could not be rendered");
      const raw = screen.getByText(/graph TD/);
      expect(raw).toBeInTheDocument();
    } finally {
      diagramState.shouldThrow = false;
      await waitFor(() => expect(screen.queryByTestId("diagram-renderer-stub")).toBeNull());
    }
  });

  it("does not import mermaid in the light module", () => {
    const src = readFileSync("src/lib/diagram.tsx", "utf8");
    expect(/from\s+["']mermaid["']/.test(src)).toBe(false);
  });
});
