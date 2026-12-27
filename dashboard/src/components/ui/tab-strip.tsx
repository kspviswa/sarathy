import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/**
 * The switch at the top of Settings and Sessions: a segmented control, as on a Mac
 * or an iPhone. The accent colour is kept for the page's main action.
 */
export function TabStrip<T extends string>({
  tabs,
  active,
  onSelect,
  label,
  testId,
  tabTestId,
}: {
  tabs: readonly { id: T; label: string }[];
  active: T;
  onSelect: (id: T) => void;
  label: string;
  testId: string;
  tabTestId: (id: T) => string;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);

  // Opened from a notification, the tab can be past the right edge of a phone.
  useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: "nearest", inline: "center" });
  }, [active]);

  return (
    <div
      className="no-scrollbar shrink-0 overflow-x-auto px-4 py-2.5"
      data-testid={testId}
    >
      <div
        role="tablist"
        aria-label={label}
        className="inline-flex min-w-max rounded-lg bg-foreground/[0.07] p-0.5"
      >
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            ref={selected ? activeRef : undefined}
            type="button"
            role="tab"
            aria-selected={selected}
            onClick={() => onSelect(tab.id)}
            data-testid={tabTestId(tab.id)}
            className={cn(
              "h-8 shrink-0 rounded-[7px] px-3.5 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring md:h-7",
              selected
                ? "bg-card font-medium text-foreground shadow-sm dark:bg-foreground/15"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        );
      })}
      </div>
    </div>
  );
}
