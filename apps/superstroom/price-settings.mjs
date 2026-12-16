import { enabledEpexEntries } from "../../libs/energy-prices/epex.mjs";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isSensorId } from "../../libs/home-assistant/entities.mjs";

export { isSensorId };

export function priceSettings(
  dataDir = process.env.SUPERSTROOM_DATA_DIR ?? "/data/superstroom",
) {
  const file = join(dataDir, "price-settings.json");
  const evccFile = join(dataDir, "evcc-settings.json");
  const destination = join(dataDir, "settings.json");

  async function readJson(path) {
    try {
      return JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return undefined;
      throw error;
    }
  }

  async function snapshot() {
    const saved = await readJson(destination);
    if (saved) return saved;
    const [price, evcc] = await Promise.all([readJson(file), readJson(evccFile)]);
    return {
      entityId: isSensorId(price?.entityId) ? price.entityId : "",
      evccUrl: typeof evcc?.address === "string" ? evcc.address : "",
    };
  }

  let pending = Promise.resolve();
  function update(fields) {
    const next = pending.then(async () => {
      await writeSettings({ ...await snapshot(), ...fields });
    });
    pending = next.catch(() => {});
    return next;
  }

  async function writeSettings(settings) {
    await mkdir(dataDir, { recursive: true });
    const temporary = `${destination}.${randomUUID()}.tmp`;
    try {
      await writeFile(temporary, JSON.stringify(settings), { flag: "wx" });
      await rename(temporary, destination);
    } finally {
      await rm(temporary, { force: true });
    }
  }

  const setupMarker = join(dataDir, "setup-complete");
  return {
    snapshot,
    update,
    async setupComplete() {
      try {
        await readFile(setupMarker);
        return true;
      } catch (error) {
        if (error.code === "ENOENT") return false;
        throw error;
      }
    },
    async completeSetup() {
      await mkdir(dataDir, { recursive: true });
      try {
        await writeFile(setupMarker, "", { flag: "wx" });
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    },
  };
}

export async function epexRegistryIds(options) {
  const entries = await energyCommand(options, {
    type: "config/entity_registry/list",
  });
  const enabled = enabledEpexEntries(entries);
  return enabled && new Set(enabled.map((entry) => entry.entity_id).filter(isSensorId));
}

export function energyCommand(
  {
    supervisorUrl = process.env.SUPERVISOR_URL ?? "http://supervisor",
    token = process.env.SUPERVISOR_TOKEN,
    timeoutMs = Number(process.env.HA_TIMEOUT_MS) || 5000,
  },
  command,
) {
  if (!token) return Promise.resolve(null);
  supervisorUrl = supervisorUrl.replace(/\/+$/, "");
  const url = new URL(`${supervisorUrl}/core/websocket`);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    const timeout = setTimeout(() => finish(null), timeoutMs);
    let finished = false;
    function finish(result) {
      if (finished) return;
      finished = true;
      clearTimeout(timeout);
      socket.close();
      resolve(result);
    }
    socket.addEventListener("close", () => finish(null));
    socket.addEventListener("error", () => finish(null));
    socket.addEventListener("message", ({ data }) => {
      try {
        const message = JSON.parse(String(data));
        if (message.type === "auth_required") {
          socket.send(JSON.stringify({ type: "auth", access_token: token }));
        } else if (message.type === "auth_ok") {
          socket.send(JSON.stringify({ ...command, id: 1 }));
        } else if (message.type === "result" && message.id === 1) {
          finish(message.success ? message.result : null);
        } else if (message.type === "auth_invalid") {
          finish(null);
        }
      } catch {
        finish(null);
      }
    });
  });
}
