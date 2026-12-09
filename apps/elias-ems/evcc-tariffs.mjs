import {
  evccCurrency,
  fetchEvccJson,
  mergeEvccHistory,
  parseEvccRates,
} from "../../libs/energy-prices/evcc.mjs";

export { evccAddress } from "../../libs/energy-prices/evcc.mjs";

export async function readEvccTariffs(address) {
  if (!address) return {};
  const signal = AbortSignal.timeout(3000);
  async function get(path) {
    const response = await fetchEvccJson(address, path, signal);
    return response.ok ? response.value : null;
  }

  const [state, grid, feedin, history] = await Promise.all([
    get("state?jq=.currency"),
    get("tariff/grid"),
    get("tariff/feedin"),
    get("history/tariffs"),
  ]);
  if (evccCurrency(state) !== "EUR") return {};

  function series(response, key) {
    const byStart = new Map(parseEvccRates(response).map((rate) => [rate.start, rate]));
    return mergeEvccHistory([...byStart.values()], history, key);
  }

  return { import: series(grid, "grid"), export: series(feedin, "feedin") };
}
