import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

import { enabledEpexEntries, isEpexEntity } from "../../libs/energy-prices/epex.mjs";
import { readEnergyHistory } from "./energy-history.mjs";
import { checkDependencies } from "./doctor.mjs";
import { createApp } from "./server.js";
import { heartbeat } from "./heartbeat.mjs";
import { ingressHandler } from "../../libs/app-runtime/ingress.mjs";
import { startIngressProxy } from "../../libs/testing/ingress-proxy.mjs";

async function startMockSupervisor(handler, t) {
  const server = createServer((request, response) => {
    handler(request, response);
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  return `http://127.0.0.1:${server.address().port}`;
}

test("the preview and its assets work under a Supervisor ingress prefix", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-ingress-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const target = await startMockSupervisor(createApp({ dataDir, doctor: { token: null } }), t);
  const proxy = await startIngressProxy({ target });
  t.after(() => proxy.close());
  const home = new URL(proxy.baseUrl);
  const prefix = home.pathname;
  assert.equal((await fetch(new URL(proxy.prefix, home))).status, 404);

  let stylesheetHref;
  for (const [path, title, heading] of [
    ["", "Home", '<h1 class="page-title">Home</h1>'],
    ["health", "Health", '<h1 class="page-title">Health</h1>'],
    ["settings", "Settings", '<h1 class="page-title">Settings</h1>'],
  ]) {
    const url = new URL(path, home);
    const response = await fetch(url);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    stylesheetHref = html.match(/rel="stylesheet" href="([^"]+)"/)?.[1];
    assert.match(stylesheetHref, /\/assets\/[^/]+\.css$/);
    assert(html.includes(heading));
    assert.match(html, new RegExp(`aria-current="page"[^>]*>${title}<`));

    if (!path) assert.match(html, /Current prices are unavailable/);
    if (path === "health") {
      assert.match(html, /<h2 id="doctor-heading">Doctor<\/h2>/);
      assert.match(html, /evcc/);
      assert.match(html, /EpexPredictor/);
      assert.match(html, /Superstroom PV Curtailment/);
    }

    if (path !== "health") assert.doesNotMatch(html, /doctor-heading|Finish setup/);

    if (path === "settings") {
      assert.match(html, /<button type="submit" hidden="">Save<\/button>/);
    }

    for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (href.startsWith("https://")) continue;
      const linked = new URL(href, url);
      assert(linked.pathname.startsWith(prefix), href);
      const linkResponse = await fetch(linked, { method: "HEAD" });
      assert.equal(linkResponse.status, 200);
    }
  }

  const refresh = await fetch(new URL("api/home", home));
  assert.equal(refresh.status, 200);
  assert.equal(refresh.headers.get("cache-control"), "no-store");
  const snapshot = await refresh.json();
  assert.ok(Array.isArray(snapshot.health.doctorReport.checks));
  assert.equal(typeof snapshot.health.setupComplete, "boolean");
  assert.equal(snapshot.trend.today, snapshot.forecast.today);
  assert.ok(snapshot.forecast.mobile);
  assert.ok(!JSON.stringify(snapshot).includes("formToken"));

  const stylesheetUrl = new URL(stylesheetHref, home);
  const stylesheet = await (await fetch(stylesheetUrl)).text();
  const fonts = [...stylesheet.matchAll(/url\(["']?([^)"']+\.woff2)["']?\)/g)];
  assert.equal(fonts.length, 3);
  for (const [, path] of fonts) {
    const fontUrl = new URL(path, stylesheetUrl);
    assert(fontUrl.pathname.startsWith(prefix));
    const font = await fetch(fontUrl);
    assert.equal(font.status, 200);
    assert.equal(font.headers.get("content-type"), "font/woff2");
  }

  assert.equal((await fetch(new URL("api/diagnostics", home))).status, 404);
  assert.equal(
    (await fetch(new URL("settings", home), { method: "POST" })).status,
    403,
  );

  const token = (await (await fetch(new URL("settings", home))).text())
    .match(/name="token" value="([^"]+)"/)?.[1];
  assert(token);
  const postSettings = (forwardedHost, origin) => fetch(new URL("settings", target), {
    method: "POST",
    headers: {
      "X-Ingress-Path": proxy.prefix,
      "X-Forwarded-Host": forwardedHost,
      Origin: origin,
    },
    body: new URLSearchParams({ token, from: "health", entityId: "" }),
    redirect: "manual",
  });
  const result = await postSettings("home.example:8443, intermediate", "https://home.example:8443");
  assert.equal(result.status, 303);
  assert.equal(result.headers.get("location"), prefix + "health#doctor-heading");
  assert.equal((await postSettings("home.example:8443", "https://unrelated.example")).status, 400);
});

test("checkDependencies reports unavailable outside Home Assistant", async () => {
  const report = await checkDependencies({
    token: "",
    now: () => new Date("2026-12-04T12:00:00.000Z"),
  });

  assert.equal(report.supervisorAvailable, false);
  assert.equal(report.checkedAt, "2026-12-04T12:00:00.000Z");
  assert.equal(report.checks.length, 5);
  for (const check of report.checks) {
    assert.equal(check.status, "unknown");
    assert.equal(check.label, "Unavailable");
  }
});

test("checkDependencies detects installed evcc, EpexPredictor, and Superstroom PV Curtailment", async (t) => {
  const supervisorUrl = await startMockSupervisor((request, response) => {
    assert.equal(request.headers.authorization, "Bearer test-token");
    response.writeHead(200, { "Content-Type": "application/json" });

    if (request.url === "/addons/self/info") {
      response.end(
        JSON.stringify({
          result: "ok",
          data: { slug: "deadbeef_superstroom", version: "1.0.0" },
        }),
      );
      return;
    }

    if (request.url === "/addons/49686a9f_evcc/info") {
      response.end(
        JSON.stringify({
          result: "ok",
          data: {
            slug: "49686a9f_evcc",
            version: "0.200.1",
            state: "started",
          },
        }),
      );
      return;
    }

    if (request.url === "/addons/deadbeef_pv-curtailment/info") {
      response.end(
        JSON.stringify({
          result: "ok",
          data: {
            slug: "deadbeef_pv-curtailment",
            version: "0.1.24",
            state: "stopped",
          },
        }),
      );
      return;
    }

    if (request.url === "/core/api/config") {
      response.end(
        JSON.stringify({
          components: ["sensor", "epexpredictor", "sun"],
        }),
      );
      return;
    }

    if (request.url === "/core/api/states") {
      response.end(
        JSON.stringify([
          { entity_id: "sensor.sun_next_dawn", state: "2026-12-05" },
          {
            entity_id: "sensor.epexpredictor_de_price_prediction",
            state: "0.12",
          },
        ]),
      );
      return;
    }

    response.writeHead(404).end(JSON.stringify({ result: "error" }));
  }, t);

  const report = await checkDependencies({
    token: "test-token",
    supervisorUrl,
    registryIds: async () => null,
    blueprintCommand: async (options, command) => {
      assert.equal(options.supervisorUrl, supervisorUrl);
      assert.deepEqual(command, { type: "blueprint/list", domain: "automation" });
      return {
        "renamed/fallback.yaml": {
          metadata: {
            source_url: "https://github.com/superstroom/homeassistant-apps/blob/main/blueprints/automation/evcc-afternoon-fallback.yaml",
          },
        },
      };
    },
  });

  assert.equal(report.supervisorAvailable, true);
  assert.deepEqual(
    report.checks.map((check) => ({
      id: check.id,
      status: check.status,
      label: check.label,
      detail: check.detail,
    })),
    [
      {
        id: "evcc",
        status: "ok",
        label: "Running",
        detail: "Installed (49686a9f_evcc, v0.200.1)",
      },
      {
        id: "epexpredictor",
        status: "ok",
        label: "Installed",
        detail: "Integration loaded (sensor.epexpredictor_de_price_prediction)",
      },
      {
        id: "pv-curtailment",
        status: "warn",
        label: "Stopped",
        detail: "Installed (deadbeef_pv-curtailment, v0.1.24)",
      },
      {
        id: "evcc-afternoon-fallback",
        status: "ok",
        label: "Imported",
        detail: "Available for creating automations.",
      },
      {
        id: "evcc-charging-stalled",
        status: "missing",
        label: "Not imported",
        detail: "Import this optional blueprint to create an automation.",
      },
    ],
  );
});

test("checkDependencies distinguishes store-only or uninstalled apps from API errors", async (t) => {
  const supervisorUrl = await startMockSupervisor((request, response) => {
    if (request.url === "/addons/self/info") {
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          result: "ok",
          data: { slug: "35337a0f_superstroom", version: "1.0.0" },
        }),
      );
      return;
    }

    if (request.url === "/addons/35337a0f_pv-curtailment/info") {
      // Present in the store repository, not installed on the host.
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          result: "ok",
          data: { slug: "35337a0f_pv-curtailment", version: null },
        }),
      );
      return;
    }

    if (
      request.url === "/addons/local_pv-curtailment/info" ||
      request.url === "/addons/49686a9f_evcc/info" ||
      request.url === "/addons/49686a9f_evcc-nightly/info" ||
      request.url === "/addons/local_evcc/info"
    ) {
      response.writeHead(400, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify({ result: "error", message: "Addon is not installed" }),
      );
      return;
    }

    if (request.url === "/core/api/config") {
      response.writeHead(403, { "Content-Type": "application/json" });
      response.end(JSON.stringify({ message: "Forbidden" }));
      return;
    }

    response.writeHead(404).end();
  }, t);

  const report = await checkDependencies({
    token: "test-token",
    supervisorUrl,
  });

  assert.equal(report.checks[0].status, "missing");
  assert.equal(report.checks[0].label, "Not installed");

  assert.equal(report.checks[1].status, "unknown");
  assert.equal(report.checks[1].label, "Unavailable");
  assert.match(report.checks[1].detail, /403/);

  assert.equal(report.checks[2].status, "missing");
  assert.equal(report.checks[2].label, "Not installed");
});

test("Doctor recognizes the raw charging blueprint URL after a rename", async () => {
  const report = await checkDependencies({
    token: "test-token",
    fetchImpl: async () => new Response(null, { status: 404 }),
    blueprintCommand: async () => ({
      "custom/alert.yaml": {
        metadata: {
          source_url: "https://raw.githubusercontent.com/superstroom/homeassistant-apps/main/blueprints/automation/evcc-charging-stalled.yaml",
        },
      },
    }),
  });
  const check = report.checks.find(({ id }) => id === "evcc-charging-stalled");
  assert.equal(check.status, "ok");
  assert.equal(new URL(check.href).searchParams.get("blueprint_url"),
    "https://github.com/superstroom/homeassistant-apps/blob/main/blueprints/automation/evcc-charging-stalled.yaml");
});

test("Doctor distinguishes a missing optional blueprint from an unavailable lookup", async () => {
  for (const [result, status] of [[{}, "missing"], [null, "unknown"]]) {
    const report = await checkDependencies({
      token: "test-token",
      fetchImpl: async () => new Response(null, { status: 404 }),
      blueprintCommand: async () => result,
    });
    const checks = report.checks.filter(({ kind }) => kind === "blueprint");
    assert.equal(checks.length, 2);
    for (const check of checks) {
      assert.equal(check.status, status);
      assert.equal(check.optional, true);
      assert.match(check.href, /blueprint_import/);
    }
  }
});

test("Home shows only installed Superstroom services below Health", async (t) => {
  const checks = [
    { id: "evcc", name: "evcc", kind: "app", status: "ok" },
    { id: "pv-curtailment", kind: "app", status: "warn" },
    { id: "evcc-charging-stalled", name: "EVCC charging stalled", kind: "blueprint", optional: true, status: "ok" },
    { id: "evcc-afternoon-fallback", name: "EVCC afternoon fallback", kind: "blueprint", optional: true, status: "missing" },
  ];
  const base = await startMockSupervisor(createApp({
    checkDependencies: async () => ({ supervisorAvailable: true, checks }),
  }), t);
  const html = await (await fetch(base)).text();
  const card = html.split(">Installed from Superstroom</h2>")[1]?.split("</section>")[0];
  assert.ok(card);
  const snapshot = await (await fetch(new URL("api/home", base))).json();
  assert.equal(snapshot.health.doctorReport.checks.length, 2);
  assert.deepEqual(snapshot.health.doctorReport.installedServices.map(({ id }) => id),
    ["pv-curtailment", "evcc-charging-stalled"]);
  assert.match(card, /Superstroom PV Curtailment.*App · Stopped/s);
  assert.match(card, /EVCC charging stalled.*Blueprint/s);
  assert.doesNotMatch(card, />evcc<|EVCC afternoon fallback/);
});

test("Doctor and onboarding follow dependency status across pages and restarts", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-setup-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let status = "missing";
  const options = {
    dataDir,
    checkDependencies: async () => ({
      checkedAt: "2026-12-04T12:00:00.000Z",
      supervisorAvailable: true,
      checks: [
        {
          id: "evcc",
          name: "evcc",
          kind: "app",
          status: "ok",
          label: "Running",
          detail: "Installed (49686a9f_evcc, v0.200.1)",
          href: "https://github.com/evcc-io/hassio-addon",
        },
        {
          id: "epexpredictor",
          name: "EpexPredictor",
          kind: "integration",
          status,
          label: status === "ok" ? "Installed" : "Not installed",
          detail: "Missing <script>alert(1)</script>",
          href: "https://github.com/b3nn0/EpexPredictor",
        },
        {
          id: "pv-curtailment",
          name: "Superstroom PV Curtailment",
          kind: "app",
          status: "ok",
          label: "Running",
          detail: "Installed (35337a0f_pv-curtailment, v0.1.24)",
          href: "https://github.com/superstroom/homeassistant-apps",
        },
        {
          id: "evcc-afternoon-fallback",
          name: "EVCC afternoon fallback",
          kind: "blueprint",
          optional: true,
          status: "missing",
          label: "Not imported",
          detail: "Import this optional blueprint to set up an EVCC fallback automation.",
        },
      ],
    }),
  };
  const base = await startMockSupervisor(createApp(options), t);
  const htmlOf = async (path, url = base) => {
    const html = await (await fetch(new URL(path, url))).text();
    return html.split("</main>")[0];
  };

  const home = await htmlOf("./");
  assert.match(home, /Finish setup/);
  assert.match(home, /Superstroom PV Curtailment<\/span>.*>App<\/span>/s);
  assert.match(home, /href="\/settings#doctor-heading"/);
  assert.doesNotMatch(home, /<h2 id="doctor-heading">/);
  const settings = await htmlOf("settings");
  assert.match(settings, /id="doctor-heading"/);
  assert(settings.indexOf('id="doctor-heading"') < settings.indexOf('id="price-settings-heading"'));
  assert.doesNotMatch(settings, /Not imported/);
  const health = await htmlOf("health");
  assert.match(health, /2 of 3 ready \(1 not installed\)\./);
  assert.match(health, /status-pill--ok">Running</);
  assert.match(health, /status-pill--missing">Not installed</);
  assert.match(health, /status-pill--missing">Not imported</);
  assert.match(health, /doctor-item-kind">Blueprint</);
  assert(!health.includes("<script>alert(1)</script>"));
  assert(health.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));

  const apiResponse = await fetch(new URL("api/doctor", base));
  assert.equal(apiResponse.status, 200);
  assert.match(apiResponse.headers.get("content-type"), /application\/json/);
  const json = await apiResponse.json();
  assert.equal(json.checks.length, 4);
  assert.equal(json.checks[0].label, "Running");

  status = "ok";
  assert.doesNotMatch(await htmlOf("./"), /Finish setup/);
  assert.doesNotMatch(await htmlOf("settings"), /doctor-heading/);
  assert.match(await htmlOf("health"), /Not imported/);

  status = "missing";
  const restarted = await startMockSupervisor(createApp(options), t);
  assert.doesNotMatch(await htmlOf("./", restarted), /Finish setup/);
  assert.match(await htmlOf("settings", restarted), /doctor-heading/);
});

test("Ingress HTML finishes before discovery and Home can still stream prices", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-stream-"));
  const doctor = Promise.withResolvers();
  const history = Promise.withResolvers();
  t.after(() => {
    doctor.resolve({ checks: [] });
    history.resolve({});
    return rm(dataDir, { recursive: true, force: true });
  });
  const target = await startMockSupervisor(createApp({
    dataDir,
    checkDependencies: () => doctor.promise,
    energyCommand: () => history.promise,
  }), t);
  const proxy = await startIngressProxy({ target });
  t.after(() => proxy.close());
  const document = await fetch(proxy.baseUrl, {
    headers: { Accept: "text/html,application/xhtml+xml" },
    signal: AbortSignal.timeout(4000),
  });
  const shell = await document.text();
  assert.match(shell, /class="trend-loading"/);
  assert.match(shell, /class="price-chart-skeleton"/);
  assert.doesNotMatch(shell, /data-price-views/);

  const health = await fetch(new URL("health", proxy.baseUrl), {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(4000),
  });
  assert.match(await health.text(), /Checking dependencies…/);

  const response = await fetch(proxy.baseUrl, {
    headers: { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36" },
    signal: AbortSignal.timeout(4000),
  });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let html = "";
  async function readUntil(marker) {
    while (!html.includes(marker)) {
      const { value, done } = await reader.read();
      assert.ok(!done, `Missing ${marker}`);
      html += value;
    }
  }

  await readUntil('class="price-chart-skeleton"');
  assert.match(html, /class="trend-loading"/);
  assert.doesNotMatch(html, /Current prices are unavailable/);
  doctor.resolve({ checks: [] });
  await readUntil("Current prices are unavailable");
  assert.doesNotMatch(html, /data-price-views/);
  history.resolve({});
  await readUntil("data-price-views");
  while (!(await reader.read()).done) continue;
});

test("Home charts the EPEX price sensor and keeps diagnostic attributes private", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-price-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const startsAt = (time) => `2026-03-${time}+02:00`;
  const supervisorUrl = await startMockSupervisor((request, response) => {
    const url = new URL(request.url, "http://supervisor");
    if (url.pathname.startsWith("/core/api/history/period/")) {
      assert.equal(
        url.searchParams.get("filter_entity_id"),
        "sensor.electricity_prices",
      );
      assert.equal(url.searchParams.get("significant_changes_only"), "0");
      response.writeHead(200, { "Content-Type": "application/json" });
      response.end(
        JSON.stringify([
          [
            {
              state: "0.045",
              last_updated: "2026-03-28T20:00:00Z",
              attributes: { knownUntil: startsAt("29T08:00:00") },
            },
            {
              state: "0.07",
              last_updated: startsAt("29T06:00:00"),
              attributes: { knownUntil: startsAt("29T08:00:00") },
            },
            {
              state: "4.99",
              last_updated: startsAt("29T06:15:00"),
              attributes: { knownUntil: startsAt("29T05:00:00") },
            },
          ],
        ]),
      );
      return;
    }
    const payload = {
      "/core/api/config": {
        components: ["epexpredictor"],
        time_zone: "Europe/Brussels",
      },
      "/core/api/states": [
        {
          entity_id: "sensor.epexpredictor_be_forecast_fetched",
          state: "2026-03-29T05:30:00Z",
          attributes: { device_class: "timestamp" },
        },
        {
          entity_id: "sensor.electricity_prices",
          state: "0.12",
          attributes: {
            unit_of_measurement: "EUR/kWh",
            knownUntil: startsAt("29T08:00:00"),
            prices: [
              { startsAt: startsAt("29T08:00:00"), total: -0.02 },
              { startsAt: startsAt("29T08:30:00"), total: 0.12 },
              { startsAt: startsAt("30T23:45:00"), total: 0.19 },
              { startsAt: startsAt("31T00:00:00"), total: 9.99 },
              { startsAt: "invalid", total: 9.99 },
            ],
          },
        },
      ],
    }[request.url];
    response.writeHead(payload ? 200 : 404, {
      "Content-Type": "application/json",
    });
    response.end(JSON.stringify(payload ?? {}));
  }, t);
  const options = {
    dataDir,
    doctor: {
      token: "secret-test-token",
      supervisorUrl,
      registryIds: async () =>
        new Set([
          "sensor.electricity_prices",
          "sensor.epexpredictor_be_forecast_fetched",
        ]),
    },
    now: () => Date.parse("2026-03-29T10:00:00+02:00"),
    energyCommand: async (_options, command) => {
      const start = Date.parse(startsAt("29T08:00:00"));
      if (command.type === "energy/get_prefs") {
        return {
          energy_sources: [
            {
              type: "solar",
              stat_energy_from: "sensor.solar",
              config_entry_solar_forecast: ["pv"],
            },
            {
              type: "grid",
              stat_energy_from: "sensor.import",
              stat_energy_to: "sensor.export",
            },
          ],
        };
      }
      if (command.type === "energy/solar_forecast") {
        return { pv: { wh_hours: { [startsAt("29T08:00:00")]: 1800 } } };
      }
      assert.equal(command.type, "recorder/statistics_during_period");
      assert.deepEqual(command.units, { energy: "kWh" });
      return {
        "sensor.solar": [{ start, change: 1.2 }],
        "sensor.import": [{ start, change: 0.4 }],
        "sensor.export": [{ start, change: 0.3 }],
      };
    },
  };
  const handler = createApp(options);
  const base = await startMockSupervisor(handler, t);
  const page = await fetch(base);
  const html = await page.text();
  assert.match(html, />Prices<\/h2>.*>Health<\/h2>.*>View health<\/a>/s);
  assert.doesNotMatch(html, />Installed from Superstroom</);
  assert.match(html, /data-trend="market"/);
  assert.doesNotMatch(html, /Market 0.0450 €\/kWh/);
  assert.match(html, /Market 0.0700 €\/kWh/);
  assert.match(html, /Market price, Today/);
  const nowPosition = (100 * 9) / 23;
  assert.ok(html.includes(`<line x1="${nowPosition}" x2="${nowPosition}"`));
  assert.match(html, /stroke-dasharray="0.1 5"/);
  assert.match(html, /id="energy-prices-heading">Energy<\/h2>/);
  assert.match(html, /price-chart-axis-price">€\/kWh/);
  assert.match(html, /price-chart-axis-energy">kWh/);
  assert.match(
    html,
    /price-chart-scale-energy"[^>]*>\s*<span>2<\/span><span>1<\/span><span>0<\/span>/,
  );
  assert.match(
    html,
    /price-chart-scale-price"[^>]*>\s*<span>€0\.19<\/span><span>€0\.09<\/span><span>-€0\.02<\/span>/,
  );

  assert.match(
    html,
    /price-extreme-high"[^>]+style="--point-x:[^"]+">[^]*?aria-label="[^"]+08:30 GMT\+2, High €0\.12 per kWh"/,
  );
  assert.match(
    html,
    /price-extreme-low"[^>]+style="--point-x:[^"]+">[^]*?aria-label="[^"]+08:00 GMT\+2, Low -€0\.02 per kWh"/,
  );
  assert.match(
    html,
    /aria-label="[^"]+23:45 GMT\+2, Low \/ high €0\.19 per kWh"/,
  );
  assert.match(
    html,
    /<svg[^>]+aria-label="Energy for[^"]+"[^>]*>[^]*?<rect class="energy-usage"[^]*?<rect class="energy-solar-actual"[^]*?<rect class="energy-solar-forecast"[^]*?<path class="price-line"[^]*?<\/svg>/,
  );
  assert.match(html, /-€0\.02\/kWh, Published/);
  assert.match(html, /€0\.12\/kWh, Forecast/);
  assert.match(
    html,
    /class="price-line" d="M[^"]+" data-forecast="" stroke-dasharray="5 4"/,
  );
  assert.match(html, /class="price-line" d="M[^"]+" vector-effect=/);
  assert.match(html, /06:00 GMT\+2, €0\.07\/kWh, Published/);
  assert.doesNotMatch(html, /4\.99/);
  assert.match(html, /id="solar-forecast-hatch-wide"/);
  const [wide, mobile] = html.split(
    '<div class="price-view price-view-mobile"',
  );
  assert.match(mobile, /data-price-view="mobile" data-window-label="Today"/);
  assert.match(mobile, /aria-label="Next day" href="\/\?forecast=2026-03-30"/);
  assert.doesNotMatch(mobile, /€0\.19\/kWh, Forecast/);
  assert.match(mobile, /fill="url\(#solar-forecast-hatch-mobile\)"/);
  assert.match(
    wide,
    /class="price-key-forecast"[^>]+><path[^>]+stroke-dasharray="5 4"/,
  );
  const barBounds = [
    ...wide.matchAll(
      /<rect class="energy-[^"]+" x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)"/g,
    ),
  ];
  assert.equal(barBounds.length, 3);
  assert.equal(
    new Set(barBounds.map(([, x, , width]) => `${x}:${width}`)).size,
    1,
  );
  assert(
    barBounds.every(
      ([, , y, , height]) => Math.abs(Number(y) + Number(height) - 100) < 1e-8,
    ),
  );
  assert.match(html, /energy-usage-edge/);
  assert.equal((wide.match(/class="energy-chart-hit"/g) ?? []).length, 1);
  assert.match(
    html,
    /energy-chart-hit[^>]+aria-label="[^"]+Household usage: 1\.30 kWh · Recorded solar: 1\.20 kWh · Solar forecast: 1\.80 kWh"/,
  );

  assert.match(html, /Household usage: 1\.30 kWh/);
  assert.match(html, /€0\.19\/kWh, Forecast/);
  assert.match(html, /48\.93617\d+fr/);
  assert.doesNotMatch(html, /9\.99|secret-test-token/);
  assert.equal((wide.match(/<rect class="energy-/g) ?? []).length, 3);

  const script = html.match(/href="(\/assets\/entry\.client-[^"]+\.js)"/)?.[1];
  assert(script);
  assert.equal((await fetch(new URL(script, base))).status, 200);
  assert.match(html, /aria-label="Previous day" aria-disabled="true"/);
  assert.match(html, /aria-label="Next day" href="\/\?forecast=2026-03-30"/);
  assert.match(html, /aria-label="Price trend".*aria-label="Previous day" aria-disabled="true".*aria-label="Next day"><svg/s);
  const prices = await (await fetch(new URL("/api/energy-forecast?prices=2026-03-31", base))).json();
  assert.equal(prices.trend.mobile.date, Date.parse("2026-03-31T00:00:00Z"));
  assert.equal("days" in prices.trend.mobile, false);
  assert.equal("days" in prices, false);
  assert.equal(prices.trend.mobile.next, null);
  assert.equal(prices.trend.mobile.previous, "?forecast=2026-03-30");
  assert.deepEqual(prices.trend.market.map(({ price }) => price), [9.99]);
  const later = await (
    await fetch(new URL("?forecast=2026-03-30", base))
  ).text();
  assert.match(later, /aria-label="Previous day" href="\/"/);
  assert.match(later, /aria-label="Next day" aria-disabled="true"/);
  assert.match(later, /data-window-label="Tomorrow and Tue 31 Mar"/);
  assert.match(later, /€9\.99\/kWh, Forecast/);
  assert.match(later, /€0\.19\/kWh, Forecast/);
  assert.doesNotMatch(later, /0\.12 EUR\/kWh/);
  assert.doesNotMatch(later, /<rect class="energy-/);
  const finalDay = await (
    await fetch(new URL("?forecast=2026-03-31", base))
  ).text();
  const finalMobile = finalDay.split(
    '<div class="price-view price-view-mobile"',
  )[1];
  assert.match(finalMobile, /data-window-label="Tue 31 Mar"/);
  assert.match(finalMobile, /aria-label="Next day" aria-disabled="true"/);
  assert.match(finalMobile, /€9\.99\/kWh, Forecast/);
  assert.doesNotMatch(finalMobile, /€0\.19\/kWh, Forecast/);
  const expired = await (
    await fetch(new URL("?forecast=2000-01-01", base))
  ).text();
  assert.match(expired, /€0\.19\/kWh, Forecast/);
  assert.doesNotMatch(expired, /9\.99 EUR\/kWh/);

  const health = await (await fetch(new URL("health", base))).text();
  assert.match(health, /name="entityId" value="sensor.electricity_prices"/);
  const token = health.match(/name="token" value="([a-f0-9-]+)"/)?.[1];
  assert(token);
  const save = (entityId) =>
    fetch(new URL("settings", base), {
      method: "POST",
      body: new URLSearchParams({ token, from: "health", entityId }),
      redirect: "manual",
    });
  assert.equal((await save("switch.invalid")).status, 400);
  const applied = await save("sensor.electricity_prices");
  assert.equal(applied.status, 303);
  assert.equal(applied.headers.get("location"), "/health#doctor-heading");

  const restarted = await startMockSupervisor(createApp(options), t);
  const saved = await (await fetch(new URL("settings", restarted))).text();
  assert.match(saved, /name="entityId" value="sensor.electricity_prices"/);
  assert.match(await (await fetch(restarted)).text(), /€0\.12\/kWh, Forecast/);
  assert.equal((await save("sensor.unavailable_source")).status, 303);
  assert.doesNotMatch(
    await (await fetch(base)).text(),
    /€0\.12\/kWh, Forecast/,
  );
  assert.equal((await save("")).status, 303);
  assert.match(await (await fetch(base)).text(), /€0\.12\/kWh, Forecast/);

  const doctor = await (await fetch(new URL("api/doctor", base))).text();
  assert.match(doctor, /2 sensors/);
  assert.doesNotMatch(doctor, /knownUntil|secret-test-token|0\.12/);
});

test("evcc tariffs are charted independently of the Home Assistant market series", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-live-tariffs-test-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  let hasImport = true;
  let hasMarket = true;
  const evcc = await startMockSupervisor((request, response) => {
    assert.equal(request.headers.authorization, undefined);
    const payload = {
      "/api/state?jq=.currency": { result: "EUR" },
      "/api/tariff/grid": {
        rates: hasImport ? [{ start: "2026-03-30T12:00:00Z", end: "2026-03-30T13:00:00Z", value: 0.31, estimate: true }] : [],
      },
      "/api/history/tariffs": [
        { start: "2026-03-28T22:00:00Z", grid: 0.18, feedin: -0.01 },
        { start: "2026-03-29T08:00:00Z", grid: hasImport ? 0.21 : null, feedin: -0.02 },
      ],
    }[request.url.startsWith("/api/history/tariffs?")
      ? "/api/history/tariffs"
      : request.url];
    response.writeHead(payload === undefined ? 404 : 200, { "Content-Type": "application/json" });
    response.end(JSON.stringify(payload ?? {}));
  }, t);
  const options = {
    dataDir,
    now: () => Date.parse("2026-03-29T10:00:00Z"),
    checkDependencies: async (loadPrices) => {
      loadPrices?.(hasMarket ? [{
        entity_id: "sensor.electricity_prices",
        attributes: {
          unit_of_measurement: "EUR/kWh",
          knownUntil: "2026-03-29T12:00:00Z",
          prices: [{ startsAt: "2026-03-29T11:00:00Z", total: 0.12 }],
        },
      }] : [], "Europe/Brussels");
      return { supervisorAvailable: true, checks: [{ id: "evcc", name: "evcc", status: "ok" }] };
    },
  };
  const base = await startMockSupervisor(createApp(options), t);
  const settings = new URL("/settings", base);
  const token = (await (await fetch(settings)).text()).match(/name="token" value="([^"]+)"/)[1];
  const post = (evccUrl) => fetch(settings, {
    method: "POST",
    body: new URLSearchParams({ token, from: "evcc", evccUrl }),
  });
  assert.equal((await post("file:///etc/passwd")).status, 400);
  const unconfigured = await (await fetch(base)).text();
  assert.match(unconfigured, /<input[^>]*disabled=""[^>]*value="import"/);
  assert.match(unconfigured, /<input[^>]*checked=""[^>]*value="market"/);
  assert.match(unconfigured, /<input[^>]*disabled=""[^>]*value="export"/);
  assert.match(unconfigured, /No evcc URL configured. Add one in Settings./);
  assert.equal((await post(evcc)).status, 200);

  const restarted = await startMockSupervisor(createApp(options), t);
  const response = await fetch(new URL("/api/energy-forecast", restarted));
  const forecast = await response.json();
  assert.equal(forecast.evccConfigured, true);
  assert.deepEqual(forecast.trend.import.map(({ price }) => price), [0.21]);
  assert.ok(forecast.trend.import[0].start >= forecast.start);
  assert.deepEqual(forecast.points.map(({ price }) => price), [0.12]);
  assert.deepEqual(
    forecast.tariffs.import.map(({ price, published }) => [price, published]),
    [[0.21, true], [0.31, false]],
  );
  assert.deepEqual(forecast.tariffs.export.map(({ price }) => price), [-0.02]);
  assert.equal(forecast.mobile.next, "?forecast=2026-03-30");
  const home = await (await fetch(restarted)).text();
  assert.match(home, /Energy price type/);
  assert.match(home, /Market 0.1200 €\/kWh, Import Unavailable, Export Unavailable/);
  assert.match(home, /<input[^>]*checked=""[^>]*value="market"/);
  hasMarket = false;
  const importDefault = await (await fetch(restarted)).text();
  assert.match(importDefault, /<input[^>]*checked=""[^>]*value="import"/);
  hasImport = false;
  const exportDefault = await (await fetch(restarted)).text();
  assert.match(exportDefault, /<input[^>]*checked=""[^>]*value="export"/);
  hasMarket = true;
  assert.equal((await post("")).status, 200);
  const cleared = await (await fetch(new URL("/api/energy-forecast", restarted))).json();
  assert.equal(cleared.evccConfigured, false);
  assert.deepEqual(cleared.tariffs, {});
  assert.deepEqual(cleared.points.map(({ price }) => price), [0.12]);
});

test("household usage uses available Recorder readings and prefers a home meter", async () => {
  const hour = 3_600_000;
  const start = Date.parse("2026-12-09T00:00:00+01:00");
  const readings = (changes) =>
    changes.map((change, i) => ({ start: start + i * hour, change }));
  const stats = {
    import: readings([2, 1, null, 2, null, 8]),
    export: readings([0, 0.25]),
    huawei: readings([0.25, 0.25]),
    sma: readings([0.25]),
    charge: readings([1, 0.5]),
    discharge: readings([0, 0.25]),
    home: readings([null, null, 0]),
  };
  const send = async (_options, command) => {
    if (command.type === "energy/get_prefs") {
      return {
        energy_sources: [
          { type: "grid", stat_energy_from: "import", stat_energy_to: "export" },
          { type: "solar", stat_energy_from: "huawei" },
          { type: "solar", stat_energy_from: "sma" },
          { type: "battery", stat_energy_from: "discharge", stat_energy_to: "charge" },
          { type: "home", stat_energy_to: "home" },
        ],
      };
    }
    assert.equal(command.type, "recorder/statistics_during_period");
    assert.equal(command.period, "hour");
    assert.deepEqual(command.types, ["change"]);
    assert(command.statistic_ids.includes("home"));
    return stats;
  };
  const { used, actual } = await readEnergyHistory(
    {},
    { start, end: start + 24 * hour },
    start + 5.5 * hour,
    send,
  );
  assert.deepEqual(used.map(({ start: at, kwh }) => [(at - start) / hour, kwh]), [
    [0, 1.5],
    [1, 0.75],
    [2, 0],
    [3, 2],
  ]);
  assert.deepEqual(actual.map(({ kwh }) => kwh), [0.5]);
});

test("ingress keeps route assets and allowed hosts isolated per session", () => {
  const build = {
    publicPath: "/",
    assets: {
      entry: { module: "/entry.js" },
      routes: { home: { clientLoaderModule: "/loader.js", css: ["relative.css"] } },
    },
  };
  const handle = ingressHandler({
    build,
    createRequestHandler: ({ build }) => () => build,
  });
  const request = (prefix, host) => handle({
    headers: { "x-ingress-path": prefix, "x-forwarded-host": host },
    method: "GET",
    url: "/",
    originalUrl: "/",
  });
  const first = request("/one/", "public.example, proxy");
  const second = request("/two", "other.example");
  assert.equal(first.basename, "/one/");
  assert.deepEqual(first.allowedActionOrigins, ["public.example"]);
  assert.equal(first.assets.routes.home.clientLoaderModule, "/one/loader.js");
  assert.deepEqual(first.assets.routes.home.css, ["relative.css"]);
  assert.equal(second.assets.entry.module, "/two/entry.js");
  assert.deepEqual(request("/one", "other.example").allowedActionOrigins, ["other.example"]);
  assert.equal(request("", "public.example"), build);
  assert.equal(build.assets.entry.module, "/entry.js");
});

test("EPEX discovery respects disabled and renamed registry entries", () => {
  const original = "sensor.epexpredictor_price";
  const renamed = "sensor.rooftop_market";
  const entries = enabledEpexEntries([
    { platform: "epexpredictor", entity_id: original, disabled_by: "user" },
    { platform: "epexpredictor", entity_id: renamed },
    { platform: "other", entity_id: "sensor.other" },
  ]);
  const ids = new Set(entries.map((entry) => entry.entity_id));
  assert.deepEqual([...ids], [renamed]);
  assert.equal(isEpexEntity(renamed, ids), true);
  assert.equal(isEpexEntity(original, ids), false);
  assert.equal(isEpexEntity(original, new Set()), false);
  assert.equal(isEpexEntity(original, enabledEpexEntries(null)), true);
});

test("Superstroom backups round-trip through ingress and reject invalid replacements", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-backup-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const target = await startMockSupervisor(createApp({ dataDir, doctor: { token: null } }), t);
  const proxy = await startIngressProxy({ target });
  t.after(() => proxy.close());
  const url = new URL("settings", proxy.baseUrl);
  const page = async () => (await fetch(url)).text();
  const token = (await page()).match(/name="token" value="([^"]+)"/)[1];
  const download = async () => {
    const response = await fetch(new URL("api/settings-backup.json", proxy.baseUrl));
    assert.equal(response.headers.get("cache-control"), "no-store");
    return response.json();
  };
  const restore = (backup, key = token) => fetch(url, {
    method: "POST",
    body: new URLSearchParams({ token: key, from: "backup", backup: JSON.stringify(backup) }),
    redirect: "manual",
  });
  const empty = await download();
  const saved = { ...empty, entityId: "sensor.price", evccUrl: "http://evcc.local:7070" };
  assert.equal((await restore(saved, "wrong")).status, 403);
  const restored = await restore(saved);
  assert.equal(restored.status, 303);
  assert.equal(new URL(restored.headers.get("location"), url).href, url.href);
  assert.deepEqual(await download(), saved);
  for (const invalid of [{ version: 2 }, { format: "helper" }, { entityId: "switch.bad" },
    { evccUrl: "file:///tmp" }, { evccUrl: null }]) {
    assert.equal((await restore({ ...empty, ...invalid })).status, 400);
    assert.deepEqual(await download(), saved);
  }
  assert.equal((await restore(empty)).status, 303);
  assert.deepEqual(await download(), empty);
});

test("heartbeats resume after restart, retry outages and stop when revoked", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-heartbeat-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const code = "c".repeat(43);
  const token = "t".repeat(43);
  const requests = [];
  const timers = [];
  const statuses = [204, 503, 204, 401];
  const options = {
    dataDir,
    slug: async () => "35337a0f_superstroom",
    schedule(run, delay) {
      timers.push({ run, delay });
      return {};
    },
    async send(url, options) {
      requests.push({ url, options });
      if (url.endsWith("/start")) return Response.json({ id: "a".repeat(64), secret: code });
      if (url.endsWith("/pair")) return requests.length === 2
        ? new Response(null, { status: 202 }) : Response.json({ token });
      return new Response(null, { status: statuses.shift() });
    },
  };
  const first = heartbeat(options);
  await first.start();
  assert.equal(requests.length, 0);
  assert.equal((await first.change(false)).location, "https://app.superstroom.com/connect?id=" + "a".repeat(64));
  assert.equal(requests[0].options.headers["X-EMS-Slug"], "35337a0f_superstroom");
  assert.equal(requests[1].options.headers.Authorization, "Bearer " + code);
  await new Promise(setImmediate);
  const poll = timers.shift();
  assert.equal(poll.delay, 5000);
  assert.equal(first.snapshot().pending, true);
  await poll.run();
  await new Promise(setImmediate);
  const initial = timers.shift();
  assert.equal(initial.delay, 3600000);
  await initial.run();
  const retry = timers.shift();
  assert.equal(retry.delay, 300000);
  await retry.run();
  assert.equal(timers.shift().delay, 3600000);
  const restarted = heartbeat(options);
  await restarted.start();
  await new Promise(setImmediate);
  assert.match(restarted.snapshot().status, /revoked/);
  assert.equal(timers.length, 0);
  assert.equal(requests.length, 7);
  for (const { url, options } of requests.slice(3)) {
    assert.equal(url, "https://app.superstroom.com/api/ems/heartbeat");
    assert.equal(options.headers.Authorization, "Bearer " + token);
    assert.equal(options.body, undefined);
    assert.equal(options.redirect, "error");
  }
  await restarted.change(true);
  await heartbeat(options).start();
  assert.equal(requests.length, 7);
});

test("pairing through ingress requires the form token and keeps credentials private", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "superstroom-pairing-"));
  t.after(() => rm(dataDir, { recursive: true, force: true }));
  const code = "p".repeat(43);

  let calls = 0;
  const target = await startMockSupervisor(createApp({
    dataDir, doctor: { token: null },
    appSlug: async () => "35337a0f_superstroom",
    async sendHeartbeat(url) {
      calls++;
      return url.endsWith("/start") ? Response.json({ id: "a".repeat(64), secret: code }) : new Response(null, {status: 202});
    },
  }), t);
  const proxy = await startIngressProxy({ target });
  t.after(() => proxy.close());
  const url = new URL("settings", proxy.baseUrl);
  const token = (await (await fetch(url)).text()).match(/name="token" value="([^"]+)"/)[1];
  const post = (key) => fetch(url, {
    method: "POST",
    body: new URLSearchParams({ token: key, from: "cloud" }),
    redirect: "manual",
  });
  assert.equal((await post("wrong")).status, 403);
  assert.equal(calls, 0);
  const response = await post(token);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "https://app.superstroom.com/connect?id=" + "a".repeat(64));
  assert.equal(calls, 2);
  const page = await (await fetch(url)).text();
  assert.match(page, /Waiting for approval/);
  const backup = await (await fetch(new URL("api/settings-backup.json", proxy.baseUrl))).text();
  const status = await (await fetch(new URL("api/connection", proxy.baseUrl))).text();
  assert.equal(JSON.parse(status).pending, true);
  for (const output of [page, backup, status, response.headers.get("location"), await response.text()]) {
    assert.ok(!output.includes(code));
  }
});
