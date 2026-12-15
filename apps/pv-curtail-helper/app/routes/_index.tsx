import { HomeSkeleton } from "@ui/HomeCharts";
import { isIngressDocument } from "@ui/ingress";
import { usePolledJson } from "@ui/json-fetch";
import { PriceSelectionProvider } from "@ui/PriceTrend";
import TitledCard from "@ui/TitledCard";
import { Suspense } from "react";
import { Await } from "react-router";
import AppPageLink from "../components/AppPageLink";
import { pageTitleStyle } from "../components/form";
import HomeDeviceStatus from "../components/HomeDeviceStatus";
import HomeForecast from "../components/HomeForecast";
import type { HomeStatus } from "../lib/home-status";
import { readHomeStatus } from "../lib/home-status.server";
import { readHomePriceForecast } from "../lib/price-source.server";
import { hasConfirmedEvccFeedIn } from "../lib/prices.server";
import { pvDoctorChecks } from "../lib/pv-onboarding";
import { readSettings } from "../lib/settings-backup.server";
import type { Route } from "./+types/_index";

async function readHomeTrend() {
  const { trend } = await readHomePriceForecast();
  return trend;
}

export async function loader({ request }: Route.LoaderArgs) {
  if (isIngressDocument(request)) return null;
  const [settings, confirmed] = await Promise.all([
    readSettings(),
    hasConfirmedEvccFeedIn(),
  ]);
  const setupComplete = Boolean(settings.curtailment.setupComplete);
  const checks = pvDoctorChecks(settings, setupComplete);
  return {
    trend: readHomeTrend(),
    status: readHomeStatus(),
    needsFeedInCheck: setupComplete && !confirmed,
    evccConfigured: Boolean(settings.prices.evccUrl),
    nextStep: setupComplete
      ? undefined
      : checks.find((check) => check.actionable),
    completeSteps: checks.filter((check) => check.complete).length,
    totalSteps: checks.length,
  };
}

export default function Home({ loaderData }: Route.ComponentProps) {
  return (
    <main className="page" style={{ display: "grid", gap: "1rem" }}>
      <h1 style={pageTitleStyle}>Home</h1>
      <PriceSelectionProvider>
        {loaderData ? (
          <HomeContent loaderData={loaderData} />
        ) : (
          <HomeSkeleton endpoint="/api/price-forecast" variant="tariff" />
        )}
      </PriceSelectionProvider>
    </main>
  );
}

function HomeContent({
  loaderData,
}: {
  loaderData: NonNullable<Route.ComponentProps["loaderData"]>;
}) {
  const { nextStep, completeSteps, totalSteps } = loaderData;
  const status = usePolledJson<HomeStatus>("/api/home-status", {
    intervalMs: 5_000,
    hiddenIntervalMs: 30_000,
    leading: false,
  });
  return (
    <>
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
              <AppPageLink to="/health">
                Review automation templates
              </AppPageLink>
            </p>
          )}
        </TitledCard>
      )}
      {loaderData.needsFeedInCheck && (
        <TitledCard title="Check EVCC feed-in">
          <p>
            Review the current feed-in rate in Doctor before enabling
            curtailment.
          </p>
          {loaderData.evccConfigured ? (
            <AppPageLink to="/health">Check feed-in rate</AppPageLink>
          ) : (
            <AppPageLink to="/settings" section="price-settings">
              Configure EVCC
            </AppPageLink>
          )}
        </TitledCard>
      )}
      <HomeForecast
        initialTrend={loaderData.trend}
        ready={completeSteps}
        total={totalSteps}
      />
      <Suspense fallback={<p>Loading devices…</p>}>
        <Await
          resolve={status.data ?? loaderData.status}
          errorElement={<p>Devices unavailable.</p>}
        >
          {(data) => (
            <HomeDeviceStatus status={data} failing={status.failing} />
          )}
        </Await>
      </Suspense>
    </>
  );
}
