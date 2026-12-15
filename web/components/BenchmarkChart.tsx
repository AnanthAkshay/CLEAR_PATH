"use client";

import { scaleLinear } from "d3-scale";
import { motion } from "framer-motion";
import { useMemo, useState } from "react";
import { THREE_WAY } from "@/lib/results";

const EASE = [0.16, 1, 0.3, 1] as const;

const W = 720;
const H = 300;
const PAD = { top: 34, right: 30, bottom: 54, left: 56 };
const INNER_W = W - PAD.left - PAD.right;
const INNER_H = H - PAD.top - PAD.bottom;
const X = [0.16, 0.5, 0.84].map((fraction) => PAD.left + INNER_W * fraction);

interface Metric {
  key: "travel" | "stops" | "improvement";
  label: string;
  short: string;
  unit: string;
  max: number;
  better: "lower" | "higher";
  values: number[];
  format: (value: number) => string;
}

const METRICS: Metric[] = [
  {
    key: "travel",
    label: "AMBULANCE_TRAVEL_TIME_S",
    short: "Travel time",
    unit: "s",
    max: 110,
    better: "lower",
    values: THREE_WAY.map((row) => row.travelTimeS),
    format: (value) => value.toFixed(0),
  },
  {
    key: "stops",
    label: "AMBULANCE_STOPS",
    short: "Stops",
    unit: "stops",
    max: 3,
    better: "lower",
    values: THREE_WAY.map((row) => row.stops),
    format: (value) => value.toFixed(0),
  },
  {
    key: "improvement",
    label: "IMPROVEMENT_VS_BASELINE",
    short: "Improvement",
    unit: "%",
    max: 70,
    better: "higher",
    values: THREE_WAY.map((row) => row.improvementPct),
    format: (value) => value.toFixed(1),
  },
];

export function BenchmarkChart() {
  const [metricKey, setMetricKey] = useState<Metric["key"]>("travel");
  const [hover, setHover] = useState<number | null>(null);
  const metric = METRICS.find((entry) => entry.key === metricKey) ?? METRICS[0];

  const y = useMemo(() => {
    const scale = scaleLinear()
      .domain([0, metric.max])
      .range([PAD.top + INNER_H, PAD.top]);
    return metric.values.map((value) => scale(value));
  }, [metric]);

  const ticks = useMemo(() => [0, 0.25, 0.5, 0.75, 1].map((f) => metric.max * f), [metric]);

  function pick(clientX: number, element: SVGSVGElement) {
    const rect = element.getBoundingClientRect();
    const local = ((clientX - rect.left) / rect.width) * W;
    let nearest = 0;
    X.forEach((x, index) => {
      if (Math.abs(x - local) < Math.abs(X[nearest] - local)) nearest = index;
    });
    setHover(nearest);
  }

  const hoverRow = hover === null ? null : THREE_WAY[hover];
  const hoverValue = hover === null ? null : metric.values[hover];
  const baseline = metric.values[0];
  const hoverDelta =
    hoverValue === null || hover === 0
      ? null
      : hoverValue - baseline;

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
        <div className="flex flex-wrap gap-1">
          {METRICS.map((entry) => {
            const active = entry.key === metric.key;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => setMetricKey(entry.key)}
                aria-pressed={active}
                className={`mono-label border px-2.5 py-1.5 text-[0.52rem] transition-colors duration-500 ease-instrument ${
                  active
                    ? "border-emergency text-ink"
                    : "border-hairline text-muted hover:border-ink/40 hover:text-ink"
                }`}
              >
                {entry.label}
              </button>
            );
          })}
        </div>
        <span className="mono-label text-[0.52rem] text-ink">
          {metric.better === "lower" ? "LOWER IS BETTER" : "HIGHER IS BETTER"}
        </span>
      </div>

      <div className="relative mt-4">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full touch-none select-none"
          role="img"
          aria-label={`${metric.label} for baseline, rules and RL policies`}
          onPointerMove={(event) => pick(event.clientX, event.currentTarget)}
          onPointerLeave={() => setHover(null)}
        >
          {/* hairline grid + y ticks */}
          {ticks.map((tick) => {
            const ty = scaleLinear().domain([0, metric.max]).range([PAD.top + INNER_H, PAD.top])(tick);
            return (
              <g key={tick}>
                <line
                  x1={PAD.left}
                  x2={W - PAD.right}
                  y1={ty}
                  y2={ty}
                  stroke="var(--hairline)"
                  strokeWidth={1}
                />
                <text
                  x={PAD.left - 12}
                  y={ty + 3}
                  textAnchor="end"
                  fill="var(--muted)"
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                  letterSpacing="1"
                >
                  {metric.format(tick)}
                </text>
              </g>
            );
          })}

          {/* y axis hairline */}
          <line
            x1={PAD.left}
            x2={PAD.left}
            y1={PAD.top}
            y2={PAD.top + INNER_H}
            stroke="var(--hairline-strong)"
            strokeWidth={1}
          />
          {/* x axis hairline */}
          <line
            x1={PAD.left}
            x2={W - PAD.right}
            y1={PAD.top + INNER_H}
            y2={PAD.top + INNER_H}
            stroke="var(--hairline-strong)"
            strokeWidth={1}
          />

          {/* hover crosshair */}
          {hover !== null ? (
            <g>
              <line
                x1={X[hover]}
                x2={X[hover]}
                y1={PAD.top - 6}
                y2={PAD.top + INNER_H}
                stroke="var(--muted)"
                strokeWidth={1}
                strokeDasharray="2 4"
              />
              <circle cx={X[hover]} cy={y[hover]} r={9} fill="none" stroke="var(--text)" strokeWidth={1} opacity={0.35} />
            </g>
          ) : null}

          {/* morphing segments */}
          {[0, 1].map((index) => (
            <motion.line
              key={`segment-${index}`}
              x1={X[index]}
              x2={X[index + 1]}
              stroke={index === 1 ? "var(--signal)" : "var(--muted)"}
              strokeWidth={1.5}
              initial={false}
              animate={{ y1: y[index], y2: y[index + 1] }}
              transition={{ duration: 0.65, ease: EASE }}
            />
          ))}

          {/* markers + values */}
          {THREE_WAY.map((row, index) => (
            <g key={row.key}>
              <motion.circle
                cx={X[index]}
                initial={false}
                animate={{ cy: y[index] }}
                transition={{ duration: 0.65, ease: EASE }}
                r={index === 2 ? 5 : 4}
                fill="var(--bg)"
                stroke={index === 2 ? "var(--signal)" : "var(--text)"}
                strokeWidth={1.4}
              />
              <motion.text
                x={X[index]}
                initial={false}
                animate={{ y: y[index] - 16 }}
                transition={{ duration: 0.65, ease: EASE }}
                textAnchor="middle"
                fill={index === 2 ? "var(--signal)" : "var(--text)"}
                fontSize="13"
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="0.5"
              >
                {metric.format(metric.values[index])}
              </motion.text>
              <text
                x={X[index]}
                y={H - 28}
                textAnchor="middle"
                fill={hover === index ? "var(--text)" : "var(--muted)"}
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="1.4"
              >
                {row.short.toUpperCase()}
              </text>
              <text
                x={X[index]}
                y={H - 14}
                textAnchor="middle"
                fill="#5C626C"
                fontSize="8"
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="1"
              >
                {row.improvementPct > 0 ? `+${row.improvementPct.toFixed(1)}%` : "REFERENCE"}
              </text>
            </g>
          ))}
        </svg>

        {/* crosshair readout */}
        <div
          aria-live="polite"
          className={`pointer-events-none absolute right-0 top-0 border border-hairline bg-bg/95 px-3 py-2 font-mono text-[0.56rem] uppercase tracking-[0.14em] transition-opacity duration-300 ease-instrument ${
            hoverRow ? "opacity-100" : "opacity-0"
          }`}
        >
          <div className="text-muted">{hoverRow ? hoverRow.short : "—"}</div>
          <div className="mt-1 text-ink">
            {hoverValue === null ? "—" : metric.format(hoverValue)} {metric.unit}
          </div>
          <div className="mt-1 text-muted">
            {hoverDelta === null
              ? "BASELINE"
              : `${hoverDelta > 0 ? "+" : ""}${hoverDelta.toFixed(1)} ${metric.unit} VS BASE`}
          </div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
        <span className="mono-label text-[0.52rem]">
          {metric.label} / 3X3 GRID / 160 TICKS / SEED 42
        </span>
        <span className="mono-label text-[0.52rem]">HOVER FOR READOUT</span>
      </div>
    </div>
  );
}
