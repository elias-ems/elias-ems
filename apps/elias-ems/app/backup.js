import { evccAddress } from "../../../libs/energy-prices/evcc.mjs";
import { isSensorId } from "../../../libs/home-assistant/entities.mjs";

export function exportBackup({ entityId, evccUrl }) {
  return JSON.stringify({ format: "ems-settings", version: 1, entityId, evccUrl }, null, 2);
}

export function parseBackup(text) {
  try {
    const { format, version, entityId, evccUrl } = JSON.parse(text);
    if (format !== "ems-settings" || version !== 1) return null;
    if (entityId !== "" && !isSensorId(entityId)) return null;
    const address = evccUrl === "" ? "" : evccAddress(evccUrl);
    if (address === null) return null;
    return { entityId, evccUrl: address };
  } catch {
    return null;
  }
}
