import { forecastWindow } from "./forecast-window.server";
import {
  PRICE_SLOT_MS,
  priceInstant,
  readHaPriceTimeZone,
} from "./ha-prices.server";

export type EvccRate = {
  start: number;
  end: number;
  price: number;
  estimate: boolean;
};

type Tariff = {
  current: EvccRate[];
  chart: EvccRate[];
  issue: string | null;
};

const POLL_MS = 30_000;
const REQUEST_MS = 3_000;
const HISTORY_REFRESH_MS = 5 * 60_000;

type Snapshot = {
  import: Tariff;
  export: Tariff;
  refreshAt: number;
  expiresAt: number;
  timeZone: string;
};

let cache:
  | {
      address: string;
      snapshot?: Snapshot;
      pending?: Promise<void>;
      history?: { from: number; refreshAt: number; response: JsonResult };
    }
  | undefined;

export function evccPrices(address: string | undefined) {
  return address && cache?.address === address ? cache.snapshot : undefined;
}

export function forgetEvccPrices(): void {
  cache = undefined;
}

type JsonResult = { ok: true; value: unknown } | { ok: false; status?: number };

async function get(
  address: string,
  path: string,
  signal: AbortSignal,
): Promise<JsonResult> {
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

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : {};
}

function readRates(response: JsonResult, label: string): Tariff {
  let issue = null;
  let current: EvccRate[] = [];
  if (!response.ok) {
    issue =
      response.status === 404
        ? `EVCC has no ${label} tariff configured.`
        : `Could not read the EVCC ${label} tariff${response.status ? ` (HTTP ${response.status})` : ""}.`;
  } else {
    const { rates } = record(response.value);
    current = Array.isArray(rates)
      ? rates
          .flatMap((item) => {
            const row = record(item);
            const start = priceInstant(row.start);
            const end = priceInstant(row.end);
            if (
              !(end > start) ||
              typeof row.value !== "number" ||
              !Number.isFinite(row.value) ||
              (row.estimate !== undefined && typeof row.estimate !== "boolean")
            )
              return [];
            return [
              { start, end, price: row.value, estimate: row.estimate === true },
            ];
          })
          .sort((a, b) => a.start - b.start)
      : [];
    if (!current.length) issue = `EVCC returned no usable ${label} rates.`;
  }
  return { current, chart: current, issue };
}

function addHistory(
  tariff: Tariff,
  response: JsonResult,
  key: "grid" | "feedin",
  from: number,
  now: number,
): void {
  if (!response.ok || !Array.isArray(response.value)) return;
  const history = new Map<number, EvccRate>();
  for (const item of response.value) {
    const row = record(item);
    const start = priceInstant(row.start);
    const end = start + PRICE_SLOT_MS;
    const price = row[key];
    if (
      !(start >= from && end <= now) ||
      typeof price !== "number" ||
      !Number.isFinite(price) ||
      tariff.current.some((rate) => rate.start < end && rate.end > start)
    )
      continue;
    history.set(start, { start, end, price, estimate: false });
  }
  tariff.chart = [...history.values(), ...tariff.current].sort(
    (a, b) => a.start - b.start,
  );
}

export async function refreshEvccPrices(
  address: string | undefined,
  defaultZone: string,
): Promise<void> {
  if (!address) return;
  const entry = cache?.address === address ? cache : { address };
  cache = entry;
  if (entry.pending) return entry.pending;
  if (entry.snapshot && Date.now() < entry.snapshot.refreshAt) return;

  entry.pending = (async () => {
    const now = Date.now();
    const signal = AbortSignal.timeout(REQUEST_MS);
    const [timeZone, state, grid, feedin] = await Promise.all([
      entry.snapshot?.timeZone ?? readHaPriceTimeZone(),
      get(address, "state?jq=.currency", signal),
      get(address, "tariff/grid", signal),
      get(address, "tariff/feedin", signal),
    ]);
    const zone = timeZone ?? defaultZone;
    const { start } = forecastWindow(now, zone);
    const result = state.ok
      ? (record(state.value).result ?? state.value)
      : null;
    const currency = record(result).currency ?? result;
    const issue = !state.ok
      ? `Could not read EVCC currency${state.status ? ` (HTTP ${state.status})` : ""}. Check the EVCC URL and connection.`
      : currency !== "EUR"
        ? "EVCC must report tariffs in EUR/kWh."
        : null;
    const unavailable = { current: [], chart: [], issue };
    const gridTariff = issue ? unavailable : readRates(grid, "grid import");
    const exportTariff = issue ? unavailable : readRates(feedin, "feed-in");
    if (!issue) {
      if (entry.history?.from !== start || now >= entry.history.refreshAt) {
        const query = new URLSearchParams({
          from: new Date(start).toISOString(),
          to: new Date(now).toISOString(),
          aggregate: "15m",
        });
        entry.history = {
          from: start,
          refreshAt: now + HISTORY_REFRESH_MS,
          response: await get(
            address,
            `history/tariffs?${query}`,
            AbortSignal.timeout(REQUEST_MS),
          ),
        };
      }
      const history = entry.history.response;
      addHistory(gridTariff, history, "grid", start, now);
      addHistory(exportTariff, history, "feedin", start, now);
    }
    entry.snapshot = {
      import: gridTariff,
      export: exportTariff,
      refreshAt: now + POLL_MS,
      expiresAt: now + 2 * POLL_MS,
      timeZone: zone,
    };
  })();
  try {
    await entry.pending;
  } finally {
    entry.pending = undefined;
  }
}
