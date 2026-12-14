import { useEffect, useId, useState } from "react";
import type { PriceInterval } from "../energy-prices/intervals.mjs";
import { HALF_DAY, type priceTrend } from "../energy-prices/trend.mjs";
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

export function PricesUnavailable() {
  return <div className="card">Current prices are unavailable.</div>;
}

export function PriceTrend({
  trend,
  variant,
}: {
  trend: Trend;
  variant: "market" | "tariff";
}) {
  const [selected, select] = useState<Tariff>();
  const [clock, setClock] = useState(trend.now);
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
  const now = Math.max(trend.now, clock);
  const start = now - HALF_DAY;
  const end = now + HALF_DAY;
  const x = timeScale(start, end);
  const available = (mode: PriceMode) =>
    trend[mode].some((p) => p.end > start && p.start < end);
  const hasTariffs = tariffs.some(available);
  if (!hasTariffs && !available("market")) return <PricesUnavailable />;
  const mode =
    variant === "market"
      ? "market"
      : selected && available(selected)
        ? selected
        : (tariffs.find((key) => rateAt(trend[key], now)) ??
          tariffs.find(available) ??
          "import");
  const labels: PriceMode[] = hasTariffs ? tariffs : ["market"];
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
    const value = mode === "market" ? `Market ${amount(rate)}` : undefined;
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
      <div className="trend-rates">
        {labels.map((key) => {
          const current = rateAt(trend[key], now);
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
      {slots.length ? (
        <>
          <div className="trend-heading">
            <span>{priceModes[mode]} trend</span>
            {paths.dotted && <span className="trend-key">Forecast</span>}
          </div>
          <PricePlot
            slots={slots}
            hoverScope={mode}
            renderGraph={() => (
              <ChartSvg
                label={`${priceModes[mode]} price, 12 hours before and after now in EUR per kWh`}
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
                <line
                  x1="50"
                  x2="50"
                  y2="100"
                  stroke="currentColor"
                  opacity=".55"
                  vectorEffect="non-scaling-stroke"
                />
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
            <span>−12 h</span>
            <span>Now</span>
            <span>+12 h</span>
          </div>
        </>
      ) : (
        <div className="trend-heading">
          {priceModes[mode]} trend unavailable
        </div>
      )}
    </section>
  );
}
