import {
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import "./price-plot.css";

export function timeScale(start: number, end: number) {
  return (time: number) => (100 * (time - start)) / (end - start);
}

type PlotSlot = {
  id: string;
  time: string;
  value?: string;
  detail: string;
  description?: string;
  label: string;
  className?: string;
  style: CSSProperties;
};

type PointerPosition = { clientX: number; clientY: number };

function positionTooltip(
  bubble: HTMLDivElement,
  anchor: Element,
  cursor?: PointerPosition,
) {
  const bounds = bubble.parentElement?.getBoundingClientRect();
  if (!bounds) return;
  const target = anchor.getBoundingClientRect();
  const x = (cursor?.clientX ?? target.left + target.width / 2) - bounds.left;
  const y = (cursor?.clientY ?? target.top + target.height / 2) - bounds.top;
  const { offsetWidth: width, offsetHeight: height } = bubble;
  const gap = 10;
  const left = x + gap + width <= bounds.width ? x + gap : x - gap - width;
  const top = y - gap >= height ? y - gap - height : y + gap;
  bubble.style.left = `${Math.max(0, Math.min(left, bounds.width - width))}px`;
  bubble.style.top = `${Math.max(0, Math.min(top, bounds.height - height))}px`;
}

export function PricePlot({
  slots,
  renderGraph,
  hoverScope,
  children,
}: {
  slots: PlotSlot[];
  renderGraph: (activeId: string | undefined) => ReactNode;
  children?: ReactNode;
  hoverScope?: string;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const pointer = useRef<PointerPosition>(undefined);
  const [hovered, setHovered] = useState<string>();
  const [previousScope, setPreviousScope] = useState(hoverScope);
  const [focused, setFocused] = useState<string>();
  const [keyboardSlot, setKeyboardSlot] = useState<string>();
  if (previousScope !== hoverScope) {
    setPreviousScope(hoverScope);
    setHovered(undefined);
  }

  const hoveredSlot = slots.find(({ id }) => id === hovered);
  const active = hoveredSlot ?? slots.find(({ id }) => id === focused);
  const activeId = active?.id;
  const followsPointer = Boolean(hoveredSlot);
  const tabStop = slots.find(({ id }) => id === keyboardSlot) ?? slots[0];

  function clearHover() {
    pointer.current = undefined;
    setHovered(undefined);
  }

  useLayoutEffect(() => {
    const root = plot.current;
    const bubble = tooltip.current;
    if (!root || !bubble || activeId === undefined) return;
    const anchor = root.querySelector(
      `[data-plot-slot="${CSS.escape(activeId)}"]`,
    );
    if (!anchor) return;
    const reposition = () =>
      positionTooltip(
        bubble,
        anchor,
        followsPointer ? pointer.current : undefined,
      );
    reposition();
    const observer = new ResizeObserver(reposition);
    observer.observe(root);
    observer.observe(bubble);
    return () => observer.disconnect();
  }, [activeId, followsPointer]);

  return (
    <div className="price-chart-plot" ref={plot} onPointerLeave={clearHover}>
      {renderGraph(activeId)}
      {slots.map((slot, index) => {
        function followPointer(event: PointerEvent<HTMLButtonElement>) {
          pointer.current = { clientX: event.clientX, clientY: event.clientY };
          if (hovered !== slot.id) setHovered(slot.id);
          if (activeId === slot.id && tooltip.current)
            positionTooltip(
              tooltip.current,
              event.currentTarget,
              pointer.current,
            );
        }

        return (
          <button
            key={slot.id}
            type="button"
            data-plot-slot={slot.id}
            className={`${slot.className ?? "price-chart-slot"}${activeId === slot.id ? " price-chart-active" : ""}`}
            tabIndex={tabStop === slot ? 0 : -1}
            aria-label={slot.label}
            aria-description={slot.description}
            style={slot.style}
            onPointerEnter={followPointer}
            onPointerMove={followPointer}
            onPointerLeave={clearHover}
            onClick={(event) => event.currentTarget.focus()}
            onFocus={() => {
              setKeyboardSlot(slot.id);
              setFocused(slot.id);
            }}
            onBlur={() => setFocused(undefined)}
            onKeyDown={(event) => {
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                return;
              event.preventDefault();
              clearHover();
              const next = index + (event.key === "ArrowLeft" ? -1 : 1);
              plot.current
                ?.querySelectorAll<HTMLButtonElement>("[data-plot-slot]")
                [next]?.focus();
            }}
          />
        );
      })}
      {children}
      <div
        ref={tooltip}
        className="price-chart-tooltip"
        aria-hidden="true"
        hidden={!active}
      >
        <span>{active?.time}</span>
        <strong>{active?.value}</strong>
        <span>{active?.detail}</span>
        <span>{active?.description}</span>
      </div>
    </div>
  );
}

export function ChartSvg({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      {children}
    </svg>
  );
}
