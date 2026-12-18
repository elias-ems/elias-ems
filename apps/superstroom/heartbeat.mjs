import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const hour = 60 * 60 * 1000;

export function heartbeat({
  dataDir = process.env.SUPERSTROOM_DATA_DIR ?? "/data/superstroom",
  send = fetch,
  schedule = setTimeout,
} = {}) {
  const file = join(dataDir, "heartbeat.key");
  let key;
  let timer;
  let busy = false;
  let status = "Not linked";

  async function post(path, credential) {
    return send("https://app.superstroom.com/api/ems/" + path, {
      method: "POST",
      redirect: "error",
      headers: { Authorization: "Bearer " + credential },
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

  return {
    snapshot: () => ({ linked: Boolean(key), status }),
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
    async change(code, disconnect) {
      if (busy) return "A change is already in progress.";
      busy = true;
      try {
        if (disconnect) {
          await rm(file, { force: true });
          clearTimeout(timer);
          key = undefined;
          status = "Not linked";
          return "Disconnected locally. Unlink in the web app to revoke access.";
        }
        if (key) return "Disconnect first.";
        if (!/^[\w-]{24}$/.test(code)) return "Enter a valid pairing code.";
        await mkdir(dataDir, { recursive: true });
        const response = await post("pair", code);
        if (response.status === 401)
          return "Invalid or expired code. Generate a new one.";
        if (!response.ok) return "Could not connect. Try again.";
        const { token } = await response.json();
        if (typeof token !== "string" || !/^[\w-]{43}$/.test(token))
          throw new Error();
        await writeFile(file + ".tmp", token, { mode: 0o600 });
        await rename(file + ".tmp", file);
        key = token;
        status = "Sending heartbeat…";
        void beat();
        return "Linked";
      } catch {
        return "Could not update the link. Check the household in the web app.";
      } finally {
        busy = false;
      }
    },
  };
}
