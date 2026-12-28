import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { api, AuthError, getToken, setToken } from "@/lib/api";
import { setActiveAskThreadId } from "@/lib/ask";
import { guessDeviceName, inviteCode } from "@/lib/family";

/**
 * Opening an invite link lands here instead of in the app. Both shells use it.
 *
 * A device that is already signed in is asked first: the owner trying out the link
 * would otherwise lose their own access on that device and use up the invite.
 */
export function JoinGate({ children }: { children: ReactNode }) {
  const [code, setCode] = useState(() => inviteCode(window.location.hash));
  useEffect(() => {
    const onHash = () => setCode(inviteCode(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  if (!code) return children;
  return <Join key={code} code={code} onLeave={() => (dropCode(), setCode(null))} />;
}

function dropCode() {
  window.history.replaceState({}, "", window.location.pathname);
}

/** The invite is no good any more, so trying it again is no use. */
class UsedInvite extends Error {
  constructor() {
    super("This link has expired or was already used. Ask for a new one.");
  }
}

/**
 * Use an invite. The page starts over afterwards, so nothing a previous user of this
 * device had loaded stays in memory. Rejects with words for the person to read.
 */
export async function joinWith(code: string): Promise<void> {
  let token: string;
  try {
    token = (await api.join(code, guessDeviceName())).token;
  } catch (err) {
    if (err instanceof AuthError) throw new UsedInvite();
    throw new Error("Could not reach Sarathy. Check your connection, then try again.");
  }
  setToken(token);
  setActiveAskThreadId(null);
  dropCode();
  window.location.reload();
}

function Join({ code, onLeave }: { code: string; onLeave: () => void }) {
  const [asking, setAsking] = useState(() => Boolean(getToken()));
  const [error, setError] = useState<Error | null>(null);
  // An invite works once, and React may run an effect twice.
  const started = useRef(false);

  const join = useCallback(() => {
    if (started.current) return;
    started.current = true;
    setAsking(false);
    setError(null);
    joinWith(code).catch((err: Error) => {
      started.current = false;
      setError(err);
    });
  }, [code]);

  useEffect(() => {
    if (!asking) join();
    // Only on arrival; after that the buttons decide.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className="safe-top flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center"
      data-testid="join-view"
    >
      <Logo size={56} />
      {asking ? (
        <>
          <div className="max-w-sm">
            <h1 className="text-xl font-semibold">This device is already signed in</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              Using the link here signs it out and hands it to the person the link was made for.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <Button onClick={onLeave}>Stay signed in</Button>
            <Button variant="outline" onClick={join}>
              Use the link here
            </Button>
          </div>
        </>
      ) : error ? (
        <>
          <p className="max-w-sm text-base" role="alert">
            {error.message}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            {error instanceof UsedInvite ? null : <Button onClick={join}>Try again</Button>}
            <Button variant="outline" onClick={onLeave}>
              Close
            </Button>
          </div>
        </>
      ) : (
        <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
          <Loader2 className="size-4 animate-spin" /> Setting up this device…
        </p>
      )}
    </div>
  );
}
