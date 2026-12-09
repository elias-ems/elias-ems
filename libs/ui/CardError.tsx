import type { ReactNode } from "react";
import "./card-error.css";

export function CardError({ children }: { children: ReactNode }) {
  return (
    <p className="card-error" role="status">
      <span className="card-error-icon" aria-hidden="true">!</span>
      <span>{children}</span>
    </p>
  );
}
