import { useCallback, useState } from "react";

import { useComposerFontScale } from "@/components/ChatFontScaleControl";

const KEY = "sarathy_composer_format";

/** Whether the formatting tools are out, remembered, and the Markdown preview they own. */
export function useComposerFormat() {
  // The size control lives in the tools; the size itself applies with them closed too.
  useComposerFontScale();
  const [formatOpen, setFormatOpen] = useState(() => localStorage.getItem(KEY) === "1");
  const [composerPreview, setComposerPreview] = useState(false);

  const toggleFormat = useCallback(() => {
    setFormatOpen((open) => {
      localStorage.setItem(KEY, open ? "0" : "1");
      return !open;
    });
    // The way back from the preview is in the tools, so it cannot outlive them.
    setComposerPreview(false);
  }, []);

  return { formatOpen, toggleFormat, composerPreview, setComposerPreview };
}
