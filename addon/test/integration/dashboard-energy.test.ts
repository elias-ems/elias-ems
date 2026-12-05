import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DashboardEnergy } from "../../app/lib/dashboard";
import { chargeForecastFixture } from "../charge-forecast-fixture.js";
import { startStack } from "../stack.js";

let dataDir: string;
let stack: Awaited<ReturnType<typeof startStack>>;
const hour = 3_600_000;
const now = Date.now();
const completeHour = Math.floor(now / hour) * hour - hour;

beforeAll(async () => {
  const commands = chargeForecastFixture(now);
  commands["recorder/statistics_during_period"] = Object.fromEntries(
    Object.entries({
      pv: 2,
      imported: 1,
      exported: 0.5,
      discharged: 0.1,
      charged: 1,
    }).map(([id, change]) => [
      id,
      [completeHour, completeHour + hour].map((start) => ({
        start,
        end: start + hour,
        change,
      })),
    ]),
  );
  dataDir = await mkdtemp(path.join(os.tmpdir(), "elias-dashboard-energy-"));
  stack = await startStack({ dataDir, haCommandResults: commands });
});

afterAll(async () => {
  await stack?.close();
  if (dataDir) await rm(dataDir, { recursive: true, force: true });
});

it("serves solar forecasts and completed household energy through ingress", async () => {
  const response = await fetch(`${stack.baseUrl}api/dashboard-energy`);
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const energy = (await response.json()) as DashboardEnergy;
  expect(energy.solarTomorrow.some((bar) => bar.kwh > 0)).toBe(true);
  if (new Date(completeHour).toDateString() === new Date(now).toDateString()) {
    expect(energy.usedToday).toHaveLength(1);
    expect(energy.usedToday[0].kwh).toBeCloseTo(1.6);
  } else {
    expect(energy.usedToday).toEqual([]);
  }
});
