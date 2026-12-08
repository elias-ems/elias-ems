import { Link, useHref } from "react-router";

export function isActionable(check) {
  return check.status === "missing" || check.status === "warn";
}

function summarizeReport(report) {
  if (!report.supervisorAvailable) {
    return (
      report.note ??
      "Supervisor API is unavailable; dependency checks could not run."
    );
  }

  const required = report.checks.filter((check) => !check.optional);
  const ready = required.filter((check) => check.status === "ok").length;
  if (ready === required.length) {
    return `All ${required.length} dependencies are installed and active.`;
  }

  const parts = [];
  for (const [status, label] of [
    ["missing", "not installed"],
    ["warn", "need attention"],
    ["unknown", "unavailable"],
  ]) {
    const count = required.filter((check) => check.status === status).length;
    if (count) parts.push(`${count} ${label}`);
  }
  return `${ready} of ${required.length} ready (${parts.join(", ")}).`;
}

const checkKinds = {
  app: "App",
  integration: "Integration",
  blueprint: "Blueprint",
  sensor: "Sensor",
};

export function DoctorCard({
  report,
  candidates,
  entityId,
  formToken,
  tariffs,
  diagnostics = false,
}) {
  const settingsHref = useHref("/settings");
  const checks = diagnostics
    ? report.checks
    : report.checks.filter((check) => !check.optional && isActionable(check));
  if (!diagnostics && !checks.length) return null;
  const suggestionCheckId = checks.some((check) => check.kind === "sensor")
    ? "price-sensor"
    : "epexpredictor";

  return (
    <section className="card-section" aria-labelledby="doctor-heading">
      <div className="card-header">
        <h2 id="doctor-heading">Doctor</h2>
        <Link className="refresh-link" to="#doctor-heading" reloadDocument>
          Re-check
        </Link>
      </div>
      <div className="card">
        <p className="doctor-summary" role="status">
          {summarizeReport(report)}
        </p>
        <ul className="doctor-list">
          {checks.map((check) => (
            <li key={check.id}>
              <div className="doctor-item-info">
                <div className="doctor-item-title">
                  {check.href ? (
                    <a href={check.href} target="_blank" rel="noreferrer">
                      <strong>{check.name}</strong>
                    </a>
                  ) : (
                    <strong>{check.name}</strong>
                  )}
                  <span className="doctor-item-kind">
                    {checkKinds[check.kind]}
                  </span>
                </div>
                <p className="doctor-item-detail">{check.detail}</p>
                {check.status === "warn" && check.kind === "app" && (
                  <p className="doctor-item-detail">
                    Start {check.name} from the Home Assistant Apps page.
                  </p>
                )}
                {check.actionHref && (
                  <p className="doctor-item-detail">
                    {check.kind === "sensor" ? (
                      <Link to="/settings#price-entity-id">
                        {check.actionLabel}
                      </Link>
                    ) : (
                      <a
                        href={check.actionHref}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {check.actionLabel}
                      </a>
                    )}
                  </p>
                )}
                {check.id === "evcc" && check.status === "ok" && (
                  <p className="doctor-item-detail">
                    <Link to="/settings#evcc-tariffs">
                      {tariffs ? "Review imported tariffs" : "Import grid tariffs from evcc"}
                    </Link>
                  </p>
                )}
                {check.id === suggestionCheckId &&
                  candidates.map((candidate) =>
                    candidate === entityId ? (
                      <p key={candidate} className="doctor-item-detail">
                        <code>{candidate}</code> · In use
                      </p>
                    ) : (
                      <form
                        key={candidate}
                        className="price-settings-form"
                        method="post"
                        action={settingsHref}
                      >
                        <code>{candidate}</code>
                        <input type="hidden" name="token" value={formToken} />
                        <input
                          type="hidden"
                          name="entityId"
                          value={candidate}
                        />
                        <button
                          type="submit"
                          name="from"
                          value={diagnostics ? "diagnostics" : "doctor"}
                        >
                          Apply
                        </button>
                      </form>
                    ),
                  )}
              </div>
              <span className={`status-pill status-pill--${check.status}`}>
                {check.label}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
