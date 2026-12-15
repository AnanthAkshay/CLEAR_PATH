"use client";

import { useEffect, useState } from "react";
import { liveApi } from "@/lib/api";
import type { Conflict, InspectorKind, InspectorSnapshot, RoadReading } from "@/lib/inspection";

type Agent = { kind: InspectorKind; id: string };
const ACTIONS = ["Hold", "Switch", "Extend", "Preempt green"];
const CONTROL = "min-h-10 border border-hairline bg-raised px-3 py-2 text-sm text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-signal";

function number(value: number | null | undefined, unit = "") {
  return value == null ? "Unavailable" : `${Number(value.toFixed(2))}${unit}`;
}

function label(value: string) {
  return value.replaceAll("_", " ");
}

function RoadTable({ title, roads }: { title: string; roads: RoadReading[] }) {
  return (
    <div className="min-w-0">
      <h4 className="mb-2 text-sm font-semibold text-ink">{title}</h4>
      {!roads.length ? <p className="text-sm text-muted">No links in this view.</p> : (
        <table className="w-full border-collapse text-left text-xs text-ink">
          <thead className="border-y border-hairline text-muted">
            <tr><th className="py-2 pr-2">Link</th><th className="px-2 text-right">Veh/km</th><th className="pl-2 text-right">Queue</th></tr>
          </thead>
          <tbody>
            {roads.map((road) => (
              <tr key={`${road.from}:${road.to}`} className="border-b border-hairline font-mono tabular-nums">
                <td className="py-2 pr-2">{road.from} → {road.to}{road.closed && <span className="ml-1 text-emergency">closed</span>}</td>
                <td className="px-2 text-right">{number(road.density_veh_km)}</td>
                <td className="pl-2 text-right">{road.queue_vehicles}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function Conflicts({ conflicts }: { conflicts: Conflict[] }) {
  return (
    <section className="border-t border-hairline pt-4">
      <h3 className="text-base font-semibold text-ink">Emergency arbitration</h3>
      {!conflicts.length && <p className="mt-2 text-sm text-muted">No adaptive conflict decision recorded for this agent.</p>}
      {[...conflicts].reverse().map((event, index) => (
        <div key={`${event.tick}:${event.junction_id}:${index}`} className="mt-3 border-b border-hairline pb-3">
          <p className="text-sm text-ink"><b>{event.selected_emergency}</b> selected at {event.junction_id} · tick {event.tick}</p>
          <p className="mt-1 text-sm text-muted">{event.reason}.</p>
          <dl className="mt-2 space-y-2 text-xs">
            {Object.entries(event.priority_factors).map(([id, factors]) => (
              <div key={id}>
                <dt className="font-mono text-ink">{id} · score {number(event.priority_scores[id])}</dt>
                <dd className="mt-1 text-muted">
                  {factors.severity} · ETA {number(factors.eta_s, " s")} · wait {number(factors.waiting_s, " s")}
                  {" · "}overlap {number(factors.route_overlap * 100, "%")} · {factors.alternative_routes} alternatives
                </dd>
                {event.estimated_impact[id] && <dd className="mt-1 text-muted">
                  {label(event.estimated_impact[id].movement)} · estimated delay {number(event.estimated_impact[id].estimated_delay_s, " s")}
                </dd>}
              </div>
            ))}
          </dl>
          {event.rerouting.map((item, i) => (
            <p key={i} className="mt-2 text-xs text-muted">{item.vehicle_id} · {item.reason}{item.new_path && ` · ${item.new_path.join(" → ")}`}</p>
          ))}
        </div>
      ))}
    </section>
  );
}

function JunctionDetails({ data }: { data: InspectorSnapshot }) {
  const decision = data.decision;
  const rule = data.latest_rule_event;
  return (
    <>
      <section>
        <h3 className="text-lg font-semibold text-ink">{data.id} · {label(data.phase ?? "unknown")}</h3>
        <p className="mt-1 text-sm text-muted">
          Phase elapsed {number(data.phase_elapsed_s, " s")} · {data.transition_target ? `transition to ${label(data.transition_target)}` : label(data.junction_state ?? "unknown")}
          {data.override_reason && ` · ${label(data.override_reason)}`}
        </p>
      </section>
      <section className="border-t border-hairline pt-4">
        <h3 className="text-base font-semibold text-ink">{decision?.kind === "learned" ? `Learned decision · ${decision.algorithm ?? "RL"}` : decision?.kind === "safety" ? "Safety intervention" : "Rule-based control"}</h3>
        <p className="mt-2 text-sm text-muted">
          {decision ? `Tick ${decision.tick}. ${decision.explanation}` : rule ? `Tick ${rule.t}. ${rule.reason}.` : "No agent decision recorded yet. Current signal state is shown above."}
        </p>
        {decision?.mask && (
          <>
            <p className="mt-2 text-xs text-muted">Estimated approach · {number(decision.ambulance_distance_m, " m")} · ETA {number(decision.ambulance_eta_s, " s")} · schema {decision.schema}{decision.input_signal_phase && ` · input phase ${label(decision.input_signal_phase)}`}</p>
            <table className="mt-3 w-full text-left text-xs">
              <caption className="pb-2 text-left text-xs text-muted">{decision.q_values ? "Q-values estimate return. Safety masks determine which actions are eligible." : "Safety masks determine which actions are eligible."}</caption>
              <thead className="border-y border-hairline text-muted">
                <tr><th className="py-2">Action</th><th className="px-2">Eligibility</th>{decision.q_values && <th className="text-right">Q-value</th>}</tr>
              </thead>
              <tbody>
                {ACTIONS.map((action, i) => (
                  <tr key={action} className="border-b border-hairline text-ink">
                    <td className="py-2">{action}{decision.selected_action === i && <strong className="block text-signal">Selected</strong>}</td>
                    <td className="px-2">{decision.mask?.[i] ? "Allowed" : decision.mask_reasons?.[i] ?? "Prohibited"}</td>
                    {decision.q_values && <td className="text-right font-mono tabular-nums">{number(decision.q_values[i])}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
            {decision.observation && <details className="mt-3 border-b border-hairline pb-2 text-xs">
              <summary className="cursor-pointer py-1 font-medium text-ink focus-visible:outline focus-visible:outline-signal">Recorded model input vector</summary>
              <p className="mt-1 break-words font-mono text-muted">{decision.observation.map((value, i) => `${i}=${number(value)}`).join(" · ")}</p>
            </details>}
          </>
        )}
      </section>
      <section className="border-t border-hairline pt-4">
        <h3 className="mb-3 text-base font-semibold text-ink">Observed traffic · tick {data.tick}</h3>
        <div className="grid gap-4 xl:grid-cols-2">
          <RoadTable title="Incoming" roads={data.incoming ?? []} />
          <RoadTable title="Outgoing" roads={data.outgoing ?? []} />
        </div>
        {!!data.neighbors?.length && (
          <div className="mt-4">
            <h4 className="text-sm font-semibold text-ink">Neighboring junctions</h4>
            <p className="mt-1 text-xs text-muted">
              {decision?.include_neighbors ? "Neighbor phase and queue are model inputs. Values below reflect the current snapshot." : "Current neighbor readings. This decision did not use neighbor phase or queue inputs."}
            </p>
            <ul className="mt-2 grid gap-x-4 sm:grid-cols-2">
              {data.neighbors.map((node) => <li key={node.id} className="border-b border-hairline py-2 font-mono text-xs text-ink">{node.id} · {label(node.phase)} · queue {node.incoming_queue}</li>)}
            </ul>
          </div>
        )}
      </section>
      {data.diagnostic_reward && (
        <section className="border-t border-hairline pt-4">
          <h3 className="text-base font-semibold text-ink">Live reward diagnostic</h3>
          <p className="mt-1 text-xs text-muted">Tick {data.diagnostic_tick}. Phase 03 objective applied to observed outcomes. Live action selection uses the checkpoint and its safety mask.</p>
          <dl className="mt-2 grid gap-x-4 sm:grid-cols-2">
            {Object.entries(data.diagnostic_reward).map(([key, value]) => (
              <div key={key} className="flex justify-between gap-2 border-b border-hairline py-2 text-xs text-ink"><dt>{label(key)}</dt><dd className="font-mono">{number(value)}</dd></div>
            ))}
          </dl>
        </section>
      )}
    </>
  );
}

function RouteDetails({ data }: { data: InspectorSnapshot }) {
  const dispatch = data.dispatch;
  return (
    <>
      <section>
        <h3 className="text-lg font-semibold text-ink">{data.vehicle_id ?? "Dispatcher"}</h3>
        {!dispatch && !data.vehicle && <p className="mt-2 text-sm text-muted">Dispatch an emergency to inspect route and hospital decisions here.</p>}
        {data.vehicle && <p className="mt-2 font-mono text-sm text-ink">{data.vehicle.edge.join(" → ")} · {number(data.vehicle.speed_mps, " m/s")} · stopped {number(data.vehicle.wait_s, " s")}</p>}
        {data.completed_tick != null && <p className="mt-2 text-sm text-ink">Arrived at tick {data.completed_tick}.</p>}
      </section>
      {dispatch && (
        <section className="border-t border-hairline pt-4">
          <h3 className="text-base font-semibold text-ink">Dispatch decision · tick {dispatch.tick}</h3>
          <p className="mt-1 text-sm text-muted">
            {dispatch.selected_hospital
              ? dispatch.requested_hospital
                ? `Route planned to requested hospital ${dispatch.selected_hospital}.`
                : `Selected ${dispatch.selected_hospital} from the hospital ranking.`
              : dispatch.reason}
          </p>
          {!!dispatch.hospitals.length && (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left text-xs text-ink">
                <thead className="border-y border-hairline text-muted"><tr><th className="py-2 pr-3">Hospital</th><th className="pr-3">Travel</th><th className="pr-3">ER wait</th><th className="pr-3">Beds</th><th>Score</th></tr></thead>
                <tbody>{dispatch.hospitals.map((hospital) => (
                  <tr key={hospital.hospital_id} className="border-b border-hairline font-mono">
                    <td className="py-2 pr-3">{hospital.hospital_id}</td><td>{number(hospital.travel_time_s, " s")}</td>
                    <td>{number(hospital.hospital_wait_s, " s")}</td><td>{hospital.beds}</td><td>{number(hospital.score)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {!!dispatch.alternatives.length && <div className="mt-4">
            <h4 className="text-sm font-semibold text-ink">Candidate routes at dispatch</h4>
            <ul className="mt-1 space-y-1 font-mono text-xs text-muted">
              {dispatch.alternatives.map((route, i) => <li key={i}>{route.path.join(" → ")} · estimated cost {number(route.cost_s, " s")}</li>)}
            </ul>
          </div>}
        </section>
      )}
      {!!data.active_path?.length && <section className="space-y-2 border-t border-hairline pt-4">
        <h3 className="text-base font-semibold text-ink">Latest route</h3>
        <p className="font-mono text-xs text-ink">{data.active_path.join(" → ")}</p>
        <p className="text-xs text-muted">Stored plan cost {number(data.estimated_route_cost_s, " s")}</p>
        <RoadTable title="Current congestion along route" roads={data.route_links ?? []} />
      </section>}
      {!!data.reroutes?.length && <section className="border-t border-hairline pt-4">
        <h3 className="text-base font-semibold text-ink">Rerouting decisions</h3>
        {data.reroutes.map((event, i) => <p key={i} className="mt-2 text-xs text-muted">
          Tick {event.tick} · {event.reason} · estimated saving {number(event.estimated_gain_s, " s")}
          <span className="block font-mono text-ink">{event.new_path.join(" → ")}</span>
        </p>)}
      </section>}
    </>
  );
}

export function AgentInspector({ agent, onAgent, onClose, live, junctions, vehicles }: {
  agent: Agent;
  onAgent: (agent: Agent) => void;
  onClose: () => void;
  live: boolean;
  junctions: string[];
  vehicles: string[];
}) {
  const [data, setData] = useState<InspectorSnapshot | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setData(null);
    setFailed(false);
    if (!live) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const snapshot = await liveApi.inspect(agent.kind, agent.id);
        if (active) {
          setData(snapshot);
          setFailed(false);
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) timer = setTimeout(refresh, 1250);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [agent.kind, agent.id, live]);

  const options = [...new Set([...vehicles, ...(data?.vehicles ?? [])])];
  return (
    <section id="agent-inspector" className="shell scroll-mt-24 border-t border-hairline py-8 text-ink" aria-labelledby="inspector-title">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h2 id="inspector-title" className="text-2xl font-semibold">Agent decision inspector</h2>
          <p className="mt-1 text-sm text-muted">{data && live ? `Live tick ${data.tick} · ${label(data.policy)}` : "Live simulation telemetry"}</p>
        </div>
        <div className="flex max-w-full flex-wrap items-end gap-2">
          <label className="grid gap-1 text-xs text-muted">Agent
            <select className={CONTROL} value={`${agent.kind}:${agent.id}`} onChange={(event) => {
              const [kind, ...rest] = event.target.value.split(":");
              onAgent({ kind: kind as InspectorKind, id: rest.join(":") });
            }}>
              <option value="dispatcher:">Dispatcher</option>
              <optgroup label="Intersections">{junctions.map((id) => <option key={id} value={`junction:${id}`}>{id}</option>)}</optgroup>
              {options.length > 0 && <optgroup label="Emergency vehicles">{options.map((id) => <option key={id} value={`vehicle:${id}`}>{id}</option>)}</optgroup>}
            </select>
          </label>
          <button className={`${CONTROL} hover:bg-bg`} type="button" onClick={onClose}>Close inspector</button>
        </div>
      </header>
      {!live ? <p className="py-6 text-sm text-muted">Connect the live simulation API to inspect decisions.</p>
        : failed ? <p role="status" className="py-6 text-sm text-muted">Live decision data is unavailable. The inspector will retry.</p>
          : !data ? <p role="status" className="py-6 text-sm text-muted">Reading latest decisions…</p>
            : (
              <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1fr)]">
                <div className="min-w-0 space-y-5">
                  {data.kind === "junction" ? <JunctionDetails data={data} /> : <RouteDetails data={data} />}
                  <Conflicts conflicts={data.conflicts ?? []} />
                </div>
                <aside className="min-w-0 border-t border-hairline pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0" aria-label="Decision timeline">
                  <h3 className="text-base font-semibold">Decision timeline</h3>
                  {!data.timeline.length ? <p className="mt-2 text-sm text-muted">Step the simulation or dispatch an emergency to see significant events.</p> : (
                    <ol className="mt-2 max-h-[34rem] overflow-y-auto">
                      {data.timeline.map((event, i) => (
                        <li key={`${event.tick}:${i}`} className="border-b border-hairline py-2">
                          <p className="font-mono text-xs text-muted">{event.tick} · {event.kind} · {event.subject}</p>
                          <p className="mt-1 text-sm text-ink">{event.summary}</p>
                        </li>
                      ))}
                    </ol>
                  )}
                </aside>
              </div>
            )}
    </section>
  );
}
