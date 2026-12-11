type TimeRange = { start: number; end: number };

export function unloadedRanges(window: TimeRange, loaded: TimeRange): TimeRange[] {
  const { start, end } = window;
  if (loaded.end <= start || loaded.start >= end) return [{ start, end }];
  const ranges = [];
  if (start < loaded.start) ranges.push({ start, end: loaded.start });
  if (end > loaded.end) ranges.push({ start: loaded.end, end });
  return ranges;
}

export function loadingForecastDays(
  { start, tomorrow, end, days }: TimeRange & { tomorrow?: number; days: string[] },
  ranges: TimeRange[],
) {
  return days.filter((_, index) => {
    const from = index === 0 ? start : tomorrow ?? start;
    const to = index === 0 ? tomorrow ?? end : end;
    return ranges.some((range) => range.start < to && range.end > from);
  });
}

const fallback = [0.28, 0.39, 0.32, 0.55, 0.69, 0.53, 0.42, 0.59, 0.75, 0.62, 0.49, 0.35];

export function ForecastSkeleton({
  ranges,
  x,
  samples,
}: {
  ranges: TimeRange[];
  x: (time: number) => number;
  samples: number[];
}) {
  if (!ranges.length) return null;
  const sampled = fallback.map((value, index) =>
    samples.length > 1
      ? samples[Math.round(index * (samples.length - 1) / (fallback.length - 1))]
      : value,
  );
  const low = Math.min(...sampled);
  const span = Math.max(...sampled) - low;
  const heights = span
    ? sampled.map((value) => 15 + (42 * (value - low)) / span)
    : fallback.map((value) => 65 * value);

  return ranges.map(({ start, end }) => {
    const left = x(start);
    const width = x(end) - left;
    const step = width / heights.length;
    return (
      <g key={start} className="price-chart-skeleton" aria-hidden="true">
        <rect className="price-skeleton-background" x={left} width={width} height="100" />
        {[25, 50, 75].map((y) => (
          <line key={y} x1={left} x2={left + width} y1={y} y2={y} vectorEffect="non-scaling-stroke" />
        ))}
        {heights.map((height, index) => (
          <rect
            key={left + index * step}
            className="price-skeleton-bar"
            x={left + (index + 0.16) * step}
            y={86 - height}
            width={step * 0.68}
            height={height}
          />
        ))}
        <path
          d={heights.map((height, index) =>
            `${index === 0 ? "M" : "L"}${left + (index + 0.5) * step},${75 - height}`,
          ).join(" ")}
          vectorEffect="non-scaling-stroke"
        />
      </g>
    );
  });
}
