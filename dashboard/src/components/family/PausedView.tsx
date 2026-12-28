import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";

/** A family member whose access is paused, or who has no tabs switched on yet. */
export function PausedView({ name, onRetry }: { name: string; onRetry: () => void }) {
  return (
    <div
      className="safe-top flex min-h-dvh flex-col items-center justify-center gap-5 px-6 text-center"
      data-testid="paused-view"
    >
      <Logo size={56} />
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">Hi {name}, Sarathy is off for you right now</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Your questions are still here. This page opens again when it is switched back on.
        </p>
      </div>
      <Button variant="outline" onClick={onRetry}>
        Check again
      </Button>
    </div>
  );
}
