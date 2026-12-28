import { useCallback, useLayoutEffect, useRef } from "react";

/** Keeps a growing list at its end until the reader scrolls up. */
export function useFollowScroll(follow: unknown) {
  const ref = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el && following.current) el.scrollTop = el.scrollHeight;
  }, [follow]);
  const onScroll = useCallback(() => {
    const el = ref.current;
    if (el) following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
  }, []);
  return { ref, onScroll };
}
