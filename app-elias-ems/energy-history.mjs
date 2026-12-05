import { energyCommand } from "./price-settings.mjs";

const hour = 3_600_000;

export async function readEnergyHistory(
  options,
  { start, end },
  now,
  request = energyCommand,
) {
  const send = (command) => request(options, command);
  const preferences = await send({ type: "energy/get_prefs" });
  const sources = preferences?.energy_sources ?? [];
  const [solar, used] = await Promise.allSettled([
    solarHours(sources, send, start, end),
    usedHours(
      sources,
      send,
      start,
      Math.min(end, Math.floor(now / hour) * hour),
    ),
  ]);
  return { solar: solar.value ?? [], used: used.value ?? [] };
}

async function solarHours(sources, send, start, end) {
  const arrays = sources.filter(({ type }) => type === "solar");
  if (arrays.some((source) => !source.config_entry_solar_forecast?.length))
    return [];
  const ids = [
    ...new Set(arrays.flatMap((source) => source.config_entry_solar_forecast)),
  ];
  if (!ids.length) return [];
  const forecast = await send({ type: "energy/solar_forecast" });
  const series = ids.map((id) => forecast?.[id]?.wh_hours);
  if (series.some((hours) => !hours)) return [];

  const byTime = series.map(
    (hours) =>
      new Map(Object.entries(hours).map(([key, wh]) => [Date.parse(key), wh])),
  );
  return [...byTime[0].keys()].flatMap((at) => {
    const values = byTime.map((hours) => hours.get(at));
    if (
      !(at < end && at + hour > start) ||
      values.some((wh) => !Number.isFinite(wh) || wh < 0)
    )
      return [];
    return [
      {
        start: at,
        end: at + hour,
        kwh: values.reduce((total, wh) => total + wh / 1000, 0),
      },
    ];
  });
}

function usageCounters(sources) {
  const flows = sources.flatMap((source) => {
    const { type, stat_energy_from: from, stat_energy_to: to } = source;
    if (type === "grid") {
      return [
        ...(source.flow_from?.map((flow) => [flow.stat_energy_from, 1]) ??
          (from ? [[from, 1]] : [])),
        ...(source.flow_to?.map((flow) => [flow.stat_energy_to, -1]) ??
          (to ? [[to, -1]] : [])),
      ];
    }
    if (type === "solar") return [[from, 1]];
    if (type === "battery")
      return [
        [from, 1],
        [to, -1],
      ];
    return [];
  });
  const counters = new Map(flows);
  return flows.some(([id]) => !id) || counters.size !== flows.length
    ? new Map()
    : counters;
}

async function usedHours(sources, send, start, end) {
  const counters = usageCounters(sources);
  if (!counters.size || end <= start) return [];
  const stats = await send({
    type: "recorder/statistics_during_period",
    start_time: new Date(Math.floor(start / hour) * hour).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: [...counters.keys()],
    period: "hour",
    types: ["change"],
    units: { energy: "kWh" },
  });
  const series = [...counters].map(([id, sign]) => ({
    sign,
    hours: new Map((stats?.[id] ?? []).map((row) => [row.start, row])),
  }));
  return [...series[0].hours.keys()].flatMap((at) => {
    if (!(at + hour > start && at + hour <= end)) return [];
    const values = series.map(({ sign, hours }) => {
      const row = hours.get(at);
      if (
        !Number.isFinite(row?.change) ||
        row.change < 0 ||
        (row.end != null && row.end !== at + hour)
      )
        return NaN;
      return row.change * sign;
    });
    const kwh = values.reduce((sum, value) => sum + value, 0);
    return kwh >= -0.05
      ? [{ start: at, end: at + hour, kwh: Math.max(0, kwh) }]
      : [];
  });
}
