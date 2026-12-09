import { data } from "react-router";
import DiagnosticsBox from "../components/DiagnosticsBox";
import { errorStyle, pageTitleStyle } from "../components/form";
import EnergyPriceDoctor from "../components/settings/EnergyPriceDoctor";
import PvCurtailmentChecklist from "../components/settings/PvCurtailmentChecklist";
import PvDoctorChecks from "../components/settings/PvDoctorChecks";
import TitledCard from "../components/TitledCard";
import { readDiagnostics } from "../lib/diagnostics.server";
import { applyPowerSensor, applyPriceSensor } from "../lib/doctor.server";
import { discoverHaPriceSensors } from "../lib/ha-prices.server";
import { readHomeStatus } from "../lib/home-status.server";
import { readHomePriceForecast } from "../lib/price-source.server";
import { pvDoctorChecks } from "../lib/pv-onboarding";
import { readSettings } from "../lib/settings-backup.server";
import type { Route } from "./+types/diagnostics";

export async function loader() {
  const [settings, status, prices, discovery] = await Promise.all([
    readSettings(),
    readHomeStatus(),
    readHomePriceForecast(),
    discoverHaPriceSensors(),
  ]);
  return {
    entries: readDiagnostics(),
    arrays: settings.pvEntities,
    gridEntityId: settings.grid.powerEntityId,
    enabled: settings.curtailment.enabled,
    checks: pvDoctorChecks(
      settings,
      Boolean(settings.curtailment.setupComplete),
    ),
    status,
    prices,
    priceConfig: settings.prices,
    discovery,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const intent = form.get("intent");
  const apply =
    intent === "apply-power-sensor"
      ? applyPowerSensor
      : intent === "apply-price-sensor"
        ? applyPriceSensor
        : null;
  if (!apply) throw data("Unknown Diagnostics action.", { status: 400 });
  const error = await apply(form);
  return error
    ? data({ error }, { status: 400 })
    : {
        error: null,
        message:
          intent === "apply-price-sensor"
            ? "Price sensor saved."
            : "Power sensor saved.",
      };
}

export default function Diagnostics({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  return (
    <main className="page">
      <h1 style={pageTitleStyle}>Diagnostics</h1>
      <TitledCard title="Doctor">
        <PvDoctorChecks checks={loaderData.checks} />
        <EnergyPriceDoctor
          config={loaderData.priceConfig}
          discovery={loaderData.discovery}
          forecast={loaderData.prices}
          enabled={loaderData.enabled}
        />
        <PvCurtailmentChecklist
          arrays={loaderData.arrays}
          gridEntityId={loaderData.gridEntityId}
          enabled={loaderData.enabled}
          initialStatus={loaderData.status}
          initialPrices={loaderData.prices}
        />
        {actionData?.error && (
          <p role="alert" style={errorStyle}>
            {actionData.error}
          </p>
        )}
        {actionData && "message" in actionData && (
          <p role="status">{actionData.message}</p>
        )}
      </TitledCard>
      <DiagnosticsBox
        initialEntries={loaderData.entries}
        label="Activity log"
        defaultOpen
      />
    </main>
  );
}
