import type { ReactNode } from "react";
import TitledCard from "./TitledCard";

export default function HomeOverview({
  prices,
  health,
  children,
}: {
  prices: ReactNode;
  health: ReactNode;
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
      <TitledCard title="Health">
        <p>{health}</p>
        {children}
      </TitledCard>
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
