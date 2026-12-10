import { evccAddress } from "../../../../libs/energy-prices/evcc.mjs";

export { evccAddress };

export type PriceConfig = { entityId?: string; evccUrl?: string };

export const DEFAULT_PRICE_CONFIG: PriceConfig = {};

export function isPriceEntityId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= 255 &&
    /^sensor\.[a-z0-9_]+$/.test(value)
  );
}

export function normalizePriceConfig(
  stored: Record<string, unknown> | null,
): PriceConfig {
  const entityId = stored?.entityId;
  const address = evccAddress(stored?.evccUrl);
  return {
    ...(isPriceEntityId(entityId) ? { entityId } : {}),
    ...(address ? { evccUrl: address } : {}),
  };
}

export function isPriceConfigured(config: PriceConfig): boolean {
  return Boolean(evccAddress(config.evccUrl));
}

export function missingPriceInputs(config: PriceConfig): (keyof PriceConfig)[] {
  return isPriceConfigured(config) ? [] : ["evccUrl"];
}

export type PriceErrors = Partial<Record<keyof PriceConfig, string>>;

export function parsePriceConfig(
  formData: FormData,
): { ok: true; config: PriceConfig } | { ok: false; errors: PriceErrors } {
  const entityId = String(formData.get("entityId") ?? "").trim();
  const evccUrl = String(formData.get("evccUrl") ?? "").trim();
  const errors: PriceErrors = {};
  if (entityId && !isPriceEntityId(entityId))
    errors.entityId = "Enter a Home Assistant sensor entity ID.";
  if (evccUrl && !evccAddress(evccUrl))
    errors.evccUrl = "Enter the HTTP or HTTPS address of EVCC.";
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, config: normalizePriceConfig({ entityId, evccUrl }) };
}
