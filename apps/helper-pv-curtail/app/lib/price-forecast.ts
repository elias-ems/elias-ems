export type ForecastWindow = {
  start: number;
  tomorrow: number;
  end: number;
};

export type HomePriceForecast = {
  window: ForecastWindow;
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
