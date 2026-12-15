"""Bounded observations for the live decision inspector."""
from collections import OrderedDict, deque


ACTION_LABELS = ("hold", "switch", "extend", "preempt green")


class DecisionTelemetry:
    def __init__(self):
        self.timeline = deque(maxlen=160)
        self.dispatches = OrderedDict()
        self._junction_offsets = {}
        self._selections = {}
        self._reroute_offset = 0

    def event(self, tick, kind, subject, summary):
        self.timeline.append({"tick": tick, "kind": kind, "subject": subject, "summary": summary})

    def dispatch(self, tick, response, plan, requested_hospital=None):
        vid = response["vehicle_id"]
        weights = plan["weights"] if plan else {}
        alternatives = []
        for path in response.get("alternatives", ()):
            if path:
                costs = [weights.get(edge) for edge in zip(path, path[1:])]
                alternatives.append({"path": list(path), "cost_s": sum(costs) if all(cost is not None for cost in costs) else None})
        self.dispatches[vid] = {
            "vehicle_id": vid, "tick": tick, "reason": response.get("reason"),
            "selected_hospital": response.get("hospital_id"), "requested_hospital": requested_hospital,
            "hospitals": response.get("ranked", []), "alternatives": alternatives,
            "initial_path": list(response.get("path", ())),
        }
        self.dispatches.move_to_end(vid)
        if len(self.dispatches) > 32:
            self.dispatches.popitem(last=False)
        self.event(tick, "dispatcher", vid, (
            f"Dispatched to {response['hospital_id']}." if response.get("dispatched")
            else f"Dispatch did not produce a route ({response.get('reason', 'reason unavailable')})."
        ))

    def collect(self, engine):
        tick = engine.current_tick
        for node, junction in engine.junctions.items():
            offset = self._junction_offsets.get(node, 0)
            for item in junction.event_log[offset:]:
                self.event(item["t"], "junction", node, item["reason"])
            self._junction_offsets[node] = len(junction.event_log)
            decision = junction.latest_rl_decision
            if decision is None or decision["tick"] != tick:
                continue
            previous = self._selections.get(node, 0)
            selected = decision["selected_action"]
            if selected != previous:
                if selected is None:
                    self.event(tick, "safety", node, decision["explanation"])
                elif selected in (1, 3):
                    self.event(tick, "learned", node, f"{decision.get('algorithm', 'RL')} selected {ACTION_LABELS[selected]}.")
                self._selections[node] = selected
        for item in engine.dispatcher.reroute_events[self._reroute_offset:]:
            self.event(item["tick"], "reroute", item["vehicle_id"], item["reason"])
        self._reroute_offset = len(engine.dispatcher.reroute_events)

    def inspect(self, engine, kind, identifier):
        world = engine.sim.get_world_view()
        graph = engine.sim.network.graph

        def links(edges):
            return [{
                "from": u, "to": v, "density_veh_km": world.densities.get((u, v), 0.0),
                "queue_vehicles": world.queues.get((u, v), 0), "closed": (u, v) in world.closed_edges,
            } for u, v in edges]

        result = {
            "tick": world.tick, "policy": engine.junction_policy, "kind": kind, "id": identifier,
            "vehicles": sorted(set(engine.sim.ambulance_starts) | self.dispatches.keys()),
            "timeline": sorted(self.timeline, key=lambda event: event["tick"])[-40:],
        }
        if kind == "junction":
            junction = engine.junctions[identifier]
            signal = engine.sim.signals[identifier]
            neighbors = sorted(set(graph.predecessors(identifier)) | set(graph.successors(identifier)))
            affected = [event for event in engine.emergency_conflicts if event["junction_id"] == identifier]
            result.update(
                phase=signal.phase.value, phase_elapsed_s=signal.time_in_phase_s,
                transition_target=signal.pending_target.value if signal.pending_target else None,
                override_reason=signal.override_reason or None, junction_state=junction.state.value,
                incoming=links(graph.in_edges(identifier)), outgoing=links(graph.out_edges(identifier)),
                neighbors=[{
                    "id": node, "phase": world.signals.get(node),
                    "incoming_queue": sum(world.queues.get(edge, 0) for edge in graph.in_edges(node)),
                } for node in neighbors],
                decision=junction.latest_rl_decision,
                latest_rule_event=junction.event_log[-1] if junction.event_log else None,
                diagnostic_reward=engine.inspector_rewards.get(identifier),
                diagnostic_tick=engine.inspector_reward_tick,
                conflicts=affected[-3:],
            )
            return result

        vid = identifier if kind == "vehicle" else next(reversed(self.dispatches), None)
        if kind == "vehicle" and vid not in result["vehicles"]:
            raise KeyError(vid)
        vehicle = next((item for item in world.vehicles if item.id == vid and item.kind == "ambulance"), None)
        dispatch = self.dispatches.get(vid)
        plan = engine.dispatcher._plans.get(vid)
        path = plan["path"] if plan else dispatch["initial_path"] if dispatch else []
        result.update(
            vehicle_id=vid, dispatch=dispatch, active_path=path, estimated_route_cost_s=plan["cost"] if plan else None,
            route_links=links(zip(path, path[1:])),
            vehicle={"edge": list(vehicle.edge), "speed_mps": vehicle.speed_mps, "wait_s": vehicle.wait_time_s} if vehicle else None,
            completed_tick=engine.sim.completed_ambulances.get(vid),
            conflicts=[event for event in engine.emergency_conflicts if vid in event["competing_emergencies"]][-5:],
            reroutes=[event for event in engine.dispatcher.reroute_events if event["vehicle_id"] == vid][-6:],
        )
        return result
