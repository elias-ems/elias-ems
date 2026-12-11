import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useHref, useLocation, useNavigate } from "react-router";
import { forecastWindow } from "../../../libs/energy-prices/forecast-window.mjs";
import { priceClock } from "../energy-prices.mjs";
import { CardError } from "@ui/CardError";
import { ForecastSkeleton, loadingForecastDays, unloadedRanges } from "@ui/ForecastSkeleton";
import { PriceModeSelector, priceModes } from "@ui/PriceModeSelector";
import { ChartSvg, PricePlot, timeScale } from "@ui/PricePlot";

const priceModeKey = "elias-ems.energy-price-mode";

function money(value, digits = 2) {
  return `${value < 0 ? "-" : ""}€${Math.abs(value).toFixed(digits)}`;
}

function ForecastArrow({ direction, href, onClick }) {
  const previous = direction === "previous";
  const target = useHref(href === "./" ? "/" : href ?? ".");
  return (
    <a
      className="price-arrow"
      data-direction={direction}
      aria-label={previous ? "Previous day" : "Next day"}
      href={href ? target : undefined}
      aria-disabled={href ? undefined : true}
      role={href ? undefined : "link"}
      onClick={href ? (event) => onClick(event, href) : undefined}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={previous ? "M15 5l-7 7 7 7" : "m9 5 7 7-7 7"} />
      </svg>
    </a>
  );
}

export function EnergyPrices({ forecast: initialForecast }) {
  const { key, search, state } = useLocation();
  const forecastEndpoint = useHref("/api/energy-forecast");
  const navigate = useNavigate();
  const pendingRequest = useRef(null);
  const views = useRef(null);
  const focusedArrow = useRef(null);
  const [announcement, setAnnouncement] = useState("");
  const [loadedWindow, setLoadedWindow] = useState(null);
  const [pendingWindow, setPendingWindow] = useState(null);
  const [failed, setFailed] = useState(false);
  const [preferredMode, setPreferredMode] = useState(null);
  const committedWindow =
    state?.energyWindow && loadedWindow?.search === search ? loadedWindow : null;
  const forecast = committedWindow?.forecast ?? initialForecast;
  const loading = pendingWindow !== null && committedWindow?.search !== pendingWindow.search;
  const displayedWindow = loading ? pendingWindow.info : forecast;
  const { mobile, timeZone } = displayedWindow;
  const mobileNext =
    mobile.next ??
    (forecast.energy?.solar.some(
      (hour) => hour.start < displayedWindow.end && hour.end > mobile.end,
    )
      ? mobile.solarNext
      : null);

  useEffect(() => {
    try {
      const mode = localStorage.getItem(priceModeKey);
      if (Object.hasOwn(priceModes, mode)) setPreferredMode(mode);
    } catch {
      // Storage may be disabled inside ingress.
    }
  }, []);

  function changePriceMode(mode) {
    setPreferredMode(mode);
    try {
      localStorage.setItem(priceModeKey, mode);
    } catch {
      // The selected mode still works for the current page.
    }
  }

  useEffect(() => () => pendingRequest.current?.abort(), []);

  async function changeWindow(event, href) {
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    const arrow = event.currentTarget;
    focusedArrow.current = arrow === document.activeElement ? arrow : null;
    const targetSearch = href === "./" ? "" : href;

    pendingRequest.current?.abort();
    pendingRequest.current = null;
    setFailed(false);
    if (targetSearch === search) {
      setPendingWindow(null);
      return;
    }

    const selectedDay = new URLSearchParams(targetSearch).get("forecast");
    setPendingWindow({
      search: targetSearch,
      info: forecastWindow(forecast.today, forecast.lastDay, timeZone, selectedDay),
    });
    const controller = new AbortController();
    pendingRequest.current = controller;
    try {
      const response = await fetch(forecastEndpoint + targetSearch, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Forecast request failed");
      const nextForecast = await response.json();
      if (controller.signal.aborted) return;
      if (!nextForecast) throw new Error("Forecast unavailable");

      setLoadedWindow({ search: targetSearch, forecast: nextForecast });
      await navigate(targetSearch || "/", {
        replace: true,
        preventScrollReset: true,
        // The forecast resource has already loaded this window.
        defaultShouldRevalidate: false,
        state: { energyWindow: true },
      });
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true);
        setPendingWindow(null);
      }
    } finally {
      if (pendingRequest.current === controller) pendingRequest.current = null;
    }
  }

  useLayoutEffect(() => {
    if (pendingWindow && !loading) setPendingWindow(null);
  }, [pendingWindow, loading]);

  useLayoutEffect(() => {
    const view = [...views.current.children].find(
      (item) => item.getClientRects().length > 0,
    );
    if (!view) return;
    const arrow = focusedArrow.current;
    if (arrow && (document.activeElement === arrow || document.activeElement === document.body)) {
      const replacement =
        view.querySelector(`a[href][data-direction="${arrow.dataset.direction}"]`) ??
        view.querySelector(".price-window a[href]");
      if (replacement && replacement !== document.activeElement) {
        replacement.focus({ preventScroll: true });
      }
      focusedArrow.current = loading ? replacement : null;
    } else {
      focusedArrow.current = null;
    }
    const { loadingLabel, windowLabel } = view.dataset;
    setAnnouncement(loadingLabel ? `Loading ${loadingLabel}` : windowLabel);
  }, [displayedWindow, key, loading]);

  return (
    <section className="energy-prices" aria-labelledby="energy-prices-heading">
      <div className="card-header">
        <h2 id="energy-prices-heading">Energy</h2>
      </div>
      <div className="card">
        <p className="visually-hidden" data-price-announcement role="status">
          {announcement}
        </p>
        <p
          className="price-note"
          data-price-error
          role="status"
          hidden={!failed}
        >
          Could not load this energy forecast window. Try again.
        </p>
        <div data-price-views ref={views}>
          <PriceView
            forecast={forecast}
            windowInfo={displayedWindow}
            loading={loading}
            preferredMode={preferredMode}
            view="wide"
            onNavigate={changeWindow}
            onModeChange={changePriceMode}
          />
          <PriceView
            onNavigate={changeWindow}
            onModeChange={changePriceMode}
            forecast={forecast}
            windowInfo={{ ...mobile, next: mobileNext }}
            loading={loading}
            view="mobile"
            preferredMode={preferredMode}
          />
        </div>
      </div>
    </section>
  );
}

function PriceView({ forecast, windowInfo, loading, view, onNavigate, preferredMode, onModeChange }) {
  const { start, end, days } = windowInfo;
  const { timeZone, tariffs } = forecast;
  const loadedWindow = view === "mobile" ? forecast.mobile : forecast;
  const overlaps = (point) =>
    point.start < loadedWindow.end && point.end > loadedWindow.start;
  const allPrices = { ...tariffs, market: forecast.points };
  const eligibleModes = forecast.evccConfigured ? Object.keys(priceModes) : ["market"];
  const mode = preferredMode ?? eligibleModes.find((mode) => allPrices[mode]?.some(overlaps)) ?? "market";
  const sourcePoints = allPrices[mode] ?? [];
  const ranges = loading ? unloadedRanges(windowInfo, forecast) : [];
  const points = sourcePoints
    .filter((point) => point.start < end && point.end > start)
    .map((point) => ({
      ...point,
      start: Math.max(point.start, start),
      end: Math.min(point.end, end),
      label: point.start < start ? priceClock(timeZone).format(start) : point.label,
    }));
  const title = days.join(" and ");
  const pendingDays = loadingForecastDays(windowInfo, ranges);
  const hours = chartHours(forecast.energy, start, end);
  const unavailableTariffsReason = forecast.evccConfigured
    ? undefined
    : "No evcc URL configured. Add one in Settings.";
  const missingEvcc = mode !== "market" && unavailableTariffsReason;
  return (
    <div
      className={`price-view price-view-${view}`}
      data-price-view={view}
      data-window-label={title}
      data-loading-label={pendingDays.length ? pendingDays.join(" and ") : undefined}
    >
      <div className="price-controls">
        <PriceModeSelector
          mode={mode}
          onChange={onModeChange}
          unavailableTariffsReason={unavailableTariffsReason}
        />
        <nav className="price-window" aria-label="Forecast window">
          <ForecastArrow
            direction="previous"
            href={windowInfo.previous}
            onClick={onNavigate}
          />
          <ForecastArrow
            direction="next"
            href={windowInfo.next}
            onClick={onNavigate}
          />
        </nav>
      </div>
      <div aria-busy={ranges.length > 0 || undefined}>
        {!loading && !points.length && (
          <CardError>
            {missingEvcc ? (
              <>
                {priceModes[mode]} prices require an evcc URL.{" "}
                <Link to="/settings#evcc-url">Configure evcc in Settings</Link>.
              </>
            ) : (
              <>No {priceModes[mode].toLowerCase()} prices are available for this window.</>
            )}
          </CardError>
        )}
        {loading || points.length || hours.length ? (
          <Chart
            key={`${start}-${mode}`}
            {...windowInfo}
            {...{ points, title, hours, timeZone, view, mode, ranges, pendingDays }}
            samples={sourcePoints.map(({ price }) => price)}
          />
        ) : null}
      </div>
    </div>
  );
}

function ChartDays({ days, divider, pendingDays }) {
  return (
    <div
      className="price-chart-days"
      style={divider == null ? undefined : {
        gridTemplateColumns: `minmax(0,${divider}fr) minmax(0,${100 - divider}fr)`,
      }}
    >
      {days.map((day) => (
        <strong key={day}>
          {day}
          {pendingDays.includes(day) && (
            <span className="price-day-loading" aria-hidden="true">Loading…</span>
          )}
        </strong>
      ))}
    </div>
  );
}

function Chart({
  start,
  tomorrow,
  end,
  points,
  title,
  days,
  hours,
  timeZone,
  view,
  mode,
  ranges,
  pendingDays,
  samples,
}) {
  const prices = points.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices) || (low === 0 ? 0.01 : 0);
  const range = high - low;
  const priceTickDigits = Math.min(
    6,
    Math.max(2, Math.ceil(-Math.log10(range / 2))),
  );
  const x = timeScale(start, end);
  const y = (price) => 16 + (68 * (high - price)) / range;
  const divider = tomorrow == null ? null : x(tomorrow);
  const paths = [true, false].map((published) => {
    let path = "";
    let previous;
    for (const point of points) {
      if (point.published !== published) continue;
      const height = y(point.price);
      const contiguous = previous?.end === point.start;
      path += `${contiguous ? "V" : `M${x(point.start)},`}${height}H${x(point.end)}`;
      previous = point;
    }
    return (
      path && (
        <path
          key={String(published)}
          className="price-line"
          d={path}
          data-forecast={published ? undefined : ""}
          strokeDasharray={published ? undefined : "5 4"}
          vectorEffect="non-scaling-stroke"
        />
      )
    );
  });

  const maxEnergy =
    Math.ceil(
      Math.max(
        0,
        ...hours.flatMap((hour) => [
          hour.solar ?? 0,
          hour.actual ?? 0,
          hour.used ?? 0,
        ]),
      ),
    ) || 1;
  const bars = hours.map((hour) => hourlyBars(hour, x, maxEnergy, view));
  const hasEnergy = hours.length > 0;
  const targets = points.map((point) => {
    const price = `${money(point.price)}/kWh`;
    const status = point.published ? "Published" : "Forecast";
    const hourly = hours.find(
      (hour) => hour.start <= point.start && hour.end > point.start,
    );
    const details = hourly
      ? energyDetails(hourly, ["solar", "actual", "used"])
      : "";
    return {
      id: `price-${point.start}`,
      start: point.start,
      className: "price-chart-slot",
      label: `${point.label}, ${price}, ${status}`,
      description: details || undefined,
      time: point.label,
      value: price,
      detail: status,
      style: {
        left: `${x(point.start)}%`,
        width: `${x(point.end) - x(point.start)}%`,
      },
    };
  });
  const hourClock = priceClock(timeZone);
  for (const { hit } of bars) {
    const time = hourClock.format(hit.start);
    targets.push({
      id: `energy-${hit.start}`,
      start: hit.start,
      className: "energy-chart-hit",
      label: `${time}, ${hit.detail}`,
      time,
      detail: hit.detail,
      style: {
        left: `${hit.left}%`,
        width: `${hit.width}%`,
        height: `${hit.height}%`,
      },
    });
  }
  targets.sort((a, b) => a.start - b.start);
  const hatch = useRef(null);
  useEffect(() => {
    const pattern = hatch.current;
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      if (!width || !height) return;
      pattern.setAttribute("width", (800 / width).toString());
      pattern.setAttribute("height", (800 / height).toString());
    });
    observer.observe(pattern.ownerSVGElement);
    return () => observer.disconnect();
  }, []);

  return (
    <>
      <div className="price-chart-grid">
        <ChartDays {...{ days, divider, pendingDays }} />
        <div className="price-note price-chart-axis price-chart-axis-energy">
          {hasEnergy ? "kWh" : ""}
        </div>
        <div className="price-note price-chart-axis price-chart-axis-price">
          {points.length ? "€/kWh" : ""}
        </div>
        <div
          className="price-note price-chart-scale price-chart-scale-energy"
          aria-hidden="true"
        >
          {hasEnergy && (
            <>
              <span>{maxEnergy}</span>
              <span>{maxEnergy / 2}</span>
              <span>0</span>
            </>
          )}
        </div>
        <PricePlot
          slots={targets}
          renderGraph={() => (
            <ChartSvg
              label={`Energy for ${title}: ${priceModes[mode].toLowerCase()} prices in EUR per kWh, solar forecast, recorded solar and household usage in kWh`}
            >
              <line
                className="price-chart-midpoint"
                x1="0"
                x2="100"
                y1="50"
                y2="50"
                vectorEffect="non-scaling-stroke"
              />
              {divider != null && (
                <line
                  x1={divider}
                  x2={divider}
                  y1="0"
                  y2="100"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {points.length > 0 && low < 0 && high > 0 && (
                <line
                  className="price-zero"
                  x1="0"
                  x2="100"
                  y1={y(0)}
                  y2={y(0)}
                  vectorEffect="non-scaling-stroke"
                />
              )}
              <defs>
                <pattern
                  ref={hatch}
                  id={`solar-forecast-hatch-${view}`}
                  width="1"
                  height="3"
                  patternUnits="userSpaceOnUse"
                  viewBox="0 0 8 8"
                  preserveAspectRatio="none"
                >
                  <path d="M-2 2L2 -2M-2 10L10 -2M6 10L10 6" />
                </pattern>
              </defs>
              <ForecastSkeleton ranges={ranges} x={x} samples={samples} />
              {bars.map(({ shapes }) => shapes)}
              {paths}
            </ChartSvg>
          )}
        >
          <PriceExtrema {...{ points, start, end: tomorrow ?? end, x, y }} />
          {tomorrow != null && (
            <PriceExtrema {...{ points, start: tomorrow, end, x, y }} />
          )}
        </PricePlot>
        <div
          className="price-note price-chart-scale price-chart-scale-price"
          aria-hidden="true"
        >
          {points.length > 0 &&
            [high, (high + low) / 2, low].map((value) => (
              <span key={value}>{money(value, priceTickDigits)}</span>
            ))}
        </div>
      </div>
      <p className="price-note price-chart-legend">
        {points.length > 0 && (
          <>
            <span>
              <span
                aria-hidden="true"
                className="price-key price-key-published"
              />{" "}
              Published price
            </span>
            <span>
              <svg
                aria-hidden="true"
                className="price-key-forecast"
                viewBox="0 0 24 6"
              >
                <path d="M0 3H24" strokeDasharray="5 4" />
              </svg>{" "}
              Forecast price
            </span>
          </>
        )}
        {hours.some((hour) => hour.solar != null) ? (
          <span>
            <span
              className="price-key price-key-solar-forecast"
              aria-hidden="true"
            />{" "}
            Solar forecast
          </span>
        ) : !ranges.length && (
          <span>Solar forecast unavailable</span>
        )}
        {hours.some((hour) => hour.actual != null) && (
          <span>
            <span className="price-key price-key-solar" aria-hidden="true" />{" "}
            Recorded solar
          </span>
        )}
        {hours.some((hour) => hour.used != null) ? (
          <span>
            <span className="price-key price-key-usage" aria-hidden="true" />{" "}
            Household usage
          </span>
        ) : !ranges.length && (
          <span>No recorded usage in this window</span>
        )}
      </p>
    </>
  );
}

function PriceExtrema({ points, start, end, x, y }) {
  let low;
  let high;
  for (const point of points) {
    if (point.start < start || point.start >= end) continue;
    if (!low || point.price < low.price) low = point;
    if (!high || point.price > high.price) high = point;
  }
  if (!low) return null;
  const label = (point, kind, value) => {
    const middle = point.start + (point.end - point.start) / 2;
    const style = {
      "--point-x": `${x(middle)}%`,
      "--point-y": `${y(point.price)}%`,
      "--day-start": `${x(start)}%`,
      "--day-end": `${x(end)}%`,
    };
    return (
      <div className={`price-extreme price-extreme-${kind}`} style={style}>
        <span className="price-extreme-dot" aria-hidden="true" />
        <span
          className="price-extreme-value"
          aria-label={`${point.label}, ${value} per kWh`}
        >
          {value}
        </span>
      </div>
    );
  };
  return low.price === high.price ? (
    label(low, "high", `Low / high ${money(low.price)}`)
  ) : (
    <>
      {label(high, "high", `High ${money(high.price)}`)}
      {label(low, "low", `Low ${money(low.price)}`)}
    </>
  );
}

const energyLabels = {
  solar: "Solar forecast",
  actual: "Recorded solar",
  used: "Household usage",
};

function energyDetails(hour, keys) {
  return keys
    .filter((key) => hour[key] != null)
    .map((key) => `${energyLabels[key]}: ${hour[key].toFixed(2)} kWh`)
    .join(" · ");
}

function chartHours(energy, start, end) {
  const hours = new Map();
  for (const key of ["used", "actual", "solar"]) {
    for (const row of energy?.[key] ?? []) {
      const from = Math.max(start, row.start);
      const to = Math.min(end, row.end);
      if (from >= to) continue;
      const hour = hours.get(row.start) ?? { start: from, end: to };
      hour[key] = (row.kwh * (to - from)) / (row.end - row.start);
      hours.set(row.start, hour);
    }
  }
  return [...hours.values()];
}

function hourlyBars(hour, x, maxEnergy, view) {
  const available = x(hour.end) - x(hour.start);
  const left = x(hour.start) + available * 0.05;
  const width = available * 0.9;
  const barHeight = (value) => (value / maxEnergy) * 100;
  const shapes = [
    ["used", "energy-usage"],
    ["actual", "energy-solar-actual"],
    ["solar", "energy-solar-forecast"],
  ].map(([key, color]) => {
    if (hour[key] == null) return null;
    const height = barHeight(hour[key]);
    return (
      <rect
        key={`${hour.start}-${key}`}
        className={color}
        x={left}
        y={100 - height}
        width={width}
        height={height}
        fill={
          key === "solar" ? `url(#solar-forecast-hatch-${view})` : undefined
        }
      />
    );
  });
  const usageTop = 100 - barHeight(hour.used ?? 0);
  if (hour.used > 0 && (hour.used <= hour.actual || hour.used <= hour.solar)) {
    shapes.push(
      <path
        key={`${hour.start}-edge`}
        className="energy-usage-edge"
        d={`M${left},${usageTop}h${width}`}
        vectorEffect="non-scaling-stroke"
      />,
    );
  }

  return {
    shapes,
    hit: {
      start: hour.start,
      left,
      width,
      height: barHeight(
        Math.max(hour.actual ?? 0, hour.used ?? 0, hour.solar ?? 0),
      ),
      detail: energyDetails(hour, ["used", "actual", "solar"]),
    },
  };
}
