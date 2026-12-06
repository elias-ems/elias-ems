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
  const stoppedCount = requiredChecks.filter(
    (check) => check.status === "warn",
  ).length;
  const unknownCount = requiredChecks.filter(
    (check) => check.status === "unknown",
  ).length;

  const parts = [];
  if (missingCount > 0) parts.push(`${missingCount} not installed`);
  if (stoppedCount > 0) parts.push(`${stoppedCount} stopped`);
  if (unknownCount > 0) parts.push(`${unknownCount} unavailable`);
  return `${readyCount} of ${totalCount} ready (${parts.join(", ")}).`;
}

function renderDoctorCard(
  report,
  candidates,
  entityId,
  formToken,
  configuredAvailable,
) {
  const rows = report.checks
    .map((check) => {
      const kindLabels = { app: "App", integration: "Integration", blueprint: "Blueprint" };
      const kindLabel = kindLabels[check.kind];
      const nameMarkup = check.href
        ? `<a href="${escapeHtml(check.href)}" target="_blank" rel="noreferrer"><strong>${escapeHtml(check.name)}</strong></a>`
        : `<strong>${escapeHtml(check.name)}</strong>`;
      const suggestions =
        check.id !== "epexpredictor"
          ? ""
          : candidates
              .map(({ entity_id }) =>
                entity_id === entityId
                  ? `<p class="doctor-item-detail"><code>${escapeHtml(entity_id)}</code> · In use</p>`
                  : `<form class="price-settings-form" method="post" action="./settings">
            <code>${escapeHtml(entity_id)}</code>
            <input type="hidden" name="token" value="${formToken}">
            <input type="hidden" name="entityId" value="${escapeHtml(entity_id)}">
            <button type="submit" name="from" value="doctor">Apply</button>
          </form>`,
              )
              .join("");
      const missing =
        check.id === "epexpredictor" && entityId && !configuredAvailable;
      return `<li>
        <div class="doctor-item-info">
          <div class="doctor-item-title">
            ${nameMarkup}
            <span class="doctor-item-kind">${escapeHtml(kindLabel)}</span>
          </div>
          <p class="doctor-item-detail">${escapeHtml(check.detail)}</p>
          ${missing ? `<p class="doctor-item-detail">Saved sensor <code>${escapeHtml(entityId)}</code> is unavailable or is not in the discovered list. <a href="./settings">Review settings</a></p>` : ""}
          ${suggestions}
        </div>
        <span class="status-pill status-pill--${escapeHtml(check.status)}">${escapeHtml(check.label)}</span>
      </li>`;
    })
    .join("");

  return `<section class="card-section" aria-labelledby="doctor-heading">
    <div class="card-header">
      <h2 id="doctor-heading">Doctor</h2>
      <a class="refresh-link" href="./">Re-check</a>
    </div>
    <div class="card">
      <p class="doctor-summary" role="status">${escapeHtml(summarizeReport(report))}</p>
      <ul class="doctor-list">${rows}</ul>
    </div>
  </section>`;
}

function renderPriceSettings(entityId, formToken) {
  return `<h1 class="page-title">Settings</h1>
    <section class="card-section" aria-labelledby="price-settings-heading">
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

function renderPage({
  path,
  page,
  doctorReport,
  forecast,
  candidates,
  entityId,
  formToken,
  configuredAvailable,
}) {
  const links = Array.from(pages, ([href, label]) => {
    const current = href === path ? ' aria-current="page"' : "";
    return `<a href=".${href}"${current}>${label}</a>`;
  }).join("");

  let body;
  if (!page) {
    body = "<h1>Page not found</h1>";
  } else if (path === "/") {
    body = `<h1 class="page-title">Home</h1>${forecast ? renderEnergyPrices(forecast) : ""}${renderDoctorCard(doctorReport, candidates, entityId, formToken, configuredAvailable)}`;
  } else if (path === "/settings") {
    body = renderPriceSettings(entityId, formToken);
  } else {
    body = "<h1>Hello world</h1>";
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
                form.get("from") === "doctor"
                  ? "./#doctor-heading"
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
        path === "/" || path === "/settings" ? await settings.read() : "";
      const now = options.now?.() ?? Date.now();
      let forecast;
      let priceHistory;
      let candidates = [];
      let configuredAvailable = false;
      const doctorReport =
        path === "/"
          ? await getDoctorReport((sensors, zone, configured, readHistory) => {
              candidates = priceSources(sensors);
              configuredAvailable = Boolean(
                configured && priceSources([configured]).length,
              );
              const source = entityId
                ? priceSources(configured ? [configured] : [])[0]
                : candidates[0];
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
            }, entityId)
          : null;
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
        configuredAvailable,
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
