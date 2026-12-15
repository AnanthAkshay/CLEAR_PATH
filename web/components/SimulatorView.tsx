"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildEmergencyRequest,
  buildSignedEmergencyRequest,
  type BusMessage,
  type DispatchPlan,
  type Metrics,
  type SimulationState,
} from "@/lib/api";
import { data } from "@/lib/adapter";
import { useApiConnection } from "@/lib/connection";
import { BLOCK_M, GRID_COLS, GRID_ROWS, hospitalById, hospitalByNode, hospitalPoint, junctionPoint, routePoints } from "@/lib/scene";
import { GlyphPause, GlyphPlay, GlyphReset } from "./glyphs";
import { Button, Scrubber, SectionLabel, SourceTag, Tag } from "./primitives";
import { SceneLayer } from "./SceneLayer";
import { AgentInspector } from "./AgentInspector";
import type { InspectorKind } from "@/lib/inspection";

type Scenario = "normal" | "emergency" | "spoofed";
type OriginId = string;

interface OriginOption {
  node: OriginId;
  edge: [string, string];
  heading: number;
}

/**
 * All grid junctions as valid incident origins. Each `edge` and `heading` pair
 * is an outgoing road bearing from that junction so the gateway's position and
 * heading validation passes for any chosen origin.
 */
const ORIGINS: OriginOption[] = Array.from({ length: GRID_ROWS * GRID_COLS }, (_, idx) => {
  const r = Math.floor(idx / GRID_COLS);
  const c = idx % GRID_COLS;
  const node = `j_${r}_${c}`;
  if (c + 1 < GRID_COLS) {
    return { node, edge: [node, `j_${r}_${c + 1}`], heading: 90 };
  }
  return { node, edge: [node, `j_${r}_${c - 1}`], heading: 270 };
});

const DEFAULT_PATH = ["j_0_0", "j_0_1", "j_0_2", "j_1_2", "j_2_2"];
const MAX_TICKS = 900;
const BANNER_H = 36;

const PARAMS = [
  { key: "window_s", label: "window_s", min: 10, max: 45, step: 1, note: "lookahead" },
  { key: "queue_flush_threshold", label: "queue_flush_threshold", min: 4, max: 20, step: 1, note: "pre-clear" },
  { key: "alpha", label: "alpha", min: 0, max: 1, step: 0.05, note: "triage weight" },
] as const;

type ParamKey = (typeof PARAMS)[number]["key"];

/** POST /emergency returns the plan; the bus does not re-broadcast it. */
interface ActiveDispatch {
  plan: DispatchPlan;
  startTick: number;
}

/**
 * Two tones only: signal green for any green, dimmed green for the yellow
 * clearance interval, emergency red for all-red phases.
 */
function phaseTone(phase: string): string {
  if (phase.endsWith("GREEN")) return "var(--signal)";
  if (phase.endsWith("YELLOW")) return "rgba(43,227,138,0.42)";
  return "var(--emergency)";
}

function fieldNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function SimulatorView() {
  const [state, setState] = useState<SimulationState | null>(null);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [messages, setMessages] = useState<BusMessage[]>([]);
  const { status, source, error: connectionError } = useApiConnection();
  const [error, setError] = useState<string | undefined>(undefined);
  const [running, setRunning] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [agent, setAgent] = useState<{ kind: InspectorKind; id: string }>({ kind: "junction", id: "j_0_0" });

  function inspect(kind: InspectorKind, id: string) {
    setAgent({ kind, id });
    setInspecting(true);
    requestAnimationFrame(() => document.getElementById("agent-inspector")?.scrollIntoView({ block: "start" }));
  }
  const [busy, setBusy] = useState(false);
  const [scenario, setScenario] = useState<Scenario>("normal");
  const [origin, setOrigin] = useState<OriginId>("j_0_0");
  const [params, setParams] = useState<Record<ParamKey, number>>({
    window_s: 25,
    queue_flush_threshold: 12,
    alpha: 0.7,
  });

  const [dispatch, setDispatch] = useState<ActiveDispatch | null>(null);
  const ambulanceStart = useRef<number | null>(null);
  const scenarioSent = useRef<Scenario | null>(null);
  const prevSource = useRef(source);

  useEffect(() => {
    if (prevSource.current !== source) {
      prevSource.current = source;
      scenarioSent.current = null;
      ambulanceStart.current = null;
      setDispatch(null);
      setRunning(false);
    }
  }, [source]);

  const refresh = useCallback(async () => {
    if (status === "connecting") return;
    try {
      const [stateResult, messagesResult] = await Promise.all([
        data.state(source),
        data.messages(120, source),
      ]);
      setState(stateResult.data);
      setMetrics(stateResult.data.metrics_summary);
      setMessages(messagesResult.source === stateResult.source ? messagesResult.data : []);
      setError(stateResult.error ?? connectionError);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not read the simulation");
    }
  }, [status, source, connectionError]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    if (state?.active_ambulances.length && ambulanceStart.current === null) {
      ambulanceStart.current = state.tick;
    }
    if (!state?.active_ambulances.length) {
      ambulanceStart.current = null;
    }
  }, [state]);

  useEffect(() => {
    if (!running || status === "connecting") return;
    let cancelled = false;
    let timer = 0;

    const tickOnce = async () => {
      try {
        const result = await data.step(1, source);
        if (cancelled) return;
        setState(result.data);
        setMetrics(result.data.metrics_summary);
        setError(result.error ?? connectionError);
        const log = await data.messages(120, source);
        if (!cancelled && log.source === source) setMessages(log.data);
        timer = window.setTimeout(tickOnce, 600);
      } catch (caught) {
        if (!cancelled) {
          setRunning(false);
          setError(caught instanceof Error ? caught.message : "Simulation step failed");
        }
      }
    };

    timer = window.setTimeout(tickOnce, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [running, source, status, connectionError]);

  const dispatchScenario = useCallback(
    async (next: Scenario, tick: number, from: OriginId) => {
      if (next === "normal") return;
      const start = ORIGINS.find((entry) => entry.node === from) ?? ORIGINS[0];
      const point = junctionPoint(start.node) ?? { x: 0, y: 0 };
      // A unit id the engine has not seen before keeps the gateway's position
      // continuity check meaningful: each run is a fresh dispatch from the origin.
      const unit = `AMB_${Math.max(1, Math.round(tick))}`;
      const telemetry = {
        x: point.x,
        y: point.y,
        speed_mps: 10,
        accel_mps2: 0,
        heading_deg: start.heading,
        edge_id: `${start.edge[0]}_${start.edge[1]}`,
        lane: 0,
        vehicle_id: unit,
      };
      const body =
        next === "spoofed"
          ? buildEmergencyRequest({
              vehicle_id: unit,
              token: `${unit}.forged.0.deadbeef`,
              nonce: `spoof-${Date.now()}`,
              incident_loc: [point.x, point.y],
              telemetry,
            })
          : await buildSignedEmergencyRequest(tick, {
              vehicle_id: unit,
              incident_loc: [point.x, point.y],
              telemetry,
            });
      const result = await data.emergency(body, source);
      const [stateResult, log] = await Promise.all([
        data.state(source),
        data.messages(120, source),
      ]);
      setState(stateResult.data);
      setMetrics(stateResult.data.metrics_summary);
      if (log.source === source) setMessages(log.data);
      // Retain the initial response until a matching route notice arrives.
      setDispatch(result.data.dispatch ? { plan: result.data.dispatch, startTick: tick } : null);
    },
    [source],
  );

  async function toggleRun() {
    if (status === "connecting") return;
    if (running) {
      setRunning(false);
      return;
    }
    if (scenario !== "normal" && scenarioSent.current !== scenario) {
      try {
        const currentTick = state?.tick ?? (await data.state(source)).data.tick;
        await dispatchScenario(scenario, currentTick, origin);
        scenarioSent.current = scenario;
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : "Emergency request failed");
        return;
      }
    }
    setRunning(true);
  }

  async function reset() {
    setRunning(false);
    setBusy(true);
    try {
      await data.reset(42, source);
      scenarioSent.current = null;
      ambulanceStart.current = null;
      setDispatch(null);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Reset failed");
    } finally {
      setBusy(false);
    }
  }

  async function seek(target: number) {
    if (status === "connecting" || !state || target <= state.tick) return;
    try {
      const result = await data.step(Math.min(1000, target - state.tick), source);
      setState(result.data);
      setMetrics(result.data.metrics_summary);
      setError(result.error ?? connectionError);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Simulation step failed");
    }
  }

  const ambulance = state?.vehicles.find((vehicle) => vehicle.kind === "ambulance");
  const routePlans = useMemo(
    () => messages.filter((message) => message.type === "RoutePlan" && message.vehicle_id === ambulance?.id),
    [messages, ambulance?.id],
  );
  const busPlan = routePlans[routePlans.length - 1];
  const rerouted = Boolean(
    ambulance &&
      (routePlans.length > 1 ||
        (typeof busPlan?.reason === "string" && /reroute|detour|conflict|congest/i.test(busPlan.reason))),
  );
  const path = useMemo(() => {
    const nodes = busPlan?.path_nodes ?? (dispatch?.plan.vehicle_id === ambulance?.id ? dispatch?.plan.path : undefined);
    if (Array.isArray(nodes) && nodes.length > 1 && nodes.every((node) => typeof node === "string")) {
      const strNodes = nodes as string[];
      if (!ambulance) return strNodes;
      if (strNodes.some((node, i) => node === ambulance.edge[0] && strNodes[i + 1] === ambulance.edge[1])) {
        return strNodes;
      }
      // Dynamic reroutes may start from the ambulance's current target junction (edge[1])
      if (strNodes[0] === ambulance.edge[1]) {
        return [ambulance.edge[0], ...strNodes];
      }
      if (strNodes.includes(ambulance.edge[1])) {
        return strNodes;
      }
    }
    return ambulance?.edge ?? (source === "mock" ? DEFAULT_PATH : []);
  }, [dispatch, busPlan, ambulance, source]);
  const points = useMemo(() => routePoints(path), [path]);

  const hospital =
    (typeof busPlan?.hospital_id === "string" ? busPlan.hospital_id : undefined) ??
    (dispatch?.plan.vehicle_id === ambulance?.id ? dispatch?.plan.hospital_id : undefined) ?? "—";
  // A RoutePlan carries the facility id; the bus fallback may only carry the
  // corridor, whose terminal node is the facility itself.
  const destination = useMemo(
    () => hospitalById(hospital) ?? hospitalByNode(path[path.length - 1]),
    [hospital, path],
  );
  const destinationPoint = useMemo(() => hospitalPoint(destination), [destination]);
  const currentDispatch = ambulance && dispatch?.plan.vehicle_id === ambulance.id ? dispatch : null;
  const totalEta = fieldNumber(busPlan?.total_eta_s) ?? currentDispatch?.plan.total_eta_s ?? null;
  const tickSeconds = state?.tick_seconds ?? 1;
  const routeStartTick = busPlan?.ts ?? currentDispatch?.startTick ?? ambulanceStart.current;
  const elapsed = routeStartTick !== null && state ? Math.max(0, state.tick - routeStartTick) * tickSeconds : 0;
  const remaining = totalEta !== null ? Math.max(0, totalEta - elapsed) : null;
  const currentLeg = ambulance ? path.findIndex((node, i) => node === ambulance.edge[0] && path[i + 1] === ambulance.edge[1]) : -1;
  const progress = ambulance && currentLeg >= 0
    ? (currentLeg + Math.min(1, Math.max(0, ambulance.offset_m / BLOCK_M))) / (path.length - 1)
    : 0;

  const etaTable = (busPlan?.eta_by_junction ?? currentDispatch?.plan.eta_by_junction) as
    | Record<string, number>
    | undefined;
  const nextJunction = useMemo(() => {
    if (!etaTable || typeof etaTable !== "object") return null;
    const upcoming = Object.entries(etaTable)
      .filter(([, eta]) => eta > elapsed + 0.01)
      .sort((a, b) => a[1] - b[1]);
    return upcoming[0] ?? null;
  }, [etaTable, elapsed]);

  const alerts = messages
    .filter((message) => message.type === "AuthResult" && message.is_authenticated === false)
    .slice(-2)
    .reverse();

  const signalEntries = Object.entries(state?.signals ?? {});
  const greenCount = signalEntries.filter(([, phase]) => String(phase).endsWith("GREEN")).length;
  const vmsEntries = Object.entries(state?.vms_board ?? {});
  const railTop = alerts.length ? alerts.length * BANNER_H + 16 : 16;

  return (
    <>
    <div className="relative min-h-[calc(100vh-4rem)] w-full lg:h-[calc(100vh-4rem)] lg:overflow-hidden">
      {/* Slim security banners */}
      {alerts.length ? (
        <div className="relative z-30 lg:absolute lg:inset-x-0 lg:top-0">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className="flex h-9 items-center gap-3 border-b border-emergency/40 bg-emergency/[0.12] px-4"
            >
              <span className="h-1.5 w-1.5 shrink-0 bg-emergency" style={{ boxShadow: "0 0 8px var(--emergency)" }} />
              <span className="mono-label shrink-0 text-[0.55rem] text-emergency">AUTH REJECT</span>
              <span className="shrink-0 font-mono text-[0.64rem] text-ink">
                {String(alert.vehicle_id ?? "AMB_1")} · risk{" "}
                {fieldNumber(alert.risk_score)?.toFixed(2) ?? "—"}
              </span>
              <span className="truncate font-mono text-[0.6rem] text-muted">
                {Array.isArray(alert.reasons) ? (alert.reasons as string[]).join(" / ") : "—"}
              </span>
              <span className="mono-label ml-auto hidden shrink-0 text-[0.5rem] text-emergency sm:block">
                PREEMPTION DENIED
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {/* Full-bleed grid scene */}
      <div className="relative h-[68vh] min-h-[420px] w-full lg:absolute lg:inset-0 lg:h-full">
        <SceneLayer
          className="h-full w-full"
          signals={state?.signals}
          ambulancePath={points}
          vehicles={state?.vehicles}
          progress={progress}
          hospital={destination}
        />
        {rerouted ? (
          <div className="pointer-events-none absolute left-1/2 top-4 z-10 -translate-x-1/2 border border-emergency/60 bg-raised/90 px-3 py-1 font-mono text-[0.58rem] uppercase tracking-[0.08em] text-emergency">
            REROUTE ACTIVE{typeof busPlan?.reason === "string" ? ` · ${busPlan.reason}` : ""}
          </div>
        ) : null}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_40%,transparent_35%,rgba(10,12,15,0.72)_100%)]"
        />
        <div className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 lg:block">
          <span className="mono-label text-[0.5rem] text-muted">
            {greenCount} / {signalEntries.length || 36} JUNCTIONS GREEN
          </span>
        </div>

      </div>

      {/* Floating control rail */}
      <aside
        className="relative z-20 mx-3 mt-3 border border-hairline bg-raised p-4 lg:absolute lg:left-4 lg:mx-0 lg:mt-0 lg:w-[272px] lg:max-h-[calc(100vh-4rem-7.5rem)] lg:overflow-y-auto"
        style={{ top: railTop }}
      >
        <div className="flex items-center justify-between">
          <SectionLabel index="C">Control</SectionLabel>
          <SourceTag source={status} error={error ?? connectionError} />
        </div>
        {error ? <p role="status" className="mt-2 text-xs text-emergency">{error}</p> : null}

        <div className="mt-4">
          <div className="mono-label mb-2 text-[0.5rem]">SCENARIO</div>
          <div className="grid grid-cols-3 gap-px border border-hairline bg-hairline">
            {(["normal", "emergency", "spoofed"] as Scenario[]).map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => {
                  setScenario(option);
                  scenarioSent.current = null;
                }}
                aria-pressed={scenario === option}
                className={`bg-raised px-1.5 py-2 font-mono text-[0.54rem] uppercase tracking-[0.06em] transition-colors duration-500 ease-instrument ${
                  scenario === option
                    ? option === "normal"
                      ? "text-signal"
                      : "text-emergency"
                    : "text-muted hover:text-ink"
                }`}
              >
                {option}
              </button>
            ))}
          </div>
          <p className="mt-2 text-[0.64rem] leading-relaxed text-muted">
            {scenario === "normal"
              ? "No emergency request is sent from this control."
              : scenario === "emergency"
                ? "POST /emergency signed with the development HMAC secret, bound to the live tick."
                : "Same request, signature forged → the gate rejects it and no corridor opens."}
          </p>
          {scenario !== "normal" ? (
            <div className="mt-3">
              <div className="mono-label mb-2 text-[0.5rem]">INCIDENT ORIGIN</div>
              <select
                aria-label="Incident Origin"
                value={origin}
                onChange={(e) => {
                  setOrigin(e.target.value);
                  scenarioSent.current = null;
                }}
                className="w-full border border-hairline bg-raised px-2 py-2 font-mono text-[0.62rem] tracking-[0.04em] text-ink focus:border-ink focus:outline-none"
              >
                {ORIGINS.map((entry) => (
                  <option key={entry.node} value={entry.node}>
                    {entry.node}
                  </option>
                ))}
              </select>
              <p className="mt-2 text-[0.6rem] leading-relaxed text-muted">
                Triage ranks facilities from the junction nearest this point, so the
                origin selects the destination and its corridor.
              </p>
            </div>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={toggleRun} disabled={busy || status === "connecting"}>
            {running ? <GlyphPause size={13} /> : <GlyphPlay size={13} />}
            {running ? "Pause" : "Run"}
          </Button>
          <Button onClick={reset} variant="ghost" disabled={busy || status === "connecting"}>
            <GlyphReset size={13} />
            Reset
          </Button>
        </div>

        <div className="mt-4 space-y-3 border-t border-hairline pt-4">
          <div className="mono-label flex items-center justify-between text-[0.5rem]">
            <span>ENGINE PARAMETERS</span>
            <span className={source === "live" ? "text-muted" : "text-ink"}>
              {source === "live" ? "FIXED" : "MOCK"}
            </span>
          </div>
          {PARAMS.map((param) => (
            <div key={param.key}>
              <div className="flex items-baseline justify-between">
                <label htmlFor={param.key} className="mono-label text-[0.5rem]">
                  {param.label}
                </label>
                <span className="font-mono text-[0.62rem] tabular-nums text-ink">
                  {param.key === "alpha" ? params.alpha.toFixed(2) : params[param.key]}
                </span>
              </div>
              <input
                id={param.key}
                type="range"
                min={param.min}
                max={param.max}
                step={param.step}
                value={params[param.key]}
                disabled={source === "live"}
                onChange={(event) =>
                  setParams((current) => ({ ...current, [param.key]: Number(event.target.value) }))
                }
                aria-describedby={`${param.key}-note`}
                className="mt-1"
              />
            </div>
          ))}
          <p className="text-[0.6rem] leading-relaxed text-muted">
            {source === "live"
              ? "SimConfig is read at engine construction and the API exposes no config route, so the live engine keeps its defaults. Reset re-seeds it at 42."
              : "Backend unreachable — sliders drive the local fallback engine."}
          </p>
        </div>
      </aside>

      {/* Floating telemetry panel */}
      <aside
        className="relative z-20 mx-3 mt-3 border border-hairline bg-raised p-4 lg:absolute lg:right-4 lg:mx-0 lg:mt-0 lg:w-[300px] lg:max-h-[calc(100vh-4rem-7.5rem)] lg:overflow-y-auto"
        style={{ top: railTop }}
      >
        <div className="flex items-center justify-between gap-2">
          <SectionLabel index="T">Telemetry</SectionLabel>
          <button type="button" onClick={() => inspect("dispatcher", "")}
            className="border border-hairline px-2 py-1 text-xs text-ink hover:bg-bg focus-visible:outline focus-visible:outline-signal">
            Inspect decisions
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-4 border-b border-hairline pb-4">
          <div>
            <div className="mono-label text-[0.48rem]">AMBULANCE SPEED</div>
            <div className="mt-1 font-mono text-xl tabular-nums leading-none text-ink">
              {ambulance ? ambulance.speed_mps.toFixed(1) : "—"}
              <span className="ml-1 text-[0.55rem] text-muted">m/s</span>
            </div>
          </div>
          <div>
            <div className="mono-label text-[0.48rem]">ETA</div>
            <div className="mt-1 font-mono text-xl tabular-nums leading-none text-signal">
              {remaining !== null ? remaining.toFixed(1) : "—"}
              <span className="ml-1 text-[0.55rem] text-muted">s</span>
            </div>
          </div>
          <div className="col-span-2">
            <div className="mono-label flex items-center gap-1.5 text-[0.48rem]">
              <span className="h-1 w-1 bg-signal" aria-hidden />
              CURRENT HOSPITAL
            </div>
            <div className="mt-1 break-all font-mono text-[0.66rem] text-signal">
              {destination?.id ?? hospital}
            </div>
            {destination ? (
              <div className="mt-0.5 break-words font-mono text-[0.56rem] leading-relaxed text-muted">
                {destination.name}
                <span className="block">
                  node {destination.node}
                  {destinationPoint ? ` · ${destinationPoint.x} m / ${destinationPoint.y} m` : ""}
                  {path.length ? ` · ${path.length}-node corridor` : ""}
                </span>
              </div>
            ) : null}
          </div>
          <div className="col-span-2">
            <div className="mono-label text-[0.48rem]">NEXT JUNCTION</div>
            <div className="mt-1 font-mono text-[0.66rem] text-ink">
              {nextJunction ? `${nextJunction[0]} @ ${nextJunction[1].toFixed(1)} s` : "—"}
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2 border-b border-hairline pb-4">
          <div>
            <div className="mono-label text-[0.48rem]">STOPS</div>
            <div className="font-mono text-sm tabular-nums text-ink">{metrics?.ambulance_stops ?? 0}</div>
          </div>
          <div>
            <div className="mono-label text-[0.48rem]">TRAVEL</div>
            <div className="font-mono text-sm tabular-nums text-ink">
              {metrics?.ambulance_travel_time_s != null
                ? `${metrics.ambulance_travel_time_s.toFixed(0)} s`
                : "—"}
            </div>
          </div>
          <div>
            <div className="mono-label text-[0.48rem]">MAX Q</div>
            <div className="font-mono text-sm tabular-nums text-ink">{metrics?.network_max_queue ?? "—"}</div>
          </div>
        </div>

        <div className="mt-4">
          <div className="mono-label mb-2 flex items-center justify-between text-[0.5rem]">
            <span>JUNCTION PHASES</span>
            <span>
              {greenCount}G / {signalEntries.length}N
            </span>
          </div>
          <div className="max-h-48 space-y-px overflow-y-auto pr-1">
            {signalEntries.map(([id, phase]) => (
              <button key={id} type="button" onClick={() => inspect("junction", id)}
                className="flex w-full items-center gap-2 border-b border-hairline py-1 text-left font-mono text-[0.58rem] hover:bg-bg focus-visible:outline focus-visible:outline-signal">
                <span
                  aria-hidden
                  className="h-1.5 w-1.5 shrink-0"
                  style={{ background: phaseTone(String(phase)) }}
                />
                <span className="text-muted">{id}</span>
                <span
                  className="ml-auto uppercase tracking-[0.04em]"
                  style={{ color: phaseTone(String(phase)) }}
                >
                  {String(phase).replace(/_/g, " ")}
                </span>
              </button>
            ))}
            {!signalEntries.length ? (
              <p className="py-3 font-mono text-[0.6rem] text-muted">no snapshot yet</p>
            ) : null}
          </div>
        </div>

        <div className="mt-4 border-t border-hairline pt-3">
          <div className="mono-label text-[0.48rem]">ACTIVE UNITS</div>
          <div className="mt-1 font-mono text-[0.62rem] text-ink">
            {state?.active_ambulances.length ? state.active_ambulances.join(" / ") : "none"}
          </div>
        </div>

        {vmsEntries.length ? (
          <div className="mt-3">
            <div className="mono-label mb-1 text-[0.48rem]">VMS ADVISORIES</div>
            {vmsEntries.slice(0, 3).map(([node, text]) => (
              <p key={node} className="border-b border-hairline py-1.5 font-mono text-[0.58rem] leading-relaxed text-muted">
                <span className="text-ink">{node}</span> {String(text)}
              </p>
            ))}
          </div>
        ) : null}
      </aside>

      {/* Bottom timeline */}
      <div className="relative z-20 border-t border-hairline bg-bg px-3 py-3 lg:absolute lg:inset-x-0 lg:bottom-0 lg:px-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={`h-1.5 w-1.5 ${
                status === "live" ? "bg-signal" : status === "connecting" ? "bg-muted" : "bg-emergency"
              }`}
            />
            <span className="mono-label text-[0.5rem] text-muted">
              {status === "live" ? "LIVE API" : status === "connecting" ? "CONNECTING..." : "MOCK FALLBACK"}
            </span>
            <Tag tone={state?.preemption_enabled ? "accept" : "neutral"}>
              PREEMPTION {state?.preemption_enabled ? "ON" : "OFF"}
            </Tag>
          </div>
          <div className="min-w-[160px] flex-1">
            <Scrubber value={state?.tick ?? 0} max={MAX_TICKS} onSeek={seek} label="TIMELINE" />
          </div>
          <div className="flex items-center gap-1.5">
            {[5, 25, 100].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => state && seek(state.tick + n)}
                className="mono-label border border-hairline px-2 py-1.5 text-[0.5rem] text-muted transition-colors duration-500 ease-instrument hover:border-ink/40 hover:text-ink"
              >
                +{n}
              </button>
            ))}
          </div>
          <div className="flex items-baseline gap-2">
            <span className="mono-label text-[0.48rem] text-muted">TICK</span>
            <span className="font-mono text-sm tabular-nums text-ink">
              {String(state?.tick ?? 0).padStart(4, "0")}
            </span>
          </div>
        </div>
      </div>
    </div>
    {inspecting && <AgentInspector
      agent={agent} onAgent={setAgent} onClose={() => setInspecting(false)}
      live={source === "live"} junctions={signalEntries.map(([id]) => id)}
      vehicles={state?.inspector_vehicle_ids ?? state?.active_ambulances ?? []}
    />}
    </>
  );
}
