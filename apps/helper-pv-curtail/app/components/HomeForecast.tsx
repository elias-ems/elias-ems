import { HomePrices } from "@ui/HomeCharts";
import HomeOverview, { CheckCount } from "@ui/HomeOverview";
import { usePolledJson } from "../lib/json-fetch";
import type { HomePriceForecast } from "../lib/price-forecast";
import AppPageLink from "./AppPageLink";

const forecastPath = "/api/price-forecast";

export default function HomeForecast({
  initialTrend,
  ready,
  total,
}: {
  initialTrend: Promise<HomePriceForecast["trend"]>;
  ready: number;
  total: number;
}) {
  const polled = usePolledJson<HomePriceForecast>(forecastPath, {
    intervalMs: 60_000,
    leading: false,
  });

  return (
    <>
      <HomeOverview
        prices={
          <HomePrices
            endpoint={forecastPath}
            variant="tariff"
            trend={polled.data ? polled.data.trend : initialTrend}
          />
        }
        health={<CheckCount ready={ready} total={total} />}
      >
        <AppPageLink to="/health">View health</AppPageLink>
      </HomeOverview>
      {polled.failing && <p role="alert">Price chart could not refresh.</p>}
    </>
  );
}
