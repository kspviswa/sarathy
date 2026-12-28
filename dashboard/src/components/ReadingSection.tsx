import { Maximize2, X } from "lucide-react";
import { useState } from "react";

import { copyText } from "@/components/ask/copy";
import { MarkdownBubble } from "@/components/MarkdownBubble";
import { Button } from "@/components/ui/button";
import { Collapsible } from "@/components/ui/collapsible";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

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
        <DialogContent
          ownClose
          className="left-0 top-0 flex h-[var(--app-height,100dvh)] max-h-none w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 p-0 sm:left-1/2 sm:top-1/2 sm:h-[92dvh] sm:w-[calc(100vw-3rem)] sm:max-w-6xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border"
        >
          {/* The row clears the phone's status bar, so its buttons can be reached. */}
          <div className="flex items-center gap-1 border-b pb-1 pl-5 pr-2 pt-[max(env(safe-area-inset-top),0.25rem)]">
            <DialogTitle className="min-w-0 flex-1 truncate text-base">{title}</DialogTitle>
            <Button variant="ghost" className="h-11 px-3" onClick={() => void copyText(content)}>
              Copy
            </Button>
            <DialogClose asChild>
              <Button variant="ghost" size="icon" className="size-11" aria-label="Close">
                <X className="size-5" />
              </Button>
            </DialogClose>
          </div>
          <DialogDescription className="sr-only">The whole text</DialogDescription>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[max(env(safe-area-inset-bottom),1.25rem)] pt-5 sm:px-8" tabIndex={0}>
            <MarkdownBubble content={content} />
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
