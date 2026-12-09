export type ForecastWindow = {
  start: number;
  tomorrow: number;
  end: number;
};

export type HomePriceForecast = {
  window: ForecastWindow;
  points: {
    start: number;
    end: number;
    market: number;
    import: number | null;
    export: number | null;
    verified: boolean;
    label: string;
  }[];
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
