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

export function epexForecast(sensors, zone, now = Date.now(), selectedDay) {
  const sources = [...sensors]
    .filter(
      (sensor) =>
        sensor.attributes?.unit_of_measurement === "EUR/kWh" &&
        Array.isArray(sensor.attributes.prices),
    )
    .sort((a, b) => a.entity_id.localeCompare(b.entity_id));
  const usable = sources.filter(
    ({ state }) => state !== "unavailable" && state !== "unknown",
  );
  const source = usable[0];
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const firstLaterDay = midnight(day + 2 * dayMs, timeZone);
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
  const laterDays = [
    ...new Set(
      orderedSlots
        .filter((slot) => slot.start >= firstLaterDay)
        .map((slot) => calendar.format(slot.start)),
    ),
  ].map((value) => {
    const date = Date.parse(`${value}T00:00:00Z`);
    return {
      value,
      label: dateLabel.format(date),
      start: midnight(date, timeZone),
      end: midnight(date + dayMs, timeZone),
    };
  });
  const selected = laterDays.find(({ value }) => value === selectedDay);
  const start = selected?.start ?? midnight(day, timeZone);
  const end = selected?.end ?? firstLaterDay;

  return {
    start,
    tomorrow: selected ? null : midnight(day + dayMs, timeZone),
    end,
    laterDays,
    selected,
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

export function renderEnergyPrices({
  start,
  tomorrow,
  end,
  points,
  laterDays,
  selected,
}) {
  const title = selected?.label ?? "Today and tomorrow";
  const controls = laterDays.length
    ? `<form class="price-window" action="./" method="get">
    <label for="price-window">Forecast window</label>
    <select id="price-window" name="forecast">
      <option value="">Today and tomorrow</option>
      ${laterDays.map(({ value, label }) => `<option value="${value}"${selected?.value === value ? " selected" : ""}>${label}</option>`).join("")}
    </select>
    <noscript><button type="submit">Show</button></noscript>
  </form>`
    : "";
  const contents = points.length
    ? renderChart({ start, tomorrow, end, points, title })
    : `<p class="price-note" role="status">No EPEX Predictor prices are available for this window.</p>`;
  return `<section class="energy-prices" aria-labelledby="energy-prices-heading">
    <div class="card-header"><h2 id="energy-prices-heading">Energy prices</h2>${controls}</div>
    <div class="card">${contents}</div>
  </section>`;
}

function renderChart({ start, tomorrow, end, points, title }) {
  const prices = points.map(({ price }) => price);
  const high = Math.max(0, ...prices);
  const low = Math.min(0, ...prices);
  const range = high - low || 1;
  const x = (time) => (100 * (time - start)) / (end - start);
  const y = (price) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const divider = tomorrow === null ? null : x(tomorrow);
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
      ${
        divider === null
          ? `<div class="price-chart-days"><strong>${title}</strong></div>`
          : `<div class="price-chart-days" style="grid-template-columns:minmax(0,${divider}fr) minmax(0,${100 - divider}fr)">
          <strong>Today</strong><strong>Tomorrow</strong>
        </div>`
      }
      <div class="price-chart-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Energy prices in EUR per kWh for ${title}">
          <defs>
            <pattern id="forecast-hatch" width="2" height="5" patternUnits="userSpaceOnUse" viewBox="0 0 8 8" preserveAspectRatio="none">
              <path d="M0 0H8V8H0Z" fill="var(--color-chart-bar)" opacity="0.22" />
              <path d="M-2 2L2 -2M-2 10L10 -2M6 10L10 6" stroke="var(--color-chart-bar)" stroke-width="1.5" />
            </pattern>
          </defs>
          <line x1="0" x2="100" y1="${zero}" y2="${zero}" vector-effect="non-scaling-stroke" />
          ${divider === null ? "" : `<line x1="${divider}" x2="${divider}" y1="0" y2="100" vector-effect="non-scaling-stroke" />`}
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
