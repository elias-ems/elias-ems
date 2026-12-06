import { formatMoney, formatWatts } from "../../lib/formatters";
import type { HomeStatus } from "../../lib/home-status";
import { usePolledJson } from "../../lib/json-fetch";
import type { HomePriceForecast } from "../../lib/price-forecast";
import {
  isCurtailable,
  type PvEntity,
  pvLimitEventType,
  pvSlug,
} from "../../lib/pv-entities";
import { pvAutomationYaml } from "../../lib/pv-onboarding";
import AppPageLink from "../AppPageLink";
import { hintStyle, inputStyle } from "../form";

import PowerSensorPicker from "./PowerSensorPicker";

function StepHeading({
  title,
  complete,
  pending,
}: {
  title: string;
  complete: boolean;
  pending: string;
}) {
  return (
    <h3>
      <span aria-hidden="true">{complete ? "✅" : "🟡"}</span> {title}{" "}
      <small style={hintStyle}> · {complete ? "Complete" : pending}</small>
    </h3>
  );
}

export default function PvCurtailmentChecklist({
  arrays,
  enabled,
  gridEntityId,
  initialStatus,
  initialPrices,
}: {
  arrays: PvEntity[];
  enabled: boolean;
  gridEntityId: string;
  initialStatus: HomeStatus;
  initialPrices: HomePriceForecast;
}) {
  const options = {
    intervalMs: 5_000,
    hiddenIntervalMs: 30_000,
    leading: false,
  };
  const polledStatus = usePolledJson<HomeStatus>("/api/home-status", options);
  const polledPrices = usePolledJson<HomePriceForecast>("/api/price-forecast", {
    ...options,
    intervalMs: 60_000,
  });
  const status = polledStatus.data ?? initialStatus;
  const prices = polledPrices.data ?? initialPrices;
  const grid = status.devices.find(
    (device) => device.kind === "Grid" && device.entityId === gridEntityId,
  );
  const canApply = !enabled;
  const assigned = [
    gridEntityId,
    ...arrays.map((array) => array.powerEntityId),
  ];
  const gridW = typeof grid?.reading === "number" ? grid.reading : null;
  const now = Date.now();
  const price =
    prices.points.find(
      (point) => point.verified && point.start <= now && now < point.end,
    )?.export ?? null;
  const gridDirection =
    gridW === null
      ? !gridEntityId
        ? "Choose a grid power sensor."
        : "Unavailable"
      : gridW > 0
        ? "Importing"
        : gridW < 0
          ? "Exporting"
          : "Balanced";
  const curtailable = arrays.filter(isCurtailable);
  const incompleteInverters = arrays.filter(
    (array) =>
      array.curtailable &&
      (array.ratedPowerW === null ||
        (array.controlMode === "stepped" && array.stepLimitPercent === null)),
  );
  const invertersReady =
    curtailable.length > 0 && incompleteInverters.length === 0;
  const pvReading = (array: PvEntity) =>
    status.devices.find(
      (device) =>
        device.key === `pv-${array.id}` &&
        device.entityId === array.powerEntityId,
    )?.reading;
  const readingsReady =
    gridW !== null &&
    price !== null &&
    !polledStatus.failing &&
    !polledPrices.failing &&
    !status.connectionError &&
    curtailable.length > 0 &&
    curtailable.every((array) => typeof pvReading(array) === "number");

  return (
    <ol style={{ paddingInlineStart: "1.4rem" }}>
      <li>
        <StepHeading
          title="Check live readings"
          complete={readingsReady}
          pending="Readings needed"
        />
        <p style={hintStyle} role="status">
          {(polledStatus.failing ||
            polledPrices.failing ||
            status.connectionError) &&
            "Live readings are not updating."}
        </p>
        <ul>
          <li>
            Grid: {gridDirection}
            {gridW !== null && ` (${formatWatts(gridW)})`}
            {" · "}
            <AppPageLink to="/settings" section="grid-settings">
              Grid settings
            </AppPageLink>
            {canApply && gridW === null && (
              <PowerSensorPicker
                key={gridEntityId}
                target="grid"
                title="the grid"
                current={gridEntityId}
                assigned={assigned}
              />
            )}
          </li>
          <li>
            Verified export price:{" "}
            {price === null
              ? (prices.issue ??
                "No verified export price for the current interval.")
              : formatMoney(price, "EUR/kWh")}
            {" · "}
            <AppPageLink to="/settings" section="price-settings">
              Price settings
            </AppPageLink>
          </li>
          {arrays.map((array) => {
            const power = pvReading(array);
            return (
              <li key={array.id}>
                {array.title} PV power:{" "}
                {typeof power === "number" ? formatWatts(power) : "Unavailable"}
                {" · "}
                <AppPageLink to="/settings" section={`pv-array-${array.id}`}>
                  {array.title} settings
                </AppPageLink>
                {canApply && typeof power !== "number" && (
                  <PowerSensorPicker
                    key={array.powerEntityId}
                    target={`pv-${array.id}`}
                    title={array.title}
                    current={array.powerEntityId}
                    assigned={assigned}
                  />
                )}
              </li>
            );
          })}
          {arrays.length === 0 && (
            <li>
              PV power:{" "}
              <AppPageLink to="/settings" section="pv-settings">
                Add an array
              </AppPageLink>{" "}
              to choose its power sensor.
            </li>
          )}
        </ul>
        <p style={hintStyle}>
          Positive grid power means import. Negative means export. The export
          price includes your production tariff.
        </p>
      </li>
      <li>
        <StepHeading
          title="Confirm inverter settings"
          complete={invertersReady}
          pending="Settings needed"
        />
        <p style={hintStyle}>
          In{" "}
          <AppPageLink to="/settings" section="pv-settings">
            PV entity settings
          </AppPageLink>
          , allow curtailment for each inverter you want to control. Use its
          nameplate AC output in watts. Choose “Follows the house” if the
          inverter supports frequent writes, or “One fixed step” with a
          supported limit if writes must be infrequent.
        </p>
        {curtailable.length === 0 && (
          <p style={hintStyle}>No curtailable arrays configured.</p>
        )}
        {incompleteInverters.length > 0 && (
          <ul>
            {incompleteInverters.map((array) => (
              <li key={array.id}>
                <AppPageLink to="/settings" section={`pv-array-${array.id}`}>
                  {array.title}
                </AppPageLink>
                {array.ratedPowerW === null &&
                  " · Enter the rated AC output in watts."}
                {array.controlMode === "stepped" &&
                  array.stepLimitPercent === null &&
                  " · Enter a supported fixed limit."}
              </li>
            ))}
          </ul>
        )}
        {curtailable.length > 0 && (
          <ul>
            {curtailable.map((array) => (
              <li key={array.id}>
                {array.title}: {array.ratedPowerW} W AC,{" "}
                {array.controlMode === "modulating"
                  ? "Follows the house"
                  : `One fixed step (${array.stepLimitPercent ?? "limit missing"}${array.stepLimitPercent === null ? "" : "%"})`}
              </li>
            ))}
          </ul>
        )}
      </li>
      <li>
        <h3>Set up Home Assistant automations</h3>
        <p style={hintStyle}>
          Paste each template into an automation’s YAML editor. Replace both
          placeholder targets. The example expects a percentage control that
          releases at 100%. If your inverter uses watts, use{" "}
          <code>limit_w</code> and adapt the release action. Match both actions
          to your inverter’s integration. Update the trigger after renaming an
          array.{" "}
          <AppPageLink to="/settings" section="pv-settings">
            Edit inverter settings
          </AppPageLink>
          .
        </p>
        {curtailable.map((array) => (
          <details key={array.id}>
            <summary>{array.title} automation YAML</summary>
            <p>
              Event:{" "}
              <code style={{ overflowWrap: "anywhere" }}>
                {pvLimitEventType(pvSlug(array))}
              </code>
            </p>
            <textarea
              aria-label={`${array.title} automation YAML`}
              readOnly
              rows={10}
              value={pvAutomationYaml(array)}
              onFocus={(event) => event.currentTarget.select()}
              style={{
                ...inputStyle(),
                boxSizing: "border-box",
                width: "100%",
                fontFamily: "monospace",
                resize: "vertical",
              }}
            />
          </details>
        ))}
      </li>
    </ol>
  );
}
