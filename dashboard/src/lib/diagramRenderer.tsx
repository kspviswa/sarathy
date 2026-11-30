import mermaid from "mermaid";
import { useEffect, useId, useRef, useState } from "react";

import { CodeBlock } from "@/components/CodeBlock";

type DiagramTheme = "dark" | "default";

function currentTheme(): DiagramTheme {
  return document.documentElement.classList.contains("dark") ? "dark" : "default";
}

let initializedTheme: DiagramTheme | null = null;

function initialize(theme: DiagramTheme): void {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme,
    // Excalidraw-style sketch strokes. `handDrawnSeed` keeps the wobble stable
    // across re-renders so the diagram does not jitter on every theme change.
    // Per-diagram override: a `%%{init: {"look": "classic"}}%%` line in the
    // source switches that one diagram to the standard style — Mermaid merges
    // init directives over this global config, so no extra plumbing is needed.
    look: "handDrawn",
    handDrawnSeed: 1,
    fontFamily: "inherit",
    flowchart: { htmlLabels: false, curve: "basis" },
    maxTextSize: 50000,
    suppressErrorRendering: true,
  });
  initializedTheme = theme;
}

initialize(currentTheme());

/**
 * Scale the rendered SVG to the space it actually has.
 *
 * Mermaid emits `width="100%"` plus an inline `max-width` equal to the diagram's
 * natural width. In a wide chat bubble that is fine, but our CSS used to force
 * `max-width: 100% !important`, which stretched a tall flowchart to the full
 * bubble width — 360×1678 became 1200×5593. Here we size the SVG explicitly:
 * fit both dimensions when that stays readable, otherwise fit the width and let
 * the container scroll vertically. Re-run on resize so the zoom follows the
 * window.
 */
function fitSvg(svg: SVGSVGElement, container: HTMLElement): void {
  const vb = svg.viewBox.baseVal;
  if (!vb || !vb.width || !vb.height) return;

  const maxW = Math.max(container.clientWidth - 20, 120);
  const maxH = Math.max(window.innerHeight * 0.7, 240);
  const fitW = maxW / vb.width;
  const fitH = maxH / vb.height;

  // Prefer a fit that shows the whole diagram; never upscale past natural size.
  let scale = Math.min(fitW, fitH, 1);
  // If fitting both would make the text unreadable, fit the width and scroll.
  if (scale < 0.5) scale = Math.min(fitW, 1);

  svg.style.maxWidth = "none";
  svg.setAttribute("width", String(Math.round(vb.width * scale)));
  svg.setAttribute("height", String(Math.round(vb.height * scale)));
}

export default function DiagramRenderer({ source }: { source: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rawId = useId();
  const id = `mermaid-${rawId.replace(/[^A-Za-z0-9_-]/g, "")}`;
  const [theme, setTheme] = useState<DiagramTheme>(currentTheme);
  const [error, setError] = useState<string | null>(null);
  const [tooShort, setTooShort] = useState(false);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      const next = currentTheme();
      setTheme((prev) => (prev === next ? prev : next));
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const refit = () => {
      const svg = container.firstElementChild as SVGSVGElement | null;
      if (svg) fitSvg(svg, container);
    };
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit);
    observer?.observe(container);
    window.addEventListener("resize", refit);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", refit);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const container = containerRef.current;
    if (container) container.innerHTML = "";
    setError(null);

    const code = source.trim();
    if (code.length < 8) {
      setTooShort(true);
      return;
    }
    setTooShort(false);

    if (initializedTheme !== theme) initialize(theme);

    void mermaid
      .render(id, code)
      .then((result) => {
        if (cancelled || !containerRef.current) return;
        containerRef.current.innerHTML = result.svg;
        const svg = containerRef.current.firstElementChild as SVGSVGElement | null;
        if (svg) {
          svg.classList.add("mermaid-svg");
          fitSvg(svg, containerRef.current);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Diagram could not be rendered");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [id, source, theme]);

  if (error) {
    return (
      <div className="my-2 flex min-w-0 flex-col gap-1">
        <CodeBlock className="language-mermaid">{source}</CodeBlock>
        <span data-testid="mermaid-error" className="text-xs text-destructive">
          Diagram could not be rendered.
        </span>
      </div>
    );
  }

  if (tooShort) return <CodeBlock className="language-mermaid">{source}</CodeBlock>;

  return (
    <div
      ref={containerRef}
      data-testid="mermaid-diagram"
      role="img"
      aria-label="Diagram"
      className="my-2 max-h-[70vh] w-full max-w-full min-w-0 overflow-auto rounded-lg border border-border bg-card p-2"
    />
  );
}
