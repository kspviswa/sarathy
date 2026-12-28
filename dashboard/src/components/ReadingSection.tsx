import { Maximize2 } from "lucide-react";
import { useState } from "react";

import { copyText } from "@/components/ask/copy";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

/**
 * A long text on a page of other things: read it in place at its full length, or
 * open it over the whole window.
 */
export function ReadingSection({
  title,
  content,
  defaultOpen = false,
  testId,
}: {
  title: string;
  content: string;
  defaultOpen?: boolean;
  testId?: string;
}) {
  const [full, setFull] = useState(false);
  return (
    <section className="relative min-w-0" data-testid={testId}>
      <Collapsible
        title={<span className="pr-10 text-base font-semibold text-foreground">{title}</span>}
        defaultOpen={defaultOpen}
      >
        <MarkdownBubble content={content} />
      </Collapsible>
      <Button
        variant="ghost"
        size="icon"
        className="absolute right-0 top-0 size-9 text-muted-foreground"
        onClick={() => setFull(true)}
        aria-label={`Open full size: ${title}`}
        title="Open full size"
      >
        <Maximize2 className="size-4" />
      </Button>
      <Dialog open={full} onOpenChange={setFull}>
        <DialogContent className="safe-top safe-bottom flex h-dvh max-h-dvh w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:h-[92dvh] sm:w-[calc(100vw-3rem)] sm:max-w-6xl sm:rounded-xl [&>button]:top-5">
          <div className="flex items-center gap-2 border-b py-2 pl-5 pr-12">
            <DialogTitle className="min-w-0 flex-1 truncate text-base">{title}</DialogTitle>
            <Button variant="ghost" size="sm" onClick={() => void copyText(content)}>
              Copy
            </Button>
          </div>
          <DialogDescription className="sr-only">The whole text</DialogDescription>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-8" tabIndex={0}>
            <MarkdownBubble content={content} />
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
