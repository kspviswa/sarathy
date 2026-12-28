import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { api, AuthError, clearToken, getToken } from "@/lib/api";
import { setAskListMode } from "@/lib/ask";
import type { Person } from "@/lib/family";
import type { DashboardSocket } from "@/lib/ws";

/**
 * Who is using this device: nobody yet, the owner, or a family member.
 *
 * Both shells start here. What a family member may open can change while the page
 * is open, so the gateway says when to look again, and so does a reconnect.
 */
export function useAccount(socket: DashboardSocket | null) {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [person, setPerson] = useState<Person | null>(null);
  const [known, setKnown] = useState(false);
  const started = useRef(false);

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setAuthed(false);
      return;
    }
    try {
      const me = await api.me();
      setPerson(me?.person ?? null);
      setKnown(true);
      // Ask is what they mostly use, so History opens on their questions.
      if (!started.current && me?.person?.tabs.includes("ask")) setAskListMode("asks");
      started.current = true;
      setAuthed(true);
    } catch (err) {
      if (err instanceof AuthError) {
        clearToken();
        setPerson(null);
        setAuthed(false);
        return;
      }
      toast.error(err instanceof Error ? err.message : "Connection failed");
      // Signed in but not known as whom: asked again when the gateway is back.
      setAuthed((was) => was ?? true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!socket || (known && !person)) return;
    const offOpen = socket.onOpen(() => void refresh());
    const offFrame = socket.onFrame((frame) => {
      if (frame.type === "access") void refresh();
    });
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      offOpen();
      offFrame();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [socket, known, person, refresh]);

  const signOut = useCallback(() => {
    // A family member has no pairing key to type, so signing out costs them a new link.
    if (person && !window.confirm("Sign out? You need a new link to get back in.")) return;
    void api.logout();
    clearToken();
    if (person) {
      // Their questions are in memory; the next user of this device starts clean.
      window.location.reload();
      return;
    }
    setAuthed(false);
  }, [person]);

  return { authed, person, refresh, signOut };
}
