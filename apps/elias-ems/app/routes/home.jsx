import { Link } from "react-router";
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
    <section className="card-section" aria-labelledby="setup-heading">
      <div className="card-header">
        <h2 id="setup-heading">Finish setup</h2>
      </div>
      <div className="card">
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
      </div>
    </section>
  );
}

export default function Home({
  loaderData: { doctorReport, forecast, setupComplete },
}) {
  return (
    <>
      <title>Home · Elias EMS</title>
      <h1 className="page-title">Home</h1>
      {!setupComplete && <FinishSetup report={doctorReport} />}
      {forecast && <EnergyPrices forecast={forecast} />}
    </>
  );
}
