import { dayKey } from "../energy-prices/forecast-window.mjs";
import { localDay } from "./chartDates";

export type ChartDay = {
  timeZone: string;
  mobile: { date: number };
  date?: number;
};
type Entry<T> = { saved: number; data: T };
type Days<T> = Record<string, Entry<T>>;
const lifetime = 15 * 60_000;

export function chartCache<T extends ChartDay>(
  endpoint: string,
  chart: "prices" | "energy",
) {
  const key = `superstroom:v2:${endpoint}:${chart}`;

  function days(): Days<T> {
    try {
      const rows: Days<T> = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      const now = Date.now();
      return Object.fromEntries(
        Object.entries(rows).filter(([date, { saved, data }]) => {
          if (!(saved <= now && now - saved < lifetime)) return false;
          const today = localDay(now, data.timeZone);
          return (
            dayKey(data.mobile.date) === date &&
            (data.date ?? data.mobile.date) >= today
          );
        }),
      );
    } catch {
      return {};
    }
  }

  return {
    read(day: string | null) {
      const rows = days();
      if (day) return rows[day]?.data;
      return Object.values(rows).find(
        ({ data }) => data.mobile.date === localDay(Date.now(), data.timeZone),
      )?.data;
    },
    write(data: T) {
      const date = dayKey(data.mobile.date);
      const rows = days();
      delete rows[date];
      const recent = Object.fromEntries(Object.entries(rows).slice(-7));
      recent[date] = { saved: Date.now(), data };
      try {
        sessionStorage.setItem(key, JSON.stringify(recent));
      } catch {
        // Embedded panels may have restricted storage.
      }
    },
    clear() {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Storage is optional.
      }
    },
  };
}
