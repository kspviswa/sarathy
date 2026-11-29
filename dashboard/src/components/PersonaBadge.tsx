import { cn } from "@/lib/utils";
import { personaIcon } from "@/lib/personaIcons";
import { personaSentence } from "@/lib/consult";
import type { PersonaIdentity } from "@/lib/types";

export type PersonaBadgeVariant = "chip" | "header" | "card";

export interface PersonaBadgeProps {
  persona: PersonaIdentity;
  variant: PersonaBadgeVariant;
  caseCount?: number;
  tone?: string | null;
  testId?: string;
  className?: string;
}

export function PersonaBadge({
  persona,
  variant,
  caseCount,
  tone,
  testId = "persona-badge",
  className,
}: PersonaBadgeProps) {
  const Icon = personaIcon(persona.icon);
  const name = persona.name || "Persona";
  const classLabel = persona.class || "advisor";
  const description = personaSentence(tone);
  const layout =
    variant === "chip"
      ? "inline-flex min-w-0 max-w-full items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground"
      : variant === "header"
        ? "flex min-w-0 items-center gap-2"
        : "flex w-full min-w-0 flex-col gap-2 rounded-lg border p-3 text-left";

  return (
    <div
      data-testid={testId}
      data-variant={variant}
      data-persona-name={name}
      data-persona-icon={persona.icon || "user-round"}
      className={cn(layout, className)}
    >
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary",
          variant === "chip" && "size-3.5",
          variant === "header" && "size-7",
          variant === "card" && "size-8",
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn(variant === "chip" ? "size-3" : "size-4")}
        />
      </span>
      <span
        className={cn(
          "min-w-0 truncate",
          variant === "chip" && "truncate",
          variant === "header" && "truncate text-sm font-semibold",
          variant === "card" && "truncate text-sm font-medium",
        )}
      >
        {name}
      </span>
      {variant !== "chip" && (
        <span className="shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
          {classLabel}
        </span>
      )}
      {variant !== "chip" && caseCount !== undefined && (
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {caseCount} {caseCount === 1 ? "case" : "cases"}
        </span>
      )}
      {variant === "card" && description && (
        <span className="line-clamp-1 w-full text-xs text-muted-foreground">
          {description}
        </span>
      )}
    </div>
  );
}
