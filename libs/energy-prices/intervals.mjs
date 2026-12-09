export const QUARTER_HOUR_MS = 15 * 60_000;

/** @typedef {{start: number, end: number, price: number, published: boolean}} PriceInterval */

/** @param {unknown} value */
export function priceInstant(value) {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/.test(value)
    ? Date.parse(value)
    : NaN;
}

/** @param {unknown} value @returns {Record<string, unknown>} */
export function record(value) {
  return value && typeof value === "object"
    ? /** @type {Record<string, unknown>} */ (value)
    : {};
}
