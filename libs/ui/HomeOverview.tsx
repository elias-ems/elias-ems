import type { ReactNode } from "react";
import { PricesUnavailable } from "./PriceTrend";
import TitledCard from "./TitledCard";

export default function HomeOverview({
  prices,
  ready,
  total,
  children,
}: {
  prices: ReactNode;
  ready: number;
  total: number;
  children: ReactNode;
}) {
  return (
    <div className="home-overview">
      <div>
        <div className="card-header">
          <h2>Prices</h2>
        </div>
        {prices || <PricesUnavailable />}
      </div>
      <TitledCard title="Health">
        <p>
          {total ? (
            <>
              <strong>{ready} of {total}</strong> checks passed
            </>
          ) : (
            "Checks unavailable"
          )}
        </p>
        {children}
      </TitledCard>
    </div>
  );
}
