import { useCallback, useEffect, useState } from "react";

import { api } from "@/lib/api";
import type { PersonaSummary } from "@/lib/types";

export function usePersonaPicker(onChoose: (persona: PersonaSummary) => void) {
  const [open, setOpen] = useState(false);
  const [personas, setPersonas] = useState<PersonaSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .personas()
      .then((response) => {
        if (!cancelled) setPersonas(response.personas ?? []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setPersonas([]);
          setError(err instanceof Error ? err.message : "Could not load personas");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const openPicker = useCallback(() => setOpen(true), []);
  const closePicker = useCallback(() => setOpen(false), []);
  const choose = useCallback(
    (persona: PersonaSummary) => {
      setOpen(false);
      onChoose(persona);
    },
    [onChoose],
  );

  return { open, personas, loading, error, openPicker, closePicker, choose };
}
