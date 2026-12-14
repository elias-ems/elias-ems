import HomeOverview from "@ui/HomeOverview";
import { PriceTrend } from "@ui/PriceTrend";
import TitledCard from "@ui/TitledCard";
import { useEffect } from "react";
import { Link, useRevalidator } from "react-router";
import { isActionable } from "../doctor-card.jsx";
import { EnergyPrices } from "../energy-prices.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  return context.get(previewContext).load(request, "/");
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

export default function Home({
  loaderData: { doctorReport, forecast, setupComplete },
}) {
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
      {!setupComplete && <FinishSetup report={doctorReport} />}
      <HomeOverview
        prices={forecast && <PriceTrend endpoint="/api/energy-forecast" variant="market" trend={forecast.trend} />}
        ready={doctorReport.checks.filter((check) => check.status === "ok").length}
        total={doctorReport.checks.length}
      >
        <Link to="/health">View health</Link>
      </HomeOverview>
      {forecast && <EnergyPrices forecast={forecast} />}
    </>
  );
}
