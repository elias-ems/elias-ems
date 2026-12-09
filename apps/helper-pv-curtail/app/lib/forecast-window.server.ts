import type { ForecastWindow } from "./price-forecast";
import type { PriceRegion } from "./prices";

export function marketTimeZone(region: PriceRegion): string {
  return region === "PT" ? "Europe/Lisbon" : "Europe/Brussels";
}

export function forecastWindow(now: number, timeZone: string): ForecastWindow {
  const calendar = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const calendarDay = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const offsets = new Intl.DateTimeFormat("en", {
    timeZone,
    timeZoneName: "longOffset",
  });
  function offsetAt(at: number): number {
    const offset =
      offsets.formatToParts(at).find(({ type }) => type === "timeZoneName")
        ?.value ?? "GMT";
    return (
      at -
      Date.parse(
        `${new Date(at).toISOString().slice(0, -1)}${offset.slice(3) || "Z"}`,
      )
    );
  }

  function localMidnight(day: number): number {
    return day - offsetAt(day - offsetAt(day));
  }

  const dayMs = 86_400_000;
  return {
    start: localMidnight(calendarDay),
    tomorrow: localMidnight(calendarDay + dayMs),
    end: localMidnight(calendarDay + 2 * dayMs),
  };
}
