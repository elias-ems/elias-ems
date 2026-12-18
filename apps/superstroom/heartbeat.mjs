import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const hour = 60 * 60 * 1000;

export function heartbeat({
  dataDir = process.env.SUPERSTROOM_DATA_DIR ?? "/data/superstroom",
  send = fetch,
  schedule = setTimeout,
  slug = async () => {
    const response = await fetch("http://supervisor/addons/self/info", {
      headers: { Authorization: "Bearer " + process.env.SUPERVISOR_TOKEN },
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    return (await response.json()).data.slug;
  },
} = {}) {
  const file = join(dataDir, "heartbeat.key");
  let key;
  let timer;
  let busy = false;
  let pending;
  let status = "Not linked";

  async function post(path, credential, addon) {
    return send("https://app.superstroom.com/api/ems/" + path, {
      method: "POST",
      redirect: "error",
      headers: credential
        ? { Authorization: "Bearer " + credential }
        : { "X-EMS-Slug": addon },
      signal: AbortSignal.timeout(10000),
    });
  }

  async function beat() {
    const current = key;
    if (!current) return;
    let response;
    try {
      response = await post("heartbeat", current);
    } catch {
      // A network outage must not interrupt local energy management.
    }
    if (current !== key) return;
    if (response?.status === 401) {
      status = "Link revoked. Disconnect before pairing again.";
      return;
    }
    const ok = response?.status === 204;
    status = ok
      ? "Last heartbeat: " + new Date().toISOString()
      : "Heartbeat failed. Retrying in 5 minutes.";
    timer = schedule(beat, ok ? hour : 300000);
    timer.unref?.();
  }

  async function poll() {
    if (!pending) return;
    if (Date.now() >= pending.until) {
      pending = undefined;
      status = "Link expired. Try again.";
      return;
    }
    let response;
    try {
      response = await post("pair", pending.secret);
    } catch {
      // Retry transient network failures within the approval window.
    }
    if (
      !response ||
      response.status === 202 ||
      response.status === 429 ||
      response.status >= 500
    ) {
      timer = schedule(poll, 5000);
      timer.unref?.();
      return;
    }
    try {
      if (response.status !== 200) throw new Error();
      const { token } = await response.json();
      if (typeof token !== "string" || !/^[\w-]{43}$/.test(token))
        throw new Error();
      await writeFile(file + ".tmp", token, { mode: 0o600 });
      await rename(file + ".tmp", file);
      key = token;
      status = "Sending heartbeat…";
      void beat();
    } catch {
      status = "Link failed. Check your household and try again.";
    } finally {
      pending = undefined;
    }
  }

  return {
    snapshot: () => ({
      linked: Boolean(key),
      status,
      pending: Boolean(pending),
    }),
    async start() {
      try {
        key = (await readFile(file, "utf8")).trim();
        if (!/^[\w-]{43}$/.test(key)) throw new Error();
        status = "Sending heartbeat…";
        void beat();
      } catch (error) {
        key = undefined;
        if (error.code !== "ENOENT") status = "Could not read the saved link.";
      }
    },
    async change(disconnect) {
      if (busy || pending)
        return { message: "A connection is already in progress." };
      busy = true;
      try {
        if (disconnect) {
          await rm(file, { force: true });
          clearTimeout(timer);
          key = undefined;
          status = "Not linked";
          return {
            message:
              "Disconnected locally. Unlink in the web app to revoke access.",
          };
        }
        if (key) return { message: "Disconnect first." };
        await mkdir(dataDir, { recursive: true });
        const response = await post("start", null, await slug());
        if (!response.ok) throw new Error();
        const { id, secret } = await response.json();
        if (!/^[a-f0-9]{64}$/.test(id) || !/^[\w-]{43}$/.test(secret))
          throw new Error();
        pending = { secret, until: Date.now() + 600000 };
        status = "Waiting for approval · Reference " + id.slice(0, 8);
        void poll();
        return { location: "https://app.superstroom.com/connect?id=" + id };
      } catch {
        return { message: "Could not update the link. Try again." };
      } finally {
        busy = false;
      }
    },
  };
}
