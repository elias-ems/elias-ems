// Each app supplies its own React Router adapter and compiled build.
export function ingressHandler({ build, createRequestHandler, getLoadContext }) {
  // Match the browser URL after Supervisor strips the per-session prefix.
  const handlers = new Map();
  function handlerFor(ingressPath, forwardedHost) {
    const key = `${ingressPath}\n${forwardedHost}`;
    if (!handlers.has(key)) {
      handlers.set(
        key,
        createRequestHandler({
          build: ingressPath
            ? buildForIngress(build, ingressPath, forwardedHost)
            : build,
          getLoadContext,
        }),
      );
    }
    return handlers.get(key);
  }

  return (req, res, next) => {
    const ingressPath = String(req.headers["x-ingress-path"] || "").replace(
      /\/+$/,
      "",
    );
    let forwardedHost = "";
    if (ingressPath) {
      // Only the ingress proxy can reach the add-on in Home Assistant.
      forwardedHost = String(req.headers["x-forwarded-host"] || "")
        .split(",")[0]
        .trim();
      req.url = ingressPath + req.url;
      req.originalUrl = ingressPath + req.originalUrl;
      warnOnUnmatchedOrigin(req, forwardedHost);
    }
    return handlerFor(ingressPath, forwardedHost)(req, res, next);
  };
}

// Vite emits absolute manifest URLs. Supervisor needs them under the basename.
function buildForIngress(build, ingressPath, forwardedHost) {
  const prefix = (url) => (typeof url === "string" && url.startsWith("/") ? ingressPath + url : url);
  const prefixModule = (module) => ({
    ...module,
    module: prefix(module.module),
    clientActionModule: prefix(module.clientActionModule),
    clientLoaderModule: prefix(module.clientLoaderModule),
    clientMiddlewareModule: prefix(module.clientMiddlewareModule),
    hydrateFallbackModule: prefix(module.hydrateFallbackModule),
    imports: module.imports?.map(prefix),
    css: module.css?.map(prefix),
  });
  return {
    ...build,
    allowedActionOrigins: forwardedHost ? [forwardedHost] : [],
    // Home Assistant requires the trailing slash on the ingress root link.
    basename: `${ingressPath}/`,
    publicPath: prefix(build.publicPath),
    assets: {
      ...build.assets,
      url: prefix(build.assets.url),
      entry: prefixModule(build.assets.entry),
      routes: Object.fromEntries(
        Object.entries(build.assets.routes).map(([id, route]) => [
          id,
          prefixModule(route),
        ]),
      ),
    },
  };
}

// Report each mismatch once. React Router enforces the origin check.
const reportedOriginMismatches = new Set();

function warnOnUnmatchedOrigin(req, forwardedHost) {
  if (req.method === "GET" || req.method === "HEAD") return;

  const origin = req.headers.origin;
  if (!origin || origin === "null") return;

  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    return;
  }

  const host = String(req.headers.host || "");
  if (originHost === host || originHost === forwardedHost) return;

  const key = `${originHost}|${host}|${forwardedHost}`;
  if (reportedOriginMismatches.has(key)) return;
  reportedOriginMismatches.add(key);

  console.warn(
    `Refusing an action: the browser posted from "${originHost}", but this request arrived with Host "${host}" and ` +
      (forwardedHost
        ? `X-Forwarded-Host "${forwardedHost}"`
        : "no X-Forwarded-Host") +
      '. React Router rejects that as cross-origin, which the page shows as "Unexpected Server Error". ' +
      "Every page still loads; only saving fails. Please report these three values.",
  );
}
