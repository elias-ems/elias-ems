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

function priceClock(timeZone) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
}

export function addRecordedPrices(forecast, history, now) {
  const time = priceClock(forecast.timeZone);
  const recorded = new Map();
  for (const row of history) {
    const updated = timestamp(row.last_updated ?? row.last_changed);
    const start = Math.floor(updated / slotMs) * slotMs;
    const end = start + slotMs;
    const price =
      typeof row.state === "string" && row.state.trim()
        ? Number(row.state)
        : NaN;
    if (
      !Number.isFinite(price) ||
      !(start >= forecast.start && end <= Math.min(now, forecast.end)) ||
      !(start <= timestamp(row.attributes?.knownUntil)) ||
      updated < (recorded.get(start)?.updated ?? 0)
    )
      continue;
    recorded.set(start, {
      start,
      end,
      price,
      published: true,
      label: time.format(start),
      updated,
    });
  }
  for (const slot of forecast.points) {
    if (slot.published || !recorded.has(slot.start))
      recorded.set(slot.start, slot);
  }
  forecast.points = [...recorded.values()].sort((a, b) => a.start - b.start);
}

export function epexForecast(sensors, zone, now = Date.now(), selectedDay) {
  const source = priceSources(sensors)[0];
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const publishedThrough = timestamp(source?.attributes.knownUntil);
  const time = priceClock(timeZone);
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
  const lastMobileDay = Math.max(lastDay, day + dayMs);
  const mobileDay =
    requested >= day && requested <= lastMobileDay ? requested : day;
  const windowDay = Math.min(mobileDay, lastWindow);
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
    timeZone,
    tomorrow,
    end,
    days: [dayTitle(windowDay), dayTitle(windowDay + dayMs)],
    mobile: {
      start: midnight(mobileDay, timeZone),
      end: midnight(mobileDay + dayMs, timeZone),
      days: [dayTitle(mobileDay)],
      previous: mobileDay > day ? windowHref(mobileDay - dayMs) : null,
      next: mobileDay < lastDay ? windowHref(mobileDay + dayMs) : null,
      solarNext: mobileDay === day ? windowHref(day + dayMs) : null,
    },
    previous: windowDay > day ? windowHref(windowDay - dayMs) : null,
    next: windowDay < lastWindow ? windowHref(windowDay + dayMs) : null,
    points: orderedSlots.filter(
      (slot) => slot.start >= start && slot.end <= end,
    ),
  };
}

function money(value, digits = 2) {
  return `${value < 0 ? "-" : ""}€${Math.abs(value).toFixed(digits)}`;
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

export function renderEnergyPrices(forecast) {
  const { mobile, points, energy, timeZone } = forecast;
  return `<section class="energy-prices" aria-labelledby="energy-prices-heading">
    <div class="card-header"><h2 id="energy-prices-heading">Energy</h2></div>
    <div class="card">
      <p class="visually-hidden" data-price-announcement role="status"></p>
      <p class="price-note" data-price-error role="status" hidden>Could not load this energy forecast window. Try again.</p>
      <div data-price-views>
        ${renderPriceView(forecast, "wide")}
        ${renderPriceView(
          {
            ...mobile,
            points: points.filter(
              (point) => point.start >= mobile.start && point.end <= mobile.end,
            ),
            energy,
            timeZone,
            next:
              mobile.next ??
              (energy?.solar.some(
                (hour) => hour.start < forecast.end && hour.end > mobile.end,
              )
                ? mobile.solarNext
                : null),
          },
          "mobile",
        )}
      </div>
    </div>
  </section>`;
}

function renderPriceView(
  { start, tomorrow, end, points, days, previous, next, energy, timeZone },
  view,
) {
  const title = days.join(" and ");
  const hours = chartHours(energy, start, end);
  const contents =
    points.length || hours.length
      ? renderChart({
          start,
          tomorrow,
          end,
          points,
          title,
          days,
          hours,
          timeZone,
          view,
        })
      : `<p class="price-note" role="status">No energy data is available for this window.</p>`;
  return `<div class="price-view price-view-${view}" data-price-view="${view}" data-window-label="${title}">
      <nav class="price-window" aria-label="Forecast window">
        ${arrowLink("previous", previous)}${arrowLink("next", next)}
      </nav>
      ${contents}
    </div>`;
}

function renderChart({
  start,
  tomorrow,
  end,
  points,
  title,
  days,
  hours,
  timeZone,
  view,
}) {
  const prices = points.map(({ price }) => price);
  const low = Math.min(0, ...prices);
  const high = Math.max(0, ...prices) || (low === 0 ? 0.01 : 0);
  const range = high - low;
  const priceTickDigits = Math.min(
    6,
    Math.max(2, Math.ceil(-Math.log10(range / 2))),
  );
  const x = (time) => (100 * (time - start)) / (end - start);
  const y = (price) => 16 + (68 * (high - price)) / range;
  const zero = y(0);
  const divider = tomorrow == null ? null : x(tomorrow);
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
  const dayHeadings = days.map((day) => `<strong>${day}</strong>`).join("");
  const priceExtrema =
    renderPriceExtrema(points, start, tomorrow ?? end, x, y) +
    (tomorrow == null ? "" : renderPriceExtrema(points, tomorrow, end, x, y));
  const targets = points.map((point) => {
    const price = `${money(point.price)}/kWh`;
    const status = marker(point.published);
    const label = `${point.label}, ${price}, ${status}`;
    const hourly = hours.find(
      (hour) => hour.start <= point.start && hour.end > point.start,
    );
    const details = hourly
      ? energyDetails(hourly, ["solar", "actual", "used"])
      : "";
    return {
      start: point.start,
      html: `<button type="button" class="price-chart-slot" tabindex="-1" aria-label="${label}"${details ? ` aria-description="${details}"` : ""} data-time="${point.label}" data-value="${price}" data-detail="${status}" style="left:${x(point.start)}%;width:${x(point.end) - x(point.start)}%"></button>`,
    };
  });
  const hourClock = priceClock(timeZone);
  for (const { hit } of bars) {
    const time = hourClock.format(hit.start);
    targets.push({
      start: hit.start,
      html: `<button type="button" class="energy-chart-hit" tabindex="-1" aria-label="${time}, ${hit.detail}" data-time="${time}" data-detail="${hit.detail}" style="left:${hit.left}%;width:${hit.width}%;height:${hit.height}%"></button>`,
    });
  }
  const buttons = targets
    .sort((a, b) => a.start - b.start)
    .map((target, index) =>
      index === 0
        ? target.html.replace('tabindex="-1"', 'tabindex="0"')
        : target.html,
    )
    .join("");
  return `<div class="price-chart-grid">
    <div class="price-chart-days" ${divider == null ? "" : `style="grid-template-columns:minmax(0,${divider}fr) minmax(0,${100 - divider}fr)"`}>
      ${dayHeadings}
    </div>
    <div class="price-note price-chart-axis price-chart-axis-energy">${hasEnergy ? "kWh" : ""}</div>
    <div class="price-note price-chart-axis price-chart-axis-price">${points.length ? "EUR/kWh" : ""}</div>
    <div class="price-note price-chart-scale price-chart-scale-energy" aria-hidden="true">
      ${hasEnergy ? `<span>${maxEnergy}</span><span>${maxEnergy / 2}</span><span>0</span>` : ""}
    </div>
    <div class="price-chart-plot">
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="Energy for ${title}: electricity prices in EUR per kWh, solar forecast, recorded solar and household usage in kWh">
        <line class="price-chart-midpoint" x1="0" x2="100" y1="50" y2="50" vector-effect="non-scaling-stroke" />
        ${divider == null ? "" : `<line x1="${divider}" x2="${divider}" y1="0" y2="100" vector-effect="non-scaling-stroke" />`}
        ${points.length && low < 0 && high > 0 ? `<line class="price-zero" x1="0" x2="100" y1="${zero}" y2="${zero}" vector-effect="non-scaling-stroke" />` : ""}
        <defs><pattern id="solar-forecast-hatch-${view}" width="1" height="3" patternUnits="userSpaceOnUse" viewBox="0 0 8 8" preserveAspectRatio="none">
          <path d="M-2 2L2 -2M-2 10L10 -2M6 10L10 6" />
        </pattern></defs>
        ${bars.map(({ shapes }) => shapes).join("")}
        ${paths}
      </svg>
      ${buttons}
      ${priceExtrema}
      <div class="price-chart-tooltip" aria-hidden="true" hidden>
        <span></span><strong></strong><span></span><span></span>
      </div>
    </div>
    <div class="price-note price-chart-scale price-chart-scale-price" aria-hidden="true">
      ${points.length ? [high, (high + low) / 2, low].map((value) => `<span>${money(value, priceTickDigits)}</span>`).join("") : ""}
    </div>
  </div>
  <p class="price-note price-chart-legend">
    ${
      points.length
        ? `<span><span aria-hidden="true" class="price-key price-key-published"></span> Published price</span>
    <span><svg aria-hidden="true" class="price-key-forecast" viewBox="0 0 24 6"><path d="M0 3H24" stroke-dasharray="5 4" /></svg> Forecast price</span>`
        : ""
    }
    ${hours.some((hour) => hour.solar != null) ? '<span><span class="price-key price-key-solar-forecast" aria-hidden="true"></span> Solar forecast</span>' : "<span>Solar forecast unavailable</span>"}
    ${hours.some((hour) => hour.actual != null) ? '<span><span class="price-key price-key-solar" aria-hidden="true"></span> Recorded solar</span>' : ""}
    ${hours.some((hour) => hour.used != null) ? '<span><span class="price-key price-key-usage" aria-hidden="true"></span> Household usage</span>' : "<span>No recorded usage in this window</span>"}
  </p>`;
}

function renderPriceExtrema(points, start, end, x, y) {
  let low;
  let high;
  for (const point of points) {
    if (point.start < start || point.start >= end) continue;
    if (!low || point.price < low.price) low = point;
    if (!high || point.price > high.price) high = point;
  }
  if (!low) return "";
  const bounds = `--day-start:${x(start)}%;--day-end:${x(end)}%`;
  const label = (point, kind, value) => {
    const middle = point.start + (point.end - point.start) / 2;
    return `<div class="price-extreme price-extreme-${kind}" style="--point-x:${x(middle)}%;--point-y:${y(point.price)}%;${bounds}">
      <span class="price-extreme-dot" aria-hidden="true"></span>
      <span class="price-extreme-value" aria-label="${point.label}, ${value} per kWh">${value}</span>
    </div>`;
  };
  return low.price === high.price
    ? label(low, "high", `Low / high ${money(low.price)}`)
    : label(high, "high", `High ${money(high.price)}`) +
        label(low, "low", `Low ${money(low.price)}`);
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
  ]
    .map(([key, color]) => {
      if (hour[key] == null) return "";
      const height = barHeight(hour[key]);
      const fill =
        key === "solar" ? ` fill="url(#solar-forecast-hatch-${view})"` : "";
      return `<rect class="${color}" x="${left}" y="${100 - height}" width="${width}" height="${height}"${fill}></rect>`;
    })
    .join("");
  const usageTop = 100 - barHeight(hour.used ?? 0);
  const usageCovered =
    hour.used > 0 && (hour.used <= hour.actual || hour.used <= hour.solar);
  return {
    shapes:
      shapes +
      (usageCovered
        ? `<path class="energy-usage-edge" d="M${left},${usageTop}h${width}" vector-effect="non-scaling-stroke" />`
        : ""),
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
