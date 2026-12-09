import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import {
  bandFieldName,
  DEFAULT_CURTAILMENT_CONFIG,
} from "../../app/lib/curtailment";
import { forecastWindow } from "../../app/lib/forecast-window.server";
import type { HomeStatus } from "../../app/lib/home-status";
import type { HomePriceForecast } from "../../app/lib/price-forecast";
import { startStack } from "../stack.js";

it("configures EPEX Predictor through ingress and releases on unverified prices, disable and shutdown", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "helper-pv-curtail-"));
  const now = Date.now();
  const current = Math.floor(now / 900_000) * 900_000;
  const { start: today, tomorrow } = forecastWindow(now, "Europe/Brussels");
  const slots = [...new Set([today, current, current + 900_000, tomorrow])];
  const priceApi = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.setHeader("Content-Type", "application/json");
    if (url.pathname === "/predictor") {
      const region = url.searchParams.get("region");
      expect(["BE", "NL"]).toContain(region);
      expect(url.searchParams.get("unit")).toBe("EUR_PER_KWH");
      expect(Date.parse(url.searchParams.get("startTs") ?? "")).toBe(today);
      response.end(
        JSON.stringify({
          prices: slots.map((ts) => ({
            startsAt: new Date(ts).toISOString(),
            total: 0.2,
          })),
          knownUntil:
            region === "NL"
              ? new Date(current - 900_000).toISOString()
              : new Date(current).toISOString(),
        }),
      );
    } else {
      expect(["BE", "NL"]).toContain(url.searchParams.get("bzn"));
      expect(Number(url.searchParams.get("start"))).toBe(today / 1000);
      response.end(
        JSON.stringify({
          unix_seconds: slots.map((slot) => slot / 1000),
          price: slots.map(() => 200),
          unit: "EUR / MWh",
        }),
      );
    }
  });
  await new Promise<void>((resolve) =>
    priceApi.listen(0, "127.0.0.1", resolve),
  );
  try {
    const address = priceApi.address();
    if (!address || typeof address === "string")
      throw new Error("Price mock unavailable");
    const stack = await startStack({
      dataDir,
      priceApiUrl: `http://127.0.0.1:${address.port}`,
    });
    try {
      const home = await fetch(stack.baseUrl);
      expect(home.status).toBe(200);
      const html = await home.text();
      const page = async (path: string) =>
        (await fetch(new URL(path, stack.baseUrl))).text();
      expect(html).toContain("Finish setup");
      expect(html).not.toContain("Check live readings");
      const initialDiagnostics = await page("diagnostics");
      expect(initialDiagnostics).toContain(">Doctor</h2>");
      expect(initialDiagnostics).toContain("Activity log");
      expect(initialDiagnostics).toContain("Check live readings");
      expect(initialDiagnostics).toContain("Choose a grid power sensor.");
      expect(initialDiagnostics).toContain("Find a power sensor for the grid");
      const initialSettings = await page("settings");
      expect(initialSettings.indexOf(">Doctor</h2>")).toBeGreaterThan(-1);
      expect(initialSettings.indexOf(">Doctor</h2>")).toBeLessThan(
        initialSettings.indexOf('id="curtailment-settings"'),
      );
      const sensorResponse = await fetch(
        new URL("api/power-sensors", stack.baseUrl),
      );
      expect(sensorResponse.status).toBe(200);
      const { sensors } = await sensorResponse.json();
      expect(sensors).toContainEqual({
        entityId: "sensor.grid_power",
        name: "Grid power",
        watts: 842,
      });
      expect(sensors).not.toContainEqual(
        expect.objectContaining({ entityId: "sensor.inverter_energy_total" }),
      );
      const applySensor = (
        target: string,
        previous: string,
        entityId: string,
      ) =>
        fetch(new URL("diagnostics", stack.baseUrl), {
          method: "POST",
          headers: { Origin: stack.origin },
          body: new URLSearchParams({
            intent: "apply-power-sensor",
            target,
            previous,
            entityId,
          }),
        });
      expect(initialDiagnostics).toContain(
        "Select EPEX Predictor and a bidding zone in Settings.",
      );
      expect(html).toContain(
        "Choose a grid power sensor before enabling PV curtailment.",
      );
      expect(initialDiagnostics).toContain("Set up Home Assistant automations");
      expect(initialDiagnostics).toContain("No curtailable arrays configured.");
      expect(initialDiagnostics).toContain("🟡");
      expect(initialDiagnostics).toContain("Settings needed");
      const setupLink = html.match(/<a [^>]+>Configure grid power<\/a>/)?.[0];
      expect(setupLink).toContain(
        `href="${new URL("settings", stack.baseUrl).pathname}#grid-settings"`,
      );
      expect(html).toContain("Curtailment is disabled.");
      expect(html.indexOf("Energy prices")).toBeLessThan(
        html.indexOf("Curtailment is disabled."),
      );
      expect(html.indexOf("Energy prices")).toBeLessThan(
        html.indexOf(">PV Curtailment</h2>"),
      );
      expect(html.indexOf(">PV Curtailment</h2>")).toBeLessThan(
        html.indexOf(">Linked devices</h2>"),
      );
      expect(html).toContain("No devices linked yet.");
      expect(html).toContain("No limits sent since the app started.");
      expect(html).not.toContain("nothing logged yet");
      const nav = html.match(/<nav[^>]*>(.*?)<\/nav>/)?.[1] ?? "";
      expect(nav.match(/>(Home|Diagnostics|Settings)<\/a>/g)).toEqual([
        ">Home</a>",
        ">Diagnostics</a>",
        ">Settings</a>",
      ]);
      expect(nav).toContain(
        `href="${new URL("diagnostics", stack.baseUrl).pathname}"`,
      );
      expect(nav).not.toContain("playground");
      const playground = await fetch(new URL("playground", stack.baseUrl));
      expect(playground.status).toBe(200);
      const examples = await playground.text();
      expect(examples).toContain("Component playground");
      expect(examples).toContain("0.12 EUR/kWh");
      expect(examples).toContain("Released");
      const diagnostics = await fetch(new URL("diagnostics", stack.baseUrl));
      expect(diagnostics.status).toBe(200);
      expect(await diagnostics.text()).toContain("nothing logged yet");
      const asset = html.match(/href="([^"]+\/assets\/[^"]+\.css)"/)?.[1];
      expect(asset).toBeDefined();
      const stylesheetUrl = new URL(asset ?? "", stack.baseUrl);
      const stylesheet = await fetch(stylesheetUrl);
      expect(stylesheet.ok).toBe(true);
      const fonts = [
        ...(await stylesheet.text()).matchAll(/url\(([^)]+\.woff2)\)/g),
      ];
      expect(fonts).toHaveLength(3);
      for (const [, path] of fonts) {
        const fontUrl = new URL(path, stylesheetUrl);
        expect(
          fontUrl.pathname.startsWith(new URL(stack.baseUrl).pathname),
        ).toBe(true);
        const font = await fetch(fontUrl);
        expect(font.ok).toBe(true);
        expect(font.headers.get("content-type")).toContain("font/woff2");
      }

      const settings = new URL("settings", stack.baseUrl);
      async function save(
        fields: Record<string, string>,
        json = false,
        status = 200,
      ) {
        const response = await fetch(settings, {
          method: "POST",
          headers: {
            Origin: stack.origin,
            ...(json ? { "Content-Type": "application/json" } : {}),
          },
          body: json ? JSON.stringify(fields) : new URLSearchParams(fields),
        });
        expect(response.status).toBe(status);
        return response.text();
      }

      await save({
        intent: "pv-add",
        title: "South roof",
        powerEntityId: "sensor.missing_inverter",
        curtailable: "on",
        ratedPowerW: "5000",
        controlMode: "modulating",
      });
      const initialStatus = (await (
        await fetch(new URL("api/home-status", stack.baseUrl))
      ).json()) as HomeStatus;
      const pvDevice = initialStatus.devices.find(
        (device) => device.kind === "PV array",
      );
      expect(pvDevice?.reading).toBeNull();
      const pvTarget = pvDevice?.key ?? "";
      expect(
        (
          await applySensor(
            pvTarget,
            "sensor.missing_inverter",
            "sensor.inverter_energy_total",
          )
        ).status,
      ).toBe(400);
      expect(
        (
          await applySensor(
            pvTarget,
            "sensor.missing_inverter",
            "sensor.inverter_power",
          )
        ).status,
      ).toBe(200);
      expect(
        (
          await applySensor(
            pvTarget,
            "sensor.missing_inverter",
            "sensor.garage_inverter_power",
          )
        ).status,
      ).toBe(400);
      expect(
        (await applySensor("grid", "", "sensor.inverter_power")).status,
      ).toBe(400);
      const belgianPrices = {
        intent: "prices-save",
        source: "epex-predictor",
        region: "BE",
        consumptionFormula: "price",
        productionFormula: "price - 10",
      };
      expect(await save(belgianPrices)).toContain(
        "elias_ems_pv_curtail_south_roof_pv_limit",
      );
      const persisted = await (await fetch(settings)).text();
      expect(persisted).toContain('value="BE" selected=""');
      expect(persisted).toContain("-9.80 EUR/kWh");

      const forecast = (await (
        await fetch(new URL("api/price-forecast", stack.baseUrl))
      ).json()) as HomePriceForecast;
      expect(forecast.window.tomorrow).toBe(tomorrow);
      expect(forecast.points).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            start: today,
            market: 0.2,
            import: 0.2,
            export: -9.8,
            verified: true,
          }),
          expect.objectContaining({
            start: tomorrow,
            market: 0.2,
            import: 0.2,
            export: -9.8,
            verified: false,
          }),
        ]),
      );
      const chart = await (await fetch(stack.baseUrl)).text();
      expect(chart).toContain(
        "Market prices in EUR per kWh for today and tomorrow",
      );
      expect(chart).toContain("Forecast");

      const curtailment: Record<string, string> = {
        intent: "curtailment-save",
        priceThresholdPerKwh: "0",
        gridTargetW: "0",
        deadbandW: "50",
        minLimitPercent: "0",
        settleSeconds: "0",
        strategy: "threshold",
      };
      DEFAULT_CURTAILMENT_CONFIG.bands.forEach((band, index) => {
        for (const field of [
          "abovePerKwh",
          "ceilingPercent",
          "exportPercent",
        ] as const) {
          curtailment[bandFieldName(index, field)] = String(band[field]);
        }
      });
      expect(
        await save({ ...curtailment, enabled: "on" }, false, 400),
      ).toContain("Choose a grid power sensor before enabling PV curtailment.");
      expect(await (await fetch(stack.baseUrl)).text()).toContain(
        "Curtailment is disabled.",
      );
      await save(curtailment); // A missing prerequisite must never block disabling.
      const gridApplied = await applySensor("grid", "", "sensor.grid_power");
      expect(gridApplied.status).toBe(200);
      expect(await gridApplied.text()).toContain("Power sensor saved.");
      expect(stack.ha.events).toHaveLength(0);
      const eventType = "elias_ems_pv_curtail_south_roof_pv_limit";
      expect(persisted).toContain("Review automation templates");
      const readyToEnable = await page("./");
      expect(readyToEnable).toContain("Finish setup");
      expect(readyToEnable).toContain("#curtailment-settings");
      const readyDiagnostics = await page("diagnostics");
      expect(readyDiagnostics).toContain("South roof automation YAML");
      expect(readyDiagnostics).toContain("✅");
      expect(readyDiagnostics).toContain(eventType);
      expect(readyDiagnostics).not.toContain(
        "No curtailable arrays configured.",
      );
      expect(readyDiagnostics).toContain("trigger.event.data.released");
      expect(readyDiagnostics).toContain("trigger.event.data.limit_percent");
      await save({ ...curtailment, enabled: "on" });
      expect(await page("./")).not.toContain("Finish setup");
      expect(await page("settings")).not.toContain(">Doctor</h2>");
      expect(await page("diagnostics")).toContain(">Doctor</h2>");
      expect(
        (
          await applySensor(
            "grid",
            "sensor.grid_power",
            "sensor.garage_inverter_power",
          )
        ).status,
      ).toBe(400);
      await expect
        .poll(() => stack.ha.events, { timeout: 10_000 })
        .toContainEqual(
          expect.objectContaining({
            eventType,
            data: expect.objectContaining({
              limit_percent: 42,
              released: false,
            }),
          }),
        );

      const homeStatus = async () => {
        const response = await fetch(new URL("api/home-status", stack.baseUrl));
        expect(response.status).toBe(200);
        return (await response.json()) as HomeStatus;
      };
      await expect.poll(homeStatus).toMatchObject({
        running: true,
        connectionError: null,
        devices: [
          { title: "Grid meter", reading: 842 },
          { title: "South roof", reading: 1234.5, limitPercent: 42 },
        ],
        limits: [
          {
            title: "South roof",
            percent: 42,
            watts: 2100,
            released: false,
            sentAt: expect.any(String),
          },
        ],
      });
      stack.ha.setState("sensor.inverter_power", "unavailable");
      await expect
        .poll(async () => (await homeStatus()).devices[1].reading)
        .toBeNull();
      stack.ha.setState("sensor.inverter_power", "1234.5");
      await expect
        .poll(async () => (await homeStatus()).devices[1].reading)
        .toBe(1234.5);
      expect(await save({ ...belgianPrices, region: "NL" })).toContain(
        "No verified published price covers the current slot",
      );
      await expect
        .poll(() => stack.ha.events.at(-1))
        .toMatchObject({
          eventType,
          data: { limit_percent: 100, released: true },
        });
      await expect
        .poll(async () => (await homeStatus()).limits[0])
        .toMatchObject({
          title: "South roof",
          percent: 100,
          watts: 5000,
          released: true,
        });
      await save(belgianPrices);
      await expect
        .poll(() => stack.ha.events.at(-1))
        .toMatchObject({
          eventType,
          data: { released: false },
        });
      const entityId = "sensor.epexpredictor_be_price_prediction";
      stack.ha.setState(entityId, "0.2143", {
        unit_of_measurement: "EUR/kWh",
        knownUntil: new Date(current).toISOString(),
        prices: [{ startsAt: new Date(current).toISOString(), total: 0.2143 }],
      });
      stack.ha.events.length = 0;
      const savedSensor = await save({
        ...belgianPrices,
        source: "ha-epex-predictor",
        entityId,
      });
      expect(savedSensor).toContain('role="status">Price settings saved.');
      expect(savedSensor).toContain(
        "The Home Assistant sensor price differs from the published price.",
      );
      expect(savedSensor).toContain("Waiting for a verified market price.");
      const savedSettings = await page("settings");
      expect(savedSettings).toMatch(
        new RegExp(`<input[^>]*name="entityId"[^>]*value="${entityId}"`),
      );
      expect(savedSettings).not.toContain("Price settings saved.");
      const unverified = (await (
        await fetch(new URL("api/price-forecast", stack.baseUrl))
      ).json()) as HomePriceForecast;
      expect(unverified.points).toContainEqual(
        expect.objectContaining({
          start: current,
          market: 0.2143,
          verified: false,
        }),
      );
      expect(unverified.control).toMatchObject({ price: null });
      await expect
        .poll(() => stack.ha.events.at(-1))
        .toMatchObject({
          eventType,
          data: { limit_percent: 100, released: true },
        });
      expect(stack.ha.events).not.toContainEqual(
        expect.objectContaining({
          eventType,
          data: expect.objectContaining({ released: false }),
        }),
      );

      await save(belgianPrices);
      await expect
        .poll(() => stack.ha.events.at(-1))
        .toMatchObject({
          eventType,
          data: { limit_percent: 42, released: false },
        });
      stack.ha.events.length = 0;
      await save(curtailment);
      expect(stack.ha.events).toContainEqual(
        expect.objectContaining({
          eventType,
          data: expect.objectContaining({ limit_percent: 100, released: true }),
        }),
      );
      expect(await page("./")).not.toContain("Finish setup");
      expect(await page("settings")).not.toContain(">Doctor</h2>");
      await save({ ...belgianPrices, source: "none" });
      expect(await page("settings")).toContain(">Doctor</h2>");
      expect(await page("./")).not.toContain("Finish setup");
      await save(belgianPrices);
      expect(await page("settings")).not.toContain(">Doctor</h2>");
      stack.ha.events.length = 0;
      await save({ ...curtailment, enabled: "on" });
      await expect.poll(() => stack.ha.events.length).toBe(1);
    } finally {
      await stack.close();
    }
    expect(stack.ha.events.at(-1)).toMatchObject({
      eventType: "elias_ems_pv_curtail_south_roof_pv_limit",
      data: { limit_percent: 100, released: true },
    });
  } finally {
    await new Promise<void>((resolve) => priceApi.close(() => resolve()));
    await rm(dataDir, { recursive: true, force: true });
  }
});
