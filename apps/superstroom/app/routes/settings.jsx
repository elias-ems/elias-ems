import { exportBackup, parseBackup } from "../backup.js";
import { chartCache } from "@ui/chartCache";
import { useEffect, useState } from "react";
import { data, useFetcher, useHref } from "react-router";
import { SaveButton } from "@ui/SaveButton";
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
    const { message, entityId, evccUrl, status } = result;
    return data(
      { message, value: evccUrl ?? entityId },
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

function PriceSettings({ savedValue, formToken, evcc = false }) {
  const field = evcc ? "evcc-url" : "price-entity-id";
  const heading = evcc ? "evcc-settings-heading" : "price-settings-heading";
  const fetcher = useFetcher();
  const endpoint = useHref("/api/energy-forecast");
  useEffect(() => {
    if (fetcher.data?.value === undefined) return;
    chartCache(endpoint, "prices").clear();
    chartCache(endpoint, "energy").clear();
  }, [endpoint, fetcher.data]);
  const [value, setValue] = useState(savedValue);
  const [showStatus, setShowStatus] = useState(false);
  const saving = fetcher.state !== "idle";
  const status = showStatus && !saving && fetcher.data;
  const displayedValue = status?.value ?? value;
  const dirty = displayedValue.trim() !== savedValue;

  return (
    <section className="card-section" aria-labelledby={heading}>
      <div className="card-header">
        <h2 id={heading}>{evcc ? "Tarrifs" : "Energy prices"}</h2>
      </div>
      <fetcher.Form
        className="card price-settings-form price-settings-editor"
        method="post"
        onSubmit={(event) => {
          if (saving || !dirty) event.preventDefault();
          else setShowStatus(true);
        }}
      >
        <label htmlFor={field}>{evcc ? "evcc URL" : "EPEX Predictor price sensor"}</label>
        <input
          id={field}
          name={evcc ? "evccUrl" : "entityId"}
          type={evcc ? "url" : "text"}
          value={displayedValue}
          onChange={(event) => {
            setValue(event.target.value);
            setShowStatus(false);
          }}
          placeholder={evcc ? "http://homeassistant.local:7070" : "sensor.epexpredictor_be_price_prediction"}
          maxLength={255}
          spellCheck={false}
          autoComplete="off"
          aria-describedby={`${field}-help`}
          readOnly={saving}
        />
        <p id={`${field}-help`} className="doctor-item-detail">
          {evcc
            ? "Enter the evcc address reachable from Home Assistant to show import and export tariffs in EUR."
            : "Leave blank to discover the sensor automatically."}
        </p>
        <input type="hidden" name="token" value={formToken} />
        <input type="hidden" name="from" value={evcc ? "evcc" : "editor"} />
        <SaveButton saving={saving} hidden={!saving && !dirty} />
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
      <title>Settings · Superstroom</title>
      <h1 className="page-title">Settings</h1>
      <DoctorCard {...loaderData} report={loaderData.doctorReport} />
      <PriceSettings
        savedValue={loaderData.entityId}
        formToken={loaderData.formToken}
      />
      <PriceSettings evcc savedValue={loaderData.evccUrl} formToken={loaderData.formToken} />
      <CloudSettings {...loaderData} />
      <SettingsBackup settings={loaderData} />
    </>
  );
}
function SettingsBackup({ settings }) {
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const endpoint = useHref("/settings");

  async function selectFile(event) {
    const input = event.target;
    const file = input.files[0];
    setPreview(null);
    setError("");
    if (!file) return;
    try {
      const parsed = file.size <= 4096 && parseBackup(await file.text());
      if (input.files[0] !== file) return;
      if (parsed) setPreview(parsed);
      else setError("Choose a valid Superstroom settings backup.");
    } catch {
      setError("Could not read the backup.");
    }
  }

  return (
    <section className="card-section" aria-labelledby="backup-heading">
      <div className="card-header">
        <h2 id="backup-heading">Settings backup</h2>
      </div>
      <form className="card price-settings-form price-settings-editor" action={endpoint} method="post">
        <a download="superstroom-settings.json" href={useHref("/api/settings-backup.json")}>
          Export saved settings
        </a>
        <label htmlFor="backup-file">Import an Superstroom backup</label>
        <input id="backup-file" type="file" accept=".json,application/json" onChange={selectFile} />
        {error && <p role="alert">{error}</p>}
        {preview && (
          <>
            <p role="status">
              Replace both settings with sensor <code>{preview.entityId || "Automatic"}</code> and
              evcc URL <code>{preview.evccUrl || "None"}</code>?
            </p>
            <input type="hidden" name="token" value={settings.formToken} />
            <input type="hidden" name="from" value="backup" />
            <input type="hidden" name="backup" value={exportBackup(preview)} />
            <button type="submit">Restore settings</button>
          </>
        )}
      </form>
    </section>
  );
}

function CloudSettings({ cloud, formToken }) {
  const fetcher = useFetcher();
  const endpoint = useHref("/api/connection");
  const settings = useHref("/settings");
  const [current, setCurrent] = useState(cloud);
  const [watch, setWatch] = useState(cloud.pending);
  useEffect(() => setCurrent(cloud), [cloud]);
  useEffect(() => {
    if (!watch) return;
    const controller = new AbortController();
    const until = Date.now() + 620000;
    const timer = setInterval(async () => {
      if (Date.now() > until) return setWatch(false);
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        if (!response.ok) return;
        const next = await response.json();
        setCurrent(next);
        if (next.linked || (!next.pending && next.status !== "Not linked")) setWatch(false);
      } catch {
        // Keep the last known state while ingress reconnects.
      }
    }, 2500);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [watch, endpoint]);
  const Form = current.linked ? fetcher.Form : "form";
  return (
    <section className="card-section" aria-labelledby="cloud-heading">
      <div className="card-header">
        <h2 id="cloud-heading">Superstroom Cloud</h2>
      </div>
      <Form className="card price-settings-form price-settings-editor" method="post"
        {...(current.linked ? {} : { action: settings, target: "_blank", rel: "noopener", onSubmit: () => setWatch(true) })}>
        <p role="status">{current.status}</p>
        <p className="doctor-item-detail">
          Linking sends an hourly heartbeat without energy readings.
          {" "}<a href="https://app.superstroom.com/" target="_blank" rel="noreferrer">Manage your household</a>
        </p>
        <input type="hidden" name="token" value={formToken} />
        <input type="hidden" name="from" value="cloud" />
        {current.linked && <input type="hidden" name="disconnect" value="yes" />}
        <button type="submit" disabled={current.pending || fetcher.state !== "idle"}>
          {current.linked ? "Disconnect locally" : current.pending ? "Waiting for approval…" : "Connect to Superstroom"}
        </button>
        <p role="status">{fetcher.data?.message}</p>
      </Form>
    </section>
  );
}
