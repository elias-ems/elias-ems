import { DoctorCard } from "../doctor-card.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  return context.get(previewContext).load(request, "/health");
}

export default function Health({ loaderData }) {
  return (
    <>
      <title>Health · Elias EMS</title>
      <h1 className="page-title">Health</h1>
      <DoctorCard
        {...loaderData}
        report={loaderData.doctorReport}
        health
      />
    </>
  );
}
