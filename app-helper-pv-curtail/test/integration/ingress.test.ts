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
      expect(html).toContain("PV curtailment Doctor");
      expect(html).toContain("Check live readings");
      expect(html).toContain("Choose a grid power sensor.");
      expect(html).toContain("Find a power sensor for the grid");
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
        fetch(new URL("?index", stack.baseUrl), {
          method: "POST",
          headers: { Origin: stack.origin },
          body: new URLSearchParams({
            intent: "apply-power-sensor",
            target,
            previous,
            entityId,
          }),
        });
      expect(html).toContain(
        "Select EPEX Predictor and a bidding zone in Settings.",
      );
      expect(html).not.toContain(
        "Choose a grid power sensor before enabling PV curtailment.",
      );
      expect(html).toContain("Set up Home Assistant automations");
      expect(html).toContain("No curtailable arrays configured.");
      expect(html).toContain("🟡");
      expect(html).toContain("Settings needed");
      const setupLink = html.match(/<a [^>]+>Grid settings<\/a>/)?.[0];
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
      expect(
        await save({ ...curtailment, enabled: "on" }, false, 400),
      ).toContain("Complete the setup review");
      expect(stack.ha.events).toHaveLength(0);
      const statusBeforeActivation = (await (
        await fetch(new URL("api/home-status", stack.baseUrl))
      ).json()) as HomeStatus;
      const arrayId = statusBeforeActivation.devices
        .find((device) => device.kind === "PV array")
        ?.key.slice(3);
      expect(arrayId).toBeDefined();
      const eventType = "elias_ems_pv_curtail_south_roof_pv_limit";
      const reviewedArray = [
        arrayId,
        eventType,
        "sensor.inverter_power",
        5000,
        "modulating",
        null,
      ];
      const pvReview = JSON.stringify([reviewedArray]);
      const staleReview = JSON.stringify([
        reviewedArray.map((value) => (value === 5000 ? 4000 : value)),
      ]);
      expect(
        await save(
          { ...curtailment, enabled: "on", pvReview: staleReview },
          false,
          400,
        ),
      ).toContain("Complete the setup review");
      expect(persisted).toContain("PV curtailment setup checklist");
      const readyToEnable = await (await fetch(stack.baseUrl)).text();
      expect(readyToEnable).toContain("PV curtailment Doctor");
      expect(readyToEnable).toContain("South roof automation YAML");
      expect(readyToEnable).toContain("✅");
      expect(readyToEnable).toContain("Awaiting verification");
      expect(readyToEnable).toContain(eventType);
      expect(readyToEnable).not.toContain("No curtailable arrays configured.");
      const activateFromHome = (review: string) =>
        fetch(new URL("?index", stack.baseUrl), {
          method: "POST",
          headers: { Origin: stack.origin },
          body: new URLSearchParams({ pvReview: review }),
        });
      expect((await activateFromHome(staleReview)).status).toBe(400);
      expect(persisted).toContain("trigger.event.data.released");
      expect(persisted).toContain("trigger.event.data.limit_percent");
      expect(persisted).toContain("The inverter readback confirms");
      await save(curtailment);
      expect((await activateFromHome(pvReview)).status).toBe(200);
      const setupComplete = await (await fetch(stack.baseUrl)).text();
      expect(setupComplete).not.toContain("PV curtailment Doctor");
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
      stack.ha.events.length = 0;
      await save({ ...curtailment, enabled: "on", pvReview });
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
