"use client";

import { useState } from "react";
import { MetricChart } from "./MetricChart";
import { HairlineGrid, SectionLabel, Stat, Tag } from "./primitives";
import {
  NORMAL_DEMAND,
  PROJECT_FACTS,
  SCENARIO_EMERGENCY,
  SEED_SUMMARY,
  SEED_SWEEP,
  THREE_WAY,
} from "@/lib/results";

const METRICS = [
  {
    key: "travel",
    label: "Travel time",
    caption: "AMBULANCE_TRAVEL_TIME_S / LOWER IS BETTER",
    get: (index: number) => THREE_WAY[index].travelTimeS,
    format: (value: number) => `${value.toFixed(0)} s`,
    max: 111,
  },
  {
    key: "stops",
    label: "Stops",
    caption: "AMBULANCE_STOPS / LOWER IS BETTER",
    get: (index: number) => THREE_WAY[index].stops,
    format: (value: number) => `${value.toFixed(0)} stops`,
    max: 7,
  },
  {
    key: "improvement",
    label: "Improvement",
    caption: "AMBULANCE_IMPROVEMENT_PCT / HIGHER IS BETTER",
    get: (index: number) => THREE_WAY[index].improvementPct,
    format: (value: number) => `${value.toFixed(1)}%`,
    max: 61.8,
  },
] as const;

export function BenchmarksView() {
  const [metric, setMetric] = useState<(typeof METRICS)[number]["key"]>("travel");
  const active = METRICS.find((entry) => entry.key === metric) ?? METRICS[0];

  return (
    <div className="shell py-16">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <SectionLabel index="04">Benchmarks</SectionLabel>
          <h1 className="mt-5 max-w-[22ch] font-display text-[clamp(2.4rem,5vw,4rem)] leading-[0.95] text-ink">
            Three policies, one deterministic grid.
          </h1>
        </div>
        <p className="max-w-[40ch] text-sm leading-relaxed text-muted">
          Fixed-time cycling, rule-based green waves, and the learned Q-network — evaluated on the
          same 3x3 grid, 160 ticks, seed 42. Values are transcribed from{" "}
          <code className="font-mono text-ink">docs/RESULTS.md</code>.
        </p>
      </div>

      <div className="relative mt-12 border-y border-hairline py-10">
        <HairlineGrid className="opacity-20" />
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <SectionLabel>{active.caption}</SectionLabel>
          <div className="flex gap-px border border-hairline bg-hairline">
            {METRICS.map((option) => (
              <button
                key={option.key}
                type="button"
                onClick={() => setMetric(option.key)}
                aria-pressed={metric === option.key}
                className={`bg-bg px-3 py-2 font-mono text-[0.58rem] uppercase tracking-[0.1em] transition-colors duration-500 ease-instrument ${
                  metric === option.key ? "text-emergency" : "text-muted hover:text-ink"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative mt-8 space-y-6">
          {THREE_WAY.map((row, index) => {
            const value = active.get(index);
            return (
              <div key={row.key} className="grid grid-cols-[88px_1fr_84px] items-center gap-4">
                <div>
                  <span className="mono-label text-[0.58rem]">{row.short}</span>
                </div>
                <div className="relative h-2.5 border border-hairline">
                  <div
                    className="h-full"
                    style={{
                      width: `${Math.max(1.5, (value / active.max) * 100)}%`,
                      background: row.key === "rl" ? "var(--signal)" : "var(--emergency)",
                      opacity: row.key === "baseline" ? 0.45 : row.key === "rules" ? 0.7 : 1,
                      transition: "width 0.8s cubic-bezier(0.16,1,0.3,1)",
                    }}
                  />
                </div>
                <div className="text-right font-mono text-sm tabular-nums text-ink">
                  {active.format(value)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-12 grid gap-10 md:grid-cols-3">
        <Stat label="RL travel time" value="39" unit="s" note="3-way evaluation, 3x3 grid, seed 42." />
        <Stat label="Improvement vs baseline" value="+61.8" unit="%" note="Rules reach +30.4% on the same run." />
        <Stat label="Safety violations" value="0" unit="across 114 tests" note="Action masking removes illegal switches before selection." />
      </div>

      <section className="mt-16 border-t border-hairline pt-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <SectionLabel index="05">Seed sweep</SectionLabel>
            <h2 className="mt-4 font-display text-[clamp(1.8rem,3vw,2.4rem)] text-ink">
              Five seeds, same direction.
            </h2>
          </div>
          <div className="flex gap-6 font-mono text-[0.62rem] text-muted">
            <span>
              mean <span className="text-signal">+{SEED_SUMMARY.meanImprovementPct}%</span>
            </span>
            <span>σ {SEED_SUMMARY.stdDevPct}%</span>
            <span>
              {SEED_SUMMARY.positiveSeeds}/{SEED_SUMMARY.totalSeeds} positive
            </span>
          </div>
        </div>

        <div className="mt-8 grid gap-10 lg:grid-cols-2">
          <div>
            <div className="mono-label mb-3">TRAVEL TIME BY SEED</div>
            <MetricChart
              series={[
                {
                  label: "Baseline (preemption off)",
                  color: "#8A8F98",
                  values: SEED_SWEEP.map((row) => row.baselineS),
                  dashed: true,
                },
                {
                  label: "ClearPath",
                  color: "#2BE38A",
                  values: SEED_SWEEP.map((row) => row.clearpathS),
                },
              ]}
              yLabel="Travel time (s)"
              xLabel="seed index"
              format={(value) => `${value.toFixed(0)}`}
            />
          </div>
          <div>
            <div className="mono-label mb-3">IMPROVEMENT PER SEED</div>
            <MetricChart
              series={[
                {
                  label: "Improvement",
                  color: "#FF4D2E",
                  values: SEED_SWEEP.map((row) => row.improvementPct),
                },
              ]}
              yLabel="Improvement (%)"
              xLabel="seed index"
              format={(value) => `${value.toFixed(0)}%`}
              showArea
              zeroBased
            />
          </div>
        </div>

        <div className="mt-8 overflow-x-auto">
          <table className="w-full min-w-[520px] border-collapse text-left">
            <thead>
              <tr>
                {["SEED", "BASELINE (S)", "CLEARPATH (S)", "IMPROVEMENT"].map((heading) => (
                  <th
                    key={heading}
                    className="border-b border-hairline py-2 pr-4 font-mono text-[0.56rem] font-normal uppercase tracking-[0.14em] text-muted"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SEED_SWEEP.map((row) => (
                <tr key={row.seed}>
                  <td className="border-b border-hairline py-2.5 pr-4 font-mono text-[0.7rem] text-ink">
                    {row.seed}
                  </td>
                  <td className="border-b border-hairline py-2.5 pr-4 font-mono text-[0.7rem] text-muted">
                    {row.baselineS.toFixed(1)}
                  </td>
                  <td className="border-b border-hairline py-2.5 pr-4 font-mono text-[0.7rem] text-ink">
                    {row.clearpathS.toFixed(1)}
                  </td>
                  <td className="border-b border-hairline py-2.5 pr-4 font-mono text-[0.7rem] text-signal">
                    +{row.improvementPct.toFixed(2)}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-16 border-t border-hairline pt-10">
        <SectionLabel index="06">Scenario 2 / Normal traffic</SectionLabel>
        <div className="mt-6 grid gap-10 lg:grid-cols-2">
          <div>
            <div className="mono-label mb-2 flex items-center justify-between">
              <span>PREEMPTION OFF VS ON</span>
              <Tag tone="accept">-68.5%</Tag>
            </div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr>
                  {["METRIC", "BASELINE", "CLEARPATH"].map((heading) => (
                    <th
                      key={heading}
                      className="border-b border-hairline py-2 pr-3 font-mono text-[0.54rem] font-normal uppercase tracking-[0.12em] text-muted"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono text-[0.7rem]">
                {[
                  ["ambulance_travel_time_s", SCENARIO_EMERGENCY.baseline.ambulance_travel_time_s.toFixed(1), SCENARIO_EMERGENCY.clearpath.ambulance_travel_time_s.toFixed(1)],
                  ["ambulance_stops", String(SCENARIO_EMERGENCY.baseline.ambulance_stops), String(SCENARIO_EMERGENCY.clearpath.ambulance_stops)],
                  ["ambulance_stopped_time_s", SCENARIO_EMERGENCY.baseline.ambulance_stopped_time_s.toFixed(1), SCENARIO_EMERGENCY.clearpath.ambulance_stopped_time_s.toFixed(1)],
                  ["network_throughput", SCENARIO_EMERGENCY.baseline.network_throughput.toFixed(1), SCENARIO_EMERGENCY.clearpath.network_throughput.toFixed(1)],
                  ["network_avg_speed_mps", SCENARIO_EMERGENCY.baseline.network_avg_speed_mps.toFixed(1), SCENARIO_EMERGENCY.clearpath.network_avg_speed_mps.toFixed(1)],
                  ["messages exchanged", String(SCENARIO_EMERGENCY.messages.baseline), String(SCENARIO_EMERGENCY.messages.clearpath)],
                ].map(([label, baseline, clearpath]) => (
                  <tr key={label}>
                    <td className="border-b border-hairline py-2 pr-3 text-muted">{label}</td>
                    <td className="border-b border-hairline py-2 pr-3 text-muted">{baseline}</td>
                    <td className="border-b border-hairline py-2 pr-3 text-ink">{clearpath}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mono-label mt-3 text-[0.52rem]">
              RECOVERY {SCENARIO_EMERGENCY.clearpath.recovery_duration_s.toFixed(0)} S · THROUGHPUT{" "}
              {(SCENARIO_EMERGENCY.clearpath.throughput_recovery_ratio * 100).toFixed(1)}% OF BASELINE
            </p>
          </div>

          <div>
            <div className="mono-label mb-2">NORMAL TRAFFIC / 600 TICKS</div>
            <table className="w-full border-collapse text-left">
              <thead>
                <tr>
                  {["DEMAND", "THROUGHPUT", "AVG SPEED", "MAX QUEUE"].map((heading) => (
                    <th
                      key={heading}
                      className="border-b border-hairline py-2 pr-3 font-mono text-[0.54rem] font-normal uppercase tracking-[0.12em] text-muted"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="font-mono text-[0.7rem]">
                {NORMAL_DEMAND.map((row) => (
                  <tr key={row.demand}>
                    <td className="border-b border-hairline py-2.5 pr-3 text-ink">
                      {row.demand} <span className="text-muted">λ={row.lambda}</span>
                    </td>
                    <td className="border-b border-hairline py-2.5 pr-3 text-muted">
                      {row.throughput.toFixed(3)}
                    </td>
                    <td className="border-b border-hairline py-2.5 pr-3 text-muted">
                      {row.avgSpeed.toFixed(2)} m/s
                    </td>
                    <td className="border-b border-hairline py-2.5 pr-3 text-muted">
                      {row.maxQueue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              Gridlock ticks stay at zero across all three demand levels. Mean improvement across the
              five seeds is +{PROJECT_FACTS.meanImprovementPct}%.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
