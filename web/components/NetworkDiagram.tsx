"use client";

import { useMemo } from "react";

const W = 760;
const H = 320;
const TOP = 30;
const BOTTOM = 262;

const LAYERS = [
  { count: 11, x: 72, label: "11 / OBS", radius: 2.6 },
  { count: 64, x: 262, label: "64", radius: 1.5 },
  { count: 32, x: 452, label: "32", radius: 1.9 },
  { count: 4, x: 636, label: "4 / ACTIONS", radius: 5 },
] as const;

const ACTIONS = ["hold", "switch", "extend", "preempt-green"];
const CHOSEN = 3;

function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nodeY(layerIndex: number, index: number) {
  const { count } = LAYERS[layerIndex];
  return TOP + ((BOTTOM - TOP) * index) / (count - 1);
}

interface Edge {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function NetworkDiagram() {
  const { edges, path } = useMemo(() => {
    const random = seeded(0x51a7);
    const sampled: Edge[] = [];

    for (let layer = 0; layer < LAYERS.length - 1; layer += 1) {
      const from = LAYERS[layer];
      const to = LAYERS[layer + 1];
      for (let i = 0; i < from.count; i += 1) {
        for (let fan = 0; fan < 2; fan += 1) {
          const target = Math.floor(random() * to.count);
          sampled.push({
            x1: from.x,
            y1: nodeY(layer, i),
            x2: to.x,
            y2: nodeY(layer + 1, target),
          });
        }
      }
    }

    // One highlighted chain: observation -> hidden -> hidden -> preempt-green.
    const chain = [5, 31, 17, CHOSEN];
    const highlight: Edge[] = [];
    for (let layer = 0; layer < chain.length - 1; layer += 1) {
      highlight.push({
        x1: LAYERS[layer].x,
        y1: nodeY(layer, chain[layer]),
        x2: LAYERS[layer + 1].x,
        y2: nodeY(layer + 1, chain[layer + 1]),
      });
    }

    return { edges: sampled, path: { chain, highlight } };
  }, []);

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full"
        role="img"
        aria-label="Q-network: 11 observations into 64 and 32 hidden units, then 4 actions behind a safety mask"
      >
        <defs>
          <linearGradient id="net-flow" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--text)" stopOpacity="0.25" />
            <stop offset="100%" stopColor="var(--signal)" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        {/* sampled weights */}
        <g stroke="var(--hairline)" strokeWidth={0.7}>
          {edges.map((edge, index) => (
            <line key={index} x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} />
          ))}
        </g>

        {/* live path */}
        <g stroke="url(#net-flow)" strokeWidth={1.2} strokeDasharray="5 7" className="net-flow">
          {path.highlight.map((edge, index) => (
            <line key={index} x1={edge.x1} y1={edge.y1} x2={edge.x2} y2={edge.y2} />
          ))}
        </g>

        {/* safety mask gate */}
        <g>
          <line
            x1={586}
            x2={586}
            y1={TOP - 12}
            y2={BOTTOM + 6}
            stroke="var(--hairline-strong)"
            strokeWidth={1}
            strokeDasharray="3 5"
          />
          <rect x={560} y={BOTTOM + 12} width={52} height={16} fill="var(--bg)" stroke="var(--hairline)" />
          <text
            x={586}
            y={BOTTOM + 23}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="7"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="0.8"
          >
            MASK
          </text>
        </g>

        {/* nodes */}
        {LAYERS.map((layer, layerIndex) =>
          Array.from({ length: layer.count }).map((_, index) => {
            const isChosen = layerIndex === 3 && index === CHOSEN;
            const onPath = layerIndex < 3 && path.chain[layerIndex] === index;
            const delay = ((index * 0.09 + layerIndex * 0.4) % 3.2).toFixed(2);
            return (
              <circle
                key={`${layerIndex}-${index}`}
                cx={layer.x}
                cy={nodeY(layerIndex, index)}
                r={layer.radius}
                fill={isChosen ? "var(--signal)" : onPath ? "var(--text)" : "var(--muted)"}
                className={isChosen ? undefined : "net-node"}
                style={isChosen ? undefined : { animationDelay: `${delay}s` }}
              />
            );
          }),
        )}

        {/* layer labels */}
        {LAYERS.map((layer) => (
          <text
            key={layer.label}
            x={layer.x}
            y={BOTTOM + 42}
            textAnchor="middle"
            fill="var(--muted)"
            fontSize="9"
            fontFamily="JetBrains Mono, monospace"
            letterSpacing="1.2"
          >
            {layer.label}
          </text>
        ))}

        {/* action labels */}
        {ACTIONS.map((action, index) => {
          const chosen = index === CHOSEN;
          return (
            <g key={action} opacity={chosen ? 1 : 0.55}>
              <text
                x={650}
                y={nodeY(3, index) + 3}
                fill={chosen ? "var(--signal)" : "var(--muted)"}
                fontSize="9"
                fontFamily="JetBrains Mono, monospace"
                letterSpacing="1"
              >
                {`${index} ${action}`}
              </text>
              {chosen ? (
                <line
                  x1={638}
                  x2={648}
                  y1={nodeY(3, index) + 12}
                  y2={nodeY(3, index) + 12}
                  stroke="var(--signal)"
                  strokeWidth={1}
                />
              ) : null}
            </g>
          );
        })}
      </svg>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-3 border-t border-hairline pt-3">
        <p className="max-w-[52ch] font-mono text-[0.56rem] uppercase leading-[1.9] tracking-[0.1em] text-muted">
          Safety mask: illegal actions are removed before argmax, so a junction that cannot grant a
          conflicting green never reaches selection — zero violations, not zero penalties.
        </p>
        <span className="mono-label text-[0.52rem] text-ink">0 VIOLATIONS / 5 SEEDS</span>
      </div>
    </div>
  );
}
