import { Check, Image as ImageIcon } from "lucide-react";

import { imageLabel, imageProgress, imagesFinished, type ImagePhase } from "@/lib/imagePipeline";
import { cn } from "@/lib/utils";

/** What is happening to the pictures you sent, with a bar while it runs. */
export function ImageProgress({ phase, className }: { phase: ImagePhase; className?: string }) {
  const finished = imagesFinished(phase);
  const percent = Math.round(imageProgress(phase) * 100);
  return (
    <span
      className={cn("inline-flex min-w-0 items-center gap-2 text-xs text-muted-foreground", className)}
      data-testid="image-progress"
      data-stage={phase.stage}
    >
      <ImageIcon className="size-4 shrink-0" aria-hidden="true" />
      <span className="truncate">{imageLabel(phase)}</span>
      {finished ? (
        <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />
      ) : (
        <span
          role="progressbar"
          aria-label="Image progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="h-1 w-20 shrink-0 overflow-hidden rounded-full bg-foreground/10"
        >
          <span
            className="block h-full rounded-full bg-primary transition-[width] duration-500 ease-out motion-reduce:transition-none"
            style={{ width: `${percent}%` }}
          />
        </span>
      )}
    </span>
  );
}
