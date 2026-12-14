import HomeOverview from "@ui/HomeOverview";
import { PriceTrend } from "@ui/PriceTrend";
import { usePolledJson } from "../lib/json-fetch";
import type { HomePriceForecast } from "../lib/price-forecast";
import AppPageLink from "./AppPageLink";

const forecastPath = "/api/price-forecast";

export default function HomeForecast({
  initialForecast,
  ready,
  total,
}: {
  initialForecast: HomePriceForecast;
  ready: number;
  total: number;
}) {
  const polled = usePolledJson<HomePriceForecast>(forecastPath, {
    intervalMs: 60_000,
    leading: false,
  });
  const forecast = polled.data ?? initialForecast;

  return (
    <>
      <HomeOverview
        prices={
          forecast.trend && (
            <PriceTrend
              endpoint={forecastPath}
              variant="tariff"
              trend={forecast.trend}
            />
          )
        }
        ready={ready}
        total={total}
      >
        <AppPageLink to="/health">View health</AppPageLink>
      </HomeOverview>
      {polled.failing && <p role="alert">Price chart could not refresh.</p>}
    </>
  );
}
