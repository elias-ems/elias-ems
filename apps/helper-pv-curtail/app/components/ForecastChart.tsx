import {
  type PriceMode,
  PriceModeSelector,
  priceModes,
} from "@ui/PriceModeSelector";
import { ChartSvg, PricePlot, timeScale } from "@ui/PricePlot";
import { useEffect, useState } from "react";
import { formatMoney } from "../lib/formatters";
import type {
  ForecastNavigation,
  HomePriceForecast,
  TariffSeries,
} from "../lib/price-forecast";
import { hintStyle } from "./form";
import TitledCard from "./TitledCard";

function isPriceType(value: string | null): value is PriceMode {
  return value !== null && Object.hasOwn(priceModes, value);
}

export default function ForecastChart({
  forecast,
  failing = false,
  failedDayChange = false,
  pending,
  onDayChange,
  storageKey,
}: {
  forecast: HomePriceForecast;
  failing?: boolean;
  failedDayChange?: boolean;
  pending?: ForecastNavigation;
  onDayChange?: (href: string) => void;
  storageKey?: string;
}) {
  const [preferredMode, setPreferredMode] = useState<PriceMode | null>(null);
  useEffect(() => {
    if (!storageKey) return;
    try {
      const saved = localStorage.getItem(storageKey);
      if (isPriceType(saved)) setPreferredMode(saved);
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

  const { points, window } = forecast;
  const availability = {
    market: points.length,
    import: forecast.tariffs?.import.points.length,
    export: forecast.tariffs?.export.points.length,
  };
  const enabled =
    preferredMode && (preferredMode === "market" || forecast.tariffs);
  const priceType = enabled
    ? preferredMode
    : ((Object.keys(priceModes) as PriceMode[]).find(
        (mode) => availability[mode],
      ) ?? "market");
  const tariff =
    priceType === "market" ? undefined : forecast.tariffs?.[priceType];
  const issue = failedDayChange
    ? "Could not load this forecast window. Try again."
    : failing
      ? "Price chart could not refresh."
      : tariff
        ? tariff.issue
        : forecast.issue;
  const navigation = pending ?? forecast.navigation;
  const wide = navigation ?? { ...window, days: ["Today", "Tomorrow"] };
  const display = (view: "wide" | "mobile", window: ChartWindow) => (
    <div className={`forecast-view-${view}`} data-forecast-view={view}>
      <div className="price-controls">
        <PriceModeSelector
          mode={priceType}
          onChange={choosePriceType}
          unavailableTariffsReason={
            forecast.tariffs ? undefined : "Set an EVCC URL to show tariffs."
          }
        />
        {onDayChange && (
          <nav className="price-window" aria-label="Forecast window">
            <DayArrow
              direction="previous"
              href={window.previous}
              onDayChange={onDayChange}
            />
            <DayArrow
              direction="next"
              href={window.next}
              onDayChange={onDayChange}
            />
          </nav>
        )}
      </div>
      <p data-price-announcement role="status">
        {pending ? "Loading " : ""}
        {window.days.join(" and ")}
      </p>
      <div aria-busy={Boolean(pending) || undefined}>
        <ForecastPlot
          window={window}
          points={tariff?.points ?? points}
          priceType={priceType}
          issue={issue}
          loading={Boolean(pending)}
        />
      </div>
    </div>
  );

  return (
    <TitledCard title="Energy prices">
      <div className={navigation ? "forecast-responsive" : undefined}>
        {display("wide", wide)}
        {navigation && display("mobile", navigation.mobile)}
      </div>
    </TitledCard>
  );
}

type ChartWindow = {
  start: number;
  end: number;
  tomorrow?: number;
  days: string[];
  previous?: string | null;
  next?: string | null;
};

function DayArrow({
  direction,
  href,
  onDayChange,
}: {
  direction: "previous" | "next";
  href?: string | null;
  onDayChange: (href: string) => void;
}) {
  const previous = direction === "previous";
  return (
    <button
      type="button"
      className="price-arrow"
      aria-label={previous ? "Previous day" : "Next day"}
      aria-disabled={!href || undefined}
      tabIndex={href ? undefined : -1}
      onClick={href ? () => onDayChange(href) : undefined}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={previous ? "M15 5l-7 7 7 7" : "m9 5 7 7-7 7"} />
      </svg>
    </button>
  );
}

function ForecastPlot({
  window,
  points,
  priceType,
  issue,
  loading,
}: {
  window: ChartWindow;
  points: TariffSeries["points"];
  priceType: PriceMode;
  issue: string | null;
  loading: boolean;
}) {
  const bars = loading
    ? []
    : points
        .filter(({ start, end }) => start < window.end && end > window.start)
        .map((point) => ({
          ...point,
          start: Math.max(point.start, window.start),
          end: Math.min(point.end, window.end),
        }));
  const prices = bars.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices);
  const range = high - low || 1;
  const x = timeScale(window.start, window.end);
  const y = (price: number) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const midnight =
    window.tomorrow === undefined ? undefined : x(window.tomorrow);
  const priceLabel = priceModes[priceType];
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
    <>
      {(loading || bars.length > 0) && (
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
              {loading ? (
                <span className="forecast-axis-skeleton" />
              ) : (
                <>
                  <span>{formatMoney(high)}</span>
                  {low !== high && <span>{formatMoney(low)}</span>}
                </>
              )}
            </div>
            <div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns:
                    midnight === undefined
                      ? undefined
                      : `minmax(0, ${midnight}fr) minmax(0, ${100 - midnight}fr)`,
                  textAlign: "center",
                  marginBottom: "0.25rem",
                }}
              >
                {window.days.map((day) => (
                  <strong key={day}>{day}</strong>
                ))}
              </div>
              {loading ? (
                <div className="price-chart-skeleton" aria-hidden="true" />
              ) : (
                <PricePlot
                  slots={slots}
                  hoverScope={`${priceType}-${window.start}`}
                  renderGraph={(activeId) => (
                    <ChartSvg
                      label={`${priceLabel} prices in EUR per kWh for ${window.days.join(" and ").toLowerCase()}`}
                    >
                      <line
                        x1="0"
                        x2="100"
                        y1={zero}
                        y2={zero}
                        stroke="var(--color-border-strong)"
                        vectorEffect="non-scaling-stroke"
                      />
                      {midnight !== undefined && (
                        <line
                          x1={midnight}
                          x2={midnight}
                          y1="0"
                          y2="100"
                          stroke="var(--color-border-strong)"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                      {bars.map((bar) => {
                        const top = y(bar.price);
                        const start = x(bar.start);
                        const width = x(bar.end) - start;
                        const selected = activeId === String(bar.start);
                        return (
                          <rect
                            key={`${bar.start}:${bar.end}:${bar.price}:${bar.verified}`}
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
              )}
            </div>
          </div>
          {loading ? (
            <div
              className="price-legend-skeleton forecast-legend-skeleton"
              aria-hidden="true"
            />
          ) : (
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
          )}
        </>
      )}
      {!loading && (issue || bars.length === 0) && (
        <p role="status" style={{ ...hintStyle, marginTop: "0.5rem" }}>
          {issue ?? `No ${priceType} prices are available.`}
        </p>
      )}
    </>
  );
}
