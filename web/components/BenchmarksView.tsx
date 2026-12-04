"use client";

import { useEffect, useRef, useState } from "react";
import { liveApi } from "@/lib/api";
import type { BenchmarkData, BenchmarkRow } from "@/lib/inspection";

const METRICS = [
  ["ambulance_travel_time_s", "Completed ambulance travel", "s"],
  ["ambulance_trip_completion_rate", "Emergency completion rate", "%"],
  ["ambulance_stopped_time_s", "Ambulance stopped time", "s"],
  ["civilian_wait_mean_s", "Mean civilian wait", "s"],
  ["civilian_wait_p95_s", "Civilian wait p95", "s"],
  ["network_mean_queue", "Mean approach queue", "vehicles"],
  ["network_max_queue", "Maximum approach queue", "vehicles"],
  ["network_throughput", "Network throughput", "vehicles/tick"],
  ["post_emergency_recovery_mean_s", "Observed recovery time", "s"],
  ["signal_safety_violations", "Conflicting-green junction-ticks", ""],
  ["runtime_wall_s", "Evaluation wall time", "s"],
  ["training_cpu_s", "Training CPU time", "s"],
] as const;

type Metric = (typeof METRICS)[number][0];
const SELECT = "min-h-10 border border-hairline bg-raised px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal";

function readRows(value: unknown): BenchmarkRow[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > 60000) {
    throw new Error("Expected the nonempty summary.json array from a CLEAR_PATH benchmark.");
  }
  for (const row of value) {
    const numberOrMissing = (key: string) => row[key] === null || (typeof row[key] === "number" && Number.isFinite(row[key]));
    if (!row || !["case", "arm", "metric"].every((key) => typeof row[key] === "string")
      || !["mean", "sd", "ci95_low", "ci95_high"].every(numberOrMissing)
      || ![row.n, row.total_runs].every((count) => Number.isInteger(count) && count >= 0)) {
      throw new Error("The file contains rows that do not match the benchmark schema.");
    }
  }
  const rows = value as BenchmarkRow[];
  if (!rows.some((row) => METRICS.some(([metric]) => metric === row.metric))) {
    throw new Error("No supported metrics found in the benchmark file.");
  }
  return rows;
}

export function BenchmarksView() {
  const [data, setData] = useState<BenchmarkData | null>(null);
  const [caseId, setCaseId] = useState("");
  const [metric, setMetric] = useState<Metric>("ambulance_travel_time_s");
  const imported = useRef(false);
  const [status, setStatus] = useState("Reading saved benchmark…");

  useEffect(() => {
    let active = true;
    liveApi.evaluation().then((response) => {
      const rows = readRows(response.rows);
      if (active && !imported.current) {
        setData({ ...response, rows });
        setCaseId(rows[0].case);
        setStatus("");
      }
    }).catch(() => {
      if (active) setStatus((current) => current === "Reading saved benchmark…" ? "No benchmark is available from the API. Load a saved summary.json." : current);
    });
    return () => { active = false; };
  }, []);

  async function importFile(file: File) {
    try {
      if (file.size > 12_000_000) throw new Error("Choose a benchmark summary smaller than 12 MB.");
      const rows = readRows(JSON.parse(await file.text()));
      imported.current = true;
      setData({ source: file.name, evaluation_seeds: [], rows });
      setCaseId(rows[0].case);
      setStatus("");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Unable to read the benchmark file.");
    }
  }

  const cases = [...new Set(data?.rows.map((row) => row.case))];
  const rows = data?.rows.filter((row) => row.case === caseId && row.metric === metric) ?? [];
  const completion = new Map(data?.rows.filter((row) => row.case === caseId && row.metric === "ambulance_trip_completion_rate")
    .map((row) => [row.arm, row.mean]) ?? []);
  const [, metricLabel, unit] = METRICS.find(([key]) => key === metric) ?? METRICS[0];
  const format = (value: number | null) => value == null ? "Unavailable"
    : `${(unit === "%" ? value * 100 : value).toFixed(2)}${unit === "%" ? "%" : unit ? ` ${unit}` : ""}`;
  const max = metric === "ambulance_trip_completion_rate" ? 1 : Math.max(...rows.map((row) => row.mean ?? 0), 0.001);

  return (
    <main className="shell py-12 text-ink">
      <header className="border-b border-hairline pb-5">
        <h1 className="font-display text-4xl leading-tight sm:text-5xl">Research evaluation</h1>
        <p className="mt-2 max-w-[66ch] text-sm leading-relaxed text-muted">
          Compare recorded policy runs within one scenario. Read completed-trip travel alongside completion rate.
        </p>
      </header>

      <div className="mt-4 flex flex-wrap items-end gap-3">
        {data && <>
          <label className="grid gap-1 text-xs text-muted">Scenario
            <select className={SELECT} value={caseId} onChange={(event) => setCaseId(event.target.value)}>
              {cases.map((name) => <option key={name} value={name}>{name.replaceAll("_", " ")}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-xs text-muted">Metric
            <select className={SELECT} value={metric} onChange={(event) => setMetric(event.target.value as Metric)}>
              {METRICS.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
        </>}
        <label className="grid gap-1 text-xs text-muted">Benchmark summary file
          <input className="max-w-full text-sm text-ink file:mr-2 file:min-h-10 file:border file:border-hairline file:bg-raised file:px-3 file:text-ink focus-visible:outline focus-visible:outline-signal"
            type="file" accept=".json,application/json" onChange={(event) => { if (event.target.files?.[0]) void importFile(event.target.files[0]); }} />
        </label>
      </div>
      {status && <p role="status" className="mt-5 text-sm text-muted">{status}</p>}
      {data && (
        <section className="mt-8" aria-label={metricLabel}>
          <h2 className="text-lg font-semibold">{metricLabel}</h2>
          <p className="mt-1 break-words text-xs text-muted">
            Source {data.source}{data.evaluation_seeds.length > 0 && ` · evaluation seeds ${data.evaluation_seeds.join(", ")}`}
          </p>
          {!rows.length ? <p className="mt-4 text-sm text-muted">This metric was not recorded for the selected scenario.</p> : (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-y border-hairline text-xs text-muted">
                  <tr><th className="py-3 pr-2">Policy</th><th className="min-w-28 px-2 sm:min-w-36 sm:px-3">Mean</th><th className="px-2 sm:px-3">Observed runs</th><th className="hidden px-3 sm:table-cell">95% interval</th><th className="hidden pl-3 sm:table-cell">Completion</th></tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.arm} className="border-b border-hairline">
                      <th scope="row" className="py-3 pr-3 text-xs font-medium">{row.arm.replaceAll("_", " ")}</th>
                      <td className="px-3 py-3 font-mono text-xs tabular-nums">
                        {format(row.mean)}
                        <span className="mt-1 block text-muted sm:hidden">95% interval {row.ci95_low == null || row.ci95_high == null ? "unavailable" : `${format(row.ci95_low)} – ${format(row.ci95_high)}`}</span>
                        {metric !== "ambulance_trip_completion_rate" && <span className="mt-1 block text-muted sm:hidden">Completion {completion.get(row.arm) == null ? "unavailable" : `${(completion.get(row.arm)! * 100).toFixed(1)}%`}</span>}
                        {row.mean != null && <div aria-hidden className="mt-2 h-1.5 bg-raised"><div className="h-full bg-signal" style={{ width: `${Math.max(0, row.mean / max * 100)}%` }} /></div>}
                      </td>
                      <td className="px-2 font-mono text-xs sm:px-3">{row.n}/{row.total_runs}</td>
                      <td className="hidden px-3 font-mono text-xs sm:table-cell">{row.ci95_low == null || row.ci95_high == null ? "Unavailable" : `${format(row.ci95_low)} – ${format(row.ci95_high)}`}</td>
                      <td className="hidden pl-3 font-mono text-xs sm:table-cell">{completion.get(row.arm) == null ? "Unavailable" : `${(completion.get(row.arm)! * 100).toFixed(1)}%`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="mt-4 max-w-[72ch] text-xs leading-relaxed text-muted">
            Intervals are seed-level bootstrap estimates from the saved experiment. Small smoke runs verify the pipeline and can produce sparse intervals.
          </p>
        </section>
      )}
    </main>
  );
}
