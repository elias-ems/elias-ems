import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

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
const assets = new Map([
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

export function handleRequest(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }

  const path = request.url.split("?")[0];
  const asset = assets.get(path);
  if (asset) {
    const [type, content] = asset;
    response.writeHead(200, { "Content-Type": type }).end(content);
    return;
  }

  const page = pages.get(path);
  const links = Array.from(pages, ([href, label]) => {
    const current = href === path ? ' aria-current="page"' : "";
    return `<a href=".${href}"${current}>${label}</a>`;
  }).join("");

  response.writeHead(page ? 200 : 404, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-cache",
  });
  response.end(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <title>${page ? `${page} · ` : ""}Elias EMS</title>
  <link rel="icon" href="./icon.svg" type="image/svg+xml">
  <link rel="stylesheet" href=".${stylesheetPath}">
</head>
<body>
  <header class="app-header">
    <img class="app-header-logo" src="./logo.svg" alt="Elias EMS" width="128" height="32">
    <img class="app-header-icon" src="./icon.svg" alt="Elias EMS" width="24" height="24">
    <span class="app-header-title" aria-hidden="true">Elias EMS</span>
    <nav aria-label="Main">${links}</nav>
  </header>
  <main><h1>${page ? "Hello world" : "Page not found"}</h1></main>
</body>
</html>`);
}

if (import.meta.main) {
  createServer(handleRequest).listen(
    Number(process.env.PORT ?? 3000),
    "0.0.0.0",
  );
}
