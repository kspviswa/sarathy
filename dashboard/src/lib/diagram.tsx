import { Component, Suspense, type ReactNode } from "react";

import { CodeBlock } from "@/components/CodeBlock";
import { splitFencedBlocks } from "@/lib/fencedBlocks";
import { lazyWithRetry } from "@/lib/lazyWithRetry";

export interface MermaidDiagramProps {
  source: string;
}

export function hasMermaidBlock(text: string | null | undefined): boolean {
  return splitFencedBlocks(text).some((block) => block.kind === "mermaid");
}

export function extractMermaidBlocks(text: string | null | undefined): string[] {
  return splitFencedBlocks(text)
    .filter((block) => block.kind === "mermaid")
    .map((block) => block.text);
}

const LazyDiagramRenderer = lazyWithRetry<MermaidDiagramProps>(
  () => import("./diagramRenderer"),
);

class MermaidBoundary extends Component<
  { children: ReactNode; source: string },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error): void {
    console.warn("[mermaid] renderer failed; showing source instead", error);
  }

  componentDidUpdate(prev: { source: string }): void {
    if (this.state.failed && prev.source !== this.props.source) {
      this.setState({ failed: false });
    }
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    const raw = extractMermaidBlocks(this.props.source).join("\n") || this.props.source.trim();
    if (!raw) return null;
    return (
      <div className="my-2 flex min-w-0 flex-col gap-1">
        <CodeBlock className="language-mermaid">{raw}</CodeBlock>
        <span data-testid="mermaid-error" className="text-xs text-destructive">
          Diagram could not be rendered.
        </span>
      </div>
    );
  }
}

export function MermaidDiagram({ source }: MermaidDiagramProps) {
  return (
    <MermaidBoundary source={source}>
      <Suspense
        fallback={
          <div
            data-testid="mermaid-placeholder"
            className="my-2 w-full overflow-hidden rounded-lg border border-border bg-muted/40 px-3 py-4 text-xs text-muted-foreground"
          >
            Rendering diagram…
          </div>
        }
      >
        <LazyDiagramRenderer source={source} />
      </Suspense>
    </MermaidBoundary>
  );
}
