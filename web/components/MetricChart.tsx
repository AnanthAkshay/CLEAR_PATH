"use client";

import { scaleLinear } from "d3-scale";
import { area as d3Area, curveMonotoneX, line as d3Line } from "d3-shape";
import { useMemo, useRef, useState } from "react";

export interface ChartSeries {
  label: string;
  color: string;
  values: number[];
  dashed?: boolean;
}

/**
 * Hairline D3 line chart with a hover crosshair. Axes are 1px rules; no grids,
 * no fills except a very low-opacity area under the first series.
 */
export function MetricChart({
  series,
  height = 220,
  yLabel,
  xLabel,
  format = (value: number) => value.toFixed(0),
  showArea = true,
  zeroBased = false,
}: {
  series: ChartSeries[];
  height?: number;
  yLabel?: string;
  xLabel?: string;
  format?: (value: number) => string;
  showArea?: boolean;
  zeroBased?: boolean;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  const width = 800;
  const padding = { top: 16, right: 16, bottom: 28, left: 44 };

  const { x, y, paths, areas, points, ticks } = useMemo(() => {
    const maxLength = Math.max(1, ...series.map((entry) => entry.values.length));
    const allValues = series.flatMap((entry) => entry.values).filter((value) => Number.isFinite(value));
    const minValue = zeroBased ? 0 : Math.min(...(allValues.length ? allValues : [0]));
    const maxValue = Math.max(...(allValues.length ? allValues : [1]));
    const span = maxValue - minValue || 1;

    const xScale = scaleLinear()
      .domain([0, Math.max(1, maxLength - 1)])
      .range([padding.left, width - padding.right]);
    const yScale = scaleLinear()
      .domain([minValue - span * 0.06, maxValue + span * 0.08])
      .range([height - padding.bottom, padding.top]);

    const paths = series.map((entry) => {
      const generator = d3Line<number>()
        .x((_, index) => xScale(index))
        .y((value) => yScale(value))
        .curve(curveMonotoneX);
      return generator(entry.values) ?? "";
    });

    const areas = series.map((entry) => {
      const generator = d3Area<number>()
        .x((_, index) => xScale(index))
        .y0(height - padding.bottom)
        .y1((value) => yScale(value))
        .curve(curveMonotoneX);
      return generator(entry.values) ?? "";
    });

    const points = series.map((entry) =>
      entry.values.map((value, index) => ({ cx: xScale(index), cy: yScale(value) })),
    );

    const tickCount = 4;
    const ticks = Array.from({ length: tickCount + 1 }).map((_, index) => {
      const value = minValue - span * 0.06 + ((span * 1.14) / tickCount) * index;
      return { value, y: yScale(value) };
    });

    return { x: xScale, y: yScale, paths, areas, points, ticks };
  }, [series, height, zeroBased, padding.bottom, padding.left, padding.right, padding.top]);

  const maxLength = Math.max(1, ...series.map((entry) => entry.values.length));

  function handleMove(event: React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const relative = ((event.clientX - rect.left) / rect.width) * width;
    const index = Math.round(x.invert(relative));
    setHover(Math.max(0, Math.min(maxLength - 1, index)));
  }

  return (
    <div ref={frame} className="w-full">
      <div className="mb-3 flex flex-wrap items-center gap-4">
        {series.map((entry) => (
          <span key={entry.label} className="flex items-center gap-2">
            <span
              aria-hidden
              className="h-px w-4"
              style={{ background: entry.color, opacity: entry.dashed ? 0.55 : 1 }}
            />
            <span className="mono-label text-[0.6rem]">{entry.label}</span>
            {hover !== null && entry.values[hover] !== undefined ? (
              <span className="font-mono text-[0.66rem] text-ink">{format(entry.values[hover])}</span>
            ) : null}
          </span>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full touch-none select-none"
        style={{ height: "auto" }}
        role="img"
        aria-label={yLabel ? `${yLabel} chart` : "Metric chart"}
        onMouseMove={handleMove}
        onMouseLeave={() => setHover(null)}
      >
        <line
          x1={padding.left}
          x2={width - padding.right}
          y1={height - padding.bottom}
          y2={height - padding.bottom}
          stroke="var(--hairline)"
        />
        <line
          x1={padding.left}
          x2={padding.left}
          y1={padding.top}
          y2={height - padding.bottom}
          stroke="var(--hairline)"
        />
        {ticks.map((tick) => (
          <g key={tick.y}>
            <line
              x1={padding.left - 4}
              x2={padding.left}
              y1={tick.y}
              y2={tick.y}
              stroke="var(--hairline)"
            />
            <text
              x={padding.left - 8}
              y={tick.y + 3}
              textAnchor="end"
              fill="var(--muted)"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {format(tick.value)}
            </text>
          </g>
        ))}
        {showArea && areas[0] ? (
          <path d={areas[0]} fill={series[0].color} opacity={0.06} />
        ) : null}
        {paths.map((path, index) => (
          <path
            key={series[index].label}
            d={path}
            fill="none"
            stroke={series[index].color}
            strokeWidth={1.25}
            strokeDasharray={series[index].dashed ? "5 5" : undefined}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {hover !== null ? (
          <g>
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={padding.top}
              y2={height - padding.bottom}
              stroke="var(--text)"
              strokeOpacity={0.35}
              strokeDasharray="2 3"
            />
            {points.map((seriesPoints, seriesIndex) =>
              seriesPoints[hover] ? (
                <circle
                  key={series[seriesIndex].label}
                  cx={seriesPoints[hover].cx}
                  cy={seriesPoints[hover].cy}
                  r={2.6}
                  fill={series[seriesIndex].color}
                />
              ) : null,
            )}
            <text
              x={x(hover)}
              y={height - 8}
              textAnchor="middle"
              fill="var(--muted)"
              fontSize="9"
              fontFamily="JetBrains Mono, monospace"
            >
              {hover}
            </text>
          </g>
        ) : null}
        {xLabel ? (
          <text
            x={width - padding.right}
            y={height - 8}
            textAnchor="end"
            fill="var(--muted)"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="1.2"
          >
            {xLabel.toUpperCase()}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
