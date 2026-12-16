import { historyRows, homeAssistantRequest } from "../../libs/home-assistant/client.mjs";
import { epexHistoryPath, isEpexEntity } from "../../libs/energy-prices/epex.mjs";
import { energyCommand, epexRegistryIds } from "./price-settings.mjs";

const DEFAULT_SUPERVISOR_URL = "http://supervisor";
const DEFAULT_TIMEOUT_MS = 5_000;

const BLUEPRINTS = [
  { id: "evcc-afternoon-fallback", name: "EVCC afternoon fallback" },
  { id: "evcc-charging-stalled", name: "EVCC charging stalled" },
];

function blueprintUrl(id) {
  return `https://github.com/superstroom/homeassistant-apps/blob/main/blueprints/automation/${id}.yaml`;
}

function blueprintDependency({ id, name }) {
  return {
    id,
    name,
    kind: "blueprint",
    optional: true,
    href: `https://my.home-assistant.io/redirect/blueprint_import/?blueprint_url=${encodeURIComponent(blueprintUrl(id))}`,
  };
}

async function checkBlueprints(command, options) {
  const entries = await command(options, {
    type: "blueprint/list",
    domain: "automation",
  });
  const sources = entries && typeof entries === "object" && !Array.isArray(entries)
    ? new Set(Object.values(entries).map((entry) => entry?.metadata?.source_url))
    : null;

  return BLUEPRINTS.map((blueprint) => {
    const dependency = blueprintDependency(blueprint);
    if (!sources) {
      return {
        ...dependency,
        status: "unknown",
        label: "Unavailable",
        detail: "Could not read the Home Assistant blueprint list.",
      };
    }
    const url = blueprintUrl(blueprint.id);
    const rawUrl = url.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
    const imported = sources.has(url) || sources.has(rawUrl);
    return {
      ...dependency,
      status: imported ? "ok" : "missing",
      label: imported ? "Imported" : "Not imported",
      detail: imported
        ? "Available for creating automations."
        : "Import this optional blueprint to create an automation.",
    };
  });
}

export const EVCC_SLUGS = [
  "49686a9f_evcc",
  "49686a9f_evcc-nightly",
  "local_evcc",
];
export const PV_HELPER_DEFAULT_SLUGS = [
  "35337a0f_pv-curtailment",
  "local_pv-curtailment",
];

function formatVersion(version) {
  return String(version).startsWith("v") ? String(version) : `v${version}`;
}

function describeError(error, label, timeoutMs) {
  if (error instanceof DOMException && error.name === "TimeoutError") {
    return `${label} did not respond within ${timeoutMs / 1000}s.`;
  }
  return error instanceof Error ? error.message : String(error);
}

async function fetchJson(fetchImpl, url, token, timeoutMs, label) {
  try {
    const response = await fetchImpl(url, homeAssistantRequest(token, timeoutMs));
    let body = null;
    try {
      body = await response.json();
    } catch {
      body = null;
    }

    return { ok: response.ok, status: response.status, body };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      body: null,
      error: describeError(error, label, timeoutMs),
    };
  }
}

/**
 * Probes a list of candidate Supervisor app slugs using `GET /addons/<slug>/info`
 * (available under `hassio_role: default`). Supervisor returns 400/404 when a
 * slug is unknown or not installed, or 200 with `version: null` when the app
 * is present in a store repository without being installed.
 */
async function probeSupervisorApp({
  fetchImpl,
  supervisorUrl,
  token,
  timeoutMs,
  slugs,
  missingDetail,
  meta,
}) {
  let probeError = null;

  for (const slug of slugs) {
    const result = await fetchJson(
      fetchImpl,
      `${supervisorUrl}/addons/${encodeURIComponent(slug)}/info`,
      token,
      timeoutMs,
      "Home Assistant Supervisor",
    );

    if (result.error) {
      probeError ??= result.error;
      continue;
    }

    if (result.status === 400 || result.status === 404) {
      continue;
    }

    if (!result.ok) {
      probeError ??= `Supervisor API returned ${result.status}.`;
      continue;
    }

    if (!result.body || typeof result.body !== "object") {
      probeError ??= "Supervisor API returned an unexpected payload.";
      continue;
    }

    const data = result.body.data;
    if (!data?.version) {
      continue;
    }

    const running = data.state === "started";
    const resolvedSlug = data.slug || slug;
    return {
      ...meta,
      status: running ? "ok" : "warn",
      label: running ? "Running" : "Stopped",
      detail: `Installed (${resolvedSlug}, ${formatVersion(data.version)})`,
      ...(!running && {
        actionHref: `https://my.home-assistant.io/redirect/supervisor_addon/?addon=${encodeURIComponent(resolvedSlug)}`,
        actionLabel: `Open ${meta.name} in Home Assistant`,
      }),
    };
  }

  if (probeError) {
    return {
      ...meta,
      status: "unknown",
      label: "Unavailable",
      detail: probeError,
    };
  }

  return {
    ...meta,
    status: "missing",
    label: "Not installed",
    detail: missingDetail,
  };
}

async function checkEpexPredictor({
  fetchImpl,
  supervisorUrl,
  token,
  timeoutMs,
  onEnergyPrices,
  registryIds,
  configuredSensor,
}) {
  const meta = {
    id: "epexpredictor",
    name: "EpexPredictor",
    kind: "integration",
    href: "https://github.com/b3nn0/EpexPredictor",
  };

  const config = await fetchJson(
    fetchImpl,
    `${supervisorUrl}/core/api/config`,
    token,
    timeoutMs,
    "Home Assistant Core",
  );

  if (config.error) {
    return {
      ...meta,
      status: "unknown",
      label: "Unavailable",
      detail: config.error,
    };
  }

  if (!config.ok || !Array.isArray(config.body?.components)) {
    return {
      ...meta,
      status: "unknown",
      label: "Unavailable",
      detail: config.ok
        ? "Home Assistant Core returned an unexpected config payload."
        : `Home Assistant Core API returned ${config.status}.`,
    };
  }

  if (!config.body.components.includes("epexpredictor")) {
    onEnergyPrices?.([], config.body.time_zone, undefined, undefined, false);
    return {
      ...meta,
      status: "missing",
      label: "Not installed",
      detail:
        "Install and add the epexpredictor integration (b3nn0/EpexPredictor).",
    };
  }

  let detail = "Integration loaded in Home Assistant Core (epexpredictor)";
  const [states, registry] = await Promise.all([
    fetchJson(
      fetchImpl,
      `${supervisorUrl}/core/api/states`,
      token,
      timeoutMs,
      "Home Assistant Core",
    ),
    registryIds({ supervisorUrl, token, timeoutMs }),
  ]);
  if (states.ok && Array.isArray(states.body)) {
    const sensors = states.body.filter(
      (entity) =>
        typeof entity?.entity_id === "string" &&
        isEpexEntity(entity.entity_id, registry),
    );
    const configured = states.body.find(
      (entity) => entity?.entity_id === configuredSensor,
    );
    const readHistory = async (id, from, to) => {
      const result = await fetchJson(
        fetchImpl,
        `${supervisorUrl}/core/api${epexHistoryPath(id, from, to)}`,
        token,
        timeoutMs,
        "Home Assistant price history",
      );
      return result.ok ? historyRows(result.body) : [];
    };
    onEnergyPrices?.(sensors, config.body.time_zone, configured, readHistory);
    if (sensors.length === 1) {
      detail = `Integration loaded (${sensors[0].entity_id})`;
    } else if (sensors.length > 1) {
      detail = `Integration loaded (${sensors.length} sensors)`;
    }
  } else {
    onEnergyPrices?.([], config.body.time_zone, undefined, undefined, false);
  }

  return {
    ...meta,
    status: "ok",
    label: "Installed",
    detail,
  };
}

function pvHelperSlugs(selfSlug) {
  const slugs = [];
  if (typeof selfSlug === "string" && selfSlug.endsWith("_superstroom")) {
    const prefix = selfSlug.slice(0, -"_superstroom".length);
    slugs.push(`${prefix}_pv-curtailment`);
  }
  for (const fallback of PV_HELPER_DEFAULT_SLUGS) {
    if (!slugs.includes(fallback)) slugs.push(fallback);
  }
  return slugs;
}

export async function checkDependencies(options = {}) {
  const token = options.token ?? process.env.SUPERVISOR_TOKEN ?? "";
  const supervisorUrl = (
    options.supervisorUrl ??
    process.env.SUPERVISOR_URL ??
    DEFAULT_SUPERVISOR_URL
  ).replace(/\/+$/, "");
  const timeoutMs =
    options.timeoutMs ??
    (Number(process.env.HA_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());

  const dependencies = [
    {
      id: "evcc",
      name: "evcc",
      kind: "app",
      href: "https://github.com/evcc-io/hassio-addon",
    },
    {
      id: "epexpredictor",
      name: "EpexPredictor",
      kind: "integration",
      href: "https://github.com/b3nn0/EpexPredictor",
    },
    {
      id: "pv-curtailment",
      name: "Superstroom PV Curtailment",
      kind: "app",
      href: "https://github.com/superstroom/homeassistant-apps",
    },
    ...BLUEPRINTS.map(blueprintDependency),
  ];

  if (!token) {
    return {
      checkedAt: now().toISOString(),
      supervisorAvailable: false,
      note: "Supervisor API token is unavailable outside Home Assistant.",
      checks: dependencies.map((dep) => ({
        ...dep,
        status: "unknown",
        label: "Unavailable",
        detail:
          "Run inside Home Assistant to check apps, integrations, and blueprints.",
      })),
    };
  }

  const selfInfo = await fetchJson(
    fetchImpl,
    `${supervisorUrl}/addons/self/info`,
    token,
    timeoutMs,
    "Home Assistant Supervisor",
  );
  const selfSlug = selfInfo.ok ? selfInfo.body?.data?.slug : null;

  const [evcc, epexPredictor, pvHelper, blueprints] = await Promise.all([
    probeSupervisorApp({
      fetchImpl,
      supervisorUrl,
      token,
      timeoutMs,
      slugs: EVCC_SLUGS,
      missingDetail: "Install the evcc app from evcc-io/hassio-addon.",
      meta: dependencies[0],
    }),
    checkEpexPredictor({
      fetchImpl,
      supervisorUrl,
      token,
      timeoutMs,
      onEnergyPrices: options.onEnergyPrices,
      registryIds: options.registryIds ?? epexRegistryIds,
      configuredSensor: options.configuredSensor,
    }),
    probeSupervisorApp({
      fetchImpl,
      supervisorUrl,
      token,
      timeoutMs,
      slugs: pvHelperSlugs(selfSlug),
      missingDetail:
        "Install Superstroom PV Curtailment from the Superstroom app repository.",
      meta: dependencies[2],
    }),
    checkBlueprints(options.blueprintCommand ?? energyCommand, {
      supervisorUrl,
      token,
      timeoutMs,
    }),
  ]);

  return {
    checkedAt: now().toISOString(),
    supervisorAvailable: true,
    checks: [evcc, epexPredictor, pvHelper, ...blueprints],
  };
}
