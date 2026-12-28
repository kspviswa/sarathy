import { Bell, BellOff } from "lucide-react";

import { NotificationCenter } from "@/components/NotificationCenter";
import type { AppNotification } from "@/lib/useNotifications";
import { cn } from "@/lib/utils";

/**
 * The one notification control in the top bar: the bell, its unread count, and a
 * struck-through bell while notifications are off. It opens the notification center,
 * which holds the on/off switch.
 */
export function NotificationBell({
  unreadIds,
  open,
  onOpenChange,
  notifications,
  onMarkAllRead,
  onMarkRead,
  onNavigate,
  onReply,
  onDelete,
  onClearAll,
  swipeToDismiss,
  notificationsEnabled = true,
  onNotificationsEnabledChange,
  disabled,
  className,
}: {
  unreadIds: string[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: AppNotification[];
  onMarkAllRead: () => void;
  onMarkRead: (id: string) => void;
  onNavigate: (tab: string) => void;
  /** Forwarded to the panel's per-item Reply action. */
  onReply?: (notification: AppNotification) => void;
  /** Forwarded to the panel's per-item delete action. */
  onDelete?: (id: string) => void;
  /** Forwarded to the panel's "Clear all" action. */
  onClearAll?: () => void;
  /** Forwarded to the panel — enable touch swipe-to-dismiss. */
  swipeToDismiss?: boolean;
  /** Off strikes the bell through and drops the count. */
  notificationsEnabled?: boolean;
  onNotificationsEnabledChange?: (enabled: boolean) => void;
  /** The saved preference is still being read. */
  disabled?: boolean;
  className?: string;
}) {
  const unreadCount = unreadIds.length;

  return (
    <>
      <button
        type="button"
        onClick={() => onOpenChange(!open)}
        aria-label={notificationsEnabled ? "Notifications" : "Notifications, off"}
        disabled={disabled}
        aria-expanded={open}
        title="Notifications"
        data-testid="notifications-bell"
        className={cn(
          "relative inline-flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50",
          open && "bg-accent text-foreground",
          className,
        )}
      >
        {notificationsEnabled ? (
          <Bell className="size-[1.125rem]" />
        ) : (
          <BellOff className="size-[1.125rem]" />
        )}
        {notificationsEnabled && unreadCount > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 min-w-[16px] rounded-full bg-destructive px-1 text-[10px] font-semibold leading-4 text-destructive-foreground tabular-nums"
            data-testid="notifications-badge"
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <NotificationCenter
          notifications={notifications}
          unreadIds={unreadIds}
          open={open}
          onOpenChange={onOpenChange}
          onMarkAllRead={onMarkAllRead}
          onMarkRead={onMarkRead}
          onNavigate={onNavigate}
          onReply={onReply}
          onDelete={onDelete}
          onClearAll={onClearAll}
          swipeToDismiss={swipeToDismiss}
          notificationsEnabled={notificationsEnabled}
          onNotificationsEnabledChange={onNotificationsEnabledChange}
        />
      )}
    </>
  );
}
