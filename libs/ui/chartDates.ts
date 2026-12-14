import { calendarFor, dayMs } from "../energy-prices/forecast-window.mjs";

// Calendar dates use UTC midnight as a key, independent of the local day's length.
export function localDay(now: number, timeZone: string) {
  return Date.parse(`${calendarFor(timeZone).format(now)}T00:00:00Z`);
}

export function dayLabel(date: number, today: number, locale = "en-GB") {
  if (date === today) return "Today";
  if (date === today + dayMs) return "Tomorrow";
  return new Intl.DateTimeFormat(locale, {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(date);
}
