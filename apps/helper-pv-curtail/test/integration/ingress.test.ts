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
import { defaultStates } from "../ha-mock.js";
import { startStack } from "../stack.js";

it("configures EVCC through ingress and releases on missing feed-in rates, disable and shutdown", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "helper-pv-curtail-"));
  const now = Date.now();
  const current = Math.floor(now / 900_000) * 900_000;
  const { start: today, tomorrow } = forecastWindow(now, "Europe/Brussels");
  const slots = [...new Set([today, current, current + 900_000, tomorrow])];
  const priceApi = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.setHeader("Content-Type", "application/json");
    if (url.pathname.endsWith("/api/state")) {
      response.end(JSON.stringify({ result: "EUR" }));
    } else if (url.pathname === "/api/tariff/feedin") {
      response.end(
        JSON.stringify({
          rates: [
            {
              start: new Date(current).toISOString(),
              end: new Date(current + 1_800_000).toISOString(),
              value: -9.8,
            },
          ],
        }),
      );
    } else {
      response.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) =>
    priceApi.listen(0, "127.0.0.1", resolve),
  );
  try {
    const address = priceApi.address();
    if (!address || typeof address === "string")
      throw new Error("Price mock unavailable");
    const evccUrl = `http://127.0.0.1:${address.port}`;
    const entityId = "sensor.epexpredictor_be_price_prediction";
    const stack = await startStack({
      dataDir,
      haStates: [
        ...(await defaultStates()),
        {
          entity_id: entityId,
          state: "0.2",
          attributes: {
            unit_of_measurement: "EUR/kWh",
            knownUntil: new Date(current).toISOString(),
            prices: slots.map((ts) => ({
              startsAt: new Date(ts).toISOString(),
              total: 0.2,
            })),
          },
        },
      ],
    });
    try {
      const document = await fetch(stack.baseUrl, {
        headers: { Accept: "text/html,application/xhtml+xml" },
      });
      const shell = await document.text();
      expect(shell).toContain('class="trend-loading"');
      expect(shell).not.toContain("data-trend=");
      expect(shell).not.toContain("Finish setup");

      const home = await fetch(stack.baseUrl);
      expect(home.status).toBe(200);
      const html = await home.text();
      const page = async (path: string) =>
        (await fetch(new URL(path, stack.baseUrl))).text();
      expect(html).toContain("Finish setup");
      expect(html).toContain('data-trend="market"');
      expect(html).toMatch(/>Prices<\/h2>.*>Health<\/h2>.*>View health<\/a>/s);
      expect(JSON.parse(await page("api/health"))).toHaveProperty("entries");
      expect(
        (await fetch(new URL("api/health.txt", stack.baseUrl))).status,
      ).toBe(200);
      expect(html).not.toContain("Check live readings");
      const healthDocument = await fetch(new URL("health", stack.baseUrl), {
        headers: { Accept: "text/html" },
      });
      const healthShell = await healthDocument.text();
      expect(healthShell).toContain("Checking prices and live readings…");
      expect(healthShell).toContain("Configure grid power");
      expect(healthShell).toContain("Diagnostics");
      expect(healthShell).not.toContain("Check live readings");

      const initialHealth = await page("health");
      expect(initialHealth).toContain(">Doctor</h2>");
      expect(initialHealth).toContain("Diagnostics");
      expect(initialHealth).toContain("Check live readings");
      expect(initialHealth).toContain("Choose a grid power sensor.");
      expect(initialHealth).toContain("Find a power sensor for the grid");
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
        fetch(new URL("health", stack.baseUrl), {
          method: "POST",
          headers: { Origin: stack.origin },
          body: new URLSearchParams({
            intent: "apply-power-sensor",
            target,
            previous,
            entityId,
          }),
        });
      expect(initialHealth).toContain("Enter an EVCC URL in Settings.");
      expect(html).toContain(
        "Choose a grid power sensor before enabling PV curtailment.",
      );
      expect(initialHealth).toContain("Set up Home Assistant automations");
      expect(initialHealth).toContain("No curtailable arrays configured.");
      expect(initialHealth).toContain("🟡");
      expect(initialHealth).toContain("Settings needed");
      const setupLink = html.match(/<a [^>]+>Configure grid power<\/a>/)?.[0];
      expect(setupLink).toContain(
        `href="${new URL("settings", stack.baseUrl).pathname}#grid-settings"`,
      );
      expect(html).toContain("Curtailment is disabled.");
      expect(html).not.toContain("Energy prices");
      expect(html.indexOf(">PV Curtailment</h2>")).toBeLessThan(
        html.indexOf(">Linked devices</h2>"),
      );
      expect(html).toContain("No devices linked yet.");
      expect(html).toContain("No limits sent since the app started.");
      expect(html).not.toContain("nothing logged yet");
      const nav = html.match(/<nav[^>]*>(.*?)<\/nav>/)?.[1] ?? "";
      expect(nav.match(/>(Home|Health|Settings)<\/a>/g)).toEqual([
        ">Home</a>",
        ">Health</a>",
        ">Settings</a>",
      ]);
      expect(nav).toContain(
        `href="${new URL("health", stack.baseUrl).pathname}"`,
      );
      expect(nav).not.toContain("playground");
      const playground = await fetch(new URL("playground", stack.baseUrl));
      expect(playground.status).toBe(200);
      const examples = await playground.text();
      expect(examples).toContain("Component playground");
      expect(examples).toContain("Released");
      const health = await fetch(new URL("health", stack.baseUrl));
      expect(health.status).toBe(200);
      expect(await health.text()).toContain("nothing logged yet");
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
      const evccSettings = { intent: "prices-save", evccUrl, entityId };
      expect(await save(evccSettings)).toContain(
        "elias_ems_pv_curtail_south_roof_pv_limit",
      );
      const persisted = await page("settings");
      expect(persisted).toContain(evccUrl);

      const readForecast = async () =>
        (await (
          await fetch(new URL("api/price-forecast", stack.baseUrl))
        ).json()) as HomePriceForecast;
      const forecast = await readForecast();
      expect(forecast.window.tomorrow).toBe(tomorrow);
      expect(forecast.points).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ start: today, price: 0.2, verified: true }),
          expect.objectContaining({
            start: tomorrow,
            price: 0.2,
            verified: false,
          }),
        ]),
      );
      await expect
        .poll(async () => (await readForecast()).control?.price)
        .toBe(-9.8);
      const chart = await (await fetch(stack.baseUrl)).text();
      expect(chart).toContain("Export price, Today");
      expect(chart).toMatch(/Market 0\.2000 €\/kWh[^"]*Export -9\.8000 €\/kWh/);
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
      const readyHealth = await page("health");
      expect(readyHealth).toContain("South roof automation YAML");
      expect(readyHealth).toContain("✅");
      expect(readyHealth).toContain(eventType);
      expect(readyHealth).not.toContain("No curtailable arrays configured.");
      expect(readyHealth).toContain("trigger.event.data.released");
      expect(readyHealth).toContain("trigger.event.data.limit_percent");
      await save({ ...curtailment, enabled: "on" });
      expect(await page("./")).not.toContain("Finish setup");
      expect(await page("settings")).not.toContain(">Doctor</h2>");
      expect(await page("health")).toContain(">Doctor</h2>");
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
      await save({ ...evccSettings, evccUrl: `${evccUrl}/no-tariff` });
      await expect
        .poll(async () => (await readForecast()).control?.detail)
        .toBe("EVCC has no feed-in tariff configured.");
      await expect
        .poll(() => stack.ha.events.at(-1))
        .toMatchObject({
          eventType,
          data: { limit_percent: 100, released: true },
        });

      stack.ha.setState(entityId, "0.2143", {
        unit_of_measurement: "EUR/kWh",
        knownUntil: new Date(current - 900_000).toISOString(),
        prices: [{ startsAt: new Date(current).toISOString(), total: 0.2143 }],
      });
      const savedSensor = await save(evccSettings);
      expect(savedSensor).toContain('role="status">Price settings saved.');
      await expect
        .poll(async () => (await readForecast()).control?.price)
        .toBe(-9.8);
      await save({ ...curtailment, enabled: "on" });
      expect((await readForecast()).points).toContainEqual(
        expect.objectContaining({ price: 0.2143, verified: false }),
      );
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
      await save({ ...evccSettings, evccUrl: "" });
      expect(await page("settings")).toContain(">Doctor</h2>");
      expect(await page("./")).not.toContain("Finish setup");
      await save(evccSettings);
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
