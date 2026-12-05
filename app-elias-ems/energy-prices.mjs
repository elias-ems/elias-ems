const slotMs = 15 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;

function timestamp(value) {
  return typeof value === "string" && /(?:Z|[+-]\d\d:\d\d)$/.test(value)
    ? Date.parse(value)
    : NaN;
}

function calendarFor(zone) {
  const options = { year: "numeric", month: "2-digit", day: "2-digit" };
  try {
    return new Intl.DateTimeFormat("en-CA", {
      ...options,
      timeZone: zone ?? "UTC",
    });
  } catch {
    return new Intl.DateTimeFormat("en-CA", { ...options, timeZone: "UTC" });
  }
}

function midnight(day, timeZone) {
  const offsets = new Intl.DateTimeFormat("en", {
    timeZone,
    timeZoneName: "longOffset",
  });
  const offset = (at) => {
    const zone = offsets
      .formatToParts(at)
      .find(({ type }) => type === "timeZoneName").value;
    const match = zone.match(/^GMT([+-])(\d\d):(\d\d)$/);
    return match
      ? (match[1] === "-" ? -1 : 1) *
          (Number(match[2]) * 60 + Number(match[3])) *
          60_000
      : 0;
  };
  return day - offset(day - offset(day));
}

export function priceSources(sensors) {
  return sensors
    .filter(
      (sensor) =>
        sensor.attributes?.unit_of_measurement === "EUR/kWh" &&
        Array.isArray(sensor.attributes.prices) &&
        sensor.state !== "unavailable" &&
        sensor.state !== "unknown",
    )
    .sort((a, b) => a.entity_id.localeCompare(b.entity_id));
}

export function epexForecast(sensors, zone, now = Date.now(), selectedDay) {
  const source = priceSources(sensors)[0];
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const publishedThrough = timestamp(source?.attributes.knownUntil);
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const slots = new Map();
  for (const point of source?.attributes.prices ?? []) {
    const start = timestamp(point?.startsAt);
    if (!Number.isFinite(start) || !Number.isFinite(point?.total)) continue;
    slots.set(start, {
      start,
      end: start + slotMs,
      price: point.total,
      published: start <= publishedThrough,
      label: time.format(start),
    });
  }

  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  const orderedSlots = [...slots.values()].sort((a, b) => a.start - b.start);
  const lastSlot = orderedSlots.at(-1);
  const lastDay = lastSlot
    ? Date.parse(`${calendar.format(lastSlot.start)}T00:00:00Z`)
    : day;
  const lastWindow = Math.max(day, lastDay - dayMs);
  const dayKey = (date) => new Date(date).toISOString().slice(0, 10);
  const requested = /^\d{4}-\d{2}-\d{2}$/.test(selectedDay ?? "")
    ? Date.parse(`${selectedDay}T00:00:00Z`)
    : NaN;
  const windowDay =
    requested >= day && requested <= lastDay
      ? Math.min(requested, lastWindow)
      : day;
  const dayTitle = (date) => {
    if (date === day) return "Today";
    if (date === day + dayMs) return "Tomorrow";
    return dateLabel.format(date);
  };
  const windowHref = (date) =>
    date === day ? "./" : `?forecast=${dayKey(date)}`;
  const start = midnight(windowDay, timeZone);
  const tomorrow = midnight(windowDay + dayMs, timeZone);
  const end = midnight(windowDay + 2 * dayMs, timeZone);

  return {
    start,
    tomorrow,
    end,
    days: [dayTitle(windowDay), dayTitle(windowDay + dayMs)],
    previous: windowDay > day ? windowHref(windowDay - dayMs) : null,
    next: windowDay < lastWindow ? windowHref(windowDay + dayMs) : null,
    points: orderedSlots.filter(
      (slot) => slot.start >= start && slot.end <= end,
    ),
  };
}

function money(value) {
  return value.toFixed(2);
}

function marker(published) {
  return published ? "Published" : "Forecast";
}

function arrowLink(direction, href) {
  const name = direction === "previous" ? "Previous day" : "Next day";
  const path = direction === "previous" ? "M15 5l-7 7 7 7" : "m9 5 7 7-7 7";
  return `<a class="price-arrow" data-direction="${direction}" aria-label="${name}" ${href ? `href="${href}"` : 'aria-disabled="true" role="link"'}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}" /></svg>
  </a>`;
}

export function renderEnergyPrices({
  start,
  tomorrow,
  end,
  points,
  days,
  previous,
  next,
}) {
  const title = days.join(" and ");
  const contents = points.length
    ? renderChart({ start, tomorrow, end, points, title, days })
    : `<p class="price-note" role="status">No EPEX Predictor prices are available for this window.</p>`;
  return `<section class="energy-prices" aria-labelledby="energy-prices-heading">
    <div class="card-header"><h2 id="energy-prices-heading">Energy prices</h2></div>
    <div class="card">
      <nav class="price-window" aria-label="Forecast window">
        ${arrowLink("previous", previous)}${arrowLink("next", next)}
      </nav>
      <p class="visually-hidden" data-price-announcement role="status"></p>
      <p class="price-note" data-price-error role="status" hidden>Could not load forecast prices. Try again.</p>
      <div data-price-chart data-window-label="${title}">${contents}</div>
    </div>
  </section>`;
}

function renderChart({ start, tomorrow, end, points, title, days }) {
  const prices = points.map(({ price }) => price);
  const high = Math.max(0, ...prices);
  const low = Math.min(0, ...prices);
  const range = high - low || 1;
  const x = (time) => (100 * (time - start)) / (end - start);
  const y = (price) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const divider = x(tomorrow);
  const bars = points
    .map((point) => {
      const top = y(point.price);
      return `<rect x="${x(point.start)}" y="${Math.min(top, zero)}" width="${(x(point.end) - x(point.start)) * 0.9}" height="${Math.max(0.7, Math.abs(top - zero))}" fill="${point.published ? "var(--color-link)" : "url(#forecast-hatch)"}"${point.published ? "" : " data-forecast"}></rect>`;
    })
    .join("");
  const buttons = points
    .map((point, index) => {
      const label = `${point.label}, ${money(point.price)} EUR/kWh, ${marker(point.published)}`;
      return `<button type="button" class="price-chart-slot" tabindex="${index === 0 ? 0 : -1}" aria-label="${label}" style="left:${x(point.start)}%;width:${x(point.end) - x(point.start)}%"></button>`;
    })
    .join("");
  return `<div class="price-chart-grid">
    <div class="price-note price-chart-scale" aria-hidden="true">
      <span>${money(high)}</span>${low !== high ? `<span>${money(low)}</span>` : ""}
    </div>
    <div>
      <div class="price-chart-days" style="grid-template-columns:minmax(0,${divider}fr) minmax(0,${100 - divider}fr)">
        <strong>${days[0]}</strong><strong>${days[1]}</strong>
      </div>
      <div class="price-chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Energy prices in EUR per kWh for ${title}">
          <defs>
            <pattern id="forecast-hatch" width="2" height="5" patternUnits="userSpaceOnUse" viewBox="0 0 8 8" preserveAspectRatio="none">
              <path d="M0 0H8V8H0Z" fill="var(--color-chart-bar)" opacity="0.22" />
              <path d="M-2 2L2 -2M-2 10L10 -2M6 10L10 6" stroke="var(--color-chart-bar)" stroke-width="1.5" />
            </pattern>
          </defs>
          <line x1="0" x2="100" y1="${zero}" y2="${zero}" vector-effect="non-scaling-stroke" />
          <line x1="${divider}" x2="${divider}" y1="0" y2="100" vector-effect="non-scaling-stroke" />
          ${bars}
        </svg>
        ${buttons}
        <div class="price-chart-tooltip" aria-hidden="true" hidden>
          <span></span><strong></strong><span></span>
        </div>
      </div>
    </div>
  </div>
  <p class="price-note price-chart-legend">
    <span>EUR/kWh</span>
    <span><span aria-hidden="true" class="price-key price-key-published"></span> Published</span>
    <span><span aria-hidden="true" class="price-key price-key-forecast"></span> Forecast</span>
  </p>`;
}
