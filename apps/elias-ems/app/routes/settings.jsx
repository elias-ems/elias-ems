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
    const { editor, status, ...payload } = result;
    return data(
      payload,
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

function TariffSummary({ tariffs, sample }) {
  return (
    <dl className="tariff-summary">
      {Object.entries(tariffs).map(([mode, tariff]) => (
        <div key={mode}>
          <dt>{mode === "import" ? "Grid import" : "Grid export"}</dt>
          <dd><code>{tariff.formula}</code></dd>
          <dd className="doctor-item-detail">
            {tariff.fixedPrice !== null && `Fixed base €${tariff.fixedPrice}/kWh · `}
            Charges €{tariff.charges}/kWh · Tax {Number((tariff.tax * 100).toFixed(6))}%
          </dd>
          {sample && <dd>€{sample[mode]}/kWh at a market price of €0.10/kWh</dd>}
        </div>
      ))}
    </dl>
  );
}

function EvccTariffs({ tariffs, formToken }) {
  const fetcher = useFetcher();
  const [yaml, setYaml] = useState("");
  const [showResult, setShowResult] = useState(false);
  const busy = fetcher.state !== "idle";
  const result = showResult && fetcher.data;
  const saved = !busy && result?.saved;
  const preview = !saved && result?.tariffs;
  const source = saved ? "" : yaml;

  return (
    <section className="card-section" aria-labelledby="evcc-tariffs">
      <div className="card-header">
        <h2 id="evcc-tariffs">Grid tariffs</h2>
      </div>
      <fetcher.Form
        className="card price-settings-form price-settings-editor"
        method="post"
        onSubmit={() => setShowResult(true)}
      >
        {tariffs && <TariffSummary tariffs={tariffs} />}
        <label htmlFor="evcc-tariff-yaml">evcc tariff YAML</label>
        <p id="evcc-tariff-help" className="doctor-item-detail">
          Paste the grid and feed-in tariff definitions from evcc as <code>grid</code> and{" "}
          <code>feedin</code> under <code>tariffs</code>. Use formulas in EUR/kWh.
        </p>
        <textarea
          id="evcc-tariff-yaml"
          name="tariffYaml"
          value={source}
          rows={6}
          maxLength={8192}
          onChange={(event) => {
            setYaml(event.target.value);
            setShowResult(false);
          }}
          aria-describedby="evcc-tariff-help"
          spellCheck={false}
          autoComplete="off"
          readOnly={busy}
        />
        <input type="hidden" name="token" value={formToken} />
        {preview && <TariffSummary tariffs={preview} sample={result.sample} />}
        <div className="tariff-actions">
          <button type="submit" name="tariffAction" value="preview" disabled={busy || !source.trim()}>
            Preview import
          </button>
          {preview && (
            <button type="submit" name="tariffAction" value="save" disabled={busy}>
              {busy && fetcher.formData?.get("tariffAction") === "save" ? "Saving…" : "Save tariffs"}
            </button>
          )}
          {tariffs && !source.trim() && (
            <button type="submit" name="tariffAction" value="remove" disabled={busy}>
              Remove tariffs
            </button>
          )}
        </div>
        <p className="doctor-item-detail" role="status">
          {!busy && (result?.message ?? (saved ? (tariffs ? "Tariffs saved." : "Tariffs removed.") : ""))}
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
      <EvccTariffs tariffs={loaderData.tariffs} formToken={loaderData.formToken} />
    </>
  );
}
