import { useEffect, useState } from "react";
import { type PriceMode, priceModes } from "./PriceModeSelector";

export function usePriceMode(storageKey?: string) {
  const [preferredMode, setPreferredMode] = useState<PriceMode | null>(null);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (saved !== null && Object.hasOwn(priceModes, saved)) setPreferredMode(saved as PriceMode);
    } catch {
      // Storage may be blocked in an embedded Home Assistant panel.
    }
  }, [storageKey]);

  function choosePriceType(value: PriceMode) {
    setPreferredMode(value);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // The selector still works for the current page.
    }
  }

  return [preferredMode, choosePriceType] as const;
}
