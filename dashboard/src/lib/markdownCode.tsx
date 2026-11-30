import type { HTMLAttributes } from "react";
import type { Components } from "react-markdown";

import { CodeBlock } from "@/components/CodeBlock";
import { MermaidDiagram } from "@/lib/diagram";

type MarkdownCodeProps = HTMLAttributes<HTMLElement> & {
  onOpenFile?: (path: string) => void;
};

export function MarkdownCode({ children, className, onOpenFile }: MarkdownCodeProps) {
  const language = /language-([A-Za-z0-9_-]+)/.exec(className ?? "")?.[1];
  if (language?.toLowerCase() === "mermaid") {
    return <MermaidDiagram source={String(children ?? "").replace(/\n$/, "")} />;
  }
  if (!className?.startsWith("language-")) {
    return <code className={className}>{children}</code>;
  }
  return (
    <CodeBlock className={className} onOpenFile={onOpenFile}>
      {String(children ?? "")}
    </CodeBlock>
  );
}

export function codeComponents(
  onOpenFile?: (path: string) => void,
): Pick<Components, "code"> {
  return {
    code: (props) => <MarkdownCode {...props} onOpenFile={onOpenFile} />,
  };
}
