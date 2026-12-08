import { useEffect, useId, useState } from "react";
import { ChartSvg, PricePlot, timeScale } from "../../vendor/ui/PricePlot";
import { formatMoney } from "../lib/formatters";
import type { HomePriceForecast } from "../lib/price-forecast";
import { hintStyle } from "./form";
import TitledCard from "./TitledCard";

const priceTypes = {
  market: "Market",
  export: "Export",
  import: "Import",
} as const;
type PriceType = keyof typeof priceTypes;

function isPriceType(value: string | null): value is PriceType {
  return value !== null && Object.hasOwn(priceTypes, value);
}

export default function ForecastChart({
  forecast,
  failing = false,
  storageKey,
}: {
  forecast: HomePriceForecast;
  failing?: boolean;
  storageKey?: string;
}) {
  const selectorId = useId();
  const [priceType, setPriceType] = useState<PriceType>("market");
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (isPriceType(saved)) setPriceType(saved);
    } catch {
      // Storage may be blocked in an embedded Home Assistant panel.
    }
  }, [storageKey]);

  function choosePriceType(value: PriceType) {
    setPriceType(value);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, value);
    } catch {
      // The selector still works for the current page.
    }
  }

  const { points, window, issue } = forecast;
  const bars = points.flatMap((point) => {
    const price = point[priceType];
    return price === null ? [] : [{ ...point, price }];
  });
  const prices = bars.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices);
  const range = high - low || 1;
  const x = timeScale(window.start, window.end);
  const y = (price: number) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const midnight = x(window.tomorrow);
  const priceLabel = priceTypes[priceType];
  const slots = bars.map(({ start, end, label, price, verified }) => {
    const value = formatMoney(price, "EUR/kWh");
    const detail = verified ? "Published" : "Forecast";
    return {
      id: String(start),
      time: label,
      value,
      detail,
      label: `${label}, ${value}, ${detail}`,
      style: { left: `${x(start)}%`, width: `${x(end) - x(start)}%` },
    };
  });

  return (
    <TitledCard title="Energy prices">
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <fieldset className="price-types">
          <legend className="visually-hidden">Price type</legend>
          {(Object.keys(priceTypes) as PriceType[]).map((type) => (
            <label key={type}>
              <input
                className="visually-hidden"
                type="radio"
                name={selectorId}
                value={type}
                checked={priceType === type}
                onChange={() => choosePriceType(type)}
              />
              <span>{priceTypes[type]}</span>
            </label>
          ))}
        </fieldset>
      </div>
      {bars.length > 0 && (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "max-content minmax(0, 1fr)",
              gap: "0.5rem",
              marginTop: "0.75rem",
            }}
          >
            <div
              aria-hidden="true"
              style={{
                ...hintStyle,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                textAlign: "right",
                paddingTop: "1.5rem",
              }}
            >
              <span>{formatMoney(high)}</span>
              {low !== high && <span>{formatMoney(low)}</span>}
            </div>
            <div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `minmax(0, ${midnight}fr) minmax(0, ${100 - midnight}fr)`,
                  textAlign: "center",
                  marginBottom: "0.25rem",
                }}
              >
                <strong>Today</strong>
                <strong>Tomorrow</strong>
              </div>
              <PricePlot
                slots={slots}
                hoverScope={priceType}
                renderGraph={(activeId) => (
                  <ChartSvg
                    label={`${priceLabel} prices in EUR per kWh for today and tomorrow`}
                  >
                    <line
                      x1="0"
                      x2="100"
                      y1={zero}
                      y2={zero}
                      stroke="var(--color-border-strong)"
                      vectorEffect="non-scaling-stroke"
                    />
                    <line
                      x1={midnight}
                      x2={midnight}
                      y1="0"
                      y2="100"
                      stroke="var(--color-border-strong)"
                      vectorEffect="non-scaling-stroke"
                    />
                    {bars.map((bar) => {
                      const top = y(bar.price);
                      const start = x(bar.start);
                      const width = x(bar.end) - start;
                      const selected = activeId === String(bar.start);
                      return (
                        <rect
                          key={bar.start}
                          x={start}
                          y={Math.min(top, zero)}
                          width={width * 0.9}
                          height={Math.max(0.7, Math.abs(top - zero))}
                          fill={
                            selected
                              ? "var(--color-chart-now)"
                              : bar.verified
                                ? "var(--color-link)"
                                : "var(--color-chart-bar)"
                          }
                        />
                      );
                    })}
                  </ChartSvg>
                )}
              />
            </div>
          </div>
          <p
            style={{
              ...hintStyle,
              marginTop: "0.5rem",
              display: "flex",
              flexWrap: "wrap",
              gap: "0.75rem",
            }}
          >
            <span>EUR/kWh</span>
            <span>
              <span aria-hidden="true" style={{ color: "var(--color-link)" }}>
                ■
              </span>{" "}
              Published
            </span>
            <span>
              <span
                aria-hidden="true"
                style={{ color: "var(--color-chart-bar)" }}
              >
                ■
              </span>{" "}
              Forecast
            </span>
          </p>
        </>
      )}
      {(failing || issue || (points.length > 0 && bars.length === 0)) && (
        <p role="status" style={{ ...hintStyle, marginTop: "0.5rem" }}>
          {failing
            ? "Price chart could not refresh."
            : (issue ?? `No ${priceType} prices are available.`)}
        </p>
      )}
    </TitledCard>
  );
}
