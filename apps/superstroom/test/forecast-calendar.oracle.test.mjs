/*
 * This oracle keeps the market chart's dates, day arrows, and plotted slots
 * aligned with the Home Assistant calendar. It calls epexForecast, the
 * forecast builder shared by Home and /api/energy-forecast.
 *
 * epexForecast(sensors, "America/Santiago", Date.parse("2026-09-06T15:00Z"))
 *   // → Today starts at 01:00 on September 6
 *   // → Yesterday's 23:45 price is outside the returned window
 * epexForecast(sensors, zone, now, dateFromNextLink)
 *   // → the selected view starts one local date later
 *
 * A day boundary is the first instant of the date. If midnight is skipped,
 * the date still starts on that date. A fall-back day includes both
 * occurrences of a repeated hour. Wide windows cover two dates and phone
 * windows cover one (README.md, Energy).
 *
 * Every valid forecast returns the boundaries of its plotted dates in the
 * configured zone. Every available arrow leads to the adjacent date in its
 * direction. Every complete market price slot inside the wide window is
 * returned, leaving the other hours blank. The first-instant rule for skipped
 * midnight was confirmed by Elias Lecomte (GitHub eliaslecomte), 2026-12-11.
 *
 * Temporal resolves local dates independently of the app's Intl offset logic.
 * The histories vary zone, date, horizon, selection, and a sparse price
 * series. The driver also follows the actual arrow URLs back into the API.
 * The forecast payload includes the whole wide price series on phones, so
 * membership is checked on the wide payload and boundaries on both views.
 *
 * These histories primarily use modern dates (2026–2027) and include a
 * historical Toronto clock change that straddled midnight. They cover
 * unique market slots and leave whole missing dates, sensor validation,
 * Recorder, tariffs, and when an arrow should be enabled to other contracts.
 */
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { epexForecast } from "../energy-prices.mjs";

const zones = [
  "UTC", "Europe/Brussels", "America/New_York", "America/Santiago",
  "America/Havana", "Africa/Cairo", "Asia/Beirut", "Asia/Kathmandu",
  "Australia/Lord_Howe", "Pacific/Chatham",
];
const firstDate = Temporal.PlainDate.from("2026-01-01");
const slotMs = 900_000;
const dateIndex = (date) => firstDate.until(Temporal.PlainDate.from(date)).days;
const firstInstant = (date, zone) => date.toZonedDateTime(zone).epochMilliseconds;
const localDate = (time, zone) =>
  Temporal.Instant.fromEpochMilliseconds(time).toZonedDateTimeISO(zone).toPlainDate();

const historyFields = {
  horizon: fc.integer({ min: 0, max: 6 }),
  selection: fc.integer({ min: 0, max: 6 }),
  quarter: fc.integer({ min: 1, max: 80 }),
  priceCents: fc.integer({ min: -50, max: 200 }),
  empty: fc.boolean(),
};
const arbitrary = fc.oneof(
  fc.record({
    zone: fc.constantFrom(...zones),
    day: fc.integer({ min: 0, max: 729 }),
    ...historyFields,
  }),
  fc.record({
    zone: fc.constant("America/Toronto"),
    day: fc.constant(dateIndex("1919-03-31")),
    ...historyFields,
  }),
);

const fixed = (zone, date, extra = {}) => ({
  zone, day: dateIndex(date), horizon: 3, selection: 0, quarter: 12,
  priceCents: 21, empty: false, ...extra,
});

const histories = {
  arbitrary, runs: 100, fixedSeeds: [20260906], bases: 1,
  states: ["midnight gap", "long day", "last mobile day", "empty forecast"],
  constructed: [
    { name: "Santiago midnight gap", enters: ["midnight gap"],
      build: (base) => ({ ...base, ...fixed("America/Santiago", "2026-09-06") }) },
    { name: "Havana midnight gap reached by next arrow", enters: ["midnight gap"],
      build: (base) => ({ ...base, ...fixed("America/Havana", "2026-03-07", { selection: 1 }) }) },
    { name: "Brussels repeated hour", enters: ["long day"],
      build: (base) => ({ ...base, ...fixed("Europe/Brussels", "2026-10-25") }) },
    { name: "last date in price horizon", enters: ["last mobile day"],
      build: (base) => ({ ...base, horizon: 3, selection: 3, empty: false }) },
    { name: "no source prices", enters: ["empty forecast"],
      build: (base) => ({ ...base, empty: true }) },
    { name: "Havana repeated midnight", enters: ["long day"],
      build: (base) => ({ ...base, zone: "America/Havana", day: dateIndex("2026-11-01"), selection: 0 }) },
    { name: "Toronto clock change straddles midnight", enters: ["midnight gap"],
      build: (base) => ({ ...base, zone: "America/Toronto", day: dateIndex("1919-03-31"), selection: 0 }) },
  ],
  fixed: [
    { name: "normal market window", history: fixed("Europe/Brussels", "2026-02-10", { selection: 1 }) },
  ],
};

// Describe the requested date and the synthetic market feed before calling the app.
function resolve(history) {
  const { zone, day, horizon, selection, quarter, priceCents, empty } = history;
  const today = firstDate.add({ days: day });
  const dates = Array.from({ length: horizon + 1 }, (_, index) => today.add({ days: index }));
  const shown = empty ? [today] : dates;
  const requested = shown[selection % shown.length];
  const beforeToday = firstInstant(today, zone) - slotMs;
  const slots = empty ? [] : [
    { start: beforeToday, price: 0.96 },
    ...shown.flatMap((date, index) => {
      const start = firstInstant(date, zone);
      const end = firstInstant(date.add({ days: 1 }), zone);
      return [
        { start, price: (priceCents + index) / 100 },
        { start: start + quarter * slotMs, price: (priceCents + index + 1) / 100 },
        { start: end - slotMs, price: (priceCents + index + 2) / 100 },
      ];
    }),
  ];
  return {
    zone, today, requested, shown, slots,
    now: today.toZonedDateTime({ timeZone: zone, plainTime: "12:00" }).epochMilliseconds,
  };
}

// Read the calendar's first instants, then filter the known slot list by them.
function model(plan) {
  const { zone, today, requested, shown, slots } = plan;
  const index = shown.findIndex((date) => date.equals(requested));
  const large = shown.at(Math.min(index, Math.max(0, shown.length - 2)));
  const next = large.add({ days: 1 });
  const after = next.add({ days: 1 });
  const phoneEnd = requested.add({ days: 1 });
  const [start, tomorrow, end, mobileStart, mobileEnd] =
    [large, next, after, requested, phoneEnd].map((date) => firstInstant(date, zone));

  return {
    boundaries: { start, tomorrow, end, mobileStart, mobileEnd },
    slots: slots.filter((slot) => slot.start >= start && slot.start + slotMs <= end)
      .map((slot) => ({ ...slot, end: slot.start + slotMs })),
    links: Object.fromEntries([["wide", large], ["mobile", requested]].flatMap(([view, date]) =>
      [["previous", -1], ["next", 1]].map(([direction, days]) => [
        `${view}.${direction}`, date.add({ days }).toString(),
      ]),
    )),
    states: [
      ...([large, next, after, requested, phoneEnd].some((date) =>
        !date.toZonedDateTime(zone).toPlainTime().equals("00:00")) ? ["midnight gap"] : []),
      ...(firstInstant(today.add({ days: 1 }), zone) - firstInstant(today, zone) > 24 * 3_600_000
        ? ["long day"] : []),
      ...(shown.length > 1 && requested.equals(shown.at(-1)) ? ["last mobile day"] : []),
      ...(slots.length === 0 ? ["empty forecast"] : []),
    ],
  };
}

// Observe only public output, including the result of following each offered URL.
function driver({ zone, now, requested, slots }, observe) {
  const sensor = {
    entity_id: "sensor.epexpredictor_example", state: "0.21",
    attributes: {
      unit_of_measurement: "EUR/kWh",
      knownUntil: slots.length ? new Date(slots.at(-1).start).toISOString() : undefined,
      prices: slots.map(({ start, price }) => ({ startsAt: new Date(start).toISOString(), total: price })),
    },
  };
  const load = (selected) => epexForecast(slots.length ? [sensor] : [], zone, now, selected);
  try {
    const forecast = load(requested.toString());
    const { start, tomorrow, end, mobile } = forecast;
    observe("boundaries", { start, tomorrow, end, mobileStart: mobile.start, mobileEnd: mobile.end });
    observe("slots", forecast.points.map(({ start, end, price }) => ({ start, end, price })));
    const links = {};
    for (const [view, window] of [["wide", forecast], ["mobile", mobile]]) {
      for (const direction of ["previous", "next"]) {
        const href = window[direction];
        if (!href) continue;
        const target = new URL(href, "http://example.test/").searchParams.get("forecast");
        const destination = load(target);
        links[`${view}.${direction}`] = localDate(
          view === "wide" ? destination.start : destination.mobile.start, zone,
        ).toString();
      }
    }
    observe("links", links);
  } catch (error) {
    observe("error", error);
  }
}

const limits = "Ten modern zones and the 1919 Toronto clock change, with unique sparse market slots. Recorder, tariffs, and when to offer an arrow are separate.";
const reached = (_plan, _trace, expected) => expected.states;
const observed = (trace, key) => trace.find(({ checkpoint }) => checkpoint === key)?.value;
const check = (key, law, compare) => (_plan, trace, expected) =>
  differs("error", law, observed(trace, "error"), undefined) ??
  compare(observed(trace, key), expected[key]) ?? pass;
const calibration = (law, key, wrong) => ({
  name: `reject a wrong ${key} result`, law,
  history: { fixed: "normal market window" },
  corrupt: (trace) => trace.map((item) =>
    item.checkpoint === key ? { ...item, value: wrong(item.value) } : item),
});

oracleProperty({
  id: "forecast-local-boundaries",
  owns: ["apps/superstroom/energy-prices.mjs#epexForecast", "libs/energy-prices/forecast-window.mjs#forecastWindow"],
  law: {
    statement: "For every valid forecast whose plotted dates exist, the call returns each boundary at the first instant of its local date.",
    authority: "apps/superstroom/README.md, Energy, and Elias Lecomte (GitHub eliaslecomte), 2026-12-11.",
    limits,
  },
  histories, resolve, model, driver, reached,
  check: check("boundaries", "forecast-local-boundaries",
    (actual, expected) => differs("boundaries", "forecast-local-boundaries", actual, expected)),
  calibrations: [
    calibration("forecast-local-boundaries", "boundaries", (value) => ({ ...value, mobileStart: value.mobileStart - 3_600_000 })),
  ],
});

oracleProperty({
  id: "forecast-adjacent-arrows",
  owns: ["libs/energy-prices/forecast-window.mjs#forecastWindow"],
  law: {
    statement: "For every available Previous day or Next day arrow, following it moves that view to the adjacent local date.",
    authority: "apps/superstroom/README.md, Energy, navigation arrows.",
    limits,
  },
  histories, resolve, model, driver, reached,
  check: check("links", "forecast-adjacent-arrows", (actual, expected) =>
    differs("links", "forecast-adjacent-arrows", actual,
      Object.fromEntries(Object.keys(actual ?? {}).map((key) => [key, expected[key]])))),
  calibrations: [
    calibration("forecast-adjacent-arrows", "links", (value) => ({ ...value, "mobile.next": "2026-02-10" })),
  ],
});

oracleProperty({
  id: "forecast-market-slots",
  owns: ["apps/superstroom/energy-prices.mjs#epexForecast", "libs/energy-prices/forecast-window.mjs#forecastWindow"],
  law: {
    statement: "For every market slot shown, it falls within the plotted local dates; missing slots stay blank.",
    authority: "apps/superstroom/README.md, Energy, missing price slots.",
    limits,
  },
  histories, resolve, model, driver, reached,
  check: check("slots", "forecast-market-slots",
    (actual, expected) => differs("slots", "forecast-market-slots", actual, expected)),
  calibrations: [
    calibration("forecast-market-slots", "slots", (value) => value.slice(1)),
  ],
});
