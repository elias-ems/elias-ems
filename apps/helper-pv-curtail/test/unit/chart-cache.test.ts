import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { forecastWindow } from "../../../../libs/energy-prices/forecast-window.mjs";
import { priceTrend } from "../../../../libs/energy-prices/trend.mjs";
import { chartCache } from "../../../../libs/ui/chartCache";

const zone = "Europe/Brussels";
const today = Date.parse("2026-03-29T00:00:00Z");
const last = Date.parse("2026-04-12T00:00:00Z");
const prices = chartCache<ReturnType<typeof priceTrend>>("/ems", "prices");
const energy = chartCache<ReturnType<typeof forecastWindow>>("/ems", "energy");

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-03-29T21:55:00Z"));
  const storage = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => storage.get(key),
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keys by local date and drops relative labels at midnight after a 23-hour day", () => {
  const tomorrow = "2026-03-30";
  prices.write(priceTrend(Date.now(), zone, {}));
  prices.write(priceTrend(Date.now(), zone, {}, tomorrow));
  energy.write(forecastWindow(today, last, zone, tomorrow));
  expect(prices.read(null)?.mobile.days).toEqual(["Today"]);
  expect(prices.read(tomorrow)?.mobile.days).toEqual(["Tomorrow"]);
  expect(energy.read(tomorrow)?.days[0]).toBe("Tomorrow");
  vi.setSystemTime(new Date("2026-03-29T22:00:00Z"));
  expect(prices.read(null)).toBeUndefined();
  expect(prices.read(tomorrow)).toBeUndefined();
  expect(energy.read(tomorrow)).toBeUndefined();
});

it("replaces refreshed days, isolates endpoints and expires after 15 minutes", () => {
  vi.setSystemTime(today);
  prices.write(priceTrend(Date.now(), zone, {}));
  vi.advanceTimersByTime(60000);
  prices.write(priceTrend(Date.now(), zone, {}));
  expect(prices.read(null)?.now).toBe(Date.now());
  expect(chartCache("/helper", "prices").read(null)).toBeUndefined();
  expect(energy.read(null)).toBeUndefined();
  vi.advanceTimersByTime(900000);
  expect(prices.read(null)).toBeUndefined();
});

it("bounds the cache and clears it on a source change", () => {
  for (let day = 1; day <= 9; day++) {
    energy.write(forecastWindow(today, last, zone, `2026-04-0${day}`));
  }
  expect(energy.read("2026-04-01")).toBeUndefined();
  expect(energy.read("2026-04-02")).toBeDefined();
  energy.clear();
  expect(energy.read("2026-04-02")).toBeUndefined();
});

it("treats blocked storage as a cache miss", () => {
  vi.stubGlobal("sessionStorage", undefined);
  prices.write(priceTrend(Date.now(), zone, {}));
  expect(prices.read(null)).toBeUndefined();
  prices.clear();
});
