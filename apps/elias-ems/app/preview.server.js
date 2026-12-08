import { randomUUID } from "node:crypto";
import { createContext } from "react-router";
import { checkDependencies } from "../doctor.mjs";
import { importEvccTariffs, tariffCalculators } from "../evcc-tariffs.mjs";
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
    const [entityId, tariffs] = await Promise.all([settings.read(), settings.readTariffs()]);
    const now = options.now?.() ?? Date.now();
    let forecast;
    let priceHistory;
    let candidates = [];
    let sensorNeedsAttention = false;
    let doctorReport = await getDoctorReport(
      (sensors, zone, configured, readHistory, statesAvailable = true) => {
        candidates = priceSources(sensors);
        const configuredSource = configured && priceSources([configured])[0];
        sensorNeedsAttention = Boolean(
          statesAvailable && entityId && !configuredSource,
        );
        if (path !== "/") return;
        const source = entityId ? configuredSource : candidates[0];
        forecast = epexForecast(
          source ? [source] : [],
          zone,
          now,
          new URL(request.url).searchParams.get("forecast"),
        );
        if (source && readHistory && forecast.start < now) {
          priceHistory = readHistory(source.entity_id, forecast.start, now);
        }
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
    if (forecast) {
      const [energy, recorded] = await Promise.allSettled([
        readEnergyHistory(
          options.doctor ?? {},
          forecast,
          now,
          options.energyCommand,
        ),
        priceHistory,
      ]);
      if (energy.status === "fulfilled") forecast.energy = energy.value;
      if (recorded.status === "fulfilled" && recorded.value)
        addRecordedPrices(forecast, recorded.value, now);
      if (tariffs) {
        const calculate = tariffCalculators(tariffs);
        forecast.tariffs = true;
        forecast.points = forecast.points.map((point) => ({
          ...point,
          importPrice: calculate.import(point.price),
          exportPrice: calculate.export(point.price),
        }));
      }
    }
    if (path === "/") {
      return { doctorReport: { checks: required }, forecast, setupComplete };
    }
    return {
      doctorReport,
      candidates: candidates.map(({ entity_id }) => entity_id),
      entityId,
      formToken,
      tariffs,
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
          if (body.length > 80_000) {
            return { editor: true, status: 413, message: "The settings submission is too large." };
          }
        }
      }
      const form = new URLSearchParams(body);
      const entityId = form.get("entityId")?.trim() ?? "";
      const tariffAction = form.get("tariffAction");
      const editor = form.get("from") === "editor" || Boolean(tariffAction);
      if (form.get("token") !== formToken) {
        return {
          editor,
          status: 403,
          message: "Reload the app and try again.",
        };
      }
      if (tariffAction) {
        if (!["preview", "save", "remove"].includes(tariffAction)) {
          return { editor, status: 400, message: "Invalid tariff action." };
        }
        let tariffs;
        try {
          tariffs = tariffAction === "remove"
            ? null
            : importEvccTariffs(form.get("tariffYaml") ?? "");
        } catch (error) {
          return { editor, status: 400, message: error.message };
        }
        const calculate = tariffs && tariffCalculators(tariffs);
        const sample = calculate && { import: calculate.import(0.1), export: calculate.export(0.1) };
        if (tariffAction === "preview") return { editor, status: 200, tariffs, sample };
        try {
          await settings.saveTariffs(tariffs);
          return { editor, status: 200, saved: true };
        } catch (error) {
          console.error("Could not save tariff settings:", error);
          return {
            editor, status: 500, tariffs, sample,
            message: "Could not save tariffs. Try again.",
          };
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
          form.get("from") === "diagnostics"
            ? "../diagnostics#doctor-heading"
            : "../settings",
      };
    },
  };
}

export const previewContext = createContext(createPreview());
