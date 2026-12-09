import { withSettingsLock } from "./control-loop.server";
import { readCurtailmentConfig } from "./curtailment-config.server";
import { readGrid, saveGrid } from "./grid.server";
import { fetchHaState, fetchHaStates, type HaState } from "./ha.server";
import { isEpexPriceSensor } from "./ha-prices.server";
import { forgetPriceSources, refreshPrices } from "./price-source.server";
import {
  isPriceEntityId,
  normalizePriceConfig,
  PRICE_REGIONS,
  type PriceRegion,
} from "./prices";
import { readPriceConfig, savePriceConfig } from "./prices.server";
import { listPvEntities, updatePvEntity } from "./pv-entities.server";
import { toNumber } from "./readings.server";

function powerSensor(state: HaState | null) {
  if (
    !state?.entity_id.startsWith("sensor.") ||
    state.attributes?.unit_of_measurement !== "W" ||
    !state.state.trim()
  ) {
    return null;
  }

  const watts = toNumber(state);
  return watts === null
    ? null
    : {
        entityId: state.entity_id,
        name: state.attributes.friendly_name ?? state.entity_id,
        watts,
      };
}

export async function readPowerSensors() {
  const sensors = (await fetchHaStates())
    .map(powerSensor)
    .filter((sensor) => sensor !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
  return { sensors };
}

export async function applyPowerSensor(form: FormData) {
  const target = form.get("target");
  const previous = form.get("previous");
  const entityId = form.get("entityId");
  if (
    typeof target !== "string" ||
    typeof previous !== "string" ||
    typeof entityId !== "string" ||
    !/^sensor\.[a-z0-9_]+$/.test(entityId)
  ) {
    return "Choose a power sensor to apply.";
  }

  const sensor = await fetchHaState(entityId)
    .then(powerSensor)
    .catch(() => null);
  if (!sensor || sensor.entityId !== entityId) {
    return "That sensor no longer reports power in watts. Refresh the sensor list.";
  }

  return withSettingsLock(async () => {
    if ((await readCurtailmentConfig()).enabled) {
      return "Disable PV curtailment before changing its sensors.";
    }

    const grid = await readGrid();
    const arrays = await listPvEntities();
    const array = arrays.find((entry) => `pv-${entry.id}` === target);
    const current =
      target === "grid" ? grid.powerEntityId : array?.powerEntityId;
    if (current !== previous) {
      return "The selected setting changed. Review the current settings and try again.";
    }
    if (
      (target !== "grid" && grid.powerEntityId === entityId) ||
      arrays.some(
        (entry) => entry.id !== array?.id && entry.powerEntityId === entityId,
      )
    ) {
      return "That sensor is already assigned to the grid or another PV array.";
    }
    if (target === "grid") {
      await saveGrid({ powerEntityId: entityId });
    } else if (array) {
      await updatePvEntity(array.id, { ...array, powerEntityId: entityId });
    }
    return null;
  });
}

export async function applyPriceSensor(form: FormData) {
  const entityId = form.get("entityId");
  const region = form.get("region");
  if (
    !isPriceEntityId(entityId) ||
    typeof region !== "string" ||
    !Object.hasOwn(PRICE_REGIONS, region)
  )
    return "Choose a price sensor and bidding zone.";

  const sensor = await fetchHaState(entityId).catch(() => null);
  if (!isEpexPriceSensor(sensor) || sensor.entity_id !== entityId)
    return "That sensor no longer reports a EUR/kWh price series.";

  return withSettingsLock(async () => {
    if ((await readCurtailmentConfig()).enabled)
      return "Open Price settings to change sources while curtailment is enabled.";
    const config = await readPriceConfig();
    const selected = normalizePriceConfig({
      ...config,
      source: "ha-epex-predictor",
      entityId,
      region: region as PriceRegion,
    });
    await savePriceConfig(selected);
    forgetPriceSources();
    await refreshPrices(selected);
    return null;
  });
}
