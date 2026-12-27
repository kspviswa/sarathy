import { createContext, useContext } from "react";
import { createPortal } from "react-dom";

/**
 * Where a section puts its own controls: the window's title bar on desktop, so a
 * screen has one toolbar instead of two stacked ones. Null means there is no such
 * bar (the phone, or a chat nested in another view) and the section draws its own.
 */
export const ToolbarSlotContext = createContext<HTMLElement | null>(null);

export function SectionToolbar({
  children,
  barClassName,
  testId,
}: {
  children: React.ReactNode;
  /** Used only when the section has to draw the bar itself. */
  barClassName: string;
  testId?: string;
}) {
  const slot = useContext(ToolbarSlotContext);
  if (slot) {
    return createPortal(
      <div className="flex min-w-0 items-center gap-1" data-testid={testId}>
        {children}
      </div>,
      slot,
    );
  }
  return (
    <div className={barClassName} data-testid={testId}>
      {children}
    </div>
  );
}
