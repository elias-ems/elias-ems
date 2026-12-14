import { historyStart } from "../../../libs/energy-prices/trend.mjs";
import { selectEpexSensor } from "../../../libs/energy-prices/epex.mjs";
import { randomUUID } from "node:crypto";
import { createContext } from "react-router";
import { checkDependencies } from "../doctor.mjs";
import { evccAddress, readEvccTariffs } from "../evcc-tariffs.mjs";
import { readEnergyHistory } from "../energy-history.mjs";
import {
  addRecordedPrices,
  epexForecast,
  priceSources,
} from "../energy-prices.mjs";
import { isSensorId, priceSettings } from "../price-settings.mjs";

export function createPreview(options = {}) {
  const settings = priceSettings(options.dataDir);
  const formToken = randomUUID();
  const getDoctorReport =
    options.checkDependencies ??
    ((onEnergyPrices, configuredSensor) =>
      checkDependencies({
        ...options.doctor,
        onEnergyPrices,
        configuredSensor,
      }));

  async function load(request, path) {
    const [entityId, address] = await Promise.all([
      settings.read(),
      settings.readEvccAddress(),
    ]);
    const home = path === "/";
    const configuredEvcc = evccAddress(address);
    const now = Number(options.now?.() ?? Date.now());
    // Fetch in parallel with zone discovery and cover a 25-hour local day.
    const tariffs = home
      ? readEvccTariffs(configuredEvcc, now - 25 * 60 * 60_000, now)
      : null;
    let source;
    let zone;
    let readHistory;
    let candidates = [];
    let sensorNeedsAttention = false;
    let doctorReport = await getDoctorReport(
      (sensors, timeZone, configured, history, statesAvailable = true) => {
        candidates = priceSources(sensors);
        const configuredSource = configured && priceSources([configured])[0];
        sensorNeedsAttention = Boolean(
          statesAvailable && entityId && !configuredSource,
        );
        source = selectEpexSensor(sensors, entityId, configuredSource);
        zone = timeZone;
        readHistory = history;
      },
      entityId,
    );
    if (sensorNeedsAttention) {
      const sensorCheck = {
        id: "price-sensor",
        name: "Energy price sensor",
        kind: "sensor",
        status: "warn",
        label: "Unavailable",
        detail: `Saved sensor ${entityId} is unavailable. Choose another price sensor or clear the setting to use automatic discovery.`,
        actionHref: "./settings#price-entity-id",
        actionLabel: "Review energy price settings",
      };
      doctorReport = {
        ...doctorReport,
        checks: [...doctorReport.checks, sensorCheck],
      };
    }
    const required = doctorReport.checks.filter((check) => !check.optional);
    let setupComplete = await settings.setupComplete();
    if (
      !setupComplete &&
      required.length &&
      required.every((check) => check.status === "ok")
    ) {
      await settings.completeSetup();
      setupComplete = true;
    }
    if (home) {
      const forecast = epexForecast(
        source ? [source] : [],
        zone,
        now,
        new URL(request.url).searchParams.get("forecast"),
        await tariffs,
        new URL(request.url).searchParams.get("prices"),
      );
      forecast.evccConfigured = Boolean(configuredEvcc);
      const from = Math.min(historyStart(now), forecast.start);
      const [energy, recorded] = await Promise.allSettled([
        readEnergyHistory(options.doctor ?? {}, forecast, now, options.energyCommand),
        source && readHistory
          ? readHistory(source.entity_id, from, now)
          : null,
      ]);
      if (energy.status === "fulfilled") forecast.energy = energy.value;
      if (recorded.status === "fulfilled" && recorded.value)
        addRecordedPrices(forecast, recorded.value, now);
      return { doctorReport: { checks: required }, forecast, setupComplete };
    }
    return {
      doctorReport,
      candidates: candidates.map(({ entity_id }) => entity_id),
      entityId,
      formToken,
      evccUrl: address,
    };
  }

  return {
    load,
    getDoctorReport,
    async save(request) {
      let body = "";
      if (request.body) {
        for await (const chunk of request.body.pipeThrough(
          new TextDecoderStream(),
        )) {
          body += chunk;
          if (body.length > 4096) return { status: 413 };
        }
      }
      const form = new URLSearchParams(body);
      const entityId = form.get("entityId")?.trim() ?? "";
      const evccEditor = form.get("from") === "evcc";
      const editor = evccEditor || form.get("from") === "editor";
      if (form.get("token") !== formToken) {
        return {
          editor,
          status: 403,
          message: "Reload the app and try again.",
        };
      }
      if (evccEditor) {
        const input = form.get("evccUrl")?.trim() ?? "";
        const address = input ? evccAddress(input) : "";
        if (address === null) {
          return { editor, status: 400, message: "Enter an HTTP or HTTPS address for evcc." };
        }
        try {
          await settings.saveEvccAddress(address);
          return { editor, status: 200, evccUrl: address };
        } catch {
          return { editor, status: 500, message: "Could not save settings. Try again." };
        }
      }
      if (entityId && !isSensorId(entityId)) {
        return {
          editor,
          status: 400,
          message:
            "Enter a sensor entity ID, such as sensor.electricity_prices.",
        };
      }
      try {
        await settings.save(entityId);
      } catch (error) {
        console.error("Could not save price settings:", error);
        return {
          editor,
          status: 500,
          message: "Could not save settings. Try again.",
        };
      }
      return {
        editor,
        status: 303,
        entityId,
        location:
          form.get("from") === "health"
            ? "../health#doctor-heading"
            : "../settings",
      };
    },
  };
}

export const previewContext = createContext(createPreview());
