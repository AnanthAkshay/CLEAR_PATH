"use client";

import {
  BLOCK_M,
  GRID_COLS,
  GRID_ROWS,
  hospitalPoint,
  junctionPoint,
  signalTone,
  toneColor,
  type Hospital,
  type Point,
} from "@/lib/scene";
import { useTheme } from "./ThemeProvider";

const HERO_PATH = ["j_0_0", "j_0_1", "j_0_2", "j_1_2", "j_2_2"];

/** Static isometric grid used on mobile, reduced motion, and before WebGL loads. */
export function SceneFallback({
  signals = {},
  ambulancePath,
  progress = 0.4,
  className = "",
  hospital = null,
}: {
  signals?: Record<string, string>;
  ambulancePath?: Point[];
  progress?: number;
  className?: string;
  hospital?: Hospital | null;
}) {
  const { theme } = useTheme();
  const isLight = theme === "light";
  const fadeBg = isLight ? "#F6F5F0" : "#0A0C0F";
  const lineStroke = isLight ? "rgba(17,20,26,0.14)" : "rgba(255,255,255,0.09)";
  const blockFill = isLight ? "#E2DFD7" : "#141821";
  const sigHex = isLight ? "#0D8A53" : "#2BE38A";
  const emgHex = isLight ? "#D9381E" : "#FF4D2E";

  const planned = Boolean(ambulancePath && ambulancePath.length > 1);
  const span = (GRID_COLS - 1) * BLOCK_M;
  const path = (ambulancePath && ambulancePath.length > 1
    ? ambulancePath
    : HERO_PATH.map((node) => junctionPoint(node)).filter((point): point is Point => point !== null)
  ).map((point) => ({
    x: 40 + (point.x / span) * 520,
    y: 40 + (point.y / span) * 330,
  }));

  const facility = hospitalPoint(hospital);
  const facilityScreen = facility
    ? { x: 40 + (facility.x / span) * 520, y: 40 + (facility.y / span) * 330 }
    : null;

  const segments = path.length - 1;
  const scaled = progress * segments;
  const index = Math.min(segments - 1, Math.max(0, Math.floor(scaled)));
  const local = Math.max(0, Math.min(1, scaled - index));
  const from = path[index];
  const to = path[index + 1] ?? from;

  return (
    <div className={`relative overflow-hidden ${className}`}>
      <svg viewBox="0 0 600 410" className="h-full w-full" role="img" aria-label="Isometric 6 by 6 signal grid with an emergency corridor">
        <defs>
          <linearGradient id="fallback-fade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fadeBg} stopOpacity="0" />
            <stop offset="100%" stopColor={fadeBg} stopOpacity="0.85" />
          </linearGradient>
        </defs>
        <g transform="translate(0 20) skewX(-16) scale(1 0.82)">
          {Array.from({ length: GRID_ROWS }).map((_, r) => (
            <line
              key={`r-${r}`}
              x1={40}
              x2={560}
              y1={20 + (r / (GRID_ROWS - 1)) * 320}
              y2={20 + (r / (GRID_ROWS - 1)) * 320}
              stroke={lineStroke}
            />
          ))}
          {Array.from({ length: GRID_COLS }).map((_, c) => (
            <line
              key={`c-${c}`}
              y1={20}
              y2={340}
              x1={40 + (c / (GRID_COLS - 1)) * 520}
              x2={40 + (c / (GRID_COLS - 1)) * 520}
              stroke={lineStroke}
            />
          ))}
          {Array.from({ length: GRID_ROWS }).map((_, r) =>
            Array.from({ length: GRID_COLS }).map((__, c) => (
              <rect
                key={`b-${r}-${c}`}
                x={40 + (c / (GRID_COLS - 1)) * 520 + 12}
                y={20 + (r / (GRID_ROWS - 1)) * 320 + 12}
                width="50"
                height="36"
                fill={blockFill}
              />
            )),
          )}
          {Object.entries(signals).map(([id, phase]) => {
            const point = junctionPoint(id);
            if (!point) return null;
            return (
              <rect
                key={id}
                x={36 + (point.x / span) * 520}
                y={16 + (point.y / span) * 320}
                width="7"
                height="7"
                fill={toneColor(signalTone(phase), isLight)}
              />
            );
          })}
          <polyline
            points={path.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke={planned ? sigHex : emgHex}
            strokeOpacity={planned ? "0.5" : "0.35"}
            strokeWidth={planned ? "3" : "2"}
          />
          {planned
            ? path.map((point) => (
                <circle key={`n-${point.x}-${point.y}`} cx={point.x} cy={point.y} r="2.6" fill={sigHex} fillOpacity="0.7" />
              ))
            : null}
        </g>
        {facilityScreen ? (
          <g>
            <circle cx={facilityScreen.x} cy={facilityScreen.y} r="10" fill="none" stroke={sigHex} strokeOpacity="0.9" strokeWidth="1.5" />
            <circle cx={facilityScreen.x} cy={facilityScreen.y} r="4.5" fill={sigHex} fillOpacity="0.22" />
            <path
              d={`M${facilityScreen.x - 5} ${facilityScreen.y} h10 M${facilityScreen.x} ${facilityScreen.y - 5} v10`}
              stroke={sigHex}
              strokeWidth="1.4"
            />
          </g>
        ) : null}
        <circle
          cx={from.x + (to.x - from.x) * local}
          cy={from.y + (to.y - from.y) * local - 14}
          r="5"
          fill={emgHex}
        />
        <rect width="600" height="410" fill="url(#fallback-fade)" />
      </svg>
      {facilityScreen && hospital ? (
        <span
          className="absolute whitespace-nowrap border border-signal/40 bg-bg/90 px-1.5 py-1 font-mono text-[0.52rem] uppercase leading-none tracking-[0.12em] text-signal"
          style={{
            left: `${(facilityScreen.x / 600) * 100}%`,
            top: `${(facilityScreen.y / 410) * 100}%`,
            marginLeft: "1.1rem",
            transform: "translateY(-50%)",
          }}
        >
          {hospital.id}
        </span>
      ) : null}
      <span className="mono-label absolute bottom-4 left-4 text-[0.56rem]">STATIC SCENE / REDUCED RENDER</span>
    </div>
  );
}
