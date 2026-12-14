import { Suspense, type ComponentProps, type ReactNode } from "react";
import { Await } from "react-router";
import { CardError } from "./CardError";
import { ForecastSkeleton } from "./ForecastSkeleton";
import { ChartSvg } from "./PricePlot";
import { PricesUnavailable, PriceTrend, TrendSkeleton } from "./PriceTrend";
import TitledCard from "./TitledCard";

type TrendProps = ComponentProps<typeof PriceTrend>;
type Trend = TrendProps["trend"] | undefined;

export function HomePrices({
  trend,
  ...props
}: Omit<TrendProps, "trend"> & {
  trend: Promise<Trend> | Trend;
}) {
  return (
    <Suspense
      fallback={
        <div className="price-trend" role="status">
          <div className="trend-rates" aria-hidden="true">
            <span className="trend-rate-placeholder" />
            <span className="trend-rate-placeholder" />
          </div>
          <div className="trend-navigation">Loading prices…</div>
          <TrendSkeleton />
        </div>
      }
    >
      <Await resolve={trend} errorElement={<PricesUnavailable />}>
        {(data) =>
          data ? <PriceTrend {...props} trend={data} /> : <PricesUnavailable />
        }
      </Await>
    </Suspense>
  );
}

export function HomeEnergy<T>({
  title,
  className,
  forecast,
  children,
}: {
  title: string;
  className?: string;
  forecast: Promise<T> | T;
  children: (data: T) => ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <TitledCard title={title} className={className}>
          <div className="forecast-loading" role="status">
            Loading {title.toLowerCase()}…
          </div>
          <div className="price-chart-plot">
            <ChartSvg label="Loading forecast">
              <ForecastSkeleton
                ranges={[{ start: 0, end: 100 }]}
                x={(x) => x}
                samples={[]}
              />
            </ChartSvg>
          </div>
        </TitledCard>
      }
    >
      <Await
        resolve={forecast}
        errorElement={
          <TitledCard title={title} className={className}>
            <CardError>
              Could not load the forecast. Reload to try again.
            </CardError>
          </TitledCard>
        }
      >
        {children}
      </Await>
    </Suspense>
  );
}
