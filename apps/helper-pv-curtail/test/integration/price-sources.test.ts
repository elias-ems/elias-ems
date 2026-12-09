import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import type { HomePriceForecast } from "../../app/lib/price-forecast";
import { defaultStates } from "../ha-mock.js";
import { startStack } from "../stack.js";

it("applies a renamed HA sensor and switches from a tariff preview to EVCC control through ingress", async () => {
  const dataDir = await mkdtemp(
    path.join(os.tmpdir(), "helper-price-sources-"),
  );
  const now = Math.floor(Date.now() / 900_000) * 900_000;
  const stamp = (offset: number) => new Date(now + offset).toISOString();
  const entityId = "sensor.rooftop_market_price";
  const priceApi = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    response.setHeader("Content-Type", "application/json");
    if (url.pathname === "/published") {
      response.end(
        JSON.stringify({
          unix_seconds: [now / 1000, (now + 900_000) / 1000],
          price: [200, 200],
          unit: "EUR / MWh",
        }),
      );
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
      const forecast = async () =>
        (await (
          await fetch(url("api/price-forecast"))
        ).json()) as HomePriceForecast;
      expect(await (await fetch(url("diagnostics"))).text()).toContain(
        entityId,
      );
      expect(
        (
          await post("diagnostics", {
            intent: "apply-price-sensor",
            entityId,
            region: "BE",
          })
        ).ok,
      ).toBe(true);
      expect((await forecast()).control).toMatchObject({
        price: 0.2,
        source: "Export formula",
      });

      const fields = {
        intent: "prices-save",
        source: "ha-epex-predictor",
        entityId,
        region: "BE",
        consumptionFormula: "price",
        productionFormula: "price + 1",
        evccUrl: `${priceApiUrl}/evcc/`,
      };
      expect((await post("settings", fields)).ok).toBe(true);
      expect(await forecast()).toMatchObject({
        points: expect.arrayContaining([
          expect.objectContaining({ market: 0.2, verified: true }),
          expect.objectContaining({ market: -0.5, verified: false }),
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
        control: { price: 1.2, source: "Export formula" },
      });
      stack.ha.setState(entityId, "0.2143", {
        unit_of_measurement: "EUR/kWh",
        knownUntil: stamp(900_000),
        prices: [
          { startsAt: stamp(0), total: 0.2143 },
          { startsAt: stamp(900_000), total: 0.2143 },
        ],
      });
      const evccSaved = await post("settings", {
        ...fields,
        tariffSource: "evcc",
      });
      expect(evccSaved.ok).toBe(true);
      const html = await evccSaved.text();
      expect(html).toContain(
        "The Home Assistant sensor price differs from the published price.",
      );
      expect(html).toContain(
        "The current export price is available for curtailment.",
      );
      expect((await forecast()).control).toMatchObject({
        price: -0.07,
        source: "EVCC feed-in tariff",
      });
      expect(await (await fetch(url("diagnostics"))).text()).toContain(
        "-0.07 EUR/kWh",
      );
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
