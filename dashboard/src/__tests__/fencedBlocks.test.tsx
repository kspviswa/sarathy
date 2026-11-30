import { describe, expect, it } from "vitest";

import { splitFencedBlocks } from "@/lib/fencedBlocks";

describe("splitFencedBlocks", () => {
  it("keeps mixed prose, openui and mermaid fences in document order", () => {
    const text = [
      "Before",
      "",
      "```openui-lang",
      "root = Stack([t])",
      "```",
      "",
      "Middle",
      "",
      "```mermaid",
      "graph TD",
      "  A-->B",
      "```",
      "",
      "After",
    ].join("\n");

    expect(splitFencedBlocks(text)).toEqual([
      { kind: "prose", text: "Before" },
      { kind: "openui", text: "root = Stack([t])" },
      { kind: "prose", text: "Middle" },
      { kind: "mermaid", text: "graph TD\n  A-->B" },
      { kind: "prose", text: "After" },
    ]);
  });

  it("treats an untagged fence with root = as openui", () => {
    const text = "Intro\n\n```\nroot = Stack([])\n```\n\nOutro";
    expect(splitFencedBlocks(text).map((block) => block.kind)).toEqual([
      "prose",
      "openui",
      "prose",
    ]);
  });

  it("recognises a mermaid fence inside prose with leading spaces and case folding", () => {
    const text = [
      "Read this",
      "",
      "   ```MERMAID",
      "   graph LR",
      "     Start --> End",
      "   ```",
      "",
      "Then this",
    ].join("\n");

    const blocks = splitFencedBlocks(text);
    expect(blocks.map((block) => block.kind)).toEqual([
      "prose",
      "mermaid",
      "prose",
    ]);
    expect(blocks[1].text.replace(/\s+/g, " ").trim()).toBe(
      "graph LR Start --> End",
    );
  });

  it("leaves ordinary code fences inside the surrounding prose segment", () => {
    const text = "Run:\n\n```python\nprint('hi')\n```\n\nDone";
    const blocks = splitFencedBlocks(text);
    expect(blocks).toHaveLength(1);
    expect(blocks[0].kind).toBe("prose");
    expect(blocks[0].text).toContain("```python");
    expect(blocks[0].text).toContain("print('hi')");
  });

  it("keeps an unclosed trailing fence in prose", () => {
    const text = "Partial reply\n\n```mermaid\ngraph TD\n  A-->B";
    const blocks = splitFencedBlocks(text);
    expect(blocks).toEqual([
      { kind: "prose", text: "Partial reply\n\n```mermaid\ngraph TD\n  A-->B" },
    ]);
  });

  it("handles CRLF fences", () => {
    const text = "A\r\n\r\n```mermaid\r\ngraph TD\r\n  A-->B\r\n```\r\n\r\nB";
    const blocks = splitFencedBlocks(text);
    expect(blocks.map((block) => block.kind)).toEqual([
      "prose",
      "mermaid",
      "prose",
    ]);
    expect(blocks[1].text.replace(/\r/g, "")).toBe("graph TD\n  A-->B");
  });

  it("returns no blocks for empty input", () => {
    expect(splitFencedBlocks("")).toEqual([]);
    expect(splitFencedBlocks(null)).toEqual([]);
    expect(splitFencedBlocks(undefined)).toEqual([]);
  });
});
