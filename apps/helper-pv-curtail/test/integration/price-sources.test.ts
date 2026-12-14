import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { forecastWindow } from "../../app/lib/forecast-window.server";
import type { HomePriceForecast } from "../../app/lib/price-forecast";
import { defaultStates } from "../ha-mock.js";
import { startStack } from "../stack.js";

it("discovers and applies a renamed HA sensor and reads EVCC feed-in independently through ingress", async () => {
  const dataDir = await mkdtemp(
    path.join(os.tmpdir(), "helper-price-sources-"),
  );
  const now = Math.floor(Date.now() / 900_000) * 900_000;
  const stamp = (offset: number) => new Date(now + offset).toISOString();
  const { end: laterDay } = forecastWindow(Date.now(), "Europe/Brussels");
  const entityId = "sensor.rooftop_market_price";
  const legacyRequests: string[] = [];
  const priceApi = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.setHeader("Content-Type", "application/json");
    if (["/published", "/predictor"].includes(url.pathname)) {
      legacyRequests.push(url.pathname);
      response.writeHead(500).end();
      return;
    }
    expect(request.headers.authorization).toBeUndefined();
    switch (url.pathname) {
      case "/evcc/api/state":
        response.end(JSON.stringify({ result: "EUR" }));
        break;
      case "/evcc/api/tariff/feedin":
        response.end(
          JSON.stringify({
            rates: [
              { start: stamp(-900_000), end: stamp(2_700_000), value: -0.07 },
              {
                start: stamp(2_700_000),
                end: stamp(6_300_000),
                value: 0.1,
                estimate: true,
              },
              {
                start: new Date(laterDay).toISOString(),
                end: new Date(laterDay + 900_000).toISOString(),
                value: 0.32,
                estimate: true,
              },
            ],
          }),
        );
        break;
      case "/evcc/api/history/tariffs":
        response.end(JSON.stringify([]));
        break;
      default:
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
    const priceApiUrl = `http://127.0.0.1:${address.port}`;
    const stack = await startStack({
      dataDir,
      priceApiUrl,
      haStates: [
        ...(await defaultStates()),
        {
          entity_id: entityId,
          state: "0.2",
          attributes: {
            unit_of_measurement: "EUR/kWh",
            knownUntil: stamp(900_000),
            prices: [
              { startsAt: stamp(0), total: 0.2 },
              { startsAt: stamp(900_000), total: 0.2 },
              { startsAt: stamp(1_800_000), total: -0.5 },
              { startsAt: new Date(laterDay).toISOString(), total: 0.34 },
            ],
          },
        },
      ],
      haCommandResults: {
        "config/entity_registry/list": [
          { platform: "epexpredictor", entity_id: entityId },
        ],
      },
    });
    try {
      const url = (route: string) => new URL(route, stack.baseUrl);
      const post = (route: string, fields: Record<string, string>) =>
        fetch(url(route), {
          method: "POST",
          headers: { Origin: stack.origin },
          body: new URLSearchParams(fields),
        });
      const forecast = async (search = "") =>
        (await (
          await fetch(url(`api/price-forecast${search}`))
        ).json()) as HomePriceForecast;
      expect(await (await fetch(url("health"))).text()).toContain(entityId);
      expect((await forecast()).marketSensor).toBe(entityId);
      const fields = {
        intent: "prices-save",
        entityId,
        evccUrl: `${priceApiUrl}/evcc/`,
      };
      expect((await post("settings", fields)).ok).toBe(true);
      await expect
        .poll(async () => (await forecast()).control?.price)
        .toBe(-0.07);
      expect(await forecast()).toMatchObject({
        points: expect.arrayContaining([
          expect.objectContaining({ price: 0.2, verified: true }),
          expect.objectContaining({ price: -0.5, verified: false }),
        ]),
        tariffs: {
          import: {
            points: [],
            issue: "EVCC has no grid import tariff configured.",
          },
          export: {
            points: [
              { price: -0.07, verified: true },
              { price: 0.1, verified: false },
            ],
          },
        },
        control: { price: -0.07, source: "EVCC feed-in tariff" },
      });
      const home = await (await fetch(stack.baseUrl)).text();
      expect(home).toContain('data-trend="export"');
      expect(home).toContain('stroke-dasharray="0.1 5"');
      expect(home).toContain("Import Unavailable, Export -0.0700 €/kWh");
      const currentForecast = await forecast();
      expect(currentForecast.points.some(({ price }) => price === 0.34)).toBe(
        false,
      );
      const tomorrow = currentForecast.trend?.mobile.next;
      expect(tomorrow).toBeTruthy();
      const prices = await forecast(tomorrow?.replace("forecast", "prices"));
      expect(prices.trend?.mobile.previous).toBe("./");
      const last = await forecast(
        prices.trend?.mobile.next?.replace("forecast", "prices"),
      );
      expect(last.trend?.export).toEqual([
        expect.objectContaining({ start: laterDay, price: 0.32 }),
      ]);
      expect(last.control?.price).toBe(-0.07);
      const next = currentForecast.navigation?.next;
      expect(next).toMatch(/^\?forecast=\d{4}-\d{2}-\d{2}$/);
      const laterForecast = await forecast(next ?? "");
      expect(laterForecast.points).toContainEqual(
        expect.objectContaining({ start: laterDay, price: 0.34 }),
      );
      expect(laterForecast.control?.price).toBe(-0.07);
      expect((await post("settings", { ...fields, entityId: "" })).ok).toBe(
        true,
      );
      expect(
        (await post("health", { intent: "apply-price-sensor", entityId })).ok,
      ).toBe(true);
      stack.ha.setState(entityId, "unavailable");
      expect(await forecast()).toMatchObject({
        issue: expect.stringContaining("Saved market sensor"),
        points: [],
        control: { price: -0.07 },
      });
      expect(legacyRequests).toEqual([]);
    } finally {
      await stack.close();
    }
  } finally {
    await new Promise<void>((resolve, reject) =>
      priceApi.close((error) => (error ? reject(error) : resolve())),
    );
    await rm(dataDir, { recursive: true, force: true });
  }
});

it("releases an unconfirmed controller on upgrade and asks for a feed-in check after restart", async () => {
  const dataDir = await mkdtemp(
    path.join(os.tmpdir(), "helper-startup-check-"),
  );
  const write = (file: string, value: unknown) =>
    writeFile(path.join(dataDir, file), JSON.stringify(value));
  try {
    await Promise.all([
      write("curtailment.json", { enabled: true, setupComplete: true }),
      write("prices.json", {
        source: "epex-predictor",
        region: "BE",
        productionFormula: "price",
      }),
      write("pv-entities.json", [
        {
          id: "roof",
          title: "Roof",
          curtailable: true,
          ratedPowerW: 4000,
          powerEntityId: "sensor.inverter_power",
          controlMode: "modulating",
          stepLimitPercent: null,
        },
      ]),
    ]);

    const first = await startStack({ dataDir });
    try {
      await expect
        .poll(() => first.ha.events)
        .toEqual([
          expect.objectContaining({
            eventType: "elias_ems_pv_curtail_roof_pv_limit",
            data: expect.objectContaining({
              limit_percent: 100,
              released: true,
            }),
          }),
        ]);
      await expect
        .poll(async () => {
          const response = await fetch(
            new URL("api/v1/settings", first.baseUrl),
          );
          const body = await response.json();
          return body.settings.curtailment.enabled;
        })
        .toBe(false);
    } finally {
      await first.close();
    }

    const restarted = await startStack({ dataDir });
    try {
      expect(await (await fetch(restarted.baseUrl)).text()).toContain(
        "Check EVCC feed-in",
      );
      expect(restarted.ha.events).toEqual([]);
    } finally {
      await restarted.close();
    }
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});
