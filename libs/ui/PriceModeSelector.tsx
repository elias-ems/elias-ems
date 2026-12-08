import { useId } from "react";
import "./price-mode-selector.css";

export const priceModes = {
  market: "Market",
  export: "Export",
  import: "Import",
} as const;

export type PriceMode = keyof typeof priceModes;

export function PriceModeSelector({
  mode,
  onChange,
}: {
  mode: PriceMode;
  onChange: (mode: PriceMode) => void;
}) {
  const name = useId();
  return (
    <fieldset className="price-mode-selector" aria-label="Energy price type">
      {(Object.keys(priceModes) as PriceMode[]).map((value) => (
        <label key={value}>
          <input
            type="radio"
            name={name}
            value={value}
            checked={mode === value}
            onChange={() => onChange(value)}
          />
          <span>{priceModes[value]}</span>
        </label>
      ))}
    </fieldset>
  );
}
