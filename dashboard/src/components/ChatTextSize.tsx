import { AArrowUp } from "lucide-react";

import { ChatFontScaleControl, useChatFontScale } from "@/components/ChatFontScaleControl";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

/** Reading size, one tap away: a title bar has no room for a permanent stepper. */
export function ChatTextSize({
  scale,
  increase,
  decrease,
  reset,
}: Pick<ReturnType<typeof useChatFontScale>, "scale" | "increase" | "decrease" | "reset">) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Text size"
          title="Text size"
          data-testid="chat-text-size"
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <AArrowUp className="size-[1.125rem]" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-auto p-1">
        <ChatFontScaleControl
          scale={scale}
          onIncrease={increase}
          onDecrease={decrease}
          onReset={reset}
        />
      </PopoverContent>
    </Popover>
  );
}
