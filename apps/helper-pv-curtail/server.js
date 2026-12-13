import { createRequestHandler } from "@react-router/express";
import express from "express";
import { ingressHandler } from "../../libs/app-runtime/ingress.mjs";
import * as build from "./build/server/index.js";

const app = express();

app.use(
  "/assets",
  express.static("build/client/assets", { immutable: true, maxAge: "1y" }),
);
app.use(express.static("build/client", { maxAge: "1h" }));

app.use(ingressHandler({ build, createRequestHandler }));

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST || "0.0.0.0";
app.listen(port, host, () => {
  console.log(`Server listening on http://${host}:${port}`);
});
