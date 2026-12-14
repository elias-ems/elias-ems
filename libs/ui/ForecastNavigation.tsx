import type { MouseEvent } from "react";
import { useHref } from "react-router";

type Navigation = {
  label?: string;
  window: { previous?: string | null; next?: string | null };
} & (
  | { onNavigate: (event: MouseEvent<HTMLAnchorElement>, href: string) => void }
  | { onDayChange: (href: string) => void }
);

export function ForecastNavigation(props: Navigation) {
  return (
    <nav className="price-window" aria-label={props.label ?? "Forecast window"}>
      {(["previous", "next"] as const).map((direction) => (
        <DayArrow key={direction} direction={direction} {...props} />
      ))}
    </nav>
  );
}

function DayArrow(props: Navigation & { direction: "previous" | "next" }) {
  const { direction } = props;
  const href = props.window[direction];
  const target = useHref(href === "./" ? "/" : href ?? ".");
  const previous = direction === "previous";
  const label = previous ? "Previous day" : "Next day";
  const icon = (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={previous ? "M15 5l-7 7 7 7" : "m9 5 7 7-7 7"} />
    </svg>
  );
  if ("onNavigate" in props) {
    return (
      <a
        className="price-arrow"
        data-direction={direction}
        aria-label={label}
        href={href ? target : undefined}
        aria-disabled={!href || undefined}
        role={href ? undefined : "link"}
        onClick={href ? (event) => props.onNavigate(event, href) : undefined}
      >
        {icon}
      </a>
    );
  }
  return (
    <button
      type="button"
      className="price-arrow"
      aria-label={label}
      aria-disabled={!href || undefined}
      tabIndex={href ? undefined : -1}
      onClick={href ? () => props.onDayChange(href) : undefined}
    >
      {icon}
    </button>
  );
}
