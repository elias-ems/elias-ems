import { data } from "react-router";
import type { DashboardEnergy, DashboardEnergyBar } from "../lib/dashboard";
import {
  combineSolar,
  consumptionCounters,
  type EnergyPreferences,
  type EnergyStatistics,
  householdEnergyHours,
  type SolarHour,
  selectedForecasts,
} from "../lib/energy-forecast";
import { haCommands } from "../lib/ha-command.server";

const HOUR = 3_600_000;

export async function loader() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const [prefs] = await haCommands<[EnergyPreferences]>([
      { type: "energy/get_prefs" },
    ]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const dayAfter = new Date(tomorrow);
    dayAfter.setDate(dayAfter.getDate() + 1);

    const [solar, used] = await Promise.allSettled([
      readSolar(prefs),
      readUsed(prefs, today, now),
    ]);
    return data<DashboardEnergy>(
      {
        solarToday: dayBars(solar, today, tomorrow),
        solarTomorrow: dayBars(solar, tomorrow, dayAfter),
        usedToday: dayBars(used, today, tomorrow),
      },
      { headers },
    );
  } catch {
    return data(null, { status: 503, headers });
  }
}

async function readSolar(prefs: EnergyPreferences) {
  const ids = selectedForecasts(prefs);
  const [forecasts] = await haCommands<
    [Record<string, { wh_hours?: Record<string, unknown> }>]
  >([{ type: "energy/solar_forecast" }]);
  return combineSolar(ids, forecasts);
}

async function readUsed(prefs: EnergyPreferences, today: Date, now: Date) {
  const counters = consumptionCounters(prefs, false);
  const end = Math.floor(now.getTime() / HOUR) * HOUR;
  const start = Math.floor(today.getTime() / HOUR) * HOUR;
  if (end <= start) return [];
  const [stats] = await haCommands<[EnergyStatistics]>([
    {
      type: "recorder/statistics_during_period",
      start_time: new Date(start).toISOString(),
      end_time: new Date(end).toISOString(),
      statistic_ids: [...counters.keys()],
      period: "hour",
      types: ["change"],
      units: { energy: "kWh" },
    },
  ]);
  return householdEnergyHours(counters, stats).filter(
    (hour) => hour.start + HOUR <= end,
  );
}

function dayBars(
  result: PromiseSettledResult<SolarHour[]>,
  day: Date,
  nextDay: Date,
): DashboardEnergyBar[] {
  if (result.status === "rejected") return [];
  const bars = new Map<number, DashboardEnergyBar>();
  for (const { start, wh } of result.value) {
    const from = Math.max(start, day.getTime());
    const to = Math.min(start + HOUR, nextDay.getTime());
    if (to <= from) continue;
    const local = new Date(from);
    const startMinutes = local.getHours() * 60 + local.getMinutes();
    const duration = (to - from) / 60_000;
    const kwh = (wh / 1000) * (duration / 60);
    const previous = bars.get(startMinutes);
    if (previous) previous.kwh += kwh;
    else
      bars.set(startMinutes, {
        startMinutes,
        endMinutes: Math.min(1440, startMinutes + duration),
        kwh,
      });
  }
  return [...bars.values()];
}
