import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { copyText } from "@/components/ask/copy";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { formatLastSeen } from "@/lib/devices";
import {
  inviteLink,
  TAB_INFO,
  type FamilyChange,
  type FamilyMember,
  type FamilyTab,
} from "@/lib/family";
import { qrCode } from "@/lib/qr";

/** One person's devices, switches and details. Every switch works at once. */
export function PersonProfile({
  person,
  tabs,
  inviteNow,
  onChanged,
  onRemoved,
}: {
  person: FamilyMember;
  /** What can be given at all; the gateway lists only what is ready. */
  tabs: FamilyTab[];
  /** Just added: the link is the next thing needed, so show it straight away. */
  inviteNow: boolean;
  onChanged: () => Promise<void>;
  onRemoved: () => void;
}) {
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    try {
      await action();
      await onChanged();
      if (done) toast.success(done);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "That did not work. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }
  const change = (patch: FamilyChange, done?: string) =>
    run(() => api.family.update(person.id, patch), done);

  return (
    <div className="flex max-w-2xl flex-col gap-9">
      <Devices person={person} busy={busy} run={run} inviteNow={inviteNow} />

      <section>
        <h3 className="text-base font-semibold">What {person.name} can use</h3>
        <ul className="mt-2 divide-y border-y">
          {tabs.map((tab) => (
            <li key={tab} className="flex min-h-14 items-center gap-4 py-2.5">
              <label htmlFor={`family-tab-${tab}`} className="min-w-0 flex-1 text-sm">
                <span className="block font-medium">{TAB_INFO[tab]?.label ?? tab}</span>
                <span className="block text-muted-foreground">{TAB_INFO[tab]?.gives}</span>
              </label>
              <Switch
                id={`family-tab-${tab}`}
                checked={person.tabs.includes(tab)}
                disabled={busy}
                onCheckedChange={(on) =>
                  void change({
                    tabs: tabs.filter((t) => (t === tab ? on : person.tabs.includes(t))),
                  })
                }
              />
            </li>
          ))}
        </ul>
      </section>

      <Details person={person} busy={busy} change={change} />

      <section>
        <h3 className="text-base font-semibold">Pause or remove</h3>
        <div className="mt-2 flex min-h-14 items-center gap-4 border-y py-2.5">
          <label htmlFor="family-paused" className="min-w-0 flex-1 text-sm">
            <span className="block font-medium">Pause {person.name}</span>
            <span className="block text-muted-foreground">
              Nothing works on their devices until you switch this off again
            </span>
          </label>
          <Switch
            id="family-paused"
            checked={person.paused}
            disabled={busy}
            onCheckedChange={(paused) => void change({ paused })}
          />
        </div>
        <Button
          variant="ghost"
          className="-ml-3 mt-3 text-destructive hover:text-destructive"
          disabled={busy}
          onClick={() => {
            const sure = window.confirm(
              `Remove ${person.name}? Their devices stop working right away, and they leave this list. Their folder stays on the server.`,
            );
            if (!sure) return;
            void run(() => api.family.remove(person.id), `Removed ${person.name}`).then(
              (ok) => ok && onRemoved(),
            );
          }}
        >
          Remove {person.name}
        </Button>
      </section>
    </div>
  );
}

function Devices({
  person,
  busy,
  run,
  inviteNow,
}: {
  person: FamilyMember;
  busy: boolean;
  run: (action: () => Promise<unknown>, done?: string) => Promise<boolean>;
  inviteNow: boolean;
}) {
  const [invite, setInvite] = useState<{ code: string; expiresAt: number } | null>(null);

  const makeInvite = useCallback(async () => {
    try {
      setInvite(await api.family.invite(person.id));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not make a link. Try again.");
    }
  }, [person.id]);

  const asked = useRef(false);
  useEffect(() => {
    if (!inviteNow || asked.current || person.devices.length) return;
    asked.current = true;
    void makeInvite();
  }, [inviteNow, makeInvite, person.devices.length]);

  // A new device means the link was used, so it is no good to anyone now.
  const ids = person.devices.map((d) => d.id).join();
  const before = useRef(ids);
  useEffect(() => {
    const known = before.current.split(",");
    const added = person.devices.find((d) => !known.includes(d.id));
    before.current = ids;
    if (!added) return;
    setInvite(null);
    toast.success(`${person.name} is in, on their ${added.name}`);
  }, [ids, person]);

  return (
    <section>
      <h3 className="text-base font-semibold">Devices</h3>
      {person.devices.length > 0 ? (
        <ul className="mt-2 divide-y border-y">
          {person.devices.map((device) => (
            <li key={device.id} className="flex min-h-14 items-center gap-4 py-2">
              <div className="min-w-0 flex-1 text-sm">
                <p className="truncate font-medium">{device.name || "Unnamed device"}</p>
                <p className="text-muted-foreground">Used {formatLastSeen(device.lastSeen)}</p>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="-mr-3 text-destructive hover:text-destructive"
                disabled={busy}
                aria-label={`Remove ${device.name}`}
                onClick={() => {
                  if (!window.confirm(`Remove ${device.name}? It is signed out right away.`)) return;
                  void run(
                    () => api.family.removeDevice(person.id, device.id),
                    `Removed ${device.name}`,
                  );
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {invite ? (
        <Invite invite={invite} name={person.name} onRenew={() => void makeInvite()} />
      ) : (
        <Button className="mt-3" variant="outline" onClick={() => void makeInvite()}>
          {person.devices.length ? "Add another device" : "Get a link"}
        </Button>
      )}
    </section>
  );
}

function Invite({
  invite,
  name,
  onRenew,
}: {
  invite: { code: string; expiresAt: number };
  name: string;
  onRenew: () => void;
}) {
  const link = inviteLink(invite.code);
  const until = new Date(invite.expiresAt * 1000).toLocaleString([], {
    weekday: "long",
    hour: "numeric",
    minute: "2-digit",
  });
  // The link repeats the address in the owner's own browser.
  const onlyHere = ["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

  return (
    <div className="mt-3 flex flex-wrap gap-5" data-testid="family-invite">
      <QrCode text={link} label={`Code for ${name}'s device`} />
      <div className="min-w-0 flex-1 basis-60 text-sm">
        {onlyHere ? (
          <p role="alert">
            This link only works on this computer, because you opened Sarathy at{" "}
            {window.location.hostname}. Open Sarathy at the address {name} will use, then get the
            link there.
          </p>
        ) : (
          <p>Scan this with {name}'s device, or send them the link and have them open it.</p>
        )}
        <p className="mt-2 text-muted-foreground">
          It works once, until {until}. Getting a new link cancels this one.
        </p>
        <code className="mt-3 block select-all break-all rounded-md bg-muted px-3 py-2 font-mono text-xs">
          {link}
        </code>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            size="sm"
            onClick={() =>
              void copyText(link).then((ok) =>
                ok
                  ? toast.success("Link copied")
                  : toast.error("Could not copy. Select the link and copy it by hand."),
              )
            }
          >
            Copy link
          </Button>
          <Button size="sm" variant="ghost" onClick={onRenew}>
            Get a new link
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Black on white in every theme: many cameras cannot read a code the other way round. */
function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const rows = qrCode(text);
    const squares = rows.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : [])),
    );
    return { path: squares.join(""), size: rows.length + 8 };
  }, [text]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="size-52 shrink-0 rounded-lg"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function Details({
  person,
  busy,
  change,
}: {
  person: FamilyMember;
  busy: boolean;
  change: (patch: FamilyChange, done?: string) => Promise<boolean>;
}) {
  const saved = {
    name: person.name,
    city: person.city,
    note: person.note,
    limit: String(person.dailyLimit),
  };
  const [form, setForm] = useState(saved);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));
  const dirty = (Object.keys(saved) as (keyof typeof form)[]).some((k) => form[k] !== saved[k]);
  const limitOk = /^\d{1,4}$/.test(form.limit);

  return (
    <section>
      <h3 className="text-base font-semibold">About {person.name}</h3>
      <form
        className="mt-3 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void change(
            { name: form.name, city: form.city, note: form.note, dailyLimit: Number(form.limit) },
            "Saved",
          );
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="family-edit-name" label="Name" value={form.name} onChange={set("name")} />
          <Field id="family-edit-city" label="City" value={form.city} onChange={set("city")} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="family-edit-note">What Sarathy should know about them</Label>
          <Textarea
            id="family-edit-note"
            className="text-base sm:text-sm"
            value={form.note}
            onChange={set("note")}
            placeholder="Vegetarian, likes short answers"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="family-edit-limit">Questions and messages a day (0 for no limit)</Label>
          <Input
            id="family-edit-limit"
            className="w-24 text-base sm:text-sm"
            inputMode="numeric"
            value={form.limit}
            onChange={set("limit")}
            aria-invalid={!limitOk}
          />
        </div>
        <div>
          <Button type="submit" disabled={busy || !dirty || !limitOk || !form.name.trim()}>
            {busy && dirty ? <Loader2 className="animate-spin" /> : null}
            Save
          </Button>
        </div>
      </form>
    </section>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        className="text-base sm:text-sm"
        value={value}
        onChange={onChange}
        autoComplete="off"
      />
    </div>
  );
}
