import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

import { handleRequest } from "./server.mjs";

test("the preview and its assets work under a Supervisor ingress prefix", async (t) => {
  const prefix = "/api/hassio_ingress/mock-session/";
  const server = createServer((request, response) => {
    if (!request.url.startsWith(prefix)) {
      response.writeHead(404).end();
      return;
    }
    request.url = request.url.slice(prefix.length - 1);
    handleRequest(request, response);
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const home = new URL(prefix, `http://127.0.0.1:${server.address().port}`);

  let stylesheetHref;
  for (const [path, title] of [
    ["", "Home"],
    ["diagnostics", "Diagnostics"],
    ["settings", "Settings"],
  ]) {
    const url = new URL(path, home);
    const response = await fetch(url);
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-cache");
    stylesheetHref = html.match(/rel="stylesheet" href="([^"]+)"/)?.[1];
    assert.match(stylesheetHref, /style-[a-f0-9]{12}\.css$/);
    assert.match(html, /<h1>Hello world<\/h1>/);
    assert.match(html, new RegExp(`aria-current="page">${title}<`));

    for (const [, href] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      const linked = new URL(href, url);
      assert(linked.pathname.startsWith(prefix));
      const linkResponse = await fetch(linked, { method: "HEAD" });
      assert.equal(linkResponse.status, 200);
    }
  }

  const stylesheetUrl = new URL(stylesheetHref, home);
  const stylesheet = await (await fetch(stylesheetUrl)).text();
  const hash = createHash("sha256")
    .update(stylesheet)
    .digest("hex")
    .slice(0, 12);
  assert(stylesheetUrl.pathname.endsWith(`/style-${hash}.css`));
  const fonts = [...stylesheet.matchAll(/url\("([^"]+\.woff2)"\)/g)];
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
    405,
  );
});
