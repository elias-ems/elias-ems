import { isIngressDocument } from "@ui/ingress";
import HomeOverview, { CheckCount } from "@ui/HomeOverview";
import { HomeEnergy, HomePrices, HomeSkeleton } from "@ui/HomeCharts";
import TitledCard from "@ui/TitledCard";
import { Suspense, useDeferredValue, useEffect } from "react";
import { Await, Link, useRevalidator } from "react-router";
import { isActionable } from "../doctor-card.jsx";
import { EnergyPrices } from "../energy-prices.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  if (isIngressDocument(request)) return null;
  const home = context.get(previewContext).load(request, "/");

  async function health() {
    const { doctorReport, setupComplete } = await home;
    return { doctorReport, setupComplete };
  }

  async function trend() {
    const { prices } = await home;
    const { forecast } = await prices;
    return forecast.trend;
  }

  async function energyForecast() {
    const { prices } = await home;
    const { forecast, energy } = await prices;
    const { trend, ...chart } = forecast;
    return { ...chart, energy: await energy };
  }

  return { health: health(), trend: trend(), forecast: energyForecast() };
}

function FinishSetup({ report }) {
  const required = report.checks.filter((check) => !check.optional);
  const actionable = required.find(isActionable);
  if (!actionable) return null;
  const ready = required.filter((check) => check.status === "ok").length;
  const sensorSettings = actionable.kind === "sensor";
  const detail =
    actionable.status === "warn" && actionable.kind === "app"
      ? `Start ${actionable.name} from the Home Assistant Apps page.`
      : actionable.detail;

  return (
    <TitledCard
      className="card-section"
      headingId="setup-heading"
      title="Finish setup"
    >
      <p>{detail}</p>
      {required.length - ready > 1 && (
        <p>
          {ready} of {required.length} steps complete
        </p>
      )}
      <Link
        to={
          sensorSettings
            ? "/settings#price-entity-id"
            : "/settings#doctor-heading"
        }
      >
        {sensorSettings ? actionable.actionLabel : "Open setup in Settings"}
      </Link>
    </TitledCard>
  );
}

export default function Home({ loaderData }) {
  const data = useDeferredValue(loaderData);
  const { revalidate } = useRevalidator();
  useEffect(() => {
    const timer = setInterval(() => {
      if (!document.hidden) revalidate();
    }, 5 * 60_000);
    return () => clearInterval(timer);
  }, [revalidate]);

  return (
    <>
      <title>Home · Elias EMS</title>
      <h1 className="page-title">Home</h1>
      {data ? <HomeContent {...data} /> : <HomeSkeleton endpoint="/api/energy-forecast" variant="market" />}
      <HomeEnergy title="Energy" className="energy-prices" forecast={data?.forecast ?? null}>
        {(data) => <EnergyPrices forecast={data} />}
      </HomeEnergy>
    </>
  );
}

function HomeContent({ health, trend }) {
  return (
    <>
      <Suspense fallback={null}>
        <Await resolve={health} errorElement={<></>}>
          {({ setupComplete, doctorReport }) =>
            !setupComplete && <FinishSetup report={doctorReport} />
          }
        </Await>
      </Suspense>
      <HomeOverview
        prices={<HomePrices endpoint="/api/energy-forecast" variant="market" trend={trend} />}
        health={
          <Suspense fallback="Checking health…">
            <Await resolve={health} errorElement="Checks unavailable">
              {({ doctorReport: { checks } }) => (
                <CheckCount ready={checks.filter((check) => check.status === "ok").length} total={checks.length} />
              )}
            </Await>
          </Suspense>
        }
      >
        <Link to="/health">View health</Link>
      </HomeOverview>
    </>
  );
}
