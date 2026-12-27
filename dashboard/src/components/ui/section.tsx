import * as React from "react";

import { cn } from "@/lib/utils";

type Div = React.HTMLAttributes<HTMLDivElement>;

/**
 * A titled part of a page, without a box. Settings used to be boxes inside boxes;
 * a frame now means "this is one thing you can act on" (a provider, a request).
 */
export function Section({ className, ...props }: Div) {
  return <section className={cn("flex flex-col gap-4", className)} {...props} />;
}

export function SectionHeader({ className, ...props }: Div) {
  return <div className={cn("flex flex-col gap-1", className)} {...props} />;
}

export function SectionTitle({ className, ...props }: React.HTMLAttributes<HTMLHeadingElement>) {
  return <h2 className={cn("text-base font-semibold leading-snug", className)} {...props} />;
}

export function SectionDescription({ className, ...props }: Div) {
  return <p className={cn("max-w-prose text-sm text-muted-foreground", className)} {...props} />;
}

export function SectionContent({ className, ...props }: Div) {
  return <div className={className} {...props} />;
}
