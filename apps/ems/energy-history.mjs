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
  const [solar, recorded] = await Promise.allSettled([
    solarHours(sources, send, start, end),
    recordedHours(
      sources,
      send,
      start,
      Math.min(end, Math.floor(now / hour) * hour),
    ),
  ]);
  return {
    solar: solar.value ?? [],
    actual: recorded.value?.actual ?? [],
    used: recorded.value?.used ?? [],
  };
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
  const groups = {
    import: [],
    export: [],
    solar: [],
    discharge: [],
    charge: [],
    gridToBattery: [],
    solarToBattery: [],
    batteryToHome: [],
    batteryToGrid: [],
    home: [],
  };
  for (const source of sources) {
    const { type, stat_energy_from: from, stat_energy_to: to } = source;
    if (type === "grid") {
      groups.import.push(...(source.flow_from?.map((flow) => flow.stat_energy_from) ?? [from]));
      groups.export.push(...(source.flow_to?.map((flow) => flow.stat_energy_to) ?? [to]));
    } else if (type === "solar") {
      groups.solar.push(from);
    } else if (type === "battery") {
      const directions = {
        gridToBattery: source.stat_energy_from_grid,
        solarToBattery: source.stat_energy_from_solar,
        batteryToHome: source.stat_energy_to_home,
        batteryToGrid: source.stat_energy_to_grid,
      };
      if (Object.values(directions).some(Boolean)) {
        for (const [group, id] of Object.entries(directions)) groups[group].push(id);
      } else {
        groups.discharge.push(from);
        groups.charge.push(to);
      }
    } else if (type === "home") {
      groups.home = [to];
    }
  }
  return Object.fromEntries(
    Object.entries(groups).map(([group, ids]) => [group, ids.filter(Boolean)]),
  );
}

function householdHours(counters, stats, start, end) {
  const hours = new Map();
  for (const [group, ids] of Object.entries(counters)) {
    for (const id of ids) {
      for (const row of stats?.[id] ?? []) {
        const at = row.start;
        if (
          !(at + hour > start && at + hour <= end) ||
          (row.end != null && row.end !== at + hour) ||
          !Number.isFinite(row.change)
        )
          continue;
        const totals = hours.get(at) ?? {};
        totals[group] = (totals[group] ?? 0) + row.change;
        hours.set(at, totals);
      }
    }
  }
  return [...hours.entries()].sort(([a], [b]) => a - b).map(([at, totals]) => {
    const flow = (group) => Math.max(0, totals[group] ?? 0);
    const kwh = totals.home == null
      ? flow("import") + flow("solar") + flow("discharge") + flow("batteryToHome")
        + (counters.export.length ? flow("batteryToGrid") : 0)
        - flow("export") - flow("charge")
        - (counters.import.length ? flow("gridToBattery") : 0)
        - (counters.solar.length ? flow("solarToBattery") : 0)
      : flow("home");
    return { start: at, end: at + hour, kwh };
  });
}

async function recordedHours(sources, send, start, end) {
  const counters = usageCounters(sources);
  const solarIds = sources
    .filter(({ type }) => type === "solar")
    .map((source) => source.stat_energy_from);
  const actualCounters = solarIds.every(Boolean)
    ? new Map(solarIds.map((id) => [id, 1]))
    : new Map();
  const ids = [...new Set([...Object.values(counters).flat(), ...actualCounters.keys()])];
  if (!ids.length || end <= start) return { actual: [], used: [] };
  const stats = await send({
    type: "recorder/statistics_during_period",
    start_time: new Date(Math.floor(start / hour) * hour).toISOString(),
    end_time: new Date(end).toISOString(),
    statistic_ids: ids,
    period: "hour",
    types: ["change"],
    units: { energy: "kWh" },
  });
  return {
    actual: meterHours(actualCounters, stats, start, end),
    used: householdHours(counters, stats, start, end),
  };
}

function meterHours(counters, stats, start, end) {
  if (!counters.size) return [];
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
