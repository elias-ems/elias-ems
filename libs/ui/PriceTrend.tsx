import { createContext, type ReactNode, useContext, useEffect, useId, useState } from "react";
import { useHref } from "react-router";
import { dayNavigation } from "../energy-prices/forecast-window.mjs";
import { dayLabel } from "./chartDates";
import { useChartCalendar } from "./useChartCalendar";
import { chartCache } from "./chartCache";
import { ForecastNavigation } from "./ForecastNavigation";
import type { PriceInterval } from "../energy-prices/intervals.mjs";
import type { priceTrend } from "../energy-prices/trend.mjs";
import { priceModes, type PriceMode } from "./PriceModeSelector";
import { ChartSvg, PricePlot, timeScale } from "./PricePlot";
import "./price-trend.css";

type Trend = ReturnType<typeof priceTrend>;
type Tariff = "import" | "export";
const tariffs: Tariff[] = ["import", "export"];

function rateAt(points: PriceInterval[], time: number) {
  const matches = points.filter(
    ({ start, end }) => start <= time && time < end,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function amount(rate?: PriceInterval) {
  return rate
    ? `${rate.price.toFixed(4)} €/kWh${rate.published ? "" : " · Forecast"}`
    : "Unavailable";
}

function useSelectionState() {
  const [requested, setTarget] = useState("./");
  const [loaded, setLoaded] = useState<{ href: string; trend: Trend }>();
  const [selected, select] = useState<Tariff>();
  return { requested, setTarget, loaded, setLoaded, selected, select };
}

const PriceSelection = createContext<ReturnType<typeof useSelectionState> | null>(null);

// Keep the user's choice across the ingress skeleton, cache and live chart.
export function PriceSelectionProvider({ children }: { children: ReactNode }) {
  const selection = useSelectionState();
  return <PriceSelection.Provider value={selection}>{children}</PriceSelection.Provider>;
}

export function usePriceSelection() {
  const selection = useContext(PriceSelection);
  if (!selection) throw new Error("Missing PriceSelectionProvider");
  return selection;
}

export function PricesUnavailable() {
  return <div className="card">Current prices are unavailable.</div>;
}

export function PriceTrend({
  trend: live,
  endpoint,
  variant,
}: {
  endpoint: string;
  trend: Trend;
  variant: "market" | "tariff";
}) {
  const url = useHref(endpoint);
  const cache = chartCache<Trend>(url, "prices");
  const { requested, setTarget, loaded, setLoaded, selected, select } = usePriceSelection();
  const target = requested === "tomorrow" ? live.mobile.next ?? "./" : requested;
  useEffect(() => {
    if (requested === "tomorrow") setTarget(target);
  }, [requested, target, setTarget]);
  const [failedAt, setFailedAt] = useState<number>();
  const day = loaded?.trend;
  const trend = day ?? live;
  const current = loaded?.href ?? "./";
  const loading = target !== current;
  const targetDay = new URLSearchParams(target).get("forecast");

  function changeDay(href: string) {
    setFailedAt(undefined);
    setTarget(href);
    if (href === "./") {
      setLoaded(undefined);
    } else {
      const cached = cache.read(new URLSearchParams(href).get("forecast"));
      if (cached) setLoaded({ href, trend: cached });
    }
  }

  useEffect(() => {
    if (target === "./" || failedAt === live.now) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`${url}?prices=${targetDay}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!result?.trend) throw new Error();
        if (controller.signal.aborted) return;
        if (!result.trend.mobile.previous) {
          changeDay("./");
          return;
        }
        cache.write(result.trend);
        setLoaded({ href: target, trend: result.trend });
        setFailedAt(undefined);
      } catch {
        if (controller.signal.aborted) return;
        setFailedAt(live.now);
        setTarget(current);
      }
    }
    load();
    return () => controller.abort();
  }, [target, url, live.now, failedAt]);

  const [clock, setClock] = useState(live.now);
  const gradient = useId();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function tick() {
      const time = Date.now();
      setClock(time);
      timer = setTimeout(tick, 60000 - (time % 60000));
    }
    tick();
    return () => clearTimeout(timer);
  }, []);
  const now = Math.max(live.now, clock);
  const { start, end } = trend.mobile;
  const date = targetDay ? Date.parse(targetDay) : live.mobile.date;
  const { today, locale } = useChartCalendar(live.today, live.timeZone);
  const title = dayLabel(date, today, locale);
  const navigation = dayNavigation(date, today, trend.lastDay);
  const x = timeScale(start, end);
  const available = (mode: PriceMode) =>
    trend[mode].some((p) => p.end > start && p.start < end);
  const hasTariffs = tariffs.some(available);
  if (!day && !hasTariffs && !available("market") && !live.mobile.next)
    return <PricesUnavailable />;
  const mode =
    variant === "market" || !hasTariffs
      ? "market"
      : selected && available(selected)
        ? selected
        : (tariffs.find((key) => available(key) && rateAt(live[key], now)) ??
          tariffs.find(available) ??
          "import");
  const labels: PriceMode[] =
    live.import.length || live.export.length
      ? tariffs
      : ["market"];
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: trend.timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });

  // Tariffs can change inside a market interval.
  const boundaries = new Set([start, end]);
  for (const point of [...trend.market, ...trend.import, ...trend.export]) {
    if (point.start > start && point.start < end) boundaries.add(point.start);
    if (point.end > start && point.end < end) boundaries.add(point.end);
  }
  const times = [...boundaries].sort((a, b) => a - b);
  const slots = times.slice(0, -1).flatMap((at, i) => {
    const rate = rateAt(trend[mode], at);
    if (!rate) return [];
    const time = format.format(at);
    const value = `Market ${amount(rateAt(trend.market, at))}`;
    const [detail, description] = tariffs.map(
      (key) => `${priceModes[key]} ${amount(rateAt(trend[key], at))}`,
    );
    const right = times[i + 1];
    return [
      {
        id: String(at),
        time,
        value,
        detail,
        description,
        label: [time, value, detail, description].filter(Boolean).join(", "),
        style: { left: `${x(at)}%`, width: `${x(right) - x(at)}%` },
        rate,
        at,
        right,
      },
    ];
  });
  const prices = slots.map((s) => s.rate.price);
  const min = Math.min(...prices),
    max = Math.max(...prices);
  const y = (price: number) =>
    max === min ? 50 : 90 - (80 * (price - min)) / (max - min);
  const paths = { solid: "", dotted: "", area: "" };
  // Each half of a transition inherits the publication status of its interval.
  for (const [index, { at, right, rate }] of slots.entries()) {
    const prev = slots[index - 1],
      next = slots[index + 1];
    const h = y(rate.price);
    const leftY = prev?.right === at ? (h + y(prev.rate.price)) / 2 : h;
    const rightY = next?.at === right ? (h + y(next.rate.price)) / 2 : h;
    const mid = x((at + right) / 2);
    const move = `M${x(at)} ${leftY}`;
    const curve = `Q${mid} ${h} ${mid} ${h} Q${mid} ${h} ${x(right)} ${rightY}`;
    const continuous =
      prev?.right === at && prev.rate.published === rate.published;
    paths[rate.published ? "solid" : "dotted"] +=
      (continuous ? "" : move) + curve;
    paths.area += `${move}${curve}V100 H${x(at)}Z`;
  }

  return (
    <section
      className="price-trend"
      data-trend={mode}
      aria-label="Current electricity prices"
    >
      <div className="trend-rates" role="group" aria-label="Current rates">
        {labels.map((key) => {
          const current = rateAt(live[key], now);
          const content = (
            <>
              <span>
                {priceModes[key]}{" "}
                {current && !current.published && "· Forecast"}
              </span>
              <span className="trend-value">
                {current ? (
                  <>
                    <strong>{current.price.toFixed(4)}</strong> €/kWh
                  </>
                ) : (
                  "Unavailable"
                )}
              </span>
            </>
          );
          return variant === "tariff" && key !== "market" ? (
            <button
              type="button"
              key={key}
              aria-pressed={mode === key}
              disabled={!available(key)}
              onClick={() => select(key)}
            >
              {content}
            </button>
          ) : (
            <div key={key}>{content}</div>
          );
        })}
      </div>
      <div className="trend-navigation">
        <span role="status">
          {title}{loading && " · Loading…"}
        </span>
        {!loading && paths.dotted && <span className="trend-key">Forecast</span>}
        <ForecastNavigation
          label="Price trend"
          window={navigation}
          onDayChange={changeDay}
        />
      </div>
      {failedAt !== undefined && <div role="alert">Could not update prices. Try again.</div>}
      {loading ? (
        <TrendSkeleton />
      ) : slots.length ? (
        <>
          <PricePlot
            slots={slots}
            hoverScope={mode + start}
            renderGraph={() => (
              <ChartSvg
                label={`${priceModes[mode]} price, ${title} in EUR per kWh`}
              >
                <defs>
                  <linearGradient
                    id={gradient}
                    x2="0"
                    y2="1"
                    gradientUnits="objectBoundingBox"
                  >
                    <stop stopColor="currentColor" stopOpacity=".24" />
                    <stop
                      offset="1"
                      stopColor="currentColor"
                      stopOpacity=".02"
                    />
                  </linearGradient>
                </defs>
                <path d={paths.area} fill={`url(#${gradient})`} />
                {now >= start && now < end && (
                  <line
                    x1={x(now)}
                    x2={x(now)}
                    y2="100"
                    stroke="currentColor"
                    opacity=".55"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {Object.entries({
                  solid: paths.solid,
                  dotted: paths.dotted,
                }).map(
                  ([style, d]) =>
                    d && (
                      <path
                        key={style}
                        d={d}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeDasharray={
                          style === "dotted" ? "0.1 5" : undefined
                        }
                        vectorEffect="non-scaling-stroke"
                      />
                    ),
                )}
              </ChartSvg>
            )}
          />
          <div className="trend-axis">
            <span>00:00</span>
            <span>24:00</span>
          </div>
        </>
      ) : (
        <div>
          {priceModes[mode]} prices unavailable
        </div>
      )}
    </section>
  );
}

export function TrendSkeleton() {
  const gradient = useId();
  const line =
    "M0 64 Q4 62 8 38 T16 31 L20 40 Q24 32 28 46 T36 60 Q42 70 48 52 T58 36 L62 42 Q66 34 71 54 T80 68 Q85 72 90 55 T100 46";

  return (
    <div className="trend-loading" aria-hidden="true">
      <div className="price-chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <defs>
            <linearGradient id={gradient} x2="0" y2="1">
              <stop stopColor="currentColor" stopOpacity=".24" />
              <stop offset="1" stopColor="currentColor" stopOpacity=".02" />
            </linearGradient>
          </defs>
          <path d={`${line} V100 H0 Z`} fill={`url(#${gradient})`} />
          <path
            d={line}
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>
      <div className="trend-axis"><span /><span /></div>
    </div>
  );
}
