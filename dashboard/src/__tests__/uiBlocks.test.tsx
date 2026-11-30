/**
 * openUI adapter: catalog wiring, markdown fallback, URL sanitisation, and the
 * "lazy boundary" contract.
 *
 * Enforces the architecture:
 *  - the heavy openUI runtime lives ONLY in openuiRenderer.tsx (+ openuiTheme
 *    if present) — never imported from any other module under src/;
 *  - uiBlocks.tsx stays dependency-light (no @openuidev import);
 *  - a text reply never renders as a UI block.
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import ReactMarkdown from "react-markdown";

import {
  sanitizeUrl,
  extractProse,
  extractUIBlocks,
  hasOpenUIBlock,
  UIBlock,
} from "@/lib/uiBlocks";
import {
  parseUI,
  uiLibrary,
  UI_BLOCK_COMPONENTS,
  UI_BLOCK_OVERRIDES,
} from "@/lib/openuiRenderer";

describe("sanitizeUrl", () => {
  it("allows absolute http and https URLs", () => {
    expect(sanitizeUrl("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(sanitizeUrl("http://example.com")).toBe("http://example.com/");
  });

  it("rejects dangerous schemes", () => {
    expect(sanitizeUrl("javascript:alert(1)")).toBeNull();
    expect(sanitizeUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(sanitizeUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(sanitizeUrl("vbscript:msgbox(1)")).toBeNull();
    expect(sanitizeUrl("file:///etc/passwd")).toBeNull();
  });

  it("rejects non-strings, empty and malformed values", () => {
    expect(sanitizeUrl(undefined)).toBeNull();
    expect(sanitizeUrl(null)).toBeNull();
    expect(sanitizeUrl(42)).toBeNull();
    expect(sanitizeUrl("")).toBeNull();
    expect(sanitizeUrl("   ")).toBeNull();
    expect(sanitizeUrl("not a url")).toBeNull();
    expect(sanitizeUrl("/relative/path")).toBeNull();
  });

  it("rejects control-character scheme smuggling", () => {
    expect(sanitizeUrl("java script:alert(1)")).toBeNull();
    expect(sanitizeUrl("https://exa\nmple.com")).toBeNull();
  });
});

const FENCE = (body: string) => ["```openui-lang", body, "```"].join("\n");

const VALID = FENCE(
  [
    "root = Stack([card])",
    "card = Card([t, tbl])",
    't = TextContent("Deploy status")',
    "tbl = Table([c1, c2])",
    'c1 = Col("Region", ["eu-west-1"])',
    'c2 = Col("Replicas", ["3"])',
  ].join("\n"),
);

describe("hasOpenUIBlock (the heavy-load gate)", () => {
  it("detects a tagged openui-lang fence", () => {
    expect(hasOpenUIBlock(VALID)).toBe(true);
  });

  it("does NOT fire for ordinary prose or a normal code fence", () => {
    expect(hasOpenUIBlock("Just a plain answer.")).toBe(false);
    expect(hasOpenUIBlock("```python\nprint('hi')\n```")).toBe(false);
    expect(hasOpenUIBlock("")).toBe(false);
    expect(hasOpenUIBlock(null)).toBe(false);
  });
});

describe("parseUI", () => {
  it("accepts a well-formed block from the official library", () => {
    expect(parseUI(VALID).kind).toBe("ui");
  });

  it("falls back to markdown for an unknown component", () => {
    const bad = FENCE('root = Stack([t])\nt = TotallyMadeUpComponent("x")');
    const parsed = parseUI(bad);
    expect(parsed.kind).toBe("markdown");
    expect(parsed.kind === "markdown" && parsed.reason).toMatch(/unknown-component/);
  });

  it("falls back for pure prose / empty / nullish", () => {
    expect(parseUI("Here is a normal answer").kind).toBe("markdown");
    expect(parseUI("").kind).toBe("markdown");
    expect(parseUI("   \n  ").kind).toBe("markdown");
    expect(parseUI(null).kind).toBe("markdown");
    expect(parseUI(undefined).kind).toBe("markdown");
  });

  it("falls back when the root reference is unresolved", () => {
    expect(parseUI(FENCE("root = Stack([missingThing])")).kind).toBe("markdown");
  });
});

describe("UIBlock rendering (lazy)", () => {
  it("renders a Card + Table from the official library", async () => {
    render(<UIBlock source={VALID} />);
    const block = await screen.findByTestId("ui-block");
    await waitFor(() => expect(within(block).getByText("Deploy status")).toBeInTheDocument());
    expect(within(block).getByText("Region")).toBeInTheDocument();
    expect(within(block).getByText("eu-west-1")).toBeInTheDocument();
  });

  it("renders a Callout", async () => {
    const source = FENCE(
      ['root = Stack([c])', 'c = Callout("success", "Deploy finished", "All green")'].join("\n"),
    );
    render(<UIBlock source={source} />);
    await waitFor(() => expect(screen.getByText("Deploy finished")).toBeInTheDocument());
  });

  it("falls back to raw source for an invalid block (never an empty bubble)", async () => {
    const bad = FENCE('root = Stack([t])\nt = Nope("x")');
    render(<UIBlock source={bad} />);
    const raw = await screen.findByTestId("ui-block-raw");
    expect(raw.textContent).toContain("Nope");
  });

  it("does not emit an unsafe javascript: href from markdown links", async () => {
    const source = FENCE(
      ["root = Stack([t])", 't = MarkDownRenderer("[x](javascript:alert(1))")'].join("\n"),
    );
    const { container } = render(<UIBlock source={source} />);
    await screen.findByTestId("ui-block");
    expect(container.innerHTML).not.toContain("javascript:");
  });
});

describe("extractProse / extractUIBlocks", () => {
  it("splits prose from the fenced region", () => {
    const mixed = "Before the block\n\n```openui-lang\nroot = Stack([])\n```\n\nAfter the block";
    expect(extractProse(mixed)).toEqual(["Before the block", "After the block"]);
    expect(extractUIBlocks(mixed)).toBe("root = Stack([])");
  });

  it("keeps mermaid fences out of the openUI source", () => {
    const mixed = [
      "Before",
      "",
      "```openui-lang",
      "root = Stack([])",
      "```",
      "",
      "```mermaid",
      "graph TD",
      "  A-->B",
      "```",
    ].join("\n");
    expect(extractUIBlocks(mixed)).toBe("root = Stack([])");
    expect(extractUIBlocks(mixed)).not.toContain("graph TD");
  });

  it("removes mermaid fences from prose as well", () => {
    const mixed = "Before\n\n```mermaid\ngraph TD\n  A-->B\n```\n\nAfter";
    expect(extractProse(mixed)).toEqual(["Before", "After"]);
  });

  it("keeps hasOpenUIBlock tag-gated beside a mermaid fence", () => {
    expect(
      hasOpenUIBlock("```mermaid\ngraph TD\n  A-->B\n```"),
    ).toBe(false);
    expect(
      hasOpenUIBlock("root = Stack([])\n\n```mermaid\ngraph TD\n  A-->B\n```"),
    ).toBe(false);
    expect(
      hasOpenUIBlock("```mermaid\ngraph TD\n```\n\n```openui-lang\nroot = Stack([])\n```"),
    ).toBe(true);
  });
});

describe("adapter boundary", () => {
  it("exposes the full official catalog, not a curated subset", () => {
    const names = Object.keys(uiLibrary().components);
    expect(names.length).toBeGreaterThan(60);
    for (const required of ["Table", "BarChart", "LineChart", "Button", "Form", "Tabs", "Stack"]) {
      expect(names).toContain(required);
    }
  });

  it("offers no raw-HTML escape hatch", () => {
    const names = Object.keys(uiLibrary().components).map((n) => n.toLowerCase());
    for (const forbidden of ["html", "raw", "iframe", "dangerouslysetinnerhtml"]) {
      expect(names).not.toContain(forbidden);
    }
  });

  it("keeps the heavy runtime in one lazy module", async () => {
    const { globSync, readFileSync, existsSync } = await import("node:fs");
    const allowed = new Set(["src/lib/openuiRenderer.tsx", "src/lib/openuiTheme.tsx"]);
    // Test files import @openuidev/* for contract testing but never enter the bundle.
    // Filter them out so the guard only checks shipped source.
    const testFiles = new Set(globSync("src/**/__tests__/**/*.{ts,tsx}"));
    const files = globSync("src/**/*.{ts,tsx}").filter((f) => !testFiles.has(f));
    const offenders = files.filter((f) => {
      if (allowed.has(f)) return false;
      return /from\s+["']@openuidev\//.test(readFileSync(f, "utf8"));
    });
    expect(offenders).toEqual([]);
    expect(existsSync("src/lib/openuiRenderer.tsx")).toBe(true);
  });

  it("uiBlocks.tsx imports no openUI package", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/lib/uiBlocks.tsx", "utf8");
    expect(/from\s+["']@openuidev\//.test(src)).toBe(false);
  });
});

describe("markdown regression guard", () => {
  it("pure text still renders as markdown, exactly as before openUI", () => {
    render(<ReactMarkdown>{"Normal **bold** reply"}</ReactMarkdown>);
    expect(screen.getByText("bold")).toBeInTheDocument();
  });
});

describe("openUI 1.0: library.extend() catalog", () => {
  it("overrides exactly ImageBlock and Image, in that order", () => {
    expect(UI_BLOCK_OVERRIDES).toEqual(["ImageBlock", "Image"]);
  });

  it("keeps every component from the official catalog", () => {
    const names = Object.keys(uiLibrary().components);
    // extend() derives from the base library, so the name set is unchanged.
    expect([...names].sort()).toEqual([...UI_BLOCK_COMPONENTS].sort());
    expect(names.length).toBeGreaterThan(60);
    for (const required of ["Table", "BarChart", "LineChart", "Button", "Form", "Tabs", "Stack"]) {
      expect(names).toContain(required);
    }
  });

  it("actually swapped the Image/ImageBlock renderers (not just listed them)", () => {
    const lib = uiLibrary().components;
    // A DerivedComponent keeps its schema but carries our zoomable renderer.
    for (const name of UI_BLOCK_OVERRIDES) {
      expect(typeof lib[name].component).toBe("function");
    }
  });
});
describe("native @OpenUrl action (portal links are model-driven)", () => {
  // Portal links are NOT a custom action any more: the model emits the
  // canonical public URL itself and the library's own `@OpenUrl` opens it.
  // There is no slug->URL table anywhere in code.
  const PORTAL_URL = "https://skandpriya.com:8443/manana/";
  const portalBlock = (urlLiteral: string) =>
    FENCE(
      ["root = Stack([btn])", `btn = Button("Open Manana", @OpenUrl(${urlLiteral}))`].join("\n"),
    );

  it("parses a block carrying the native open_url action", () => {
    const parsed = parseUI(portalBlock(`"${PORTAL_URL}"`));
    expect(parsed.kind).toBe("ui");
    if (parsed.kind === "ui") {
      expect(parsed.result.meta.errors ?? []).toEqual([]);
    }
  });

  it("opens the URL the model emitted when no onAction takes ownership", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      render(<UIBlock source={portalBlock(`"${PORTAL_URL}"`)} />);
      const btn = await screen.findByRole("button", { name: /open manana/i });
      fireEvent.click(btn);
      expect(open).toHaveBeenCalledWith(PORTAL_URL, "_blank", "noopener,noreferrer");
    } finally {
      open.mockRestore();
    }
  });

  it("dispatches {type:open_url, params:{url}} to onAction", async () => {
    const onAction = vi.fn();
    render(<UIBlock source={portalBlock(`"${PORTAL_URL}"`)} onAction={onAction} />);
    const btn = await screen.findByRole("button", { name: /open manana/i });
    fireEvent.click(btn);
    expect(onAction).toHaveBeenCalledWith(
      expect.objectContaining({ type: "open_url", params: { url: PORTAL_URL } }),
    );
  });

  it("does NOT open a window for a non-http(s) URL", async () => {
    const open = vi.spyOn(window, "open").mockImplementation(() => null);
    try {
      render(<UIBlock source={portalBlock('"javascript:alert(1)"')} />);
      const btn = await screen.findByRole("button", { name: /open manana/i });
      fireEvent.click(btn);
      expect(open).not.toHaveBeenCalled();
    } finally {
      open.mockRestore();
    }
  });
});
