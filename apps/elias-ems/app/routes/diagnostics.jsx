import { DoctorCard } from "../doctor-card.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  return context.get(previewContext).load(request, "/diagnostics");
}

export default function Diagnostics({ loaderData }) {
  return (
    <>
      <title>Diagnostics · Elias EMS</title>
      <h1 className="page-title">Diagnostics</h1>
      <DoctorCard
        {...loaderData}
        report={loaderData.doctorReport}
        diagnostics
      />
    </>
  );
}
