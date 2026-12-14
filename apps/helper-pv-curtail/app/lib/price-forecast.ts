import type { forecastWindow } from "../../../../libs/energy-prices/forecast-window.mjs";

export type ForecastWindow = {
  start: number;
  tomorrow: number;
  end: number;
};

export type ForecastNavigation = ReturnType<typeof forecastWindow>;

export type HomePriceForecast = {
  trend?: ReturnType<
    typeof import("../../../../libs/energy-prices/trend.mjs").priceTrend
  >;
  window: ForecastWindow;
  navigation?: ForecastNavigation;
  points: TariffSeries["points"];
  marketSensor?: string;
  issue: string | null;
  tariffs?: { import: TariffSeries; export: TariffSeries };
  control?: {
    price: number | null;
    detail: string | null;
    validUntil: number | null;
    source: string;
  };
};

export type TariffSeries = {
  points: {
    start: number;
    end: number;
    price: number;
    verified: boolean;
    label: string;
  }[];
  issue: string | null;
};
