import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import { checkDependencies } from "./doctor.mjs";
import { epexForecast, renderEnergyPrices } from "./energy-prices.mjs";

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
const assets = new Map([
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

  const readyCount = report.checks.filter(
    (check) => check.status === "ok",
  ).length;
  const totalCount = report.checks.length;
  if (readyCount === totalCount) {
    return `All ${totalCount} dependencies are installed and active.`;
  }

  const missingCount = report.checks.filter(
    (check) => check.status === "missing",
  ).length;
  const stoppedCount = report.checks.filter(
    (check) => check.status === "warn",
  ).length;
  const unknownCount = report.checks.filter(
    (check) => check.status === "unknown",
  ).length;

  const parts = [];
  if (missingCount > 0) parts.push(`${missingCount} not installed`);
  if (stoppedCount > 0) parts.push(`${stoppedCount} stopped`);
  if (unknownCount > 0) parts.push(`${unknownCount} unavailable`);
  return `${readyCount} of ${totalCount} ready (${parts.join(", ")}).`;
}

function renderDoctorCard(report) {
  const rows = report.checks
    .map((check) => {
      const kindLabel = check.kind === "app" ? "App" : "Integration";
      const nameMarkup = check.href
        ? `<a href="${escapeHtml(check.href)}" target="_blank" rel="noreferrer"><strong>${escapeHtml(check.name)}</strong></a>`
        : `<strong>${escapeHtml(check.name)}</strong>`;
      return `<li>
        <div class="doctor-item-info">
          <div class="doctor-item-title">
            ${nameMarkup}
            <span class="doctor-item-kind">${escapeHtml(kindLabel)}</span>
          </div>
          <p class="doctor-item-detail">${escapeHtml(check.detail)}</p>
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

function renderPage({ path, page, doctorReport, forecast }) {
  const links = Array.from(pages, ([href, label]) => {
    const current = href === path ? ' aria-current="page"' : "";
    return `<a href=".${href}"${current}>${label}</a>`;
  }).join("");

  let body;
  if (!page) {
    body = "<h1>Page not found</h1>";
  } else if (path === "/") {
    body = `<h1 class="page-title">Home</h1>${forecast ? renderEnergyPrices(forecast) : ""}${renderDoctorCard(doctorReport)}`;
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
  ${forecast && (forecast.points.length || forecast.laterDays.length) ? `<script type="module" src=".${chartScriptPath}"></script>` : ""}
</head>
<body>
  <header class="app-header">
    <img class="app-header-logo" src="./logo.svg" alt="Elias EMS" width="128" height="32">
    <img class="app-header-icon" src="./icon.svg" alt="Elias EMS" width="24" height="24">
    <span class="app-header-title" aria-hidden="true">Elias EMS</span>
    <nav aria-label="Main">${links}</nav>
  </header>
  <main>${body}</main>
</body>
</html>`;
}

export function createRequestHandler(options = {}) {
  const getDoctorReport =
    options.checkDependencies ??
    ((onEnergyPrices) =>
      checkDependencies({ ...options.doctor, onEnergyPrices }));

  return async function handleRequest(request, response) {
    try {
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.writeHead(405, { Allow: "GET, HEAD" }).end();
        return;
      }

      const [path, query] = request.url.split("?", 2);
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
      let forecast;
      const doctorReport =
        path === "/"
          ? await getDoctorReport((sensors, zone) => {
              forecast = epexForecast(
                sensors,
                zone,
                options.now?.(),
                new URLSearchParams(query).get("forecast"),
              );
            })
          : null;
      const html = renderPage({ path, page, doctorReport, forecast });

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
