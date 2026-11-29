import { Loader2, X } from "lucide-react";
import { useEffect } from "react";

import { PersonaBadge } from "@/components/PersonaBadge";
import { cn } from "@/lib/utils";
import type { PersonaSummary } from "@/lib/types";

export function PersonaPicker({
  variant,
  open,
  personas,
  loading,
  error,
  onChoose,
  onClose,
}: {
  variant: "desktop" | "mobile";
  open: boolean;
  personas: PersonaSummary[];
  loading: boolean;
  error: string | null;
  onChoose: (persona: PersonaSummary) => void;
  onClose: () => void;
}) {
  const closeLabel = "Close persona picker";

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      data-testid="persona-picker"
      role="dialog"
      aria-modal="true"
      aria-label="Choose a persona"
      className="fixed inset-0 z-40"
    >
      <button
        type="button"
        data-testid="persona-picker-scrim"
        aria-label={closeLabel}
        onClick={onClose}
        className="absolute inset-0 h-full w-full bg-black/60"
      />
      <div
        data-testid="persona-picker-panel"
        className={cn(
          "absolute z-50 flex max-h-[85dvh] flex-col gap-3 overflow-y-auto border bg-background p-4 shadow-xl",
          variant === "mobile"
            ? "inset-x-0 bottom-0 rounded-t-2xl border-b-0 pb-[calc(1rem+env(safe-area-inset-bottom))]"
            : "left-1/2 top-1/2 w-[min(42rem,calc(100vw-2rem))] max-h-[85vh] -translate-x-1/2 -translate-y-1/2 rounded-xl",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">New consult</h2>
            <p className="text-xs text-muted-foreground">
              Choose the persona for this consult.
            </p>
          </div>
          <button
            type="button"
            data-testid="persona-picker-close"
            aria-label={closeLabel}
            onClick={onClose}
            className="rounded-md p-1 text-muted-foreground hover:bg-accent"
          >
            <X className="size-4" />
          </button>
        </div>
        {loading ? (
          <div data-testid="persona-picker-loading" className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Loading personas…
          </div>
        ) : error ? (
          <div data-testid="persona-picker-error" className="py-6 text-sm text-destructive">
            {error}
          </div>
        ) : personas.length === 0 ? (
          <div data-testid="persona-picker-empty" className="py-6 text-sm text-muted-foreground">
            No personas found.
          </div>
        ) : (
          <div
            data-testid="persona-picker-grid"
            className="grid grid-cols-1 gap-2 sm:grid-cols-2"
          >
            {personas.map((persona) => (
              <button
                type="button"
                key={persona.slug}
                data-testid="persona-option"
                data-slug={persona.slug}
                onClick={() => onChoose(persona)}
                className="min-w-0 rounded-lg text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <PersonaBadge
                  persona={persona}
                  variant="card"
                  caseCount={persona.caseCount}
                  tone={persona.tone}
                  testId="persona-card"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
