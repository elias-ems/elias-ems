import HomeOverview from "@ui/HomeOverview";
import { PriceTrend } from "@ui/PriceTrend";
import { useEffect, useRef, useState } from "react";
import { useHref } from "react-router";
import { forecastWindow } from "../../../../libs/energy-prices/forecast-window.mjs";
import { usePolledJson } from "../lib/json-fetch";
import type {
  ForecastNavigation,
  HomePriceForecast,
} from "../lib/price-forecast";
import AppPageLink from "./AppPageLink";
import ForecastChart from "./ForecastChart";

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
  const endpoint = useHref(forecastPath);
  const request = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<{
    search: string;
    forecast: HomePriceForecast;
  }>();
  const [pending, setPending] = useState<ForecastNavigation>();
  const [failed, setFailed] = useState(false);
  const currentSearch = selected?.search ?? "";
  const polled = usePolledJson<HomePriceForecast>(
    forecastPath + currentSearch,
    {
      intervalMs: 60_000,
      leading: false,
    },
  );
  const forecast = polled.data ?? selected?.forecast ?? initialForecast;

  useEffect(() => () => request.current?.abort(), []);

  async function changeDay(href: string) {
    const navigation = forecast.navigation;
    if (!navigation) return;
    const search = href === "./" ? "" : href;

    request.current?.abort();
    request.current = null;
    setFailed(false);
    if (search === currentSearch) {
      setPending(undefined);
      return;
    }

    const day = new URLSearchParams(search).get("forecast");
    setPending(
      forecastWindow(
        navigation.today,
        navigation.lastDay,
        navigation.timeZone,
        day,
      ),
    );
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch(endpoint + search, {
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Forecast request failed");
      const nextForecast: HomePriceForecast = await response.json();
      if (!controller.signal.aborted)
        setSelected({ search, forecast: nextForecast });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (request.current === controller) {
        request.current = null;
        setPending(undefined);
      }
    }
  }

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
      <ForecastChart
        forecast={forecast}
        pending={pending}
        onDayChange={changeDay}
        failing={polled.failing}
        failedDayChange={failed}
        storageKey="elias-ems-pv-curtailment.price-type"
      />
    </>
  );
}
