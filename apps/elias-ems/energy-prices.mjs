import {
  hasEpexPrices,
  mergeEpexHistory,
  parseEpexPrices,
  parseRecordedEpexPrices,
} from "../../libs/energy-prices/epex.mjs";

const dayMs = 24 * 60 * 60 * 1000;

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
    .filter(hasEpexPrices)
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
  const recorded = parseRecordedEpexPrices(history, forecast.start, Math.min(now, forecast.end))
    .map((slot) => ({ ...slot, label: time.format(slot.start) }));
  forecast.points = mergeEpexHistory(forecast.points, recorded);
}

export function epexForecast(sensors, zone, now = Date.now(), selectedDay, tariffs = {}) {
  const source = priceSources(sensors)[0];
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const time = priceClock(timeZone);
  const orderedSlots = (parseEpexPrices(source?.attributes)?.intervals ?? [])
    .map((slot) => ({ ...slot, label: time.format(slot.start) }));

  const lastPrice = Math.max(
    midnight(day, timeZone),
    orderedSlots.at(-1)?.start ?? -Infinity,
    ...(tariffs.import ?? []).map(({ end }) => end - 1),
    ...(tariffs.export ?? []).map(({ end }) => end - 1),
  );
  const lastDay = Date.parse(`${calendar.format(lastPrice)}T00:00:00Z`);
  const windowInfo = forecastWindow(day, lastDay, timeZone, selectedDay);
  const { start, end } = windowInfo;

  return {
    ...windowInfo,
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

export function forecastWindow(day, lastDay, timeZone, selectedDay) {
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  });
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
    today: day,
    lastDay,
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
  };
}
