import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/uiBlocks", async () => {
  const actual = await vi.importActual<typeof import("@/lib/uiBlocks")>("@/lib/uiBlocks");
  return {
    ...actual,
    UIBlock: ({ source }: { source: string }) => (
      <div data-testid="mock-uiblock">{source.includes("openui") ? "openui-widget" : source}</div>
    ),
  };
});

vi.mock("@/lib/diagram", async () => {
  const actual = await vi.importActual<typeof import("@/lib/diagram")>("@/lib/diagram");
  return {
    ...actual,
    MermaidDiagram: ({ source }: { source: string }) => (
      <div data-testid="mock-mermaid">{source}</div>
    ),
  };
});

import { FilePreview } from "@/components/FilePreview";
import {
  filePreviewKind,
  previewMarkdown,
} from "@/lib/filePreview";

describe("file preview rules — never raw markdown", () => {
  it("classifies markdown, data and plain files", () => {
    expect(filePreviewKind("jobs/results/192.md")).toBe("markdown");
    expect(filePreviewKind("case.JSON")).toBe("data");
    expect(filePreviewKind("sources.jsonl")).toBe("data");
    expect(filePreviewKind("notes.yaml")).toBe("data");
    expect(filePreviewKind("run.sh")).toBe("plain");
  });

  it("passes markdown through untouched", () => {
    const md = "# Title\n\nA **bold** claim.";
    expect(previewMarkdown("brief.md", md)).toBe(md);
  });

  it("fences json/yaml so the markdown pipeline renders it", () => {
    expect(previewMarkdown("case.json", '{"a":1}')).toBe(
      '```json\n{"a":1}\n```',
    );
    expect(previewMarkdown("case.yaml", "a: 1")).toBe("```yaml\na: 1\n```");
    expect(previewMarkdown("run.sh", "echo hi")).toBeNull();
  });

  it("renders markdown as markdown, not literal text", () => {
    render(<FilePreview path="brief.md" content={"# Heading\n\nA **bold** claim."} />);
    expect(screen.getByRole("heading", { name: "Heading" })).toBeInTheDocument();
    expect(screen.getByText("bold").tagName).toBe("STRONG");
    expect(screen.queryByText("**bold**")).not.toBeInTheDocument();
  });

  it("renders json through the code block, not a bare pre", () => {
    render(<FilePreview path="case.json" content={'{"a": 1}'} />);
    const preview = screen.getByTestId("file-preview");
    expect(preview).toHaveAttribute("data-kind", "data");
    expect(preview).toHaveTextContent('{"a": 1}');
    // The shared CodeBlock chrome carries the language badge.
    expect(preview).toHaveTextContent("json");
  });

  it("renders openui-lang and mermaid fences natively", async () => {
    const content = [
      "# Advice",
      "",
      "```openui-lang",
      'root = Stack(["Hello"])',
      "```",
      "",
      "```mermaid",
      "graph TD",
      "  A-->B",
      "```",
    ].join("\n");
    render(<FilePreview path="advice/sample.md" content={content} />);
    expect(await screen.findByTestId("file-preview-openui")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("mock-uiblock")).toHaveTextContent("openui-widget"),
    );
    expect(screen.getByTestId("mock-mermaid")).toHaveTextContent("graph TD");
  });
});
