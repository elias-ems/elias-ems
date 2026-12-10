import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { withSettingsLock } from "../../app/lib/control-loop.server";
import { readCurtailmentConfig } from "../../app/lib/curtailment-config.server";
import {
  confirmEvccFeedIn,
  hasConfirmedEvccFeedIn,
  readPriceConfig,
  savePriceConfig,
} from "../../app/lib/prices.server";
import { startHaMock } from "../ha-mock.js";

let dataDir: string;
beforeEach(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), "helper-prices-"));
  vi.stubEnv("DATA_DIR", dataDir);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await rm(dataDir, { recursive: true, force: true });
});

const config = {
  entityId: "sensor.rooftop_market_price",
  evccUrl: "http://evcc.local:7070",
};

it("persists only the market sensor and EVCC URL", async () => {
  expect(await readPriceConfig()).toEqual({});
  await savePriceConfig(config);
  expect(await readPriceConfig()).toEqual(config);
});

it("keeps confirmed EVCC control enabled across startup checks", async () => {
  await writeFile(
    path.join(dataDir, "curtailment.json"),
    JSON.stringify({ enabled: true }),
  );
  await writeFile(
    path.join(dataDir, "prices.json"),
    JSON.stringify({
      ...config,
      source: "ha-epex-predictor",
      tariffSource: "evcc",
    }),
  );
  await confirmEvccFeedIn(config);
  await withSettingsLock(async () => {});
  expect(await readPriceConfig()).toEqual(config);
  expect((await readCurtailmentConfig()).enabled).toBe(true);
  expect(await hasConfirmedEvccFeedIn()).toBe(true);
});

it("holds an unconfirmed controller at startup until Home Assistant accepts the release", async () => {
  const ha = await startHaMock();
  try {
    vi.stubEnv("SUPERVISOR_TOKEN", ha.token);
    vi.stubEnv("SUPERVISOR_API", "http://127.0.0.1:1/core/api");
    await writeFile(
      path.join(dataDir, "curtailment.json"),
      JSON.stringify({ enabled: true, setupComplete: true }),
    );
    await writeFile(
      path.join(dataDir, "prices.json"),
      JSON.stringify({
        ...config,
        source: "epex-predictor",
        productionFormula: "price - 0.05",
      }),
    );
    await writeFile(
      path.join(dataDir, "pv-entities.json"),
      JSON.stringify([
        {
          id: "roof",
          title: "Roof",
          curtailable: true,
          ratedPowerW: 4000,
          powerEntityId: "sensor.roof_power",
          controlMode: "modulating",
        },
      ]),
    );
    const work = vi.fn(async () => {});
    await expect(withSettingsLock(work)).rejects.toMatchObject({ status: 503 });
    expect(work).not.toHaveBeenCalled();
    expect((await readCurtailmentConfig()).enabled).toBe(true);
    expect(await readPriceConfig()).toEqual(config);
    expect(await hasConfirmedEvccFeedIn()).toBe(false);

    vi.stubEnv("SUPERVISOR_API", ha.apiUrl);
    await withSettingsLock(work);
    expect(await hasConfirmedEvccFeedIn()).toBe(false);
    expect((await readCurtailmentConfig()).enabled).toBe(false);
    expect(ha.events).toEqual([
      expect.objectContaining({
        data: expect.objectContaining({ limit_percent: 100, released: true }),
      }),
    ]);
    await withSettingsLock(work);
    expect(ha.events).toHaveLength(1);
  } finally {
    await ha.close();
  }
});
