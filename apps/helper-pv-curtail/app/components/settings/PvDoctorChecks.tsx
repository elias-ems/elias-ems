import type { pvDoctorChecks } from "../../lib/pv-onboarding";
import AppPageLink from "../AppPageLink";

export default function PvDoctorChecks({
  checks,
}: {
  checks: ReturnType<typeof pvDoctorChecks>;
}) {
  return (
    <ul>
      {checks.map((check) => (
        <li key={check.title}>
          {check.complete ? (
            check.title
          ) : (
            <AppPageLink to="/settings" section={check.section}>
              {check.title}
            </AppPageLink>
          )}
          {" · "}
          {check.complete
            ? "Complete"
            : check.actionable
              ? check.detail
              : "Waiting on setup"}
        </li>
      ))}
    </ul>
  );
}
