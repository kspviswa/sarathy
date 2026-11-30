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
    fontFamily: "inherit",
    flowchart: { htmlLabels: false, curve: "basis" },
    maxTextSize: 50000,
    suppressErrorRendering: true,
  });
  initializedTheme = theme;
}

initialize(currentTheme());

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
        containerRef.current.firstElementChild?.classList.add("mermaid-svg");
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
      className="my-2 w-full max-w-full min-w-0 overflow-x-auto rounded-lg border border-border bg-card p-2"
    />
  );
}
