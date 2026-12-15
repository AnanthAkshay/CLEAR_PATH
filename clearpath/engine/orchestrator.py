"""ClearPathEngine: main event-loop orchestrator for the ClearPath simulation.

Wires up every component and drives the per-tick cycle in a fixed order:

  1. ``simulator.step()`` / ``get_world_view()``
  2. ``bus.step(t)`` – deliver pending messages
  3. Agent steps in priority order:
       Security (stream validation) →
       Dispatcher (reroute check) →
       JunctionAgents →
       GuidanceAgent
  4. Metrics collection
  5. ``snapshot()`` available for the dashboard / API

A run-mode flag ``preemption_enabled`` lets callers run the same seeded
scenario with and without corridor preemption so the two results can be
compared fairly.

Emergency requests
------------------
``submit_emergency_request(request)`` validates via SecurityAgent first.
Only authenticated requests spawn an ambulance, trigger corridor planning,
and start junction negotiation.  Spoofed requests have zero effect on any
signal and their block is counted in metrics.

Serialisable state
------------------
``snapshot()`` returns a plain dict (all values JSON-serialisable) holding
the current tick, vehicle positions, signal states, and metric summary.
It is used by both the FastAPI server and the Streamlit dashboard.

``reset(seed)`` tears everything down and re-initialises from scratch,
optionally with a different RNG seed, so the CLI scenario runner can keep
the same engine object across baseline / ClearPath runs.
"""

from __future__ import annotations

import logging
import os
from typing import Any, Dict, List, Optional, Tuple

from clearpath.agents.dispatcher import DispatcherAgent
from clearpath.agents.guidance import GuidanceAgent
from clearpath.agents.junction import JunctionAgent
from clearpath.agents.security import SecurityAgent
from clearpath.bus.message_bus import MessageBus
from clearpath.bus.messages import (
    PreemptionRequest, RecoveryStarted, ReserveNack, RevokePreemption, RoutePlan,
)
from clearpath.config import SimConfig, load_config
from clearpath.agents.max_pressure import apply_max_pressure
from clearpath.scenarios.traffic import POLICIES, ScenarioEvents, resolve_scenario
from clearpath.engine.decision_telemetry import DecisionTelemetry
from clearpath.engine.metrics import MetricsCollector
from clearpath.sim.backend import SimulationBackend
from clearpath.sim.simulator import Simulator

logger = logging.getLogger("clearpath.engine.ClearPathEngine")

# Message types counted as negotiation messages
_NEGOTIATION_TYPES = frozenset(
    {"ReserveCorridor", "ReserveAck", "ReserveNack", "EtaNotice", "GreenWavePrepare"}
)


# ─────────────────────────────────────────────────────────────────────────────
# Actuator Proxy
# ─────────────────────────────────────────────────────────────────────────────

class _ActuatorProxy:
    """Queues actuations from agents and applies them to the simulator when preemption is enabled."""

    def __init__(self, sim: SimulationBackend, engine: ClearPathEngine) -> None:
        self.sim = sim
        self.engine = engine
        self.pending: List[Tuple[Any, ...]] = []

    def set_signal_override(self, junction_id: str, phase: Any, reason: str = "") -> None:
        if self.engine.preemption_enabled:
            self.pending.append(("set", junction_id, phase, reason))

    def clear_signal_override(self, junction_id: str) -> None:
        if self.engine.preemption_enabled:
            self.pending.append(("clear", junction_id))

    def apply_yield(self, vehicle_ids: List[str], until_t: float) -> None:
        if self.engine.preemption_enabled:
            self.pending.append(("yield", vehicle_ids, until_t))

    def apply(self) -> None:
        for item in self.pending:
            if item[0] == "set":
                self.sim.set_signal_override(item[1], item[2], reason=item[3])
            elif item[0] == "clear":
                self.sim.clear_signal_override(item[1])
            elif item[0] == "yield":
                self.sim.apply_yield(item[1], item[2])
        self.pending.clear()


# ─────────────────────────────────────────────────────────────────────────────
# ClearPathEngine
# ─────────────────────────────────────────────────────────────────────────────

class ClearPathEngine:
    """Full simulation engine: wires all components and drives the tick loop.

    Parameters
    ----------
    config : SimConfig | None
        Simulation configuration; ``load_config()`` defaults are used when None.
    preemption_enabled : bool
        When False the engine refuses *all* preemption requests so the same
        seeded run can be used as a no-preemption baseline.
    demand_level : str
        Traffic demand passed to the TrafficGenerator (``"low"``, ``"med"``,
        ``"high"``).
    baseline : MetricsCollector | None
        A previously-collected baseline ``MetricsCollector`` whose ambulance
        travel time is used to compute ``improvement_pct`` in the metrics.
    """

    def __init__(
        self,
        config: Optional[SimConfig] = None,
        preemption_enabled: bool = True,
        demand_level: str = "med",
        baseline: Optional[MetricsCollector] = None,
        junction_policy: Optional[str] = None,
        rl_model: Optional[Any] = None,
        simulator_factory=Simulator,
    ) -> None:
        self.config, self.scenario = resolve_scenario(config or load_config())
        self.junction_policy = junction_policy or self.config.junction_policy
        if self.junction_policy not in POLICIES:
            raise ValueError(f"Unknown junction policy: {self.junction_policy}")
        if self.config.emergency_priority.mode == "adaptive" and self.junction_policy in {"rl", "ppo"}:
            raise ValueError("Adaptive emergency arbitration requires the rule-based junction controller")
        self.preemption_requested = preemption_enabled
        self.preemption_enabled = preemption_enabled and self.junction_policy not in {"fixed_time", "max_pressure"}
        self.demand_level = self.scenario.demand if self.scenario is not None else demand_level
        self.rl_model = rl_model
        self._simulator_factory = simulator_factory
        self.current_tick: int = 0

        self._build(baseline)

    # ─────────────────────────────────────────────────────────────────────────
    # Private construction / reset helpers
    # ─────────────────────────────────────────────────────────────────────────

    def _build(self, baseline: Optional[MetricsCollector]) -> None:
        """(Re-)initialise all components from scratch."""
        cfg = self.config

        self._last_msg_idx = 0
        self.decisions = DecisionTelemetry()
        self.inspector_rewards = {}
        self.inspector_reward_tick = None
        self._diagnostic_switches = set()
        self._diagnostic_reward = None
        if self.junction_policy in {"rl", "ppo"}:
            from clearpath.rl.rewards import MultiObjectiveReward, RewardConfig
            self._diagnostic_reward = MultiObjectiveReward(RewardConfig())
        self.emergency_conflicts = []
        self.emergency_lifecycle = []
        self._terminal_requests = {}
        self._conflict_offsets = {}
        self.bus = MessageBus(
            seed=cfg.seed, latency_ticks=1 if cfg.bus_latency_ticks is None else cfg.bus_latency_ticks,
            drop_probability=cfg.bus_drop_probability or 0.0,
        )
        self.scenario_events = ScenarioEvents(self.scenario) if self.scenario is not None else None
        supported = getattr(self._simulator_factory, "supported_policies", None)
        if supported is not None and self.junction_policy not in supported:
            raise ValueError(f"Selected simulator does not support {self.junction_policy}")
        if self.junction_policy == "ppo" and self.rl_model is None:
            path = cfg.ppo_checkpoint or os.environ.get("CLEARPATH_PPO_CHECKPOINT")
            if not path:
                raise ValueError("PPO requires a trained checkpoint configured by the operator")
            try:
                from clearpath.rl.ppo import PPOJunctionPolicy
                self.rl_model = PPOJunctionPolicy.load(path)
            except (ImportError, FileNotFoundError) as exc:
                raise ValueError("PPO dependencies or the configured checkpoint are unavailable") from exc
        self.sim: SimulationBackend = self._simulator_factory(cfg, demand_level=self.demand_level)
        supported = getattr(self.sim, "supported_policies", None)
        if supported is not None and self.junction_policy not in supported:
            self.sim.close()
            raise ValueError(f"Selected simulator does not support {self.junction_policy}")

        clock = lambda: float(self.sim.current_tick)   # noqa: E731

        self.security = SecurityAgent(
            "security", self.bus, cfg,
            self.sim.network.graph,
            clock=clock,
        )
        self.dispatcher = DispatcherAgent(
            "dispatcher", self.bus, cfg,
            self.sim.network,
            clock=clock,
        )
        self.actuator = _ActuatorProxy(self.sim, self)
        self.junctions: Dict[str, JunctionAgent] = {
            node: JunctionAgent(
                node, self.bus, cfg, self.sim.network, self.actuator,
                policy="rl" if self.junction_policy in {"rl", "ppo"} else "rule", rl_model=self.rl_model,
            )
            for node in self.sim.network.graph.nodes
        }
        self.guidance = GuidanceAgent(
            "guidance", self.bus,
            network=self.sim.network,
            actuator=self.actuator,
            drive_left=True,  # India default
        )

        self.metrics = MetricsCollector(cfg, baseline=baseline)
        self._active_ambulances: Dict[str, Dict[str, Any]] = {}  # vehicle_id → plan info
        self._blocked_requests: List[Dict[str, Any]] = []

    # ─────────────────────────────────────────────────────────────────────────
    # Public API
    # ─────────────────────────────────────────────────────────────────────────

    def step(self) -> None:
        """Advance one full simulation tick in the mandated order.

        Order
        -----
        1. simulator.step() – vehicle kinematics, signals, spawning
        2. get_world_view() – immutable read-only snapshot
        3. bus.step(t)      – deliver pending messages to agents
        4. Agent steps:
             a. Security (stream validation of active ambulances)
             b. Dispatcher (congestion-triggered re-route check)
             c. JunctionAgents (ETA refresh, hold/release)
             d. GuidanceAgent  (lane advisories, yield orders)
        5. apply agent actuations to the simulator
        6. metrics.record()
        """
        if self.scenario_events is not None:
            self.scenario_events.before_tick(self)
        self.current_tick += 1
        t = self.current_tick

        # 1. Advance physics
        approaches = [
            (vehicle, vehicle.edge[1]) for vehicle in self.sim.vehicles.values() if vehicle.is_ambulance
        ] if self._diagnostic_reward is not None else ()
        self.sim.step()

        # 2. Snapshot world
        world_view = self.sim.get_world_view()
        if self._diagnostic_reward is not None:
            self.inspector_rewards = self._diagnostic_reward.components(
                self.sim, world_view, None, None, self._diagnostic_switches,
                additional_approaches=approaches,
            )
            self.inspector_reward_tick = t

        # 3. Bus delivery
        self.bus.step(t)

        # 4a. Security: stream-validate every active ambulance
        for vid in list(self._active_ambulances):
            veh = self.sim.vehicles.get(vid)
            if veh is None:
                if vid in getattr(self.sim, "pending_ambulances", ()):
                    continue
                if vid in self.sim.completed_ambulances:
                    active_plan = self._active_ambulances[vid].get("plan", {})
                    if active_plan.get("leg", "outbound") == "outbound":
                        return_plan = self.dispatcher.dispatch_return(vid, world_view)
                        if return_plan and return_plan.get("path"):
                            self.sim.completed_ambulances.discard(vid)
                            self.sim.spawn_ambulance(vid, return_plan["path"])
                            self._active_ambulances[vid]["plan"] = return_plan
                            self.decisions.event(
                                t,
                                "dispatch",
                                vid,
                                f"Dispatched return leg from {return_plan['origin']} to {return_plan['node']}.",
                            )
                            continue
                # Ambulance completed its run
                if self.config.emergency_priority.mode == "adaptive":
                    reason = "completed" if vid in self.sim.completed_ambulances else "vehicle unavailable"
                    self.cancel_emergency(vid, reason)
                else:
                    self._active_ambulances.pop(vid, None)
                continue
            if self.config.emergency_priority.mode == "adaptive" and t >= self._active_ambulances[vid]["expires_at"]:
                self.cancel_emergency(vid, "request expired")
                continue
            # Build a lightweight telemetry object from live state
            x, y = self.sim.network.edge_position(veh.edge, veh.offset_m)
            bearing = self.sim.network.edge_bearing(*veh.edge)
            from clearpath.bus.messages import Telemetry
            telem = Telemetry(
                x=x, y=y,
                speed_mps=veh.speed,
                accel_mps2=0.0,
                heading_deg=bearing,
                edge_id=f"{veh.edge[0]}_{veh.edge[1]}",
                lane=veh.lane,
                vehicle_id=vid,
            )
            if not self.security.validate_stream(telem) and self.config.emergency_priority.mode == "adaptive":
                self.cancel_emergency(vid, "authorization revoked")

        # 4b. Dispatcher reroute check
        self.dispatcher.step(world_view, t)

        # Synchronize any dynamic traffic reroute to the simulator vehicle and corridor tracker
        for vid, entry in list(self._active_ambulances.items()):
            plan = self.dispatcher._plans.get(vid)
            if plan and plan.get("path"):
                entry["plan"] = plan
                if vid in self.sim.vehicles:
                    veh = self.sim.vehicles[vid]
                    curr_path = plan["path"]
                    curr_target = veh.edge[1]
                    if curr_target in curr_path:
                        target_idx = curr_path.index(curr_target)
                        self.sim.update_route(vid, curr_path[target_idx + 1:])

        # 4c. Junction agents
        if self.junction_policy not in {"fixed_time", "max_pressure"}:
            for junction in self.junctions.values():
                junction.step(world_view, t)
                offset = self._conflict_offsets.get(junction.id, 0)
                for event in junction.conflict_events[offset:]:
                    for vehicle_id, impact in event["estimated_impact"].items():
                        if impact["movement"] != "mutually_exclusive":
                            continue
                        count = len(self.dispatcher.reroute_events)
                        self.dispatcher.consider_conflict_reroute(
                            vehicle_id, junction.id, impact["estimated_delay_s"], world_view,
                        )
                        decisions = self.dispatcher.reroute_events[count:]
                        event["rerouting"].extend(decisions or [{
                            "vehicle_id": vehicle_id, "reason": "no eligible detour meeting route and cooldown guards",
                        }])
                    self.emergency_conflicts.append(event)
                    self.decisions.event(t, "conflict", junction.id,
                                         f"Selected {event['selected_emergency']}. {event['reason']}.")
                self._conflict_offsets[junction.id] = len(junction.conflict_events)

        # 4d. Guidance
        self.guidance.step(world_view, t)

        # 4e. Apply agent actuations to simulator
        self.actuator.apply()
        if self._diagnostic_reward is not None:
            self._diagnostic_switches = {
                node for node, junction in self.junctions.items()
                if junction.latest_rl_decision and junction.latest_rl_decision["tick"] == t
                and junction.latest_rl_decision.get("mask", [False])[0]
                and world_view.signals[node] != self.sim.signals[node].phase.value
                and self.sim.signals[node].phase.value.endswith("YELLOW")
            }
        if self.junction_policy in {"max_pressure", "emergency_max_pressure"}:
            protected = {
                node for node, junction in self.junctions.items()
                if self.preemption_enabled and junction.has_emergency_control
            }
            apply_max_pressure(self.sim, world_view, protected)
        if self.scenario_events is not None:
            self.scenario_events.record_reroutes(self)

        # 5. Metrics – scan newly published messages for negotiation / recovery
        self._process_new_messages()
        self.decisions.collect(self)
        self.metrics.record(t, world_view, self.sim)
        emergency_override = any(
            signal.is_preempted and (signal.override_reason.startswith("ambulance ") or signal.override_reason == "rl_preempt")
            for signal in self.sim.signals.values()
        )
        if emergency_override:
            self.metrics.on_preemption_start(t, world_view)
        else:
            self.metrics.on_preemption_end(t, world_view)

    def submit_emergency_request(
        self,
        request: PreemptionRequest,
        incident_type: str = "general",
        ground_truth_valid: Optional[bool] = None,
        target_hospital_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Authenticate then act on a preemption request.

        Parameters
        ----------
        request : PreemptionRequest
            Signed request from an ambulance unit.
        incident_type : str
            Hospital specialty selector (e.g. ``"trauma"``, ``"cardiac"``).
        ground_truth_valid : bool | None
            True when the scenario runner knows this is a genuine request;
            False when it is a known spoof.  Used only to update false-accept /
            false-reject counters.
        target_hospital_id : str | None
            Explicit hospital ID to override automated triage ranking.

        Returns
        -------
        dict
            ``{"authenticated": bool, "auth": AuthResult, "dispatch": dict | None}``
        """
        request.ts = float(self.sim.current_tick)

        # Always authenticate (counter tracks all attempts)
        auth = self.security.authenticate(request)
        self.bus.publish(auth)
        self.dispatcher.on_message(auth)

        # Record security metrics
        self.metrics.on_security_result(
            allowed=auth.is_authenticated,
            reasons=list(auth.reasons),
            ground_truth_valid=ground_truth_valid,
        )

        if not auth.is_authenticated:
            self.decisions.event(self.current_tick, "security", request.vehicle_id, "Emergency request rejected by the gateway.")
            logger.info(
                "Rejected preemption for %s: %s", request.vehicle_id, auth.security_log
            )
            block = {
                "tick": self.current_tick,
                "vehicle_id": request.vehicle_id,
                "reasons": list(auth.reasons),
                "risk_score": auth.risk_score,
            }
            self._blocked_requests.append(block)
            return {"authenticated": False, "auth": auth, "dispatch": None}

        # Plan the corridor
        if (self.config.emergency_priority.mode == "adaptive"
                and (request.vehicle_id in self._active_ambulances
                     or request.vehicle_id in self._terminal_requests)):
            return {"authenticated": True, "auth": auth, "dispatch": {"dispatched": False, "reason": "request already active or closed this tick"}}
        world_view = self.sim.get_world_view()
        dispatch = self.dispatcher.dispatch(
            request.vehicle_id,
            request.incident_loc,
            incident_type,
            world_view,
            target_hospital_id=target_hospital_id,
            severity=request.severity,
        )

        self.decisions.dispatch(self.current_tick, dispatch, self.dispatcher._plans.get(request.vehicle_id), target_hospital_id)
        if dispatch.get("dispatched"):
            path = dispatch["path"]
            vid = request.vehicle_id
            if vid not in self.sim.vehicles:
                try:
                    self.sim.spawn_ambulance(path[0], path[-1], route=list(path), vehicle_id=vid)
                except Exception as exc:
                    logger.warning("Could not spawn ambulance: %s", exc)
            else:
                amb = self.sim.vehicles[vid]
                if len(path) >= 2 and (path[0], path[1]) == amb.edge:
                    self.sim.update_route(vid, path[2:])
                elif len(path) >= 1 and path[0] == amb.edge[1]:
                    self.sim.update_route(vid, path[1:])

            if self.preemption_enabled or self.scenario is not None:
                self._active_ambulances[vid] = {
                    "plan": dispatch,
                    "start_tick": self.current_tick,
                    "expires_at": self.current_tick + self.config.emergency_priority.request_lifetime_s,
                }
                logger.info("Dispatched %s → %s (preemption active)", vid, dispatch.get("hospital_id"))
            else:
                logger.info("Dispatched %s → %s (baseline run, no preemption)", vid, dispatch.get("hospital_id"))
        else:
            logger.warning("Dispatch failed for %s: %s", request.vehicle_id, dispatch.get("reason", "unknown"))

        return {"authenticated": True, "auth": auth, "dispatch": dispatch}

    def cancel_emergency(self, vehicle_id: str, reason: str = "cancelled") -> bool:
        """Close an active request without removing the physical vehicle."""
        if self._active_ambulances.pop(vehicle_id, None) is None:
            return False
        self._terminal_requests[vehicle_id] = self.current_tick
        self.dispatcher.close_request(vehicle_id)
        message = RevokePreemption(
            vehicle_id=vehicle_id, reason=reason, ts=float(self.current_tick),
            sender="engine", recipient="*",
        )
        for junction in self.junctions.values():
            junction.cancel_reservation(vehicle_id, float(self.current_tick), reason)
        self.guidance.on_message(message)
        self.bus.publish(message)
        self.decisions.event(self.current_tick, "request closed", vehicle_id, reason)
        self.emergency_lifecycle.append({
            "type": "emergency_request_closed", "tick": self.current_tick,
            "vehicle_id": vehicle_id, "reason": reason,
        })
        return True

    def reset(self, seed: Optional[int] = None) -> None:
        """Tear down and rebuild the engine, optionally with a new RNG seed.

        This lets the scenario runner reuse the same engine object for the
        baseline and ClearPath runs without duplicating setup code.
        """
        if seed is not None:
            # Build a new config with the override seed (config is frozen)
            overrides: Dict[str, Any] = {}
            for f in self.config.__dataclass_fields__:  # type: ignore[attr-defined]
                overrides[f] = getattr(self.config, f)
            overrides["seed"] = seed
            self.config = SimConfig(**overrides)

        self.current_tick = 0
        self._active_ambulances = {}
        self._blocked_requests = []
        self.sim.close()
        self._build(baseline=self.metrics.baseline)

    def close(self) -> None:
        """Release backend resources when the caller finishes a run."""
        self.sim.close()

    def inject_traffic_jam(self, u: str, v: str, num_vehicles: int = 8) -> List[str]:
        """Inject an intentional civilian traffic bottleneck onto a road corridor."""
        return self.sim.inject_traffic_jam(u, v, num_vehicles=num_vehicles)

    def clear_traffic_jams(self, u: Optional[str] = None, v: Optional[str] = None) -> int:
        """Clear traffic congestion bottlenecks."""
        return self.sim.clear_traffic_jams(u, v)


    def snapshot(self) -> Dict[str, Any]:
        """Return a JSON-serialisable state snapshot for the dashboard / API."""
        wv = self.sim.get_world_view()
        vehicles_data = [
            {
                "id": v.id,
                "kind": v.kind,
                "edge": list(v.edge),
                "offset_m": v.offset_m,
                "speed_mps": v.speed_mps,
                "lane": v.lane,
                "x": v.x,
                "y": v.y,
                "heading_deg": v.heading_deg,
                "is_stopped": v.is_stopped,
                "wait_time_s": v.wait_time_s,
            }
            for v in wv.vehicles
        ]
        signals_data = {
            node: ctrl.current_phase().value
            for node, ctrl in self.sim.signals.items()
        }
        return {
            "tick": self.current_tick,
            "tick_seconds": self.config.tick_seconds,
            "preemption_enabled": self.preemption_enabled,
            "vehicles": vehicles_data,
            "signals": signals_data,
            "queues": {f"{u}_{v}": q for (u, v), q in wv.queues.items()},
            "densities": {f"{u}_{v}": d for (u, v), d in wv.densities.items()},
            "active_ambulances": list(self._active_ambulances.keys()),
            "blocked_requests": list(self._blocked_requests),
            "vms_board": dict(self.guidance.vms_board),
            "metrics_summary": self.metrics.summary(),
            "scenario": self.config.scenario,
            "junction_policy": self.junction_policy,
            "emergency_priority": self.preemption_enabled,
            "scenario_events": list(self.scenario_events.events) if self.scenario_events else [],
            "inspector_vehicle_ids": sorted(set(self.sim.ambulance_starts) | self.decisions.dispatches.keys())[-64:],
            "closed_edges": [list(edge) for edge in sorted(self.sim.closed_edges)],
            "emergency_arbitration": self.config.emergency_priority.mode,
            "emergency_conflicts": list(self.emergency_conflicts),
            "emergency_reroutes": list(self.dispatcher.reroute_events),
            "emergency_lifecycle": list(self.emergency_lifecycle),
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Backward-compat shim (old Orchestrator interface still used by tests)
    # ─────────────────────────────────────────────────────────────────────────

    def handle_preemption_request(
        self, request: PreemptionRequest, incident_type: str = "general"
    ) -> Dict[str, Any]:
        """Alias for :meth:`submit_emergency_request` (old API)."""
        return self.submit_emergency_request(request, incident_type)

    # ─────────────────────────────────────────────────────────────────────────
    # Private helpers
    # ─────────────────────────────────────────────────────────────────────────

    def _process_new_messages(self) -> None:
        """Scan recently published bus messages and update negotiation / recovery metrics."""
        # We track the index of the last-processed message to avoid double-counting.
        last_idx = getattr(self, "_last_msg_idx", 0)
        new_msgs = self.bus.message_log[last_idx:]
        self._last_msg_idx = len(self.bus.message_log)

        for msg in new_msgs:
            msg_type = getattr(msg, "type", type(msg).__name__)
            if msg_type in _NEGOTIATION_TYPES:
                self.metrics.on_negotiation_message(msg_type)
            if msg_type == "RecoveryStarted":
                self.metrics.on_recovery_start(msg.junction_id, msg.ts)
            elif msg_type == "RecoveryDone":
                self.metrics.on_recovery_end(msg.junction_id, msg.ts)


# ─────────────────────────────────────────────────────────────────────────────
# Legacy Orchestrator alias (preserves import compatibility with existing tests)
# ─────────────────────────────────────────────────────────────────────────────

class Orchestrator(ClearPathEngine):
    """Backward-compatible alias for ClearPathEngine.

    The old ``Orchestrator`` class accepted ``(config, bus)`` and exposed
    ``handle_preemption_request``.  ``ClearPathEngine`` supersedes it; this
    subclass keeps the old constructor signature so pre-existing test code
    continues to import and use it without modification.
    """

    def __init__(
        self,
        config: Optional[SimConfig] = None,
        bus: Optional[MessageBus] = None,
        preemption_enabled: bool = True,
    ) -> None:
        # ClearPathEngine creates its own bus; if the caller supplied one we
        # swap it in after construction.
        super().__init__(config=config, preemption_enabled=preemption_enabled)
        if bus is not None:
            # Re-wire all agents to the caller-supplied bus
            self.bus = bus
            self._rewire_bus(bus)

    def _rewire_bus(self, bus: MessageBus) -> None:
        """Swap every agent's bus reference to the supplied one."""
        for agent in [self.security, self.dispatcher, self.guidance, *self.junctions.values()]:
            agent.bus = bus
            # Re-subscribe under the new bus
            bus.subscribe(agent.id, agent.on_message)
