import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it, vi } from "vitest";
import { saveGrid } from "../../app/lib/grid.server";
import {
  parseSettingsBackup,
  previewRevision,
  readSettings,
  restoreSettings,
  serializeSettings,
} from "../../app/lib/settings-backup.server";

const { releasePvArray } = vi.hoisted(() => ({
  releasePvArray: vi.fn(async (_array: unknown) => true),
}));

vi.mock("../../app/lib/control-loop.server", () => ({
  releasePvArray,
  withSettingsLock: (change: () => Promise<unknown>) => change(),
  pauseCurtailment: (change: () => Promise<unknown>) => change(),
}));

it("uses the outgoing array for release and commits only after release and write succeed", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "helper-pv-backup-"));
  vi.stubEnv("DATA_DIR", directory);
  const oldArray = {
    id: "old",
    title: "Old roof",
    powerEntityId: "sensor.roof",
    ratedPowerW: 4200,
    curtailable: true,
    controlMode: "modulating",
    stepLimitPercent: null,
  };
  try {
    await writeFile(
      path.join(directory, "pv-entities.json"),
      JSON.stringify([oldArray]),
    );
    await writeFile(
      path.join(directory, "curtailment.json"),
      JSON.stringify({ enabled: true }),
    );
    const before = await readSettings();
    const desired = {
      ...before,
      pvEntities: [],
      grid: { powerEntityId: "sensor.restored_grid" },
      curtailment: { ...before.curtailment, enabled: false },
    };
    const revision = previewRevision(before, desired);

    releasePvArray.mockResolvedValueOnce(false);
    await expect(restoreSettings(desired, revision)).rejects.toThrow(
      "could not release",
    );
    expect(await readSettings()).toEqual(before);
    expect(releasePvArray).toHaveBeenLastCalledWith(oldArray);

    const snapshotPath = path.join(directory, "settings.json");
    releasePvArray.mockImplementationOnce(async () => {
      await mkdir(snapshotPath);
      return true;
    });
    await expect(restoreSettings(desired, revision)).rejects.toThrow();
    await rm(snapshotPath, { recursive: true });
    expect(await readSettings()).toEqual(before);

    await restoreSettings(desired, revision);
    expect(await readSettings()).toEqual(desired);
    await saveGrid({ powerEntityId: "sensor.edited_grid" });
    expect(await readSettings()).toEqual({
      ...desired,
      grid: { powerEntityId: "sensor.edited_grid" },
    });
  } finally {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
});

it("round-trips the HA market sensor and EVCC tariff in version one settings backups", async () => {
  const directory = await mkdtemp(
    path.join(os.tmpdir(), "helper-pv-price-backup-"),
  );
  vi.stubEnv("DATA_DIR", directory);
  try {
    const original = await readSettings();
    const settings = {
      ...original,
      prices: {
        ...original.prices,
        source: "ha-epex-predictor" as const,
        region: "BE" as const,
        entityId: "sensor.rooftop_market_price",
        tariffSource: "evcc" as const,
        evccUrl: "http://evcc.local:7070",
      },
    };
    const restored = parseSettingsBackup(serializeSettings(settings));
    expect(restored).toEqual(settings);
    await restoreSettings(restored, previewRevision(original, restored));
    expect(await readSettings()).toEqual(settings);
  } finally {
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  }
});
