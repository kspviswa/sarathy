import { CodeBlock } from "@/components/CodeBlock";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { filePreviewKind, previewMarkdown } from "@/lib/filePreview";
import { cn } from "@/lib/utils";

/**
 * Read-only preview of a workspace file (shared by both SPAs).
 *
 * The dashboard's reading surfaces must never print raw markdown — a `.md` file
 * renders through the same pipeline as a chat bubble, and a `.json`/`.yaml`
 * file renders as a fenced code block through that same pipeline. See
 * `lib/filePreview.ts` for the rules.
 *
 * Editing stays a separate concern: the Files tab keeps a source textarea and
 * offers this as the default view for markdown/data files.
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

  return (
    <div data-testid="file-preview" data-kind={kind} className={cn("min-w-0", className)}>
      <MarkdownBubble
        content={markdown}
        components={
          kind === "data"
            ? {
                code: ({ children, className: codeClass }) => (
                  <CodeBlock className={codeClass} onOpenFile={onOpenFile}>
                    {String(children)}
                  </CodeBlock>
                ),
              }
            : undefined
        }
      />
    </div>
  );
}
