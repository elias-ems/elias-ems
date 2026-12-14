import {
  Suspense,
  useEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Await, useRevalidator } from "react-router";
import HomeOverview from "./HomeOverview";
import { CardError } from "./CardError";
import { ForecastSkeleton } from "./ForecastSkeleton";
import { ChartSvg } from "./PricePlot";
import { PricesUnavailable, PriceTrend, TrendSkeleton } from "./PriceTrend";
import TitledCard from "./TitledCard";

type TrendProps = ComponentProps<typeof PriceTrend>;
type Trend = TrendProps["trend"] | undefined;

function LoadingPrices() {
  return (
    <div className="price-trend" role="status">
      <div className="trend-rates" aria-hidden="true">
        <span className="trend-rate-placeholder" />
        <span className="trend-rate-placeholder" />
      </div>
      <div className="trend-navigation">Loading prices…</div>
      <TrendSkeleton />
    </div>
  );
}

export function HomePrices({
  trend,
  ...props
}: Omit<TrendProps, "trend"> & {
  trend: Promise<Trend> | Trend;
}) {
  return (
    <Suspense fallback={<LoadingPrices />}>
      <Await resolve={trend} errorElement={<PricesUnavailable />}>
        {(data) =>
          data ? <PriceTrend {...props} trend={data} /> : <PricesUnavailable />
        }
      </Await>
    </Suspense>
  );
}

function LoadingEnergy({
  title,
  className,
}: {
  title: string;
  className?: string;
}) {
  return (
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
    <Suspense fallback={<LoadingEnergy title={title} className={className} />}>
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

// Home Assistant hides its iframe until the entire document has loaded.
export function isIngressDocument(request: Request) {
  return (
    request.headers.has("X-Ingress-Path") &&
    request.headers.get("Accept")?.includes("text/html")
  );
}

export function HomeSkeleton({ energy = false }: { energy?: boolean }) {
  const { revalidate } = useRevalidator();
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void revalidate();
  }, [revalidate]);

  return (
    <>
      <HomeOverview prices={<LoadingPrices />} health="Checking health…" />
      {energy && <LoadingEnergy title="Energy" className="energy-prices" />}
    </>
  );
}
