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

export function priceClock(timeZone) {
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

export function epexForecast(sensors, zone, now = Date.now(), selectedDay, tariffs = {}) {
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
  const lastPrice = Math.max(
    midnight(day, timeZone),
    orderedSlots.at(-1)?.start ?? -Infinity,
    ...(tariffs.import ?? []).map(({ end }) => end - 1),
    ...(tariffs.export ?? []).map(({ end }) => end - 1),
  );
  const lastDay = Date.parse(`${calendar.format(lastPrice)}T00:00:00Z`);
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
    tariffs: Object.fromEntries(
      Object.entries(tariffs).map(([mode, rates]) => [
        mode,
        rates.filter((rate) => rate.start < end && rate.end > start).map((rate) => ({
          ...rate,
          start: Math.max(rate.start, start),
          end: Math.min(rate.end, end),
          label: time.format(Math.max(rate.start, start)),
        })),
      ]),
    ),
    points: orderedSlots.filter(
      (slot) => slot.start >= start && slot.end <= end,
    ),
  };
}
