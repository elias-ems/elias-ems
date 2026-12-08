export function evccAddress(value) {
  try {
    const url = new URL(value);
    if (!["http:", "https:"].includes(url.protocol) || url.username ||
        url.password || url.search || url.hash) return null;
    return url.href.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export async function readEvccTariffs(address) {
  if (!address) return {};
  const signal = AbortSignal.timeout(3000);
  async function get(path) {
    try {
      const response = await fetch(`${address}/api/${path}`, {
        redirect: "error", signal,
      });
      return response.ok ? await response.json() : null;
    } catch {
      return null;
    }
  }

  const [state, grid, feedin, history] = await Promise.all([
    get("state?jq=.currency"),
    get("tariff/grid"),
    get("tariff/feedin"),
    get("history/tariffs"),
  ]);
  const currency = state?.result?.currency ?? state?.currency ?? state?.result ?? state;
  if (currency !== "EUR") return {};

  function series(response, key) {
    const points = new Map();
    for (const rate of Array.isArray(response?.rates) ? response.rates : []) {
      const start = Date.parse(rate?.start);
      const end = Date.parse(rate?.end);
      if (end > start && Number.isFinite(rate.value)) {
        points.set(start, { start, end, price: rate.value, published: rate.estimate !== true });
      }
    }
    const currentRates = [...points.values()];
    for (const rate of Array.isArray(history) ? history : []) {
      const start = Date.parse(rate?.start);
      const end = start + 15 * 60_000;
      if (Number.isFinite(start) && Number.isFinite(rate[key]) &&
          !currentRates.some((point) => point.start < end && point.end > start)) {
        points.set(start, { start, end, price: rate[key], published: true });
      }
    }
    return [...points.values()].sort((a, b) => a.start - b.start);
  }

  return { import: series(grid, "grid"), export: series(feedin, "feedin") };
}
