import { priceInstant, QUARTER_HOUR_MS, record } from "./intervals.mjs";

/** @typedef {import("./intervals.mjs").PriceInterval} PriceInterval */
/** @typedef {{ok: true, value: unknown} | {ok: false, status?: number}} EvccResponse */

/** @param {unknown} value */
export function evccAddress(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      return null;
    url.search = "";
    url.hash = "";
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** @param {string} address @param {string} path @param {AbortSignal} signal @returns {Promise<EvccResponse>} */
export async function fetchEvccJson(address, path, signal) {
  try {
    const response = await fetch(`${address}/api/${path}`, {
      redirect: "error",
      signal,
    });
    return response.ok
      ? { ok: true, value: await response.json() }
      : { ok: false, status: response.status };
  } catch {
    return { ok: false };
  }
}

/**
 * @param {string} address
 * @param {number} from
 * @param {number} to
 * @param {AbortSignal} signal
 */
export function fetchEvccHistory(address, from, to, signal) {
  const query = new URLSearchParams({
    from: new Date(from).toISOString(),
    to: new Date(to).toISOString(),
    aggregate: "15m",
  });
  return fetchEvccJson(address, `history/tariffs?${query}`, signal);
}

/** @param {string} address @param {AbortSignal} signal */
export async function fetchEvccTariffs(address, signal) {
  const [state, grid, feedin] = await Promise.all([
    fetchEvccJson(address, "state?jq=.currency", signal),
    fetchEvccJson(address, "tariff/grid", signal),
    fetchEvccJson(address, "tariff/feedin", signal),
  ]);
  return { state, grid, feedin };
}

/** @param {unknown} payload */
export function evccCurrency(payload) {
  const { currency, result } = record(payload);
  return record(result).currency ?? currency ?? result ?? payload;
}

/** @param {unknown} payload @returns {PriceInterval[]} */
export function parseEvccRates(payload) {
  const { rates } = record(payload);
  if (!Array.isArray(rates)) return [];
  return rates
    .flatMap((item) => {
      const { start: from, end: to, value, estimate } = record(item);
      const start = priceInstant(from);
      const end = priceInstant(to);
      if (
        !(end > start) ||
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        (estimate !== undefined && typeof estimate !== "boolean")
      )
        return [];
      return [{ start, end, price: value, published: estimate !== true }];
    })
    .sort((a, b) => a.start - b.start);
}

/**
 * @param {PriceInterval[]} rates
 * @param {unknown} payload
 * @param {"grid" | "feedin"} key
 * @param {number} [from]
 * @param {number} [to]
 */
export function mergeEvccHistory(
  rates,
  payload,
  key,
  from = -Infinity,
  to = Infinity,
) {
  if (!Array.isArray(payload)) return rates;
  /** @type {Map<number, PriceInterval>} */
  const history = new Map();
  for (const row of payload) {
    const item = record(row);
    const start = priceInstant(item.start);
    const end = start + QUARTER_HOUR_MS;
    const price = item[key];
    if (
      !(start >= from && end <= to) ||
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      rates.some((rate) => rate.start < end && rate.end > start)
    )
      continue;
    history.set(start, { start, end, price, published: true });
  }
  return [...history.values(), ...rates].sort((a, b) => a.start - b.start);
}
