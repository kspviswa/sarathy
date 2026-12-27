import { cn } from "@/lib/utils";

export type Tone = "good" | "busy" | "attention" | "bad" | "quiet";

const DOT: Record<Tone, string> = {
  good: "bg-success",
  busy: "bg-info",
  attention: "bg-warning",
  bad: "bg-destructive",
  quiet: "border border-muted-foreground/60",
};

/**
 * One way to show a state everywhere: a coloured dot and a word. The word always
 * carries the meaning, so nothing depends on telling colours apart, and the
 * colours come from the theme, so they hold up in every palette.
 */
export function StatusMark({
  tone,
  children,
  className,
}: {
  tone: Tone;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 whitespace-nowrap text-xs", className)}
      data-tone={tone}
    >
      <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[tone])} />
      {children}
    </span>
  );
}
