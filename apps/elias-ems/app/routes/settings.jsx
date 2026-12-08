import { useState } from "react";
import { data, useFetcher } from "react-router";
import { DoctorCard } from "../doctor-card.jsx";
import { previewContext } from "../preview.server.js";

export function loader({ request, context }) {
  return context.get(previewContext).load(request, "/settings");
}

export async function action({ request, context }) {
  if (request.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "GET, HEAD, POST" },
    });
  }
  const result = await context.get(previewContext).save(request);
  if (result.editor) {
    const { message, entityId, status } = result;
    return data(
      { message, entityId },
      { status: status === 303 ? 200 : status },
    );
  }
  return new Response(result.message, {
    status: result.status,
    headers: result.location ? { Location: result.location } : undefined,
  });
}

export async function clientAction({ serverAction }) {
  try {
    return await serverAction();
  } catch {
    return data(
      { message: "Could not save settings. Try again." },
      { status: 500 },
    );
  }
}

function PriceSettings({ entityId, formToken }) {
  const fetcher = useFetcher();
  const [value, setValue] = useState(entityId);
  const [showStatus, setShowStatus] = useState(false);
  const saving = fetcher.state !== "idle";
  const dirty = value.trim() !== entityId;
  const status = showStatus && !saving && fetcher.data;

  return (
    <section className="card-section" aria-labelledby="price-settings-heading">
      <div className="card-header">
        <h2 id="price-settings-heading">Energy prices</h2>
      </div>
      <fetcher.Form
        className="card price-settings-form price-settings-editor"
        method="post"
        onSubmit={(event) => {
          if (saving || !dirty) event.preventDefault();
          else setShowStatus(true);
        }}
      >
        <label htmlFor="price-entity-id">EPEX Predictor price sensor</label>
        <input
          id="price-entity-id"
          name="entityId"
          value={status && !status.message ? status.entityId : value}
          onChange={(event) => {
            setValue(event.target.value);
            setShowStatus(false);
          }}
          placeholder="sensor.epexpredictor_be_price_prediction"
          maxLength={255}
          spellCheck={false}
          autoComplete="off"
          aria-describedby="price-entity-help"
          readOnly={saving}
        />
        <p id="price-entity-help" className="doctor-item-detail">
          Leave blank to discover the sensor automatically.
        </p>
        <input type="hidden" name="token" value={formToken} />
        <input type="hidden" name="from" value="editor" />
        <button type="submit" hidden={!saving && !dirty} disabled={saving}>
          {saving ? "Saving…" : "Save"}
        </button>
        <p className="doctor-item-detail" role="status">
          {status && (status.message ?? "Saved")}
        </p>
      </fetcher.Form>
    </section>
  );
}

export default function Settings({ loaderData }) {
  return (
    <>
      <title>Settings · Elias EMS</title>
      <h1 className="page-title">Settings</h1>
      <DoctorCard {...loaderData} report={loaderData.doctorReport} />
      <PriceSettings
        entityId={loaderData.entityId}
        formToken={loaderData.formToken}
      />
    </>
  );
}
