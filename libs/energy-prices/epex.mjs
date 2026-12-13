import { priceInstant, QUARTER_HOUR_MS, record } from "./intervals.mjs";

/** @param {unknown} registry */
export function enabledEpexEntries(registry) {
  return Array.isArray(registry)
    ? registry.filter(
        (entry) => entry?.platform === "epexpredictor" && !entry.disabled_by,
      )
    : null;
}

// An empty registry result is authoritative. Only fall back when unavailable.
/** @param {string} id @param {Set<string> | null} ids */
export function isEpexEntity(id, ids) {
  return ids?.has(id) ?? id.startsWith("sensor.epexpredictor_");
}

/**
 * @param {unknown} state
 * @returns {state is {attributes: Record<string, unknown> & {prices: unknown[]}}}
 */
export function hasEpexPrices(state) {
  const { attributes, state: availability } = record(state);
  const { unit_of_measurement: unit, prices } = record(attributes);
  return (
    unit === "EUR/kWh" &&
    Array.isArray(prices) &&
    availability !== "unavailable" &&
    availability !== "unknown"
  );
}

/** @param {unknown} payload */
export function parseEpexPrices(payload) {
  const { prices, knownUntil } = record(payload);
  if (!Array.isArray(prices)) return null;

  const cutoff = priceInstant(knownUntil);
  /** @type {Map<number, import("./intervals.mjs").PriceInterval>} */
  const intervals = new Map();
  for (const point of prices) {
    const { startsAt, total } = record(point);
    const start = priceInstant(startsAt);
    if (
      !Number.isFinite(start) ||
      typeof total !== "number" ||
      !Number.isFinite(total)
    )
      continue;
    intervals.set(start, {
      start,
      end: start + QUARTER_HOUR_MS,
      price: total,
      published: start <= cutoff,
    });
  }
  return {
    cutoff,
    intervals: [...intervals.values()].sort((a, b) => a.start - b.start),
  };
}

/** @param {string} entityId @param {number} from @param {number} to */
export function epexHistoryPath(entityId, from, to) {
  const query = new URLSearchParams({
    filter_entity_id: entityId,
    end_time: new Date(to).toISOString(),
    significant_changes_only: "0",
    skip_initial_state: "1",
  });
  return `/history/period/${new Date(from).toISOString()}?${query}`;
}

/** @param {unknown[]} history @param {number} from @param {number} to */
export function parseRecordedEpexPrices(history, from, to) {
  /** @type {Map<number, import("./intervals.mjs").PriceInterval & {updated: number}>} */
  const intervals = new Map();
  for (const row of history) {
    const { last_updated, last_changed, state, attributes } = record(row);
    const updated = priceInstant(last_updated ?? last_changed);
    const start = Math.floor(updated / QUARTER_HOUR_MS) * QUARTER_HOUR_MS;
    const end = start + QUARTER_HOUR_MS;
    const price =
      typeof state === "string" && state.trim() ? Number(state) : NaN;
    if (
      !Number.isFinite(price) ||
      !(start >= from && end <= to) ||
      !(start <= priceInstant(record(attributes).knownUntil)) ||
      updated < (intervals.get(start)?.updated ?? -Infinity)
    )
      continue;
    intervals.set(start, { start, end, price, published: true, updated });
  }
  return [...intervals.values()];
}

/**
 * @template {{entity_id: string}} T
 * @param {T[]} sensors
 * @param {string} [entityId]
 * @param {T} [configured]
 */
export function selectEpexSensor(sensors, entityId, configured) {
  if (entityId)
    return configured?.entity_id === entityId && hasEpexPrices(configured)
      ? configured
      : undefined;
  return sensors
    .filter(hasEpexPrices)
    .sort((a, b) => a.entity_id.localeCompare(b.entity_id))[0];
}

/**
 * @template {import("./intervals.mjs").PriceInterval} T
 * @template {import("./intervals.mjs").PriceInterval} R
 * @param {T[]} forecast
 * @param {R[]} history
 */
export function mergeEpexHistory(forecast, history) {
  /** @type {Map<number, T | R>} */
  const recorded = new Map(history.map((slot) => [slot.start, slot]));
  for (const slot of forecast) {
    if (slot.published || !recorded.has(slot.start))
      recorded.set(slot.start, slot);
  }
  return [...recorded.values()].sort((a, b) => a.start - b.start);
}
