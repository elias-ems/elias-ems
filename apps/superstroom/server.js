import { ingressHandler } from "../../libs/app-runtime/ingress.mjs";
import { createRequestHandler } from "@react-router/express";
import express from "express";
import { fileURLToPath } from "node:url";
import * as build from "./build/server/index.js";

import { RouterContextProvider } from "react-router";

export function createApp(options) {
  return withRuntime(options ? build.entry.module.createPreview(options) : undefined);
}

function withRuntime(preview) {
  const app = express();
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

  app.use(ingressHandler({ build, createRequestHandler, getLoadContext }));
  return app;
}

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 3000);
  const host = process.env.HOST || "0.0.0.0";
  const runtime = build.entry.module.createPreview();
  await runtime.startHeartbeat();
  withRuntime(runtime).listen(port, host, () => {
    console.log(`Server listening on http://${host}:${port}`);
  });
}
