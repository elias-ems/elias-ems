import {
  evccCurrency,
  fetchEvccHistory,
  fetchEvccTariffs,
  mergeEvccHistory,
  parseEvccRates,
} from "../../libs/energy-prices/evcc.mjs";

export { evccAddress } from "../../libs/energy-prices/evcc.mjs";

export async function readEvccTariffs(address, from, now) {
  if (!address) return {};
  const signal = AbortSignal.timeout(3000);
  const [{ state, grid, feedin }, history] = await Promise.all([
    fetchEvccTariffs(address, signal),
    fetchEvccHistory(address, from, now, signal),
  ]);
  if (!state.ok || evccCurrency(state.value) !== "EUR") return {};

  function series(response, key) {
    const rates = response.ok ? parseEvccRates(response.value) : [];
    const byStart = new Map(rates.map((rate) => [rate.start, rate]));
    return mergeEvccHistory([...byStart.values()], history.ok ? history.value : null, key, from, now);
  }

  return { import: series(grid, "grid"), export: series(feedin, "feedin") };
}
