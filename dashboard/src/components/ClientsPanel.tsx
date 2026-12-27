import { AlertTriangle, Check, Copy, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { StatusMark } from "@/components/StatusMark";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { describeMachine, gatewayAddress, sortClients, workState } from "@/lib/clients";
import { formatLastSeen } from "@/lib/devices";
import type { ClientInfo, ClientsResponse, ClientTool, PendingClient } from "@/lib/types";

/** A machine can ask to connect at any moment, so the open screen keeps looking. */
const REFRESH_MS = 4000;

/**
 * Settings, Clients: the machines Sarathy may use, and the ones asking.
 *
 * ONE component for both shells. The pairing code is the largest thing on the
 * screen on purpose: comparing it with the machine is the only step that proves
 * who is asking, and it is the one people skip when it looks like small print.
 */
export function ClientsPanel() {
  const [data, setData] = useState<ClientsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setData(await api.clients.list());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The gateway did not answer");
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!document.hidden) void refresh();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  async function run(id: string, action: () => Promise<unknown>, done: string) {
    setBusyId(id);
    try {
      await action();
      toast.success(done);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That did not work. Try again.");
    } finally {
      await refresh();
      setBusyId(null);
    }
  }

  if (data === null) {
    return error ? (
      <LoadError message={error} onRetry={() => void refresh()} />
    ) : (
      <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Loading clients…
      </p>
    );
  }

  if (!data.enabled) {
    return (
      <div className="text-sm" data-testid="clients-off">
        <p className="font-medium">Clients are turned off</p>
        <p className="mt-1 text-muted-foreground">
          Set <code className="font-mono text-xs">channels.clients.enabled</code> to true in the
          JSON tab, then restart the gateway.
        </p>
      </div>
    );
  }

  const accepted = sortClients(data.clients.filter((c) => c.status === "accepted"));
  const blocked = sortClients(data.clients.filter((c) => c.status !== "accepted"));
  const names = new Map(data.clients.map((c) => [c.id, c.name]));

  return (
    <div className="flex flex-col gap-8" data-testid="clients-panel">
      {error ? <LoadError message={error} onRetry={() => void refresh()} /> : null}

      {data.pending.map((client) => (
        <PendingRequest
          key={client.id}
          client={client}
          busy={busyId === client.id}
          onAccept={() =>
            void run(
              client.id,
              () => api.clients.accept(client.id, client.code),
              `Accepted ${client.name}`,
            )
          }
          onReject={() =>
            void run(
              client.id,
              () => api.clients.reject(client.id, client.code),
              `Rejected ${client.name}`,
            )
          }
        />
      ))}

      {accepted.length > 0 ? (
        <section>
          <h2 className="text-base font-semibold">Clients</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Sarathy can use the tools each machine offers. Folders, tools and approvals are set on
            the machine itself.
          </p>
          <ul className="mt-3 divide-y border-y">
            {accepted.map((client) => (
              <ClientRow
                key={client.id}
                client={client}
                busy={busyId === client.id}
                onRemove={() => {
                  if (
                    !window.confirm(
                      `Remove ${client.name}? Sarathy loses its tools right away, and work running there is stopped.`,
                    )
                  )
                    return;
                  void run(
                    client.id,
                    () => api.clients.revoke(client.id),
                    `Removed ${client.name}`,
                  );
                }}
              />
            ))}
          </ul>
        </section>
      ) : null}

      <ConnectHelp first={accepted.length === 0} />

      {data.work.length > 0 ? (
        <section data-testid="clients-work">
          <h2 className="text-base font-semibold">Recent work</h2>
          <ul className="mt-3 divide-y border-y">
            {data.work.map((work) => {
              const state = workState(work);
              return (
                <li
                  key={work.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm"
                >
                  <span className="min-w-0">
                    <span className="font-medium">{work.tool}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      on {names.get(work.node) ?? work.node}
                      {work.workspace ? ` in ${work.workspace}` : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-4 text-xs text-muted-foreground">
                    <StatusMark tone={state.tone} className="text-foreground">
                      {state.label}
                    </StatusMark>
                    {formatLastSeen(work.finishedAt ?? work.startedAt)}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {blocked.length > 0 ? (
        <section data-testid="clients-blocked">
          <h2 className="text-base font-semibold">Not allowed</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            These machines are turned away. Forget one to let it ask again.
          </p>
          <ul className="mt-3 divide-y border-y">
            {blocked.map((client) => (
              <li
                key={client.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
                data-testid={`client-blocked-${client.id}`}
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{client.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {client.status === "revoked" ? "Removed by you" : "Rejected by you"}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busyId === client.id}
                  onClick={() =>
                    void run(
                      client.id,
                      () => api.clients.forget(client.id),
                      `Forgot ${client.name}`,
                    )
                  }
                >
                  Forget
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function PendingRequest({
  client,
  busy,
  onAccept,
  onReject,
}: {
  client: PendingClient;
  busy: boolean;
  onAccept: () => void;
  onReject: () => void;
}) {
  const machine = describeMachine(client);
  return (
    <section
      className="rounded-xl border border-primary/50 bg-card p-5 sm:p-6"
      data-testid={`client-pending-${client.id}`}
      aria-label={`${client.name} wants to connect`}
    >
      <h2 className="text-base font-semibold">{client.name} wants to connect</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {machine ? `${machine}. ` : ""}Asked {formatLastSeen(client.askedAt)}.
      </p>

      {client.keyChanged ? (
        <p className="mt-4 flex items-start gap-2 text-sm">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          <span>
            You know a client called {client.id}, but this one has a different key. That happens
            after a reinstall. If nobody reinstalled it, reject this request.
          </span>
        </p>
      ) : null}

      <p
        className="mt-5 flex flex-wrap gap-x-[0.6em] gap-y-1 font-mono text-xl font-semibold leading-tight tabular-nums sm:text-3xl"
        data-testid="client-code"
      >
        {/* Groups wrap whole on a phone, so a code is never split mid-group. */}
        {client.code.split("-").map((group, i) => (
          <span key={i} className="whitespace-nowrap">
            {group}
          </span>
        ))}
      </p>
      <p className="mt-3 max-w-prose text-sm text-muted-foreground">
        The machine shows a code too. Accept only if every character matches.
      </p>

      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={onAccept} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          Codes match, accept
        </Button>
        <Button variant="outline" onClick={onReject} disabled={busy}>
          Reject
        </Button>
      </div>
    </section>
  );
}

function ClientRow({
  client,
  busy,
  onRemove,
}: {
  client: ClientInfo;
  busy: boolean;
  onRemove: () => void;
}) {
  const machine = describeMachine(client);
  return (
    <li className="py-4" data-testid={`client-row-${client.id}`}>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-sm font-semibold">{client.name}</span>
            <StatusMark
              tone={client.online ? "good" : "quiet"}
              className={client.online ? undefined : "text-muted-foreground"}
            >
              {client.online ? "Online" : `Offline, seen ${formatLastSeen(client.lastSeen)}`}
            </StatusMark>
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {machine ? `${machine}, ` : ""}client {client.version}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          className="-mr-3 shrink-0 text-destructive hover:text-destructive"
          onClick={onRemove}
          disabled={busy}
          aria-label={`Remove ${client.name}`}
        >
          Remove
        </Button>
      </div>
      {client.online ? <Tools tools={client.tools} /> : null}
    </li>
  );
}

function Tools({ tools }: { tools: ClientTool[] }) {
  if (tools.length === 0) {
    return (
      <p className="mt-3 text-sm text-muted-foreground">
        No tools are turned on. Turn some on in the client app on that machine.
      </p>
    );
  }
  return (
    <ul className="mt-3 grid gap-x-8 gap-y-2 sm:grid-cols-2">
      {tools.map((tool) => (
        <li key={tool.name} className="min-w-0 text-sm" title={tool.name}>
          {tool.title || tool.name}
          <span className="block text-xs text-muted-foreground">
            {tool.workspaces.length > 0 ? `In ${tool.workspaces.join(", ")}. ` : ""}
            {tool.asks ? "Its owner approves each use." : "Runs without asking."}
          </span>
        </li>
      ))}
    </ul>
  );
}

function ConnectHelp({ first }: { first: boolean }) {
  const command = `sc pair --gateway ${gatewayAddress()}`;
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Browsers block the clipboard on plain http; the command stays selectable.
      toast.error("Could not copy. Select the command and copy it by hand.");
    }
  }

  return (
    <section data-testid="clients-connect">
      <h2 className="text-base font-semibold">
        {first ? "Connect your first machine" : "Connect another machine"}
      </h2>
      <p className="mt-1 max-w-prose text-sm text-muted-foreground">
        Install the Sarathy client on it and run this there. It shows a code, and the request
        appears here for you to accept.
      </p>
      <div className="mt-3 flex items-center gap-2 rounded-md bg-muted py-1.5 pl-3 pr-1.5">
        <code className="min-w-0 flex-1 select-all font-mono text-[13px]">{command}</code>
        <Button
          size="icon"
          variant="ghost"
          className="size-8 shrink-0"
          onClick={() => void copy()}
          aria-label="Copy command"
        >
          {copied ? <Check /> : <Copy />}
        </Button>
      </div>
    </section>
  );
}

function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm" role="alert">
      <span>Could not load clients: {message}</span>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
