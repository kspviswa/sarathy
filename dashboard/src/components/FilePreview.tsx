import { useMemo } from "react";

import { CodeBlock } from "@/components/CodeBlock";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { MermaidDiagram } from "@/lib/diagram";
import { splitFencedBlocks } from "@/lib/fencedBlocks";
import { filePreviewKind, previewMarkdown } from "@/lib/filePreview";
import { hasOpenUIBlock, UIBlock } from "@/lib/uiBlocks";
import { cn } from "@/lib/utils";

/**
 * Read-only preview of a workspace file (shared by both SPAs).
 *
 * Markdown files use the same fence splitter as consult answers (spec 200 §H):
 * `openui-lang` → lazy `UIBlock`, `mermaid` → `MermaidDiagram`, prose →
 * `MarkdownBubble`. Non-markdown kinds keep their prior rendering.
 */
export function FilePreview({
  path,
  content,
  className,
  onOpenFile,
}: {
  path: string;
  content: string;
  className?: string;
  onOpenFile?: (path: string) => void;
}) {
  const kind = filePreviewKind(path);
  const markdown = previewMarkdown(path, content);
  const blocks = useMemo(
    () => (kind === "markdown" && markdown !== null ? splitFencedBlocks(markdown) : []),
    [kind, markdown],
  );
  const hasUI = useMemo(
    () => (kind === "markdown" && markdown !== null ? hasOpenUIBlock(markdown) : false),
    [kind, markdown],
  );

  if (markdown === null) {
    return (
      <pre
        data-testid="file-preview"
        data-kind="plain"
        className={cn(
          "whitespace-pre-wrap break-words font-mono text-[13px] leading-relaxed",
          className,
        )}
      >
        {content}
      </pre>
    );
  }

  if (kind === "data") {
    return (
      <div data-testid="file-preview" data-kind={kind} className={cn("min-w-0", className)}>
        <MarkdownBubble
          content={markdown}
          components={{
            code: ({ children, className: codeClass }) => (
              <CodeBlock className={codeClass} onOpenFile={onOpenFile}>
                {String(children)}
              </CodeBlock>
            ),
          }}
        />
      </div>
    );
  }

  return (
    <div data-testid="file-preview" data-kind={kind} className={cn("min-w-0", className)}>
      {blocks.map((block, i) =>
        block.kind === "prose" ? (
          <MarkdownBubble key={i} content={block.text} />
        ) : block.kind === "mermaid" ? (
          <MermaidDiagram key={i} source={block.text} />
        ) : null,
      )}
      {hasUI && markdown ? (
        <div data-testid="file-preview-openui">
          <UIBlock source={markdown} isStreaming={false} />
        </div>
      ) : null}
    </div>
  );
}
