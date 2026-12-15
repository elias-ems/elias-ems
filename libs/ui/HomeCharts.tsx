import { useIngressData } from "./ingress";
import {
  Suspense,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { chartCache, type ChartDay } from "./chartCache";
import { Await, useHref, useLocation } from "react-router";
import HomeOverview from "./HomeOverview";
import { CardError } from "./CardError";
import { ForecastSkeleton } from "./ForecastSkeleton";
import { ChartSvg } from "./PricePlot";
import { ForecastNavigation } from "./ForecastNavigation";
import { PricesUnavailable, PriceTrend, TrendSkeleton, usePriceSelection } from "./PriceTrend";
import TitledCard from "./TitledCard";

type TrendProps = ComponentProps<typeof PriceTrend>;
type Trend = TrendProps["trend"] | undefined;

function ChartPreview<T extends ChartDay>({
  endpoint,
  chart,
  fallback,
  children,
}: {
  endpoint: string;
  chart: "prices" | "energy";
  fallback: ReactNode;
  children: (data: T) => ReactNode;
}) {
  const url = useHref(endpoint);
  const { search } = useLocation();
  const day =
    chart === "energy" ? new URLSearchParams(search).get("forecast") : null;
  const [cached, setCached] = useState<T>();
  useLayoutEffect(() => {
    setCached(chartCache<T>(url, chart).read(day));
  }, [url, chart, day]);
  if (!cached) return fallback;
  if (chart === "prices") return children(cached);
  return (
    <div inert aria-busy="true">
      {children(cached)}
    </div>
  );
}

function FreshChart<T extends ChartDay>({
  endpoint,
  chart,
  data,
  children,
}: {
  endpoint: string;
  chart: "prices" | "energy";
  data: T;
  children: (data: T) => ReactNode;
}) {
  const url = useHref(endpoint);
  useEffect(() => {
    chartCache<T>(url, chart).write(data);
  }, [url, chart, data]);
  return children(data);
}

function LoadingPrices() {
  const { requested, setTarget } = usePriceSelection();
  const today = requested === "./";
  return (
    <div className="price-trend" role="status">
      <div className="trend-rates" aria-hidden="true">
        <span className="trend-rate-placeholder" />
        <span className="trend-rate-placeholder" />
      </div>
      <div className="trend-navigation">
        <span>{today ? "Today" : "Tomorrow"} · Loading…</span>
        <ForecastNavigation
          label="Price trend"
          window={today ? { next: "tomorrow" } : { previous: "./" }}
          onDayChange={setTarget}
        />
      </div>
      <TrendSkeleton />
    </div>
  );
}

export function HomePrices({
  trend,
  ...props
}: Omit<TrendProps, "trend"> & {
  trend: Promise<Trend> | Trend | null;
}) {
  const render = (data: TrendProps["trend"]) => (
    <PriceTrend {...props} trend={data} />
  );
  const fallback = (
    <ChartPreview
      endpoint={props.endpoint}
      chart="prices"
      fallback={<LoadingPrices />}
    >
      {render}
    </ChartPreview>
  );
  if (trend === null) return fallback;
  return (
    <Suspense fallback={fallback}>
      <Await resolve={trend} errorElement={<PricesUnavailable />}>
        {(data) =>
          data ? (
            <FreshChart endpoint={props.endpoint} chart="prices" data={data}>
              {render}
            </FreshChart>
          ) : (
            <PricesUnavailable />
          )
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

export function HomeEnergy<T extends ChartDay>({
  title,
  className,
  forecast,
  children,
}: {
  title: string;
  className?: string;
  forecast: Promise<T> | T | null;
  children: (data: T) => ReactNode;
}) {
  const endpoint = "/api/energy-forecast";
  const fallback = (
    <ChartPreview
      endpoint={endpoint}
      chart="energy"
      fallback={<LoadingEnergy title={title} className={className} />}
    >
      {children}
    </ChartPreview>
  );
  if (forecast === null) return fallback;
  return (
    <Suspense fallback={fallback}>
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
        {(data) => (
          <FreshChart endpoint={endpoint} chart="energy" data={data}>
            {children}
          </FreshChart>
        )}
      </Await>
    </Suspense>
  );
}

export function HomeSkeleton({ endpoint, variant }: Omit<TrendProps, "trend">) {
  useIngressData(true);

  return (
    <HomeOverview
      prices={<HomePrices endpoint={endpoint} variant={variant} trend={null} />}
      health="Checking health…"
    />
  );
}
