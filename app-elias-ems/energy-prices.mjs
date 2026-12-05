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
  energy,
}) {
  const title = days.join(" and ");
  const contents =
    points.length || energy?.solar.length || energy?.used.length
      ? renderChart({ start, tomorrow, end, points, title, days, energy })
      : `<p class="price-note" role="status">No energy data is available for this window.</p>`;
  return `<section class="energy-prices" aria-labelledby="energy-prices-heading">
    <div class="card-header"><h2 id="energy-prices-heading">Energy</h2></div>
    <div class="card">
      <nav class="price-window" aria-label="Forecast window">
        ${arrowLink("previous", previous)}${arrowLink("next", next)}
      </nav>
      <p class="visually-hidden" data-price-announcement role="status"></p>
      <p class="price-note" data-price-error role="status" hidden>Could not load this energy forecast window. Try again.</p>
      <div data-price-chart data-window-label="${title}">${contents}</div>
    </div>
  </section>`;
}

function renderChart({ start, tomorrow, end, points, title, days, energy }) {
  const prices = points.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices) || (low === 0 ? 0.01 : 0);
  const range = high - low;
  const x = (time) => (100 * (time - start)) / (end - start);
  const y = (price) => 5 + (90 * (high - price)) / range;
  const zero = y(0);
  const divider = x(tomorrow);
  const paths = [true, false]
    .map((published) => {
      let path = "";
      let previous;
      for (const point of points) {
        if (point.published !== published) continue;
        const height = y(point.price);
        const contiguous = previous?.end === point.start;
        path += `${contiguous ? "V" : `M${x(point.start)},`}${height}H${x(point.end)}`;
        previous = point;
      }
      return path
        ? `<path class="price-line" d="${path}"${published ? "" : ' data-forecast stroke-dasharray="5 4"'} vector-effect="non-scaling-stroke" />`
        : "";
    })
    .join("");
  const solar = energy?.solar ?? [];
  const used = energy?.used ?? [];
  const maxEnergy =
    Math.ceil(
      Math.max(
        0,
        ...solar.map((bar) => bar.kwh),
        ...used.map((bar) => bar.kwh),
      ),
    ) || 1;
  const hasEnergy = solar.length > 0 || used.length > 0;
  const bars = renderHourlyEnergy({ solar, used, start, end, x, maxEnergy });
  const dayHeadings = days
    .map((day, index) => {
      const dailyPrices = pricesInDay(
        points,
        index === 0 ? start : tomorrow,
        index === 0 ? tomorrow : end,
      );
      const summary = dailyPrices.length
        ? `<span>Low <strong>${money(Math.min(...dailyPrices))}</strong></span><span>High <strong>${money(Math.max(...dailyPrices))}</strong></span>`
        : "<span>No prices</span>";
      return `<div><strong>${day}</strong><div class="price-day-range price-note">${summary}</div></div>`;
    })
    .join("");
  const buttons = points
    .map((point, index) => {
      const label = `${point.label}, ${money(point.price)} EUR/kWh, ${marker(point.published)}`;
      const energyReadings = [
        ["Solar forecast", solar],
        ["Household usage", used],
      ]
        .flatMap(([name, rows]) => {
          const hour = rows.find(
            (row) => row.start <= point.start && row.end > point.start,
          );
          return hour ? [`${name}: ${hour.kwh.toFixed(2)} kWh`] : [];
        })
        .join(" · ");
      return `<button type="button" class="price-chart-slot" tabindex="${index === 0 ? 0 : -1}" aria-label="${label}"${energyReadings ? ` aria-description="${energyReadings}"` : ""} style="left:${x(point.start)}%;width:${x(point.end) - x(point.start)}%"></button>`;
    })
    .join("");
  return `<div class="price-chart-grid">
    <div class="price-chart-days" style="grid-template-columns:minmax(0,${divider}fr) minmax(0,${100 - divider}fr)">
      ${dayHeadings}
    </div>
    <div class="price-note price-chart-axis price-chart-axis-price">${points.length ? "EUR/kWh" : ""}</div>
    <div class="price-note price-chart-axis price-chart-axis-energy">${hasEnergy ? "kWh" : ""}</div>
    <div class="price-note price-chart-scale price-chart-scale-price" aria-hidden="true">
      ${points.length ? `<span>${money(high)}</span><span>${money(low)}</span>` : ""}
    </div>
    <div class="price-chart-plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Energy for ${title}: electricity prices in EUR per kWh, solar forecast and household usage in kWh">
        <line x1="${divider}" x2="${divider}" y1="0" y2="100" vector-effect="non-scaling-stroke" />
        ${points.length && low < 0 && high > 0 ? `<line class="price-zero" x1="0" x2="100" y1="${zero}" y2="${zero}" vector-effect="non-scaling-stroke" />` : ""}
        ${bars}
        ${paths}
      </svg>
      ${buttons}
      <div class="price-chart-tooltip" aria-hidden="true" hidden>
        <span></span><strong></strong><span></span><span></span>
      </div>
    </div>
    <div class="price-note price-chart-scale price-chart-scale-energy" aria-hidden="true">
      ${hasEnergy ? `<span>${maxEnergy}</span><span>0</span>` : ""}
    </div>
  </div>
  <p class="price-note price-chart-legend">
    ${
      points.length
        ? `<span><span aria-hidden="true" class="price-key price-key-published"></span> Published</span>
    <span><span aria-hidden="true" class="price-key price-key-forecast"></span> Forecast</span>`
        : ""
    }
    ${energy?.solar.length ? '<span><span class="price-key price-key-solar" aria-hidden="true"></span> Solar forecast</span>' : "<span>Solar forecast unavailable</span>"}
    ${energy?.used.length ? '<span><span class="price-key price-key-usage" aria-hidden="true"></span> Household usage</span>' : "<span>No recorded usage in this window</span>"}
  </p>`;
}

function pricesInDay(points, start, end) {
  return points
    .filter((point) => point.start >= start && point.start < end)
    .map((point) => point.price);
}

function renderHourlyEnergy({ solar, used, start, end, x, maxEnergy }) {
  const barGroups = [
    { rows: solar, label: "Solar forecast", className: "energy-solar" },
    { rows: used, label: "Household usage", className: "energy-usage" },
  ];
  return barGroups
    .map(({ rows, className, label }, index) =>
      rows
        .map((row) => {
          const left = x(Math.max(start, row.start));
          const width = (x(Math.min(end, row.end)) - left) / 2;
          const height = (row.kwh / maxEnergy) * 90;
          return `<rect class="${className}" x="${left + index * width}" y="${95 - height}" width="${width * 0.9}" height="${height}"><title>${label}: ${row.kwh.toFixed(2)} kWh</title></rect>`;
        })
        .join(""),
    )
    .join("");
}
