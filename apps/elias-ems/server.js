import { createRequestHandler } from "@react-router/express";
import express from "express";
import { fileURLToPath } from "node:url";
import * as build from "./build/server/index.js";

import { RouterContextProvider } from "react-router";

export function createApp(options) {
  const app = express();
  const preview = options
    ? build.entry.module.createPreview(options)
    : undefined;
  const getLoadContext = () => {
    const context = new RouterContextProvider();
    if (preview) context.set(build.entry.module.previewContext, preview);
    return context;
  };

  app.use(
    "/assets",
    express.static(
      fileURLToPath(new URL("./build/client/assets", import.meta.url)),
      {
        immutable: true,
        maxAge: "1y",
      },
    ),
  );
  app.use(
    express.static(fileURLToPath(new URL("./build/client", import.meta.url)), {
      maxAge: "1h",
    }),
  );

  // Match the browser URL after Supervisor strips the per-session prefix.
  const handlers = new Map();
  function handlerFor(ingressPath, forwardedHost) {
    const key = `${ingressPath}\n${forwardedHost}`;
    if (!handlers.has(key)) {
      handlers.set(
        key,
        createRequestHandler({
          build: ingressPath
            ? buildForIngress(ingressPath, forwardedHost)
            : build,
          getLoadContext,
        }),
      );
    }
    return handlers.get(key);
  }

  app.use((req, res, next) => {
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
    }
    return handlerFor(ingressPath, forwardedHost)(req, res, next);
  });

  return app;
}

// Vite emits absolute manifest URLs. Supervisor needs them under the basename.
function buildForIngress(ingressPath, forwardedHost) {
  const prefix = (url) => (url?.startsWith("/") ? ingressPath + url : url);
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

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST || "0.0.0.0";
  createApp().listen(port, host, () => {
    console.log(`Server listening on http://${host}:${port}`);
  });
}
