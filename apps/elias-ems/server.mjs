import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import { checkDependencies } from "./doctor.mjs";
import { readEnergyHistory } from "./energy-history.mjs";
import {
  addRecordedPrices,
  epexForecast,
  priceSources,
  renderEnergyPrices,
} from "./energy-prices.mjs";
import { isSensorId, priceSettings } from "./price-settings.mjs";

const pages = new Map([
  ["/", "Home"],
  ["/diagnostics", "Diagnostics"],
  ["/settings", "Settings"],
]);
const stylesheet = readFileSync(new URL("./style.css", import.meta.url));
const stylesheetVersion = createHash("sha256")
  .update(stylesheet)
  .digest("hex")
  .slice(0, 12);
const stylesheetPath = `/style-${stylesheetVersion}.css`;
const chartScript = readFileSync(
  new URL("./energy-prices.client.mjs", import.meta.url),
);
const chartScriptPath = `/energy-prices-${createHash("sha256").update(chartScript).digest("hex").slice(0, 12)}.mjs`;
const settingsScript = readFileSync(
  new URL("./price-settings.client.mjs", import.meta.url),
);
const settingsScriptPath = `/price-settings-${createHash("sha256").update(settingsScript).digest("hex").slice(0, 12)}.mjs`;
const assets = new Map([
  [settingsScriptPath, ["text/javascript", settingsScript]],
  [chartScriptPath, ["text/javascript", chartScript]],
  ...["Regular", "Medium", "Bold"].map((weight) => {
    const path = `/fonts/Roboto-${weight}.woff2`;
    return [
      path,
      ["font/woff2", readFileSync(new URL(`.${path}`, import.meta.url))],
    ];
  }),
  ["/style.css", ["text/css", stylesheet]],
  [stylesheetPath, ["text/css", stylesheet]],
  [
    "/icon.svg",
    ["image/svg+xml", readFileSync(new URL("./icon.svg", import.meta.url))],
  ],
  [
    "/logo.svg",
    ["image/svg+xml", readFileSync(new URL("./logo.svg", import.meta.url))],
  ],
]);

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function summarizeReport(report) {
  if (!report.supervisorAvailable) {
    return (
      report.note ??
      "Supervisor API is unavailable; dependency checks could not run."
    );
  }

  const requiredChecks = report.checks.filter((check) => !check.optional);
  const readyCount = requiredChecks.filter(
    (check) => check.status === "ok",
  ).length;
  const totalCount = requiredChecks.length;
  if (readyCount === totalCount) {
    return `All ${totalCount} dependencies are installed and active.`;
  }

  const missingCount = requiredChecks.filter(
    (check) => check.status === "missing",
  ).length;
  const attentionCount = requiredChecks.filter(
    (check) => check.status === "warn",
  ).length;
  const unknownCount = requiredChecks.filter(
    (check) => check.status === "unknown",
  ).length;

  const parts = [];
  if (missingCount > 0) parts.push(`${missingCount} not installed`);
  if (attentionCount > 0) parts.push(`${attentionCount} need attention`);
  if (unknownCount > 0) parts.push(`${unknownCount} unavailable`);
  return `${readyCount} of ${totalCount} ready (${parts.join(", ")}).`;
}

const checkKinds = {
  app: "App",
  integration: "Integration",
  blueprint: "Blueprint",
  sensor: "Sensor",
};

function renderDoctorCard(
  report,
  candidates,
  entityId,
  formToken,
  path,
) {
  const checks = path === "/settings"
    ? report.checks.filter((check) => !check.optional && isActionable(check))
    : report.checks;
  const sensorCheck = checks.some((check) => check.kind === "sensor");
  const suggestionCheckId = sensorCheck ? "price-sensor" : "epexpredictor";
  const rows = checks
    .map((check) => {
      const kindLabel = checkKinds[check.kind];
      const nameMarkup = check.href
        ? `<a href="${escapeHtml(check.href)}" target="_blank" rel="noreferrer"><strong>${escapeHtml(check.name)}</strong></a>`
        : `<strong>${escapeHtml(check.name)}</strong>`;
      const suggestions =
        check.id !== suggestionCheckId
          ? ""
          : candidates
              .map(({ entity_id }) =>
                entity_id === entityId
                  ? `<p class="doctor-item-detail"><code>${escapeHtml(entity_id)}</code> · In use</p>`
                  : `<form class="price-settings-form" method="post" action="./settings">
            <code>${escapeHtml(entity_id)}</code>
            <input type="hidden" name="token" value="${formToken}">
            <input type="hidden" name="entityId" value="${escapeHtml(entity_id)}">
            <button type="submit" name="from" value="${path === "/diagnostics" ? "diagnostics" : "doctor"}">Apply</button>
          </form>`,
              )
              .join("");
      return `<li>
        <div class="doctor-item-info">
          <div class="doctor-item-title">
            ${nameMarkup}
            <span class="doctor-item-kind">${escapeHtml(kindLabel)}</span>
          </div>
          <p class="doctor-item-detail">${escapeHtml(check.detail)}</p>
          ${check.status === "warn" && check.kind === "app" ? `<p class="doctor-item-detail">Start ${escapeHtml(check.name)} from the Home Assistant Apps page.</p>` : ""}
          ${check.actionHref ? `<p class="doctor-item-detail"><a href="${escapeHtml(check.actionHref)}"${check.kind === "app" ? ' target="_blank" rel="noreferrer"' : ""}>${escapeHtml(check.actionLabel)}</a></p>` : ""}
          ${suggestions}
        </div>
        <span class="status-pill status-pill--${escapeHtml(check.status)}">${escapeHtml(check.label)}</span>
      </li>`;
    })
    .join("");

  return `<section class="card-section" aria-labelledby="doctor-heading">
    <div class="card-header">
      <h2 id="doctor-heading">Doctor</h2>
      <a class="refresh-link" href=".${path}#doctor-heading">Re-check</a>
    </div>
    <div class="card">
      <p class="doctor-summary" role="status">${escapeHtml(summarizeReport(report))}</p>
      <ul class="doctor-list">${rows}</ul>
    </div>
  </section>`;
}

function renderPriceSettings(entityId, formToken) {
  return `<section class="card-section" aria-labelledby="price-settings-heading">
      <div class="card-header"><h2 id="price-settings-heading">Energy prices</h2></div>
      <form class="card price-settings-form price-settings-editor" method="post" action="./settings">
        <label for="price-entity-id">EPEX Predictor price sensor</label>
        <input id="price-entity-id" name="entityId" value="${escapeHtml(entityId)}"
          placeholder="sensor.epexpredictor_be_price_prediction" maxlength="255" spellcheck="false"
          autocomplete="off" aria-describedby="price-entity-help">
        <p id="price-entity-help" class="doctor-item-detail">Leave blank to discover the sensor automatically.</p>
        <input type="hidden" name="token" value="${formToken}">
        <button type="submit" hidden>Save</button>
        <p class="doctor-item-detail" role="status"></p>
      </form>
    </section>`;
}

function isActionable(check) {
  return check.status === "missing" || check.status === "warn";
}

function renderPage({
  path,
  page,
  doctorReport,
  forecast,
  candidates,
  entityId,
  formToken,
  setupComplete,
}) {
  const links = Array.from(pages, ([href, label]) => {
    const current = href === path ? ' aria-current="page"' : "";
    return `<a href=".${href}"${current}>${label}</a>`;
  }).join("");

  const required = doctorReport?.checks.filter((check) => !check.optional) ?? [];
  const actionable = required.find(isActionable);
  let body = page ? `<h1 class="page-title">${page}</h1>` : "<h1>Page not found</h1>";
  if (path === "/") {
    if (!setupComplete && actionable) {
      const ready = required.filter((check) => check.status === "ok").length;
      const progress = required.length - ready > 1
        ? `<p>${ready} of ${required.length} steps complete</p>`
        : "";
      const sensorSettings = actionable.kind === "sensor";
      const href = sensorSettings ? actionable.actionHref : "./settings#doctor-heading";
      const actionLabel = sensorSettings ? actionable.actionLabel : "Open setup in Settings";
      const detail = actionable.status === "warn" && actionable.kind === "app"
        ? `Start ${actionable.name} from the Home Assistant Apps page.`
        : actionable.detail;
      body += `<section class="card-section" aria-labelledby="setup-heading">
        <div class="card-header"><h2 id="setup-heading">Finish setup</h2></div>
        <div class="card">
          <p>${escapeHtml(detail)}</p>
          ${progress}
          <a href="${escapeHtml(href)}">${escapeHtml(actionLabel)}</a>
        </div>
      </section>`;
    }
    if (forecast) body += renderEnergyPrices(forecast);
  } else if (path === "/diagnostics" || path === "/settings") {
    if (path === "/diagnostics" || actionable) {
      body += renderDoctorCard(doctorReport, candidates, entityId, formToken, path);
    }
    if (path === "/settings") body += renderPriceSettings(entityId, formToken);
  }

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${page ? `${page} · ` : ""}Elias EMS</title>
  <link rel="icon" href="./icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href=".${stylesheetPath}">
  ${forecast ? `<script type="module" src=".${chartScriptPath}"></script>` : ""}
  ${path === "/settings" ? `<script type="module" src=".${settingsScriptPath}"></script>` : ""}
</head>
<body>
  <header class="app-header">
    <img class="app-header-logo" src="./logo.svg" alt="Elias EMS" width="128" height="32">
    <nav aria-label="Main">${links}</nav>
  </header>
  <main>${body}</main>
</body>
</html>`;
}

export function createRequestHandler(options = {}) {
  const settings = priceSettings(options.dataDir);
  const formToken = randomUUID();
  const getDoctorReport =
    options.checkDependencies ??
    ((onEnergyPrices, configuredSensor) =>
      checkDependencies({
        ...options.doctor,
        onEnergyPrices,
        configuredSensor,
      }));

  return async function handleRequest(request, response) {
    try {
      const [path, query] = request.url.split("?", 2);
      if (request.method === "POST" && path === "/settings") {
        let body = "";
        for await (const chunk of request) {
          body += chunk;
          if (body.length > 4096) {
            response.writeHead(413).end();
            return;
          }
        }
        const form = new URLSearchParams(body);
        const entityId = form.get("entityId")?.trim() ?? "";
        if (form.get("token") !== formToken) {
          response.writeHead(403).end("Reload the app and try again.");
        } else if (entityId && !isSensorId(entityId)) {
          response
            .writeHead(400)
            .end(
              "Enter a sensor entity ID, such as sensor.electricity_prices.",
            );
        } else {
          await settings.save(entityId);
          response
            .writeHead(303, {
              Location:
                form.get("from") === "diagnostics"
                  ? "./diagnostics#doctor-heading"
                  : "./settings",
            })
            .end();
        }
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }

      const asset = assets.get(path);
      if (asset) {
        const [type, content] = asset;
        response.writeHead(200, { "Content-Type": type }).end(content);
        return;
      }

      if (path === "/api/doctor") {
        const report = await getDoctorReport();
        const json = JSON.stringify(report);
        response.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-cache",
        });
        response.end(request.method === "HEAD" ? undefined : json);
        return;
      }

      const page = pages.get(path);
      const entityId =
        page ? await settings.read() : "";
      const now = options.now?.() ?? Date.now();
      let forecast;
      let priceHistory;
      let candidates = [];
      let sensorNeedsAttention = false;
      let doctorReport = page
        ? await getDoctorReport(
            (sensors, zone, configured, readHistory, statesAvailable = true) => {
              candidates = priceSources(sensors);
              const configuredSource = configured && priceSources([configured])[0];
              sensorNeedsAttention = Boolean(statesAvailable && entityId && !configuredSource);
              if (path !== "/") return;
              const source = entityId ? configuredSource : candidates[0];
              forecast = epexForecast(
                source ? [source] : [],
                zone,
                now,
                new URLSearchParams(query).get("forecast"),
              );
              if (source && readHistory && forecast.start < now) {
                priceHistory = readHistory(
                  source.entity_id,
                  forecast.start,
                  now,
                );
              }
            },
            entityId,
          )
        : null;
      if (sensorNeedsAttention) {
        const sensorCheck = {
          id: "price-sensor",
          name: "Energy price sensor",
          kind: "sensor",
          status: "warn",
          label: "Unavailable",
          detail: `Saved sensor ${entityId} is unavailable. Choose another price sensor or clear the setting to use automatic discovery.`,
          actionHref: "./settings#price-entity-id",
          actionLabel: "Review energy price settings",
        };
        doctorReport = { ...doctorReport, checks: [...doctorReport.checks, sensorCheck] };
      }
      const required = doctorReport?.checks.filter((check) => !check.optional) ?? [];
      let setupComplete = false;
      if (doctorReport) {
        setupComplete = await settings.setupComplete();
        if (!setupComplete && required.length && required.every((check) => check.status === "ok")) {
          await settings.completeSetup();
          setupComplete = true;
        }
      }
      if (forecast) {
        const [energy, recorded] = await Promise.allSettled([
          readEnergyHistory(
            options.doctor ?? {},
            forecast,
            now,
            options.energyCommand,
          ),
          priceHistory,
        ]);
        if (energy.status === "fulfilled") forecast.energy = energy.value;
        if (recorded.status === "fulfilled" && recorded.value)
          addRecordedPrices(forecast, recorded.value, now);
      }
      const html = renderPage({
        path,
        page,
        doctorReport,
        forecast,
        candidates,
        entityId,
        formToken,
        setupComplete,
      });

      response.writeHead(page ? 200 : 404, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      });
      response.end(request.method === "HEAD" ? undefined : html);
    } catch (error) {
      console.error("Unhandled request error:", error);
      if (!response.headersSent) {
        response.writeHead(500, { "Content-Type": "text/plain" });
      }
      response.end("Internal Server Error");
    }
  };
}

export const handleRequest = createRequestHandler();

if (import.meta.main) {
  const server = createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      console.error("Unhandled request error:", error);
      if (!response.headersSent) {
        response.writeHead(500, { "Content-Type": "text/plain" });
      }
      response.end("Internal Server Error");
    });
  });
  server.listen(Number(process.env.PORT ?? 3000), "0.0.0.0");
}
