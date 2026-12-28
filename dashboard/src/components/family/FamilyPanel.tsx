import { ChevronLeft, ChevronRight, Loader2, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { PersonChats, PersonFiles, PersonQuestions } from "@/components/family/PersonActivity";
import { PersonProfile } from "@/components/family/PersonProfile";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { TabStrip } from "@/components/ui/tab-strip";
import { api } from "@/lib/api";
import type { FamilyMember, FamilyTab } from "@/lib/family";
import { relativeTime } from "@/lib/relativeTime";

/** Someone may be opening their link right now, so the open screen keeps looking. */
const REFRESH_MS = 5000;

type View = "questions" | "chats" | "files" | "profile";
const VIEWS: { id: View; label: string }[] = [
  { id: "questions", label: "Questions" },
  { id: "chats", label: "Chats" },
  { id: "files", label: "Files" },
  { id: "profile", label: "Profile" },
];

/**
 * The owner's Family section: who is in it, and for each person what they asked and
 * what they may use. One component for both shells.
 */
export function FamilyPanel({ variant }: { variant: "desktop" | "mobile" }) {
  const [people, setPeople] = useState<FamilyMember[] | null>(null);
  const [tabs, setTabs] = useState<FamilyTab[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await api.family.list();
      setPeople(res.people);
      setTabs(res.tabs);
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

  const open = people?.find((p) => p.id === openId);

  return (
    <div className="h-full overflow-y-auto" data-testid="family-panel">
      {/* Answers carry tables, charts and pictures, so they get more room. */}
      <div className={open ? "mx-auto max-w-5xl p-4 sm:p-6" : "mx-auto max-w-3xl p-4 sm:p-6"}>
        {error ? (
          <div className="mb-4 flex flex-wrap items-center gap-3 text-sm" role="alert">
            <span>Could not load your family: {error}</span>
            <Button size="sm" variant="outline" onClick={() => void refresh()}>
              Try again
            </Button>
          </div>
        ) : null}

        {people === null ? (
          error ? null : (
            <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading…
            </p>
          )
        ) : open ? (
          <PersonPage
            key={open.id}
            person={open}
            tabs={tabs}
            variant={variant}
            isNew={justAdded === open.id}
            onBack={() => {
              setOpenId(null);
              setJustAdded(null);
            }}
            onChanged={refresh}
          />
        ) : (
          <>
            {people.length > 0 ? (
              <ul className="divide-y border-y" data-testid="family-list">
                {people.map((person) => (
                  <PersonRow key={person.id} person={person} onOpen={() => setOpenId(person.id)} />
                ))}
              </ul>
            ) : adding ? null : (
              <div className="py-6">
                <h2 className="text-lg font-semibold">Share Sarathy with your family</h2>
                <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                  Add someone and send them a link. They get their own questions, chats and files,
                  apart from yours, and only the parts you switch on.
                </p>
              </div>
            )}
            {adding ? (
              <AddPerson
                onCancel={() => setAdding(false)}
                onAdded={async (id) => {
                  await refresh();
                  setAdding(false);
                  setJustAdded(id);
                  setOpenId(id);
                }}
              />
            ) : (
              <Button className="mt-4" onClick={() => setAdding(true)}>
                <Plus /> Add a person
              </Button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** "12 questions, last asked 2h ago" */
function asked(person: FamilyMember): string {
  if (!person.questions) return "Has not asked anything yet";
  const count = `${person.questions} ${person.questions === 1 ? "question" : "questions"}`;
  return `${count}, last asked ${relativeTime(person.lastAsked)}`;
}

function PersonRow({ person, onOpen }: { person: FamilyMember; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        data-testid={`family-person-${person.id}`}
        className="flex min-h-16 w-full items-center gap-3.5 py-3 text-left transition-colors hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <Initial name={person.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-base font-medium">{person.name}</span>
          <span className="block text-sm text-muted-foreground">
            {person.paused
              ? "Paused"
              : person.devices.length === 0
                ? "No device yet"
                : asked(person)}
          </span>
        </span>
        {person.usedToday > 0 ? (
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
            {person.usedToday} today
          </span>
        ) : null}
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      </button>
    </li>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-base font-semibold"
    >
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  );
}

function PersonPage({
  person,
  tabs,
  variant,
  isNew,
  onBack,
  onChanged,
}: {
  person: FamilyMember;
  tabs: FamilyTab[];
  variant: "desktop" | "mobile";
  isNew: boolean;
  onBack: () => void;
  onChanged: () => Promise<void>;
}) {
  // Somebody who has not started needs setting up, not an empty list.
  const [view, setView] = useState<View>(person.questions ? "questions" : "profile");
  return (
    <div data-testid="family-person">
      <button
        type="button"
        onClick={onBack}
        className="-ml-1.5 inline-flex h-9 items-center gap-0.5 rounded-md pr-2 text-sm text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronLeft className="size-5" aria-hidden />
        Everyone
      </button>
      <div className="mt-2 flex items-center gap-3.5">
        <Initial name={person.name} />
        <div className="min-w-0">
          <h2 className="truncate text-xl font-semibold">{person.name}</h2>
          <p className="text-sm text-muted-foreground">{asked(person)}</p>
        </div>
      </div>
      <div className="-mx-4 mt-2">
        <TabStrip
          tabs={VIEWS}
          active={view}
          onSelect={(next) => {
            setView(next);
            void onChanged();
          }}
          label={`About ${person.name}`}
          testId="family-views"
          tabTestId={(id) => `family-view-${id}`}
        />
      </div>
      <div className="mt-3">
        {view === "questions" && (
          <PersonQuestions person={person} isMobile={variant === "mobile"} />
        )}
        {view === "chats" && <PersonChats person={person} />}
        {view === "files" && <PersonFiles person={person} />}
        {view === "profile" && (
          <PersonProfile
            person={person}
            tabs={tabs}
            inviteNow={isNew}
            onChanged={onChanged}
            onRemoved={onBack}
          />
        )}
      </div>
    </div>
  );
}

function AddPerson({
  onAdded,
  onCancel,
}: {
  onAdded: (id: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [name, setName] = useState("");
  const [city, setCity] = useState("");
  const [busy, setBusy] = useState(false);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const { person } = await api.family.add({ name, city });
      await onAdded(person.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not add them. Try again.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void add(e)} className="mt-6 max-w-sm" data-testid="family-add">
      <h2 className="text-base font-semibold">Add a person</h2>
      <div className="mt-3 grid gap-4">
        <div className="grid gap-1.5">
          <Label htmlFor="family-name">Name</Label>
          <Input
            id="family-name"
            className="text-base sm:text-sm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
            autoComplete="off"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="family-city">City, for local answers (optional)</Label>
          <Input
            id="family-city"
            className="text-base sm:text-sm"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>
      <div className="mt-4 flex gap-2">
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          Add and get a link
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
