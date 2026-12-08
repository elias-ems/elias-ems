import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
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

type PointerPosition = { clientX: number; clientY: number };

function positionTooltip(tooltip: HTMLDivElement, anchor: PointerPosition) {
  const plot = tooltip.parentElement;
  if (!plot) return;
  const bounds = plot.getBoundingClientRect();
  const x = anchor.clientX - bounds.left;
  const y = anchor.clientY - bounds.top;
  const { offsetWidth: width, offsetHeight: height } = tooltip;
  const gap = 10;
  const left = x + gap + width <= bounds.width ? x + gap : x - gap - width;
  const top = y - gap >= height ? y - gap - height : y + gap;
  tooltip.style.left = `${Math.max(0, Math.min(left, bounds.width - width))}px`;
  tooltip.style.top = `${Math.max(0, Math.min(top, bounds.height - height))}px`;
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
  const chartId = useId();
  const selectorId = useId();
  const [priceType, setPriceType] = useState<PriceType>("market");
  const [hovered, setHovered] = useState<number>();
  const [focused, setFocused] = useState<number>();
  const [keyboardSlot, setKeyboardSlot] = useState<number>();
  const tooltipRef = useRef<HTMLDivElement>(null);
  const pointer = useRef<PointerPosition>(undefined);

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
    clearHover();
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
  const active = bars.find((bar) => bar.start === (hovered ?? focused));
  const activeStart = active?.start;

  useLayoutEffect(() => {
    const tooltip = tooltipRef.current;
    const plot = tooltip?.parentElement;
    if (!tooltip || !plot || activeStart === undefined) return;
    const slot = document.getElementById(`${chartId}-${activeStart}`);
    if (!slot) return;

    const position = () => {
      const anchor = slot.getBoundingClientRect();
      positionTooltip(
        tooltip,
        (hovered === undefined ? undefined : pointer.current) ?? {
          clientX: anchor.left + anchor.width / 2,
          clientY: anchor.top + anchor.height / 2,
        },
      );
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(plot);
    observer.observe(tooltip);
    return () => observer.disconnect();
  }, [activeStart, chartId, hovered]);

  function clearHover() {
    pointer.current = undefined;
    setHovered(undefined);
  }

  const tabStop = bars.find((bar) => bar.start === keyboardSlot) ?? bars[0];
  const prices = bars.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices);
  const range = high - low || 1;
  const x = (time: number) =>
    (100 * (time - window.start)) / (window.end - window.start);
  const y = (price: number) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const midnight = x(window.tomorrow);
  const priceLabel = priceTypes[priceType];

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
              <div style={{ position: "relative" }} onPointerLeave={clearHover}>
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  role="img"
                  aria-label={`${priceLabel} prices in EUR per kWh for today and tomorrow`}
                  style={{
                    display: "block",
                    width: "100%",
                    height: "clamp(10rem, 28vw, 16rem)",
                    background: "var(--color-bg)",
                  }}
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
                    const selected = active?.start === bar.start;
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
                </svg>
                {bars.map((bar, index) => (
                  <button
                    key={bar.start}
                    id={`${chartId}-${bar.start}`}
                    type="button"
                    className="price-chart-slot"
                    tabIndex={tabStop?.start === bar.start ? 0 : -1}
                    aria-label={`${bar.label}, ${formatMoney(bar.price, "EUR/kWh")}, ${bar.verified ? "Published" : "Forecast"}`}
                    style={{
                      left: `${x(bar.start)}%`,
                      width: `${x(bar.end) - x(bar.start)}%`,
                    }}
                    onPointerEnter={(event) => {
                      pointer.current = {
                        clientX: event.clientX,
                        clientY: event.clientY,
                      };
                      setHovered(bar.start);
                    }}
                    onPointerMove={(event) => {
                      pointer.current = {
                        clientX: event.clientX,
                        clientY: event.clientY,
                      };
                      if (hovered === bar.start && tooltipRef.current)
                        positionTooltip(tooltipRef.current, pointer.current);
                    }}
                    onPointerLeave={clearHover}
                    onClick={(event) => event.currentTarget.focus()}
                    onFocus={() => {
                      setKeyboardSlot(bar.start);
                      setFocused(bar.start);
                    }}
                    onBlur={() => setFocused(undefined)}
                    onKeyDown={(event) => {
                      if (
                        event.key !== "ArrowLeft" &&
                        event.key !== "ArrowRight"
                      )
                        return;
                      event.preventDefault();
                      const next =
                        bars[index + (event.key === "ArrowLeft" ? -1 : 1)];
                      if (next) {
                        clearHover();
                        document
                          .getElementById(`${chartId}-${next.start}`)
                          ?.focus();
                      }
                    }}
                  />
                ))}
                {active && (
                  <div
                    aria-hidden="true"
                    className="price-chart-tooltip"
                    ref={tooltipRef}
                  >
                    <span>{active.label}</span>
                    <strong>{formatMoney(active.price, "EUR/kWh")}</strong>
                    <span>{active.verified ? "Published" : "Forecast"}</span>
                  </div>
                )}
              </div>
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
