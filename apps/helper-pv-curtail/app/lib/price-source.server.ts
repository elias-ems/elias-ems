import { parseEpexPrices } from "../../../../libs/energy-prices/epex.mjs";
import {
  QUARTER_HOUR_MS as PRICE_SLOT_MS,
  priceInstant,
  record,
} from "../../../../libs/energy-prices/intervals.mjs";
import { appendDiagnostic } from "./diagnostics.server";
import {
  evccPrices,
  forgetEvccPrices,
  refreshEvccPrices,
} from "./evcc-prices.server";
import { forecastWindow, marketTimeZone } from "./forecast-window.server";
import { formatMoney } from "./formatters";
import { liveStates, onHaChange } from "./ha-live.server";
import {
  isEpexPriceSensor,
  readHaPriceHistory,
  readHaPriceTimeZone,
} from "./ha-prices.server";
import type { HomePriceForecast } from "./price-forecast";
import {
  hasMarketSource,
  type PriceConfig,
  type PriceRegion,
  type PriceSlot,
  type PriceSourceSummary,
  parsePriceFormulas,
  priceSlot,
  toMarketSlot,
} from "./prices";
import { readPriceConfig } from "./prices.server";
import { readStates } from "./states.server";

export { PRICE_SLOT_MS };

const POLL_MS = 30_000;
const HA_MAX_AGE_MS = 3 * POLL_MS;
const PREDICTOR_ROUNDING = 0.0000500001;
const REFRESH_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 10_000;

type PriceSeries = {
  slots: PriceSlot[];
  forecast: PriceSlot[];
  forecastIssue: string | null;
  unverified?: Map<string, string>;
  reason: string | null;
  timeZone?: string;
};

type Cache = PriceSeries & {
  refreshAt: number;
  checkedAt?: number;
  historyAt?: number;
  recorded?: PriceSlot[];
  reference?: { start: number; value: unknown; expiresAt: number };
  pending?: Promise<void>;
};

const cache = new Map<string, Cache>();
let refreshConfig: PriceConfig | undefined;
let notifyRefresh: (() => void) | undefined;

function parsePredictorPrices(prediction: unknown) {
  const parsed = parseEpexPrices(prediction);
  if (!parsed || !Number.isFinite(parsed.cutoff)) {
    throw new Error(
      "EPEX Predictor returned invalid prices or an invalid knownUntil timestamp.",
    );
  }
  return {
    cutoff: parsed.cutoff,
    forecast: parsed.intervals
      .filter(({ start }) => start % PRICE_SLOT_MS === 0)
      .map(toMarketSlot),
  };
}

export function verifyPredictorPrices(
  prediction: unknown,
  published: unknown,
): PriceSeries {
  const { cutoff, forecast } = parsePredictorPrices(prediction);
  return verifyPublishedPrices(forecast, cutoff, published);
}

function verifyPublishedPrices(
  forecast: PriceSlot[],
  cutoff: number,
  published: unknown,
): PriceSeries {
  const { unix_seconds: dates, price: values, unit } = record(published);
  if (
    unit !== "EUR / MWh" ||
    !Array.isArray(dates) ||
    !Array.isArray(values) ||
    dates.length !== values.length
  ) {
    throw new Error("Energy-Charts returned invalid day-ahead prices.");
  }

  const reference = new Map<number, number>();
  dates.forEach((date: unknown, index) => {
    const value: unknown = values[index];
    if (
      typeof date === "number" &&
      Number.isSafeInteger(date) &&
      typeof value === "number" &&
      Number.isFinite(value)
    ) {
      reference.set(date * 1000, value / 1000);
    }
  });

  const slots: PriceSlot[] = [];
  const unverified = new Map<string, string>();
  // Predictor rounds EUR/kWh to four decimal places.
  for (const slot of forecast) {
    const start = Date.parse(slot.start);
    const market = reference.get(start);
    if (start > cutoff) {
      unverified.set(
        slot.start,
        "The Home Assistant sensor reports an estimate for this interval.",
      );
    } else if (market === undefined) {
      unverified.set(
        slot.start,
        "Energy-Charts has no published price for this interval in the selected bidding zone.",
      );
    } else if (Math.abs(slot.spotPerKwh - market) > PREDICTOR_ROUNDING) {
      unverified.set(
        slot.start,
        "The Home Assistant sensor price differs from the published price.",
      );
    } else {
      slots.push({ ...slot, spotPerKwh: market });
    }
  }

  return {
    slots,
    forecast,
    unverified,
    forecastIssue: null,
    reason:
      "No verified published price covers the current slot. EPEX Predictor may only have forecasts, or the published price is missing or differs.",
  };
}

async function getJson(url: URL, provider: string): Promise<unknown> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } catch (error) {
    throw new Error(
      `${provider} price refresh failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

function marketKey(config: PriceConfig): string {
  return `${config.source}:${config.region}:${config.entityId ?? ""}`;
}

export function forgetPriceSources(): void {
  cache.clear();
  refreshConfig = undefined;
  forgetEvccPrices();
}

async function fetchPrices(
  config: PriceConfig,
  region: PriceRegion,
  now: number,
  entry: Cache,
): Promise<PriceSeries> {
  const marketWindow = forecastWindow(now, marketTimeZone(region));
  const { start, end } = marketWindow;
  const entityId =
    config.source === "ha-epex-predictor" ? config.entityId : undefined;
  const market = new URL(
    process.env.PUBLISHED_PRICES_URL ?? "https://api.energy-charts.info/price",
  );
  market.search = new URLSearchParams({
    bzn: region === "DE" ? "DE-LU" : region,
    start: String(start / 1000),
    end: String(end / 1000),
  }).toString();

  async function reference() {
    const saved = entry.reference;
    if (entityId && saved && saved.start === start && now < saved.expiresAt)
      return saved.value;
    const value = await getJson(market, "Energy-Charts");
    if (entityId) entry.reference = { start, value, expiresAt: now + RETRY_MS };
    return value;
  }

  async function prediction() {
    if (entityId) {
      const { states, error } = await readStates([entityId]);
      if (error) throw new Error(error);
      const state = states.get(entityId)?.state ?? null;
      if (!isEpexPriceSensor(state)) {
        throw new Error(
          `The Home Assistant price sensor ${entityId} is unavailable or has no EUR/kWh price series.`,
        );
      }
      return state.attributes;
    }
    const predictor = new URL(
      process.env.EPEX_PREDICTOR_URL ??
        "https://epexpredictor.batzill.com/prices",
    );
    predictor.search = new URLSearchParams({
      region,
      unit: "EUR_PER_KWH",
      timezone: "UTC",
      startTs: new Date(start).toISOString(),
      hours: String((end - start) / 3_600_000),
    }).toString();
    return getJson(predictor, "EPEX Predictor");
  }

  const [predicted, published] = await Promise.allSettled([
    prediction(),
    reference(),
  ]);
  if (predicted.status === "rejected") throw predicted.reason;
  const { cutoff, forecast } = parsePredictorPrices(predicted.value);
  let result: PriceSeries;
  try {
    if (published.status === "rejected") throw published.reason;
    result = verifyPublishedPrices(forecast, cutoff, published.value);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    result = { slots: [], reason, forecast, forecastIssue: reason };
  }

  if (entityId) {
    result.timeZone = entry.timeZone ?? (await readHaPriceTimeZone());
  }
  return result;
}

function currentSlot(slots: PriceSlot[], now: number): PriceSlot | undefined {
  return slots.find(
    ({ start, end }) => Date.parse(start) <= now && now < Date.parse(end),
  );
}

export function cachedPrices(
  config: PriceConfig,
  now = Date.now(),
): {
  now: {
    spotPerKwh: number | null;
    consumptionPerKwh: number | null;
    productionPerKwh: number | null;
  } | null;
  error: string | null;
  validUntil?: number;
  recheckAt?: number;
} {
  const entry = hasMarketSource(config)
    ? cache.get(marketKey(config))
    : undefined;
  if (config.tariffSource === "evcc") {
    const snapshot = evccPrices(config.evccUrl);
    const matches =
      snapshot?.export.current.filter(
        (rate) => rate.start <= now && now < rate.end,
      ) ?? [];
    const rate = matches.length === 1 ? matches[0] : undefined;
    const recheckAt = snapshot?.export.current.reduce(
      (next, point) =>
        Math.min(
          next,
          point.start > now ? point.start : Infinity,
          point.end > now ? point.end : Infinity,
        ),
      snapshot.expiresAt > now ? snapshot.expiresAt : Infinity,
    );
    if (snapshot && now < snapshot.expiresAt && rate?.published) {
      const imported = snapshot.import.current.filter(
        (rate) => rate.start <= now && now < rate.end,
      );
      return {
        now: {
          spotPerKwh: null,
          consumptionPerKwh:
            imported.length === 1 && imported[0].published
              ? imported[0].price
              : null,
          productionPerKwh: rate.price,
        },
        error: null,
        validUntil: recheckAt,
        recheckAt,
      };
    }
    return {
      now: null,
      recheckAt,
      error:
        snapshot?.export.issue ??
        (!snapshot
          ? "Waiting for EVCC feed-in tariffs."
          : now >= snapshot.expiresAt
            ? "EVCC feed-in tariffs are stale."
            : matches.length > 1
              ? "EVCC returned overlapping feed-in rates."
              : rate && !rate.published
                ? "The current EVCC feed-in tariff is an estimate."
                : "No EVCC feed-in rate covers the current interval."),
    };
  }

  if (!hasMarketSource(config))
    return {
      now: null,
      error: "Select EPEX Predictor and a bidding zone in Settings.",
    };

  const slot = currentSlot(entry?.slots ?? [], now);
  const entityId =
    config.source === "ha-epex-predictor" ? config.entityId : undefined;
  if (entityId && slot) {
    const live = liveStates([entityId]);
    const state = live?.get(entityId) ?? null;
    const start = Date.parse(slot.start);
    const attributes = isEpexPriceSensor(state) ? state.attributes : null;
    const row = attributes?.prices
      .filter((item) => priceInstant(record(item).startsAt) === start)
      .at(-1);
    const { total } = record(row);
    const stillCurrent =
      start <= priceInstant(attributes?.knownUntil) &&
      typeof total === "number" &&
      Math.abs(total - slot.spotPerKwh) <= PREDICTOR_ROUNDING;
    if (
      (live && !stillCurrent) ||
      now >= (entry?.checkedAt ?? -Infinity) + HA_MAX_AGE_MS
    )
      return {
        now: null,
        error: "Waiting for a current, verified Home Assistant price.",
      };
  }
  const prices = slot ? priceSlot(slot, parsePriceFormulas(config)) : null;
  return {
    now: prices,
    error: slot
      ? prices?.productionPerKwh === null
        ? "The export formula did not produce a price."
        : null
      : (entry?.reason ?? "Waiting for verified EPEX Predictor prices."),
    validUntil: slot
      ? Math.min(
          Date.parse(slot.end),
          entityId ? (entry?.checkedAt ?? 0) + HA_MAX_AGE_MS : Infinity,
        )
      : undefined,
  };
}

export async function refreshPrices(config: PriceConfig): Promise<void> {
  refreshConfig = config;
  const previous = evccPrices(config.evccUrl);
  await Promise.all([
    refreshMarketPrices(config),
    refreshEvccPrices(
      config.evccUrl,
      config.region ? marketTimeZone(config.region) : "Europe/Brussels",
    ).then(() => {
      if (
        evccPrices(config.evccUrl) !== previous &&
        refreshConfig?.evccUrl === config.evccUrl
      )
        notifyRefresh?.();
    }),
  ]);
}

async function refreshMarketPrices(config: PriceConfig): Promise<void> {
  if (!hasMarketSource(config) || !config.region) return;
  const region = config.region;
  const key = marketKey(config);
  const fromHa = config.source === "ha-epex-predictor";
  const entry = cache.get(key) ?? {
    slots: [],
    forecast: [],
    forecastIssue: null,
    reason: null,
    refreshAt: 0,
  };
  cache.set(key, entry);
  if (entry.pending) return entry.pending;
  const now = Date.now();
  if (now < entry.refreshAt) return;

  entry.pending = (async () => {
    try {
      const { slots, forecast, reason, forecastIssue, unverified, timeZone } =
        await fetchPrices(config, region, now, entry);
      entry.timeZone = timeZone;
      entry.checkedAt = now;
      if (
        fromHa &&
        config.entityId &&
        (!entry.recorded || now >= (entry.historyAt ?? 0))
      ) {
        entry.historyAt = now + RETRY_MS;
        const { start } = forecastWindow(
          now,
          timeZone ?? marketTimeZone(region),
        );
        void readHaPriceHistory(config.entityId, start, now).then((history) => {
          entry.recorded = history;
        });
      }
      entry.forecast = forecast;
      entry.forecastIssue = forecastIssue;
      entry.unverified = unverified;
      if (fromHa || !forecastIssue) entry.slots = slots;
      entry.reason = reason;
      const finished = Date.now();
      let coverageEnd = Math.floor(finished / PRICE_SLOT_MS) * PRICE_SLOT_MS;
      for (const slot of slots) {
        if (Date.parse(slot.start) === coverageEnd)
          coverageEnd += PRICE_SLOT_MS;
      }
      entry.refreshAt = fromHa
        ? finished + POLL_MS
        : Math.min(
            finished + REFRESH_MS,
            forecastWindow(finished, marketTimeZone(region)).tomorrow,
            Math.max(finished + RETRY_MS, coverageEnd),
          );
    } catch (error) {
      entry.reason = error instanceof Error ? error.message : String(error);
      entry.forecastIssue = entry.reason;
      if (fromHa) entry.slots = [];
      entry.refreshAt = Date.now() + (fromHa ? POLL_MS : RETRY_MS);
      appendDiagnostic("prices", "warn", entry.reason);
    }
  })();
  try {
    await entry.pending;
  } finally {
    entry.pending = undefined;
    notifyRefresh?.();
  }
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
        `Could not read the price settings: ${String(error)}`,
      );
    }
  };
  void poll();
  setInterval(poll, POLL_MS / 2).unref();
  onHaChange((changed) => {
    const config = refreshConfig;
    if (
      config?.source !== "ha-epex-predictor" ||
      !config.entityId ||
      (changed !== null && changed !== config.entityId)
    )
      return;
    if (config.tariffSource !== "evcc") notifyRefresh?.();
    const entry = cache.get(marketKey(config));
    if (entry && !entry.pending) entry.refreshAt = 0;
    void refreshMarketPrices(config);
  });
}

export async function readPrices() {
  const config = await readPriceConfig();
  await refreshPrices(config);
  return { config, read: cachedPrices(config) };
}

export function summarizeHaMarket(config: PriceConfig, now = Date.now()) {
  if (config.source !== "ha-epex-predictor") return null;
  const entry = cache.get(marketKey(config));
  if (!entry) {
    return {
      verified: false,
      detail: "Waiting for Home Assistant price data.",
    };
  }
  if (entry.forecastIssue) {
    return { verified: false, detail: entry.forecastIssue };
  }
  const slot = currentSlot(entry.forecast, now);
  if (!slot) {
    return {
      verified: false,
      detail: "The Home Assistant sensor has no price for this interval.",
    };
  }
  const reason = entry.unverified?.get(slot.start);
  if (reason) return { verified: false, detail: reason };
  return {
    verified: true,
    detail:
      "The latest sensor check matched the published price for this interval.",
  };
}

export function summarizePrices(
  read: ReturnType<typeof cachedPrices>,
): PriceSourceSummary {
  const now = read.now;
  return {
    ok: now?.productionPerKwh != null,
    detail:
      read.error ?? "The current export price is available for curtailment.",
    spot:
      now?.spotPerKwh != null ? formatMoney(now.spotPerKwh, "EUR/kWh") : null,
    consumption:
      now?.consumptionPerKwh != null
        ? formatMoney(now.consumptionPerKwh, "EUR/kWh")
        : null,
    production:
      now?.productionPerKwh != null
        ? formatMoney(now.productionPerKwh, "EUR/kWh")
        : null,
    spotPerKwh: now?.spotPerKwh ?? null,
    currency: "EUR",
  };
}

/** Forecasts are for display. The controller reads only verified slots. */
export async function readHomePriceForecast(
  now = Date.now(),
): Promise<HomePriceForecast> {
  const config = await readPriceConfig();
  const region = config.region;
  const entry = cache.get(marketKey(config));
  const evcc = evccPrices(config.evccUrl);
  const timeZone =
    entry?.timeZone ??
    evcc?.timeZone ??
    (region ? marketTimeZone(region) : "Europe/Brussels");
  const window = forecastWindow(now, timeZone);
  const verified = new Map(entry?.slots.map((slot) => [slot.start, slot]));
  const recorded = new Map(entry?.recorded?.map((slot) => [slot.start, slot]));
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
  const formulas = parsePriceFormulas(config);
  const marketSlots = new Map(recorded);
  for (const slot of entry?.forecast ?? []) {
    if (verified.has(slot.start) || !recorded.has(slot.start))
      marketSlots.set(slot.start, slot);
  }
  const points = [...marketSlots.values()]
    .sort((a, b) => a.start.localeCompare(b.start))
    .flatMap((slot) => {
      const start = Date.parse(slot.start);
      if (start < window.start || start >= window.end) return [];
      const market = verified.get(slot.start);
      const prices = priceSlot(market ?? slot, formulas);
      return [
        {
          start,
          end: Date.parse(slot.end),
          market: prices.spotPerKwh,
          import: prices.consumptionPerKwh,
          export: prices.productionPerKwh,
          verified: market !== undefined || recorded.get(slot.start) === slot,
          label: formatter.format(start),
        },
      ];
    });
  const control = cachedPrices(config, now);
  const tariffs = config.evccUrl
    ? {
        import: tariffSeries(evcc?.import, window, formatter),
        export: tariffSeries(evcc?.export, window, formatter),
      }
    : undefined;
  return {
    window,
    points,
    tariffs,
    control: {
      price: control.now?.productionPerKwh ?? null,
      detail: control.error,
      validUntil: control.validUntil ?? null,
      source:
        config.tariffSource === "evcc"
          ? "EVCC feed-in tariff"
          : "Export formula",
    },
    issue:
      entry?.forecastIssue ??
      (points.length
        ? null
        : (entry?.reason ??
          (region
            ? "No energy prices are available yet."
            : "Select a market source and bidding zone in Settings."))),
  };
}

function tariffSeries(
  tariff: NonNullable<ReturnType<typeof evccPrices>>["export"] | undefined,
  window: HomePriceForecast["window"],
  formatter: Intl.DateTimeFormat,
) {
  return {
    points: (tariff?.chart ?? []).flatMap(({ start, end, price, published }) =>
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
    ),
    issue: tariff?.issue ?? (!tariff ? "Waiting for EVCC tariffs." : null),
  };
}
