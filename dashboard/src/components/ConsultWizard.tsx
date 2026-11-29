import { ArrowLeft, ArrowRight, Loader2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";

import { PersonaBadge } from "@/components/PersonaBadge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { personaSentence } from "@/lib/consult";
import type { PersonaSummary } from "@/lib/types";

type Step = 1 | 2 | 3;

/**
 * New-consult wizard (spec 193 §B). One shared component mounted by
 * ConsultSurface in BOTH shells — the consult tab never switches tabs and the
 * mobile tree has no copy. Radix Dialog supplies Escape/backdrop dismissal.
 */
export function ConsultWizard({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (key: string) => void;
}) {
  const [step, setStep] = useState<Step>(1);
  const [personas, setPersonas] = useState<PersonaSummary[]>([]);
  const [persona, setPersona] = useState<PersonaSummary | null>(null);
  const [question, setQuestion] = useState("");
  const [jurisdictions, setJurisdictions] = useState("CA, IN");
  const [error, setError] = useState<string | null>(null);
  const [loadingPersonas, setLoadingPersonas] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingPersonas(true);
    setError(null);
    void api
      .personas()
      .then((response) => {
        if (!cancelled) setPersonas(response.personas ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Could not load personas");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingPersonas(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const close = () => {
    if (dispatching) return;
    onClose();
  };

  const dispatch = async () => {
    if (!persona || !question.trim() || dispatching) return;
    setDispatching(true);
    setError(null);
    try {
      const created = await api.consultCreate({
        persona: persona.slug,
        question,
        jurisdictions: jurisdictions
          .split(",")
          .map((part) => part.trim())
          .filter(Boolean),
      });
      onCreated(created.key);
      setStep(1);
      setPersona(null);
      setQuestion("");
      onClose();
    } catch (err) {
      // The typed question is deliberately kept: a failed dispatch must never
      // cost the reader their words (spec 193 §B.9).
      setError(err instanceof Error ? err.message : "Could not dispatch the consult");
    } finally {
      setDispatching(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : close())}>
      <DialogContent
        data-testid="consult-wizard"
        className="flex max-h-[85vh] w-[calc(100vw-1rem)] max-w-xl flex-col overflow-hidden"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="size-4 text-primary" />
            New consult
          </DialogTitle>
          <DialogDescription>
            Step {step} of 3 — {step === 1 ? "choose a persona" : step === 2 ? "ask the question" : "review and dispatch"}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto py-1">
          {step === 1 ? (
            <div data-testid="consult-wizard-step-persona" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {loadingPersonas ? (
                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" />
                  Loading personas…
                </div>
              ) : null}
              {personas.map((item) => (
                <button
                  key={item.slug}
                  type="button"
                  data-testid="consult-wizard-persona"
                  data-slug={item.slug}
                  aria-pressed={persona?.slug === item.slug}
                  onClick={() => setPersona(item)}
                  className={`w-full rounded-lg border p-2 text-left transition-colors hover:bg-accent ${
                    persona?.slug === item.slug ? "border-primary bg-accent" : ""
                  }`}
                >
                  <PersonaBadge persona={item} variant="card" />
                  <span className="mt-1 block text-xs text-muted-foreground">
                    {personaSentence(item.tone)}
                  </span>
                </button>
              ))}
              {!loadingPersonas && personas.length === 0 && !error ? (
                <p className="text-sm text-muted-foreground">No personas are available.</p>
              ) : null}
            </div>
          ) : null}

          {step === 2 ? (
            <div data-testid="consult-wizard-step-question" className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-sm">
                Question
                <Textarea
                  data-testid="consult-wizard-question"
                  rows={4}
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  placeholder="What do you want the research agent to find out?"
                  className="min-h-24 text-base"
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Jurisdictions
                <input
                  data-testid="consult-wizard-jurisdictions"
                  type="text"
                  value={jurisdictions}
                  onChange={(event) => setJurisdictions(event.target.value)}
                  className="h-10 rounded-md border bg-background px-3 text-base"
                />
                <span className="text-xs text-muted-foreground">Comma-separated; optional.</span>
              </label>
            </div>
          ) : null}

          {step === 3 ? (
            <div data-testid="consult-wizard-step-review" className="flex flex-col gap-3 text-sm">
              <div>
                <span className="text-xs uppercase tracking-wide text-muted-foreground">Persona</span>
                <p>{persona?.name || "—"}</p>
              </div>
              <div>
                <span className="text-xs uppercase tracking-wide text-muted-foreground">Question</span>
                <p data-testid="consult-wizard-review-question" className="whitespace-pre-wrap break-words">
                  {question}
                </p>
              </div>
              <div>
                <span className="text-xs uppercase tracking-wide text-muted-foreground">Jurisdictions</span>
                <p>{jurisdictions || "—"}</p>
              </div>
            </div>
          ) : null}

          {error ? (
            <p data-testid="consult-wizard-error" className="mt-3 text-sm text-destructive" role="alert">
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter className="border-t pt-3">
          <Button type="button" variant="ghost" data-testid="consult-wizard-cancel" onClick={close}>
            Cancel
          </Button>
          <div className="flex flex-1 items-center justify-end gap-2">
            {step > 1 ? (
              <Button
                type="button"
                variant="outline"
                data-testid="consult-wizard-back"
                onClick={() => setStep((value) => (value - 1) as Step)}
                disabled={dispatching}
              >
                <ArrowLeft className="size-4" />
                Back
              </Button>
            ) : null}
            {step < 3 ? (
              <Button
                type="button"
                data-testid="consult-wizard-next"
                disabled={step === 1 ? !persona : !question.trim()}
                onClick={() => setStep((value) => (value + 1) as Step)}
              >
                Next
                <ArrowRight className="size-4" />
              </Button>
            ) : (
              <Button
                type="button"
                data-testid="consult-wizard-dispatch"
                disabled={dispatching}
                onClick={() => void dispatch()}
              >
                {dispatching ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
                Dispatch
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default ConsultWizard;
