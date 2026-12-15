import { CardError } from "@ui/CardError";
import { CopyDiagnostics } from "@ui/Diagnostics";
import { isIngressDocument, useIngressData } from "@ui/ingress";
import TitledCard from "@ui/TitledCard";
import { Suspense } from "react";
import { Await, data } from "react-router";
import DiagnosticsBox from "../components/DiagnosticsBox";
import { errorStyle, pageTitleStyle } from "../components/form";
import EnergyPriceDoctor from "../components/settings/EnergyPriceDoctor";
import PvCurtailmentChecklist from "../components/settings/PvCurtailmentChecklist";
import PvDoctorChecks from "../components/settings/PvDoctorChecks";
import { readDiagnostics } from "../lib/diagnostics.server";
import { applyPowerSensor, applyPriceSensor } from "../lib/doctor.server";
import { discoverHaPriceSensors } from "../lib/ha-prices.server";
import { readHomeStatus } from "../lib/home-status.server";
import { readHomePriceForecast } from "../lib/price-source.server";
import { pvDoctorChecks } from "../lib/pv-onboarding";
import { readSettings } from "../lib/settings-backup.server";
import type { Route } from "./+types/health";

export async function loader({ request }: Route.LoaderArgs) {
  const settings = await readSettings();
  const live = isIngressDocument(request)
    ? null
    : Promise.all([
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
    live,
    priceConfig: settings.prices,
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
  if (!apply) throw data("Unknown Health action.", { status: 400 });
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

export default function Health({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  useIngressData(!loaderData.live);
  const loading = <p role="status">Checking prices and live readings…</p>;
  return (
    <main className="page">
      <h1 style={pageTitleStyle}>Health</h1>
      <TitledCard title="Doctor">
        <PvDoctorChecks checks={loaderData.checks} />
        {loaderData.live ? (
          <Suspense fallback={loading}>
            <Await
              resolve={loaderData.live}
              errorElement={
                <CardError>
                  Could not check live data. Reload to retry.
                </CardError>
              }
            >
              {([status, prices, discovery]) => (
                <>
                  <EnergyPriceDoctor
                    config={loaderData.priceConfig}
                    discovery={discovery}
                    forecast={prices}
                  />
                  <PvCurtailmentChecklist
                    arrays={loaderData.arrays}
                    gridEntityId={loaderData.gridEntityId}
                    enabled={loaderData.enabled}
                    initialStatus={status}
                    initialPrices={prices}
                  />
                </>
              )}
            </Await>
          </Suspense>
        ) : (
          loading
        )}
        {actionData?.error && (
          <p role="alert" style={errorStyle}>
            {actionData.error}
          </p>
        )}
        {actionData && "message" in actionData && (
          <p role="status">{actionData.message}</p>
        )}
      </TitledCard>
      <DiagnosticsBox initialEntries={loaderData.entries} defaultOpen />
      <CopyDiagnostics />
    </main>
  );
}
