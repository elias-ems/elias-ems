import { useId } from "react";
import "./price-mode-selector.css";

export const priceModes = {
  import: "Import",
  market: "Market",
  export: "Export",
} as const;

export type PriceMode = keyof typeof priceModes;

export function PriceModeSelector({
  mode,
  onChange,
  unavailableTariffsReason,
}: {
  mode: PriceMode;
  onChange: (mode: PriceMode) => void;
  unavailableTariffsReason?: string;
}) {
  const name = useId();
  return (
    <fieldset
      className="price-mode-selector"
      aria-label="Energy price type"
      aria-description={unavailableTariffsReason}
    >
      {(Object.keys(priceModes) as PriceMode[]).map((value) => {
        const reason = value === "market" ? undefined : unavailableTariffsReason;
        return (
          <label key={value} title={reason}>
            <input
              type="radio"
              name={name}
              value={value}
              checked={mode === value}
              disabled={Boolean(reason)}
              onChange={() => onChange(value)}
            />
            <span>{priceModes[value]}</span>
          </label>
        );
      })}
    </fieldset>
  );
}
