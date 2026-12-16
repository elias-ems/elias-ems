import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  dayKey,
  dayMs,
  dayNavigation,
  forecastWindow,
} from "../../../../libs/energy-prices/forecast-window.mjs";
import { priceTrend } from "../../../../libs/energy-prices/trend.mjs";
import { chartCache } from "../../../../libs/ui/chartCache";
import { dayLabel, localDay } from "../../../../libs/ui/chartDates";

const zone = "Europe/Brussels";
const today = Date.parse("2026-03-29T00:00:00Z");
const last = Date.parse("2026-04-12T00:00:00Z");
const prices = chartCache<ReturnType<typeof priceTrend>>(
  "/superstroom",
  "prices",
);
const energy = chartCache<ReturnType<typeof forecastWindow>>(
  "/superstroom",
  "energy",
);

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

it.each([
  ["2026-03-29T21:55Z", "2026-03-30"],
  ["2026-10-25T22:55Z", "2026-10-26"],
])(
  "relabels cached dates across Brussels midnight after %s",
  (before, tomorrow) => {
    vi.setSystemTime(new Date(before));
    const day = localDay(Date.now(), zone);
    const end = day + 3 * dayMs;
    prices.write(priceTrend(Date.now(), zone, {}));
    prices.write(priceTrend(Date.now(), zone, {}, tomorrow));
    energy.write(forecastWindow(day, end, zone, tomorrow));
    const date = day + dayMs;
    expect(prices.read(tomorrow)?.mobile.date).toBe(date);
    expect(dayLabel(date, day)).toBe("Tomorrow");
    expect(dayNavigation(date, day, end).previous).toBe("./");

    vi.advanceTimersByTime(5 * 60000);
    const now = localDay(Date.now(), zone);
    expect(prices.read(null)?.mobile.date).toBe(date);
    expect(energy.read(null)?.date).toBe(date);
    expect(dayLabel(date, now)).toBe("Today");
    expect(dayNavigation(date, now, end).previous).toBeNull();
    expect(dayNavigation(end - dayMs, now, end).previous).toBe("./");
    expect(prices.read(dayKey(day))).toBeUndefined();
  },
);

it("formats other dates in the viewer's locale without shifting the calendar date", () => {
  expect(dayLabel(Date.parse("2026-03-31"), today)).toBe("Tue 31 Mar");
  expect(dayLabel(Date.parse("2026-03-31"), today, "en-US")).toBe(
    "Tue, Mar 31",
  );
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
