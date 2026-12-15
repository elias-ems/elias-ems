import {
  calendarFor,
  forecastWindow as dayWindow,
} from "../../../../libs/energy-prices/forecast-window.mjs";
import type { ForecastWindow } from "./price-forecast";

export function forecastWindow(now: number, timeZone: string): ForecastWindow {
  const calendar = calendarFor(timeZone);
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const { start, tomorrow, end } = dayWindow(day, day, timeZone);
  return { start, tomorrow, end };
}
