import {
  hasEpexPrices,
  parseRecordedEpexPrices,
  selectEpexSensor,
} from "../../../../libs/energy-prices/epex.mjs";
import {
  type PriceInterval,
  priceInstant,
} from "../../../../libs/energy-prices/intervals.mjs";
import {
  fetchHaConfig,
  fetchHaHistory,
  fetchHaState,
  fetchHaStates,
  type HaState,
} from "./ha.server";
import { readHaEntityRegistry } from "./ha-live.server";
import { isPriceEntityId } from "./prices";

export function isEpexPriceSensor(
  state: HaState | null,
): state is HaState & { attributes: { prices: unknown[] } } {
  return Boolean(
    state && isPriceEntityId(state.entity_id) && hasEpexPrices(state),
  );
}

async function loadHaPriceSensors() {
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
      );
    const candidates = sensors;
    const metadata = candidates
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
      candidates,
      sensors: metadata,
      issue: metadata.length
        ? null
        : loaded
          ? "EPEX Predictor is loaded. No available EUR/kWh price sensor was found."
          : config
            ? "Install and configure EPEX Predictor to discover its price sensor."
            : "Home Assistant integration status is unavailable.",
    };
  } catch {
    return {
      candidates: [],
      sensors: [],
      issue: "Could not read Home Assistant price sensors.",
    };
  }
}

export async function discoverHaPriceSensors() {
  const { sensors, issue } = await loadHaPriceSensors();
  return { sensors, issue };
}

export async function readHaMarket(entityId?: string) {
  if (entityId) {
    const configured = await fetchHaState(entityId).catch(() => null);
    const sensor = selectEpexSensor([], entityId, configured ?? undefined);
    return {
      sensor,
      issue: sensor
        ? null
        : `Saved market sensor ${entityId} is unavailable. Choose another sensor or clear the setting for automatic discovery.`,
    };
  }
  const { candidates, issue } = await loadHaPriceSensors();
  return { sensor: selectEpexSensor(candidates), issue };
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
): Promise<PriceInterval[]> {
  if (from >= now) return [];
  const rows = await fetchHaHistory(entityId, from, now).catch(() => []);
  return parseRecordedEpexPrices(rows, from, now);
}
