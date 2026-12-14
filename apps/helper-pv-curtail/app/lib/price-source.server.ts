import {
  mergeEpexHistory,
  parseEpexPrices,
} from "../../../../libs/energy-prices/epex.mjs";
import {
  calendarFor,
  forecastWindow,
} from "../../../../libs/energy-prices/forecast-window.mjs";
import {
  QUARTER_HOUR_MS as PRICE_SLOT_MS,
  type PriceInterval,
} from "../../../../libs/energy-prices/intervals.mjs";
import { priceTrend } from "../../../../libs/energy-prices/trend.mjs";
import { appendDiagnostic } from "./diagnostics.server";
import { evccPrices, refreshEvccPrices } from "./evcc-prices.server";
import {
  readHaMarket,
  readHaPriceHistory,
  readHaPriceTimeZone,
} from "./ha-prices.server";
import type { HomePriceForecast, TariffSeries } from "./price-forecast";
import type { PriceConfig } from "./prices";
import { readPriceConfig } from "./prices.server";

export { forgetEvccPrices as forgetPriceSources } from "./evcc-prices.server";
export { PRICE_SLOT_MS };

export function cachedPrices(
  config: PriceConfig,
  now = Date.now(),
): {
  now: { productionPerKwh: number } | null;
  error: string | null;
  validUntil?: number;
  recheckAt?: number;
} {
  const snapshot = evccPrices(config.evccUrl);
  if (!snapshot)
    return {
      now: null,
      error: config.evccUrl
        ? "Waiting for EVCC feed-in tariffs."
        : "Enter an EVCC URL in Settings.",
    };

  const matches = snapshot.export.current.filter(
    (rate) => rate.start <= now && now < rate.end,
  );
  const recheckAt = snapshot.export.current.reduce(
    (next, point) =>
      Math.min(
        next,
        point.start > now ? point.start : Infinity,
        point.end > now ? point.end : Infinity,
      ),
    snapshot.expiresAt > now ? snapshot.expiresAt : Infinity,
  );
  const rate = matches.length === 1 ? matches[0] : undefined;
  if (now < snapshot.expiresAt && rate?.published) {
    return {
      now: { productionPerKwh: rate.price },
      error: null,
      validUntil: recheckAt,
      recheckAt,
    };
  }
  return {
    now: null,
    recheckAt,
    error:
      snapshot.export.issue ??
      (now >= snapshot.expiresAt
        ? "EVCC feed-in tariffs are stale."
        : matches.length > 1
          ? "EVCC returned overlapping feed-in rates."
          : rate
            ? "The current EVCC feed-in tariff is an estimate."
            : "No EVCC feed-in rate covers the current interval."),
  };
}

let notifyRefresh: (() => void) | undefined;

export async function refreshPrices(config: PriceConfig): Promise<void> {
  const previous = evccPrices(config.evccUrl);
  await refreshEvccPrices(config.evccUrl, "UTC");
  if (evccPrices(config.evccUrl) !== previous) notifyRefresh?.();
}

export function startPriceRefresh(onRefresh: () => void): void {
  notifyRefresh = onRefresh;
  const poll = async () => {
    try {
      await refreshPrices(await readPriceConfig());
    } catch (error) {
      appendDiagnostic(
        "prices",
        "warn",
        `Could not refresh EVCC tariffs: ${String(error)}`,
      );
    }
  };
  void poll();
  setInterval(poll, 15_000).unref();
}

function chartPoints(
  intervals: PriceInterval[],
  window: HomePriceForecast["window"],
  formatter: Intl.DateTimeFormat,
): TariffSeries["points"] {
  return intervals.flatMap(({ start, end, price, published }) =>
    start < window.end && end > window.start
      ? [
          {
            start: Math.max(start, window.start),
            end: Math.min(end, window.end),
            price,
            verified: published,
            label: formatter.format(Math.max(start, window.start)),
          },
        ]
      : [],
  );
}

export async function readHomePriceForecast(
  now = Date.now(),
  selectedDay?: string | null,
  priceDay?: string | null,
): Promise<HomePriceForecast> {
  const config = await readPriceConfig();
  const [zone, market] = await Promise.all([
    readHaPriceTimeZone(),
    readHaMarket(config.entityId),
  ]);
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const calendarDay = (at: number) =>
    Date.parse(`${calendar.format(at)}T00:00:00Z`);
  const parsed = parseEpexPrices(market.sensor?.attributes);
  const evcc = evccPrices(config.evccUrl);
  const today = calendarDay(now);
  const lastPrice = Math.max(
    now,
    parsed?.intervals.at(-1)?.start ?? -Infinity,
    ...(evcc?.import.chart ?? []).map(({ end }) => end - 1),
    ...(evcc?.export.chart ?? []).map(({ end }) => end - 1),
  );
  const navigation = forecastWindow(
    today,
    calendarDay(lastPrice),
    timeZone,
    selectedDay,
  );
  const { start, tomorrow, end } = navigation;
  const window = { start, tomorrow, end };
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const history =
    market.sensor && start < now
      ? await readHaPriceHistory(market.sensor.entity_id, start, now)
      : [];
  const tariff = (mode: "import" | "export"): TariffSeries => ({
    points: chartPoints(evcc?.[mode].chart ?? [], window, formatter),
    issue: evcc?.[mode].issue ?? (evcc ? null : "Waiting for EVCC tariffs."),
  });
  const current = cachedPrices(config, now);
  const points = chartPoints(
    mergeEpexHistory(parsed?.intervals ?? [], history),
    window,
    formatter,
  );
  return {
    window,
    navigation,
    trend: config.evccUrl
      ? priceTrend(
          now,
          timeZone,
          {
            import: evcc?.import.chart,
            export: evcc?.export.chart,
          },
          priceDay,
        )
      : undefined,
    points,
    issue:
      market.issue ??
      (points.length
        ? null
        : "The Home Assistant market sensor has no prices for this window."),
    marketSensor: market.sensor?.entity_id,
    tariffs: config.evccUrl
      ? { import: tariff("import"), export: tariff("export") }
      : undefined,
    control: {
      price: current.now?.productionPerKwh ?? null,
      detail: current.error,
      validUntil: current.validUntil ?? null,
      source: "EVCC feed-in tariff",
    },
  };
}
