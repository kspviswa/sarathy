import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const mermaidMock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn(),
}));

vi.mock("mermaid", () => ({
  default: mermaidMock,
}));

const CODE = "graph TD\n  Start --> Finish";

type Renderer = (props: { source: string }) => JSX.Element;

async function loadRenderer(): Promise<Renderer> {
  const mod = await import("@/lib/diagramRenderer");
  return mod.default as Renderer;
}

describe("mermaid renderer", () => {
  beforeEach(() => {
    vi.resetModules();
    mermaidMock.initialize.mockReset();
    mermaidMock.render.mockReset();
    mermaidMock.render.mockResolvedValue({
      svg: '<svg data-testid="svg-injected"></svg>',
    });
    document.documentElement.classList.remove("dark");
  });

  it("initializes with strict security and the current theme", async () => {
    const Renderer = await loadRenderer();
    render(<Renderer source={CODE} />);

    await waitFor(() =>
      expect(mermaidMock.initialize).toHaveBeenCalledWith(
        expect.objectContaining({
          startOnLoad: false,
          securityLevel: "strict",
          theme: "default",
          fontFamily: "inherit",
          flowchart: { htmlLabels: false, curve: "basis" },
          maxTextSize: 50000,
          suppressErrorRendering: true,
        }),
      ),
    );
    await screen.findByTestId("svg-injected");
  });

  it("renders each diagram with a unique sanitised id", async () => {
    const Renderer = await loadRenderer();
    render(
      <div>
        <Renderer source={CODE} />
        <Renderer source={CODE} />
      </div>,
    );

    await waitFor(() => expect(mermaidMock.render).toHaveBeenCalledTimes(2));
    const ids = mermaidMock.render.mock.calls.map((call) => String(call[0]));
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(id).toMatch(/^mermaid-[A-Za-z0-9_-]+$/);
  });

  it("re-renders when the dark class changes", async () => {
    const Renderer = await loadRenderer();
    render(<Renderer source={CODE} />);
    await waitFor(() => expect(mermaidMock.render).toHaveBeenCalledTimes(1));

    document.documentElement.classList.add("dark");

    await waitFor(() => expect(mermaidMock.render).toHaveBeenCalledTimes(2));
    expect(mermaidMock.initialize).toHaveBeenCalledWith(
      expect.objectContaining({ securityLevel: "strict", theme: "dark" }),
    );
  });

  it("shows raw source on a render error", async () => {
    mermaidMock.render.mockRejectedValueOnce(new Error("parse failed"));
    const Renderer = await loadRenderer();
    render(<Renderer source={CODE} />);

    expect(await screen.findByTestId("mermaid-error")).toHaveTextContent(
      "Diagram could not be rendered",
    );
    expect(document.querySelector("code.language-mermaid")?.textContent).toContain(
      CODE,
    );
  });

  it("skips a partial stream shorter than eight characters", async () => {
    const Renderer = await loadRenderer();
    render(<Renderer source="graph" />);
    expect(mermaidMock.render).not.toHaveBeenCalled();
    expect(screen.queryByTestId("mermaid-diagram")).toBeNull();
  });
});
