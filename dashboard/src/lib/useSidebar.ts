import { useCallback, useEffect, useState } from "react";

const KEY = "sarathy_sidebar";
/** Below this the sidebar opens over the page. Same as the `md:` classes. */
const NARROW = "(max-width: 767.98px)";

/**
 * The sidebar of the desktop shell. With room it stands beside the page, and
 * whether it is open is remembered; in a narrow window it is a drawer that
 * closes again once something is picked. The button and ⌘B work the same in both.
 */
export function useSidebar() {
  const [docked, setDocked] = useState(() => localStorage.getItem(KEY) !== "closed");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);

  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const onChange = () => {
      setNarrow(query.matches);
      setDrawerOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    localStorage.setItem(KEY, docked ? "open" : "closed");
  }, [docked]);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const toggle = useCallback(() => {
    if (narrow) setDrawerOpen((open) => !open);
    else setDocked((open) => !open);
  }, [narrow]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        toggle();
      } else if (e.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggle, closeDrawer]);

  return { docked, drawerOpen, narrow, toggle, closeDrawer };
}
