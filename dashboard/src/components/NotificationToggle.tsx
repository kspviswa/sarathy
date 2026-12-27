import { BellOff, BellRing } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The notification on/off toggle (spec 125 §B1).
 *
 * This is the PRIMARY control for notifications and it is always visible — the
 * question "are notifications on?" should never require opening the panel. The
 * bell + unread badge sits beside it and only exists when notifications are on.
 *
 * While the persisted preference is still resolving the caller passes
 * `disabled`, so the control never flashes the wrong state on first paint.
 */
export function NotificationToggle({
  checked,
  onCheckedChange,
  disabled,
  className,
}: {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label="Enable notifications"
      title={checked ? "Notifications are on" : "Notifications are off"}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      data-state={checked ? "checked" : "unchecked"}
      data-testid="notifications-toggle"
      className={cn(
        "inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50",
        className,
      )}
    >
      {checked ? <BellRing className="size-[1.125rem]" /> : <BellOff className="size-[1.125rem]" />}
    </button>
  );
}
