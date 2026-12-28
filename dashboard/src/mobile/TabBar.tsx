import { Ellipsis, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

export interface TabItem<T extends string> {
  id: T;
  label: string;
  icon: LucideIcon;
}

/** As many as fit a phone at a full touch target, the last slot being More. */
const DIRECT = 4;

/**
 * The phone's tab bar: the first four sections, then More, which opens a sheet with
 * the rest. Every section is at most two taps away and none needs a sideways scroll.
 */
export function TabBar<T extends string>({
  tabs,
  active,
  unread,
  onSelect,
  shake,
}: {
  tabs: readonly TabItem<T>[];
  active: T;
  unread: Partial<Record<T, number>>;
  onSelect: (id: T) => void;
  shake: boolean;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMoreOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moreOpen]);

  // More only when there is more: a family member may have just two tabs.
  const all = tabs.length <= DIRECT + 1;
  const direct = all ? tabs : tabs.slice(0, DIRECT);
  const rest = all ? [] : tabs.slice(DIRECT);
  const inMore = rest.some((tab) => tab.id === active);
  const hiddenUnread = rest.reduce((sum, tab) => sum + (unread[tab.id] ?? 0), 0);

  const pick = (id: T) => {
    setMoreOpen(false);
    onSelect(id);
  };

  return (
    <>
      {moreOpen && (
        <div className="fixed inset-0 z-40" data-testid="mobile-more-sheet">
          <button
            type="button"
            aria-label="Close more"
            onClick={() => setMoreOpen(false)}
            className="absolute inset-0 h-full w-full bg-black/40"
          />
          <div className="sheet-in absolute inset-x-0 bottom-0 rounded-t-2xl bg-card pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-xl">
            <div className="mx-auto mb-1 mt-2 h-1 w-9 rounded-full bg-foreground/20" aria-hidden="true" />
            <ul className="divide-y px-4">
              {rest.map(({ id, label, icon: Icon }) => (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => pick(id)}
                    aria-current={active === id ? "page" : undefined}
                    data-testid={`mobile-tab-${id}`}
                    className="flex h-[3.25rem] w-full items-center gap-3.5 text-left text-base"
                  >
                    <Icon className="size-[1.375rem] text-primary" />
                    <span className="flex-1">{label}</span>
                    {unread[id] ? <Unread count={unread[id]} /> : null}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      <nav
        className={cn(
          "safe-bottom flex shrink-0 border-t bg-sidebar",
          shake && "nav-shake motion-reduce:animate-none",
        )}
        data-testid="mobile-tabbar"
      >
        {direct.map((tab) => (
          <Slot
            key={tab.id}
            {...tab}
            selected={active === tab.id}
            count={unread[tab.id]}
            onClick={() => pick(tab.id)}
            testId={`mobile-tab-${tab.id}`}
          />
        ))}
        {all ? null : (
          <Slot
            label="More"
            icon={Ellipsis}
            selected={inMore || moreOpen}
            count={hiddenUnread}
            expanded={moreOpen}
            onClick={() => setMoreOpen((open) => !open)}
            testId="mobile-tab-more"
          />
        )}
      </nav>
    </>
  );
}

function Unread({ count }: { count: number }) {
  return (
    <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
      {count}
    </span>
  );
}

function Slot({
  label,
  icon: Icon,
  selected,
  count,
  expanded,
  onClick,
  testId,
}: {
  label: string;
  icon: LucideIcon;
  selected: boolean;
  count?: number;
  expanded?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-current={selected && expanded === undefined ? "page" : undefined}
      aria-expanded={expanded}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "flex h-[3.25rem] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 transition-colors duration-200 ease-out motion-reduce:transition-none",
        selected ? "text-primary" : "text-muted-foreground",
      )}
    >
      <span className="relative">
        {count ? (
          <span className="absolute -right-2.5 -top-1">
            <Unread count={count} />
          </span>
        ) : null}
        <Icon className="size-6" strokeWidth={selected ? 2.25 : 1.75} />
      </span>
      <span className="text-[10px] font-medium leading-none">{label}</span>
    </button>
  );
}
