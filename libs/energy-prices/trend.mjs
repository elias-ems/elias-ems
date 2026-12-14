import { calendarFor, forecastWindow } from "./forecast-window.mjs";
import { QUARTER_HOUR_MS } from "./intervals.mjs";

export const HALF_DAY = 12 * 60 * 60_000;

/** @param {number} now */
export function historyStart(now) {
  return Math.floor((now - HALF_DAY) / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
}

/** @typedef {import("./intervals.mjs").PriceInterval} Rate */

/**
 * @param {number} now
 * @param {string} timeZone
 * @param {{market?: Rate[], import?: Rate[], export?: Rate[]}} series
 * @param {string | null} [selectedDay]
 */
export function priceTrend(now, timeZone, series, selectedDay) {
  const calendar = calendarFor(timeZone);
  const day = (/** @type {number} */ at) =>
    Date.parse(`${calendar.format(at)}T00:00:00Z`);
  const last = Math.max(
    now,
    ...Object.values(series).flatMap((rates) =>
      (rates ?? []).map(({ end }) => end - 1),
    ),
  );
  const { mobile } = forecastWindow(day(now), day(last), timeZone, selectedDay);
  const start = mobile.previous ? mobile.start : now - HALF_DAY;
  const end = mobile.previous ? mobile.end : now + HALF_DAY + QUARTER_HOUR_MS;
  // Keep the next interval for the clock ticks between server refreshes.
  const windowed = (/** @type {Rate[]} */ rates = []) =>
    rates
      .filter((rate) => rate.end > start && rate.start < end)
      .map(({ start, end, price, published }) => ({
        start,
        end,
        price,
        published,
      }));
  return {
    mobile,
    now,
    timeZone,
    market: windowed(series.market),
    import: windowed(series.import),
    export: windowed(series.export),
  };
}
