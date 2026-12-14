import { calendarFor, forecastWindow } from "./forecast-window.mjs";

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
  const { mobile, today, lastDay } = forecastWindow(day(now), day(last), timeZone, selectedDay);
  const { start, end } = mobile;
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
    today,
    lastDay,
    now,
    timeZone,
    market: windowed(series.market),
    import: windowed(series.import),
    export: windowed(series.export),
  };
}
