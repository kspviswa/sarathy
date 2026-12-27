import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

/**
 * The switch at the top of Settings and Sessions. The accent colour is kept for
 * the page's main action, so the open tab is marked by weight and an underline.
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
      className="no-scrollbar flex shrink-0 gap-5 overflow-x-auto border-b px-4"
      role="tablist"
      aria-label={label}
      data-testid={testId}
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
              "h-11 shrink-0 border-b-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              selected
                ? "border-foreground font-semibold text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
