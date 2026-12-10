import { normalizePriceConfig, type PriceConfig } from "./prices";
import { readJson, writeJson } from "./store.server";

const FILE_NAME = "prices.json";

async function readStoredPrices(): Promise<Record<string, unknown>> {
  return (
    (await readJson<Record<string, unknown> | null>(FILE_NAME, null)) ?? {}
  );
}

export async function readPriceConfig(): Promise<PriceConfig> {
  return normalizePriceConfig(await readStoredPrices());
}

export async function hasConfirmedEvccFeedIn(): Promise<boolean> {
  const stored = await readStoredPrices();
  const { evccUrl } = normalizePriceConfig(stored);
  return Boolean(evccUrl && stored.confirmedEvccUrl === evccUrl);
}

export async function savePriceConfig(config: PriceConfig): Promise<void> {
  const { confirmedEvccUrl } = await readStoredPrices();
  await writeJson(FILE_NAME, {
    ...config,
    confirmedEvccUrl:
      confirmedEvccUrl === config.evccUrl ? confirmedEvccUrl : undefined,
  });
}

export async function confirmEvccFeedIn(config: PriceConfig): Promise<void> {
  await writeJson(FILE_NAME, { ...config, confirmedEvccUrl: config.evccUrl });
}
