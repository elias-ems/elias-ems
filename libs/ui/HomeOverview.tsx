import type { ReactNode } from "react";
import TitledCard from "./TitledCard";

export default function HomeOverview({
  prices,
  health,
  belowHealth,
  children,
}: {
  prices: ReactNode;
  health: ReactNode;
  belowHealth?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="home-overview">
      <div>
        <div className="card-header">
          <h2>Prices</h2>
        </div>
        {prices}
      </div>
      <div className="home-summary">
        <TitledCard title="Health">
          <p>{health}</p>
          {children}
        </TitledCard>
        {belowHealth}
      </div>
    </div>
  );
}

export function CheckCount({ ready, total }: { ready: number; total: number }) {
  return total ? (
    <>
      <strong>
        {ready} of {total}
      </strong>{" "}
      checks passed
    </>
  ) : (
    "Checks unavailable"
  );
}
