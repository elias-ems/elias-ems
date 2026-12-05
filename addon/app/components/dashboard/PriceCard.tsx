/**
 * What a kWh earns and costs right now, and the day it sits in.
 *
 * The production price leads, and it is the largest thing on the page, because
 * it is the number both strategies are reacting to: curtailment compares it to
 * a threshold, and it is why the battery is soaking a surplus rather than the
 * grid taking it. The consumption and market prices sit beside it — the market
 * one especially, because it is what makes a formula checkable against a bill
 * and a mis-picked entity visible rather than merely plausible.
 */
import { useState } from "react";
import { Link } from "react-router";
import type { DashboardEnergy, DashboardPrices } from "../../lib/dashboard";
import {
  captionStyle,
  cardLinkStyle,
  cardStyle,
  eyebrowStyle,
  monoStyle,
  ruleStyle,
} from "./chrome";
import { AlertIcon, TagIcon } from "./Icons";
import PriceChart, { type PriceSeriesId, SERIES_META } from "./PriceChart";

export default function PriceCard({
  prices,
  energy,
  energyFailing,
  thresholdPerKwh,
  thresholdDisplay,
  strategyLabel,
  curtailing,
}: {
  prices: DashboardPrices;
  energy?: DashboardEnergy | null;
  energyFailing?: boolean;
  /** The number the chart draws its line at. */
  thresholdPerKwh: number;
  /** The same, formatted the way every other price on the page is. */
  thresholdDisplay: string;
  /**
   * What happens in the band above the threshold, or null when the answer is
   * "nothing" — which is what the threshold on its own already says.
   */
  strategyLabel: string | null;
  /** Whether curtailment is switched on, which is what makes the line mean anything. */
  curtailing: boolean;
}) {
  const [selectedDay, setSelectedDay] = useState<"today" | "tomorrow">("today");
  const [visibleSeries, setVisibleSeries] = useState<
    Record<PriceSeriesId, boolean>
  >({
    production: true,
    consumption: true,
    market: true,
  });

  const toggleSeries = (id: PriceSeriesId) => {
    setVisibleSeries((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      // Keep at least one active
      if (!Object.values(next).some(Boolean)) {
        return prev;
      }
      return next;
    });
  };

  const hasTomorrow = Boolean(
    prices.curveTomorrow?.length || energy?.solarTomorrow.length,
  );
  const day = selectedDay === "tomorrow" && hasTomorrow ? "tomorrow" : "today";
  const activeCurve =
    day === "tomorrow" ? (prices.curveTomorrow ?? []) : prices.curve;
  const activeNowMinutes = day === "today" ? prices.nowMinutes : null;
  const solar = day === "today" ? energy?.solarToday : energy?.solarTomorrow;
  const used = day === "today" ? energy?.usedToday : undefined;
  const hasEnergy = Boolean(solar?.length || used?.length);

  const energyNotice = [
    energyFailing
      ? energy
        ? "Energy data is not updating."
        : "Home Assistant energy data unavailable."
      : null,
    energy && !solar?.length ? "Solar forecast unavailable." : null,
    energy && day === "today" && !used?.length
      ? "No completed hours of household usage available."
      : null,
  ]
    .filter(Boolean)
    .join(" ");

  // The question the card is really asking: is exporting worth doing right now?
  // Not "is the price negative" — the threshold is configurable because a
  // contract with an injection fee breaks even somewhere above zero.
  const below =
    prices.productionPerKwh !== null &&
    prices.productionPerKwh < thresholdPerKwh;

  return (
    // The two columns, the stacking, and which edge the divider sits on are in
    // app.css: a media query is the one thing an inline style cannot say.
    <section className="dash-price dash-split" style={cardStyle}>
      <div
        style={{
          padding: "1.125rem 1.25rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.875rem",
        }}
      >
        <h2 style={eyebrowStyle}>
          <TagIcon size={14} />
          Price now
        </h2>

        {!prices.configured ? (
          <Empty>
            No price source yet — head to{" "}
            <Link to="/settings" style={cardLinkStyle}>
              Settings
            </Link>{" "}
            and point this at a day-ahead entity.
          </Empty>
        ) : prices.error ? (
          <Empty>{prices.error}</Empty>
        ) : (
          <>
            <div>
              <Label>Production price</Label>
              <div
                style={{
                  ...monoStyle,
                  fontSize: "2.5rem",
                  fontWeight: 600,
                  lineHeight: 1,
                  letterSpacing: "-0.02em",
                  color: below
                    ? "var(--color-import)"
                    : prices.production === null
                      ? "var(--color-text-muted)"
                      : "var(--color-text)",
                }}
              >
                {stripUnit(prices.production)}
              </div>
              <div
                style={{
                  ...monoStyle,
                  ...captionStyle,
                  fontSize: "0.75rem",
                  marginTop: 5,
                }}
              >
                {prices.currency}/kWh
              </div>
            </div>

            <div style={{ display: "flex", gap: "1.5rem", flexWrap: "wrap" }}>
              <Figure
                label="Consumption price"
                value={stripUnit(prices.consumption)}
              />
              <Figure label="Market price" value={stripUnit(prices.spot)} />
              <Figure
                label="Threshold"
                value={stripUnit(thresholdDisplay)}
                muted
              />
              {curtailing && strategyLabel && (
                <Figure label="Above it" value={strategyLabel} muted />
              )}
            </div>

            {curtailing && below && (
              <p
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "0.4375rem",
                  margin: 0,
                  padding: "0.5rem 0.625rem",
                  borderRadius: 6,
                  fontSize: "0.71875rem",
                  lineHeight: 1.45,
                  background: "var(--color-import-soft)",
                  color: "var(--color-import)",
                }}
              >
                <span style={{ flex: "none", marginTop: 1 }}>
                  <AlertIcon size={14} />
                </span>
                <span>
                  Under your {thresholdDisplay} threshold — a kWh put on the
                  grid costs you money right now.
                </span>
              </p>
            )}
          </>
        )}
      </div>

      <div
        style={{
          padding: "1rem 1.25rem 0.75rem",
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: "0.5rem",
          }}
        >
          <h2 style={eyebrowStyle}>Energy prices</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.375rem" }}>
            <SeriesToggles visible={visibleSeries} onChange={toggleSeries} />
            {hasTomorrow && (
              <SegmentedControl
                label="Forecast day"
                value={day}
                options={[
                  ["today", "Today"],
                  ["tomorrow", "Tomorrow"],
                ]}
                onChange={(value) =>
                  setSelectedDay(value as "today" | "tomorrow")
                }
              />
            )}
          </div>
        </div>
        {activeCurve.length > 0 || hasEnergy ? (
          <>
            {/*
              The same chart at two plot sizes, one shown at a time. The wide
              one scaled into a phone column would render its axis at five
              pixels tall; see `PriceChart`.
            */}
            <div className="dash-chart-wide">
              <PriceChart
                curve={activeCurve}
                visibleSeries={visibleSeries}
                nowMinutes={activeNowMinutes}
                thresholdPerKwh={thresholdPerKwh}
                currency={prices.currency}
                dayLabel={day}
                solar={solar}
                used={used}
              />
            </div>
            <div className="dash-chart-narrow">
              <PriceChart
                compact
                curve={activeCurve}
                visibleSeries={visibleSeries}
                nowMinutes={activeNowMinutes}
                thresholdPerKwh={thresholdPerKwh}
                currency={prices.currency}
                dayLabel={day}
                solar={solar}
                used={used}
              />
            </div>
          </>
        ) : (
          <Empty>
            {prices.configured
              ? `Nothing to chart — no price curve is available for ${day}.`
              : "The day's prices appear here once a source is configured."}
          </Empty>
        )}
        {hasEnergy && activeCurve.length === 0 && (
          <p style={{ ...captionStyle, margin: 0 }}>
            Prices unavailable for {day}.
          </p>
        )}
        {energyNotice && (
          <p style={{ ...captionStyle, margin: 0 }}>{energyNotice}</p>
        )}
        {prices.coverage && (
          <p style={{ ...captionStyle, margin: 0 }}>
            {[prices.slot, prices.coverage].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </section>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        fontSize: "0.6875rem",
        fontWeight: 600,
        letterSpacing: "0.08em",
        textTransform: "uppercase",
        color: "var(--color-text-muted)",
        marginBottom: 3,
      }}
    >
      {children}
    </div>
  );
}

function Figure({
  label,
  value,
  muted,
}: {
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div>
      <Label>{label}</Label>
      <div
        style={{
          ...monoStyle,
          fontSize: "1.0625rem",
          fontWeight: 500,
          color: muted ? "var(--color-text-muted)" : "var(--color-text)",
        }}
      >
        {value}
      </div>
    </div>
  );
}

function SeriesToggles({
  visible,
  onChange,
}: {
  visible: Record<PriceSeriesId, boolean>;
  onChange: (id: PriceSeriesId) => void;
}) {
  const options: PriceSeriesId[] = ["production", "consumption", "market"];

  return (
    <fieldset
      aria-label="Toggle price curves"
      style={{
        display: "inline-flex",
        background: "var(--color-border)",
        border: "none",
        margin: 0,
        padding: 2,
        borderRadius: 6,
        gap: 2,
      }}
    >
      {options.map((id) => {
        const meta = SERIES_META[id];
        const active = visible[id];
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            style={{
              border: "none",
              background: active ? "var(--color-surface)" : "transparent",
              color: active ? "var(--color-text)" : "var(--color-text-muted)",
              padding: "2px 8px",
              borderRadius: 4,
              fontSize: "0.6875rem",
              fontWeight: 600,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              opacity: active ? 1 : 0.65,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: "inline-block",
                width: 7,
                height: 3,
                borderRadius: 1,
                background: meta.color,
                opacity: active ? 1 : 0.35,
              }}
            />
            {meta.label}
          </button>
        );
      })}
    </fieldset>
  );
}

function SegmentedControl({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<[value: string, label: string]>;
  onChange: (value: string) => void;
}) {
  return (
    <fieldset
      aria-label={label}
      style={{
        display: "inline-flex",
        background: "var(--color-border)",
        border: "none",
        margin: 0,
        padding: 2,
        borderRadius: 6,
        gap: 2,
      }}
    >
      {options.map(([optionValue, optionLabel]) => {
        const selected = optionValue === value;
        return (
          <button
            key={optionValue}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(optionValue)}
            style={{
              border: "none",
              background: selected ? "var(--color-surface)" : "transparent",
              color: selected ? "var(--color-text)" : "var(--color-text-muted)",
              padding: "2px 8px",
              borderRadius: 4,
              fontSize: "0.6875rem",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            {optionLabel}
          </button>
        );
      })}
    </fieldset>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p style={ruleStyle}>{children}</p>;
}

/**
 * `"0.0784 EUR/kWh"` → `"0.0784"`.
 *
 * The card prints the currency once, under the headline, rather than after
 * every number — four repetitions of `EUR/kWh` in a row of three figures is
 * noise, and it is what pushed the headline into wrapping at narrow widths.
 * Splitting the server's string rather than asking for an unformatted number
 * keeps one formatter in one place: `formatPricePerKwh` still decides the
 * decimals, and this only drops what it appended.
 */
function stripUnit(display: string | null): string {
  if (display === null) return "—";
  const space = display.indexOf(" ");
  return space === -1 ? display : display.slice(0, space);
}
