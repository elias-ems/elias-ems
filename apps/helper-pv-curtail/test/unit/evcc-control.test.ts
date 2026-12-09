import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import {
  pendingControlTick,
  resetControlLoop,
  runControlTick,
  syncControlLoop,
} from "../../app/lib/control-loop.server";
import { DEFAULT_CURTAILMENT_CONFIG } from "../../app/lib/curtailment";
import { saveCurtailmentConfig } from "../../app/lib/curtailment-config.server";
import { saveGrid } from "../../app/lib/grid.server";
import { stopHaLive } from "../../app/lib/ha-live.server";
import {
  forgetPriceSources,
  refreshPrices,
} from "../../app/lib/price-source.server";
import { DEFAULT_PRICE_CONFIG } from "../../app/lib/prices";
import { savePriceConfig } from "../../app/lib/prices.server";
import { addPvEntity } from "../../app/lib/pv-entities.server";
import { startHaMock } from "../ha-mock.js";

afterEach(() => {
  forgetPriceSources();
  stopHaLive();
  resetControlLoop();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("releases a curtailed array when its EVCC rate expires into an estimate and resumes on a firm rate", async () => {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), "evcc-control-"));
  const ha = await startHaMock();
  const start = Date.parse("2026-10-25T01:03:00Z");
  const stamp = (offset: number) => new Date(start + offset).toISOString();
  const address = "http://evcc.local";
  const config = {
    ...DEFAULT_PRICE_CONFIG,
    tariffSource: "evcc" as const,
    evccUrl: address,
  };
  let estimate = true;
  const fetchActual = globalThis.fetch;
  try {
    vi.stubEnv("DATA_DIR", dataDir);
    vi.stubEnv("SUPERVISOR_API", ha.apiUrl);
    vi.stubEnv("SUPERVISOR_WS", "ws://127.0.0.1:1");
    vi.stubEnv("SUPERVISOR_TOKEN", ha.token);
    vi.useFakeTimers();
    vi.setSystemTime(start + 5_000);
    vi.stubGlobal(
      "fetch",
      (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== address) return fetchActual(input, init);
        expect(init?.headers).toBeUndefined();
        if (url.pathname === "/api/state")
          return Promise.resolve(Response.json({ result: "EUR" }));
        if (url.pathname === "/api/tariff/feedin")
          return Promise.resolve(
            Response.json({
              rates: [
                {
                  start: stamp(0),
                  end: stamp(35_000),
                  value: -0.1,
                  estimate: false,
                },
                {
                  start: stamp(35_000),
                  end: stamp(600_000),
                  value: -0.2,
                  estimate,
                },
              ],
            }),
          );
        if (url.pathname === "/api/history/tariffs")
          return Promise.resolve(
            Response.json([{ start: stamp(0), feedin: -1 }]),
          );
        return Promise.resolve(new Response(null, { status: 404 }));
      },
    );
    await savePriceConfig(config);
    await saveGrid({ powerEntityId: "sensor.grid_power" });
    await addPvEntity({
      title: "South roof",
      powerEntityId: "sensor.inverter_power",
      ratedPowerW: 5000,
      curtailable: true,
      controlMode: "modulating",
      stepLimitPercent: null,
    });
    await saveCurtailmentConfig({
      ...DEFAULT_CURTAILMENT_CONFIG,
      enabled: true,
      strategy: "threshold",
      settleSeconds: 0,
    });
    await refreshPrices(config);
    await syncControlLoop();
    await pendingControlTick();
    expect(ha.events.at(-1)?.data).toMatchObject({ released: false });

    await vi.advanceTimersByTimeAsync(29_999);
    expect(ha.events.at(-1)?.data).toMatchObject({ released: false });
    await vi.advanceTimersByTimeAsync(1);
    await pendingControlTick();
    expect(ha.events.at(-1)?.data).toMatchObject({
      limit_percent: 100,
      released: true,
    });

    estimate = false;
    await refreshPrices(config);
    await runControlTick();
    expect(ha.events.at(-1)?.data).toMatchObject({ released: false });

    vi.setSystemTime(start + 95_000);
    await runControlTick();
    expect(ha.events.at(-1)?.data).toMatchObject({
      limit_percent: 100,
      released: true,
    });
  } finally {
    stopHaLive();
    await ha.close();
    await rm(dataDir, { recursive: true, force: true });
  }
});
