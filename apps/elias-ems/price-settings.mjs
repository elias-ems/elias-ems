import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function isSensorId(id) {
  return (
    typeof id === "string" &&
    id.length <= 255 &&
    /^sensor\.[a-z0-9_]+$/.test(id)
  );
}

export function priceSettings(
  dataDir = process.env.ELIAS_EMS_DATA_DIR ?? "/data/elias-ems",
) {
  const file = join(dataDir, "price-settings.json");
  const evccFile = join(dataDir, "evcc-settings.json");
  async function writeSettings(destination, settings) {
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
    async read() {
      try {
        const { entityId } = JSON.parse(await readFile(file, "utf8"));
        return isSensorId(entityId) ? entityId : "";
      } catch (error) {
        if (error.code === "ENOENT") return "";
        throw error;
      }
    },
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
    save(entityId) {
      return writeSettings(file, { entityId });
    },
    async readEvccAddress() {
      try {
        const { address } = JSON.parse(await readFile(evccFile, "utf8"));
        return typeof address === "string" ? address : "";
      } catch (error) {
        if (error.code === "ENOENT") return "";
        throw error;
      }
    },
    saveEvccAddress(address) {
      return writeSettings(evccFile, { address });
    },
  };
}

export async function epexRegistryIds(options) {
  const entries = await energyCommand(options, {
    type: "config/entity_registry/list",
  });
  return Array.isArray(entries)
    ? new Set(
        entries
          .filter(
            (entry) =>
              entry.platform === "epexpredictor" &&
              !entry.disabled_by &&
              isSensorId(entry.entity_id),
          )
          .map((entry) => entry.entity_id),
      )
    : null;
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
