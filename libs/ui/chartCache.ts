import { calendarFor } from "../energy-prices/forecast-window.mjs";

export type ChartDay = {
  timeZone: string;
  mobile: { start: number };
  now?: number;
  today?: number;
};
type Entry<T> = { saved: number; data: T };
type Days<T> = Record<string, Entry<T>>;
const lifetime = 15 * 60_000;

export function chartCache<T extends ChartDay>(
  endpoint: string,
  chart: "prices" | "energy",
) {
  const key = `elias-ems:v1:${endpoint}:${chart}`;

  function days(): Days<T> {
    try {
      const rows: Days<T> = JSON.parse(sessionStorage.getItem(key) ?? "{}");
      const now = Date.now();
      return Object.fromEntries(
        Object.entries(rows).filter(([date, { saved, data }]) => {
          if (!(saved <= now && now - saved < lifetime)) return false;
          const calendar = calendarFor(data.timeZone);
          const today = calendar.format(now);
          // Labels and navigation are relative to the server's local day.
          const sourceDay =
            data.today === undefined
              ? calendar.format(data.now ?? saved)
              : new Date(data.today).toISOString().slice(0, 10);
          return (
            sourceDay === today && calendar.format(data.mobile.start) === date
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
      return Object.values(rows).find(({ data }) => {
        const calendar = calendarFor(data.timeZone);
        return (
          calendar.format(data.mobile.start) === calendar.format(Date.now())
        );
      })?.data;
    },
    write(data: T) {
      const date = calendarFor(data.timeZone).format(data.mobile.start);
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
