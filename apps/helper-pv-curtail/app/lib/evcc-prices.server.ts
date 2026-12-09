import {
  type EvccResponse,
  evccCurrency,
  fetchEvccJson,
  mergeEvccHistory,
  parseEvccRates,
} from "../../../../libs/energy-prices/evcc.mjs";
import type { PriceInterval } from "../../../../libs/energy-prices/intervals.mjs";
import { forecastWindow } from "./forecast-window.server";
import { readHaPriceTimeZone } from "./ha-prices.server";

type Tariff = {
  current: PriceInterval[];
  chart: PriceInterval[];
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
      history?: { from: number; refreshAt: number; response: EvccResponse };
    }
  | undefined;

export function evccPrices(address: string | undefined) {
  return address && cache?.address === address ? cache.snapshot : undefined;
}

export function forgetEvccPrices(): void {
  cache = undefined;
}

function readRates(response: EvccResponse, label: string): Tariff {
  let issue = null;
  let current: PriceInterval[] = [];
  if (!response.ok) {
    issue =
      response.status === 404
        ? `EVCC has no ${label} tariff configured.`
        : `Could not read the EVCC ${label} tariff${response.status ? ` (HTTP ${response.status})` : ""}.`;
  } else {
    current = parseEvccRates(response.value);
    if (!current.length) issue = `EVCC returned no usable ${label} rates.`;
  }
  return { current, chart: current, issue };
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
      fetchEvccJson(address, "state?jq=.currency", signal),
      fetchEvccJson(address, "tariff/grid", signal),
      fetchEvccJson(address, "tariff/feedin", signal),
    ]);
    const zone = timeZone ?? defaultZone;
    const { start } = forecastWindow(now, zone);
    const currency = state.ok ? evccCurrency(state.value) : null;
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
          response: await fetchEvccJson(
            address,
            `history/tariffs?${query}`,
            AbortSignal.timeout(REQUEST_MS),
          ),
        };
      }
      const history = entry.history.response;
      if (history.ok) {
        gridTariff.chart = mergeEvccHistory(
          gridTariff.current,
          history.value,
          "grid",
          start,
          now,
        );
        exportTariff.chart = mergeEvccHistory(
          exportTariff.current,
          history.value,
          "feedin",
          start,
          now,
        );
      }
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
