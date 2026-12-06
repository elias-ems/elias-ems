import AppPageLink from "../components/AppPageLink";
import ForecastChart from "../components/ForecastChart";
import { pageTitleStyle } from "../components/form";
import HomeDeviceStatus from "../components/HomeDeviceStatus";
import TitledCard from "../components/TitledCard";
import type { HomeStatus } from "../lib/home-status";
import { readHomeStatus } from "../lib/home-status.server";
import { usePolledJson } from "../lib/json-fetch";
import type { HomePriceForecast } from "../lib/price-forecast";
import { readHomePriceForecast } from "../lib/price-source.server";
import { pvDoctorChecks } from "../lib/pv-onboarding";
import { readSettings } from "../lib/settings-backup.server";
import type { Route } from "./+types/_index";

export async function loader() {
  const [forecast, status, settings] = await Promise.all([
    readHomePriceForecast(),
    readHomeStatus(),
    readSettings(),
  ]);
  const setupComplete = Boolean(settings.curtailment.setupComplete);
  const checks = pvDoctorChecks(settings, setupComplete);
  return {
    forecast,
    status,
    nextStep: setupComplete
      ? undefined
      : checks.find((check) => check.actionable),
    completeSteps: checks.filter((check) => check.complete).length,
    totalSteps: checks.length,
  };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  const { nextStep, completeSteps, totalSteps } = loaderData;
  const forecast = usePolledJson<HomePriceForecast>("/api/price-forecast", {
    intervalMs: 60_000,
    leading: false,
  });
  const status = usePolledJson<HomeStatus>("/api/home-status", {
    intervalMs: 5_000,
    hiddenIntervalMs: 30_000,
    leading: false,
  });
  return (
    <main className="page" style={{ display: "grid", gap: "1rem" }}>
      <h1 style={pageTitleStyle}>Home</h1>
      {nextStep && (
        <TitledCard title="Finish setup">
          <p>{nextStep.detail}</p>
          {totalSteps - completeSteps > 1 && (
            <p>
              {completeSteps} of {totalSteps} steps complete
            </p>
          )}
          <AppPageLink to="/settings" section={nextStep.section}>
            {nextStep.title}
          </AppPageLink>
          {nextStep.section === "curtailment-settings" && (
            <p>
              <AppPageLink to="/diagnostics">
                Review automation templates
              </AppPageLink>
            </p>
          )}
        </TitledCard>
      )}
      <ForecastChart
        forecast={forecast.data ?? loaderData.forecast}
        failing={forecast.failing}
        storageKey="elias-ems-pv-curtailment.price-type"
      />
      <HomeDeviceStatus
        status={status.data ?? loaderData.status}
        failing={status.failing}
      />
    </main>
  );
}
