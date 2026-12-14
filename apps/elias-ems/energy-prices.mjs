import { historyStart, priceTrend } from "../../libs/energy-prices/trend.mjs";
import {
  hasEpexPrices,
  mergeEpexHistory,
  parseEpexPrices,
  parseRecordedEpexPrices,
} from "../../libs/energy-prices/epex.mjs";
import {
  calendarFor,
  forecastWindow,
  midnight,
} from "../../libs/energy-prices/forecast-window.mjs";

export function priceSources(sensors) {
  return sensors
    .filter(hasEpexPrices)
    .sort((a, b) => a.entity_id.localeCompare(b.entity_id));
}

export function priceClock(timeZone) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "shortOffset",
  });
}

export function addRecordedPrices(forecast, history, now) {
  const time = priceClock(forecast.timeZone);
  const recorded = parseRecordedEpexPrices(history, Math.min(historyStart(now), forecast.start), now);
  if (!forecast.trend.mobile.previous) {
    forecast.trend.market = mergeEpexHistory(forecast.trend.market, recorded);
  }
  const visible = recorded.filter((slot) => slot.start >= forecast.start && slot.end <= forecast.end)
    .map((slot) => ({ ...slot, label: time.format(slot.start) }));
  forecast.points = mergeEpexHistory(forecast.points, visible);
}

export function epexForecast(sensors, zone, now = Date.now(), selectedDay, tariffs = {}, priceDay) {
  const source = priceSources(sensors)[0];
  const calendar = calendarFor(zone);
  const timeZone = calendar.resolvedOptions().timeZone;
  const day = Date.parse(`${calendar.format(now)}T00:00:00Z`);
  const time = priceClock(timeZone);
  const orderedSlots = (parseEpexPrices(source?.attributes)?.intervals ?? [])
    .map((slot) => ({ ...slot, label: time.format(slot.start) }));

  const lastPrice = Math.max(
    midnight(day, timeZone),
    orderedSlots.at(-1)?.start ?? -Infinity,
    ...(tariffs.import ?? []).map(({ end }) => end - 1),
    ...(tariffs.export ?? []).map(({ end }) => end - 1),
  );
  const lastDay = Date.parse(`${calendar.format(lastPrice)}T00:00:00Z`);
  const windowInfo = forecastWindow(day, lastDay, timeZone, selectedDay);
  const { start, end } = windowInfo;

  return {
    ...windowInfo,
    trend: priceTrend(now, timeZone, { ...tariffs, market: orderedSlots }, priceDay),
    tariffs: Object.fromEntries(
      Object.entries(tariffs).map(([mode, rates]) => [
        mode,
        rates.filter((rate) => rate.start < end && rate.end > start).map((rate) => ({
          ...rate,
          start: Math.max(rate.start, start),
          end: Math.min(rate.end, end),
          label: time.format(Math.max(rate.start, start)),
        })),
      ]),
    ),
    points: orderedSlots.filter(
      (slot) => slot.start >= start && slot.end <= end,
    ),
  };
}
