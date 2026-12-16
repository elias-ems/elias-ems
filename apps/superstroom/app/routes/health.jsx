import { CopyDiagnostics } from "@ui/Diagnostics";
import { CardError } from "@ui/CardError";
import { isIngressDocument, useIngressData } from "@ui/ingress";
import TitledCard from "@ui/TitledCard";
import { Suspense } from "react";
import { Await } from "react-router";
import { DoctorCard } from "../doctor-card.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  if (isIngressDocument(request)) return null;
  return { report: context.get(previewContext).load(request, "/health") };
}

export default function Health({ loaderData }) {
  useIngressData(!loaderData);
  const loading = (
    <TitledCard className="card-section" headingId="doctor-heading" title="Doctor">
      <p className="doctor-summary" role="status">Checking dependencies…</p>
    </TitledCard>
  );
  return (
    <>
      <title>Health · Superstroom</title>
      <h1 className="page-title">Health</h1>
      {loaderData ? (
        <Suspense fallback={loading}>
          <Await
            resolve={loaderData.report}
            errorElement={<CardError>Could not check dependencies. Reload to retry.</CardError>}
          >
            {(data) => <DoctorCard {...data} report={data.doctorReport} health />}
          </Await>
        </Suspense>
      ) : loading}
      <CopyDiagnostics />
    </>
  );
}
