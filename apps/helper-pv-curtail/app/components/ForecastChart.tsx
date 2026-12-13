import { ForecastNavigation } from "@ui/ForecastNavigation";
import {
  ForecastSkeleton,
  loadingForecastDays,
  unloadedRanges,
} from "@ui/ForecastSkeleton";
import {
  type PriceMode,
  PriceModeSelector,
  priceModes,
} from "@ui/PriceModeSelector";
import { ChartSvg, PricePlot, timeScale } from "@ui/PricePlot";
import TitledCard from "@ui/TitledCard";
import { usePriceMode } from "@ui/usePriceMode";
import { formatMoney } from "../lib/formatters";
import type {
  HomePriceForecast,
  ForecastNavigation as Navigation,
  TariffSeries,
} from "../lib/price-forecast";
import { hintStyle } from "./form";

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
  pending?: Navigation;
  onDayChange?: (href: string) => void;
  storageKey?: string;
}) {
  const [preferredMode, choosePriceType] = usePriceMode(storageKey);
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
  const display = (view: "wide" | "mobile", displayed: ChartWindow) => {
    const ranges = pending ? unloadedRanges(displayed, window) : [];
    const pendingDays = loadingForecastDays(displayed, ranges);
    return (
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
            <ForecastNavigation window={displayed} onDayChange={onDayChange} />
          )}
        </div>
        <p data-price-announcement role="status">
          {pendingDays.length
            ? `Loading ${pendingDays.join(" and ")}`
            : displayed.days.join(" and ")}
        </p>
        <div aria-busy={ranges.length > 0 || undefined}>
          <ForecastPlot
            window={displayed}
            points={tariff?.points ?? points}
            priceType={priceType}
            issue={issue}
            ranges={ranges}
            pendingDays={pendingDays}
          />
        </div>
      </div>
    );
  };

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

function ForecastPlot({
  window,
  points,
  priceType,
  issue,
  ranges,
  pendingDays,
}: {
  window: ChartWindow;
  points: TariffSeries["points"];
  priceType: PriceMode;
  issue: string | null;
  ranges: ReturnType<typeof unloadedRanges>;
  pendingDays: string[];
}) {
  const bars = points
    .filter(({ start, end }) => start < window.end && end > window.start)
    .map((point) => ({
      ...point,
      start: Math.max(point.start, window.start),
      end: Math.min(point.end, window.end),
    }));
  const loading = ranges.length > 0;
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
              {loading && !bars.length ? (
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
                  <strong key={day}>
                    {day}
                    {pendingDays.includes(day) && (
                      <span className="price-day-loading" aria-hidden="true">
                        Loading…
                      </span>
                    )}
                  </strong>
                ))}
              </div>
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
                    <ForecastSkeleton
                      ranges={ranges}
                      x={x}
                      samples={points.map(({ price }) => price)}
                    />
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
            </div>
          </div>
          {bars.length > 0 && (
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
