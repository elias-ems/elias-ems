import {
  hasEpexPrices,
  parseRecordedEpexPrices,
} from "../../../../libs/energy-prices/epex.mjs";
import { priceInstant } from "../../../../libs/energy-prices/intervals.mjs";
import {
  fetchHaConfig,
  fetchHaHistory,
  fetchHaStates,
  type HaState,
} from "./ha.server";
import { readHaEntityRegistry } from "./ha-live.server";
import { isPriceEntityId, type PriceSlot, toMarketSlot } from "./prices";

export function isEpexPriceSensor(
  state: HaState | null,
): state is HaState & { attributes: { prices: unknown[] } } {
  return Boolean(
    state && isPriceEntityId(state.entity_id) && hasEpexPrices(state),
  );
}

export async function discoverHaPriceSensors() {
  try {
    const [config, states, registry] = await Promise.all([
      fetchHaConfig(),
      fetchHaStates(),
      readHaEntityRegistry(),
    ]);
    const entries = Array.isArray(registry)
      ? registry.filter(
          (entry) => entry?.platform === "epexpredictor" && !entry.disabled_by,
        )
      : null;
    const ids = entries && new Set(entries.map((entry) => entry.entity_id));
    const sensors = states
      .filter(isEpexPriceSensor)
      .filter(
        ({ entity_id }) =>
          ids?.has(entity_id) ?? entity_id.startsWith("sensor.epexpredictor_"),
      )
      .map(({ entity_id }) => {
        const uniqueId = entries?.find(
          (entry) => entry.entity_id === entity_id,
        )?.unique_id;
        const fetchedId =
          typeof uniqueId === "string" && uniqueId.endsWith("_prediction")
            ? entries?.find(
                (entry) =>
                  entry.unique_id ===
                  uniqueId.replace(/_prediction$/, "_fetched"),
              )?.entity_id
            : undefined;
        const fetched = states.find(
          (state) => state.entity_id === fetchedId,
        )?.state;
        return {
          id: entity_id,
          fetched: Number.isFinite(priceInstant(fetched)) ? fetched : undefined,
        };
      })
      .sort((a, b) => a.id.localeCompare(b.id));
    const loaded =
      Array.isArray(config?.components) &&
      config.components.includes("epexpredictor");
    return {
      sensors,
      issue: sensors.length
        ? null
        : loaded
          ? "EPEX Predictor is loaded. No available EUR/kWh price sensor was found."
          : config
            ? "Install and configure EPEX Predictor to discover its price sensor."
            : "Home Assistant integration status is unavailable.",
    };
  } catch {
    return {
      sensors: [],
      issue: "Could not read Home Assistant price sensors.",
    };
  }
}

export async function readHaPriceTimeZone(): Promise<string | undefined> {
  const config = await fetchHaConfig().catch(() => null);
  if (typeof config?.time_zone !== "string") return;
  try {
    new Intl.DateTimeFormat("en", { timeZone: config.time_zone });
    return config.time_zone;
  } catch {
    return;
  }
}

export async function readHaPriceHistory(
  entityId: string,
  from: number,
  now: number,
): Promise<PriceSlot[]> {
  if (from >= now) return [];
  const rows = await fetchHaHistory(entityId, from, now).catch(() => []);
  return parseRecordedEpexPrices(rows, from, now).map(toMarketSlot);
}
