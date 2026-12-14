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
 */
export function priceTrend(now, timeZone, series) {
  // Keep the next interval for the clock ticks between server refreshes.
  const windowed = (/** @type {Rate[]} */ rates = []) =>
    rates
      .filter(
        ({ start, end }) =>
          end > now - HALF_DAY && start < now + HALF_DAY + QUARTER_HOUR_MS,
      )
      .map(({ start, end, price, published }) => ({
        start,
        end,
        price,
        published,
      }));
  return {
    now,
    timeZone,
    market: windowed(series.market),
    import: windowed(series.import),
    export: windowed(series.export),
  };
}
