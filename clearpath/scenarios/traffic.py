"""Reusable traffic presets and deterministic events for the engine."""
from dataclasses import dataclass, replace


@dataclass(frozen=True)
class TrafficScenario:
    demand: str
    direction_bias: float = 0.0
    emergencies: int = 0
    dispatch_tick: int = 10
    jam_tick: int | None = None
    closure_tick: int | None = None
    clear_tick: int = 100
    latency_ticks: int = 1
    drop_probability: float = 0.0
    origins: tuple[str, ...] | None = None
    severities: tuple[str, ...] = ()


SCENARIOS = {
    "low": TrafficScenario("low"),
    "medium": TrafficScenario("med"),
    "high": TrafficScenario("high"),
    "rush_hour": TrafficScenario("high", direction_bias=4.0),
    "spillback": TrafficScenario("high", jam_tick=0, clear_tick=120),
    "road_blockage": TrafficScenario("med", emergencies=1, closure_tick=12),
    "simultaneous_emergencies": TrafficScenario("med", emergencies=2),
    "communication_faults": TrafficScenario("med", emergencies=1, latency_ticks=2, drop_probability=0.15),
    "emergency_recovery": TrafficScenario("med", emergencies=1),
}

POLICIES = ("fixed_time", "rule", "rl", "max_pressure", "emergency_max_pressure", "ppo")


def resolve_scenario(config):
    if config.scenario is None:
        return config, None
    if config.scenario not in SCENARIOS:
        raise ValueError(f"Unknown traffic scenario: {config.scenario}")
    if min(config.grid_rows, config.grid_cols) < 3:
        raise ValueError("Traffic scenario presets require at least a 3×3 grid")
    preset = SCENARIOS[config.scenario]
    return replace(
        config,
        traffic_direction_bias=config.traffic_direction_bias or preset.direction_bias,
        bus_latency_ticks=preset.latency_ticks if config.bus_latency_ticks is None else config.bus_latency_ticks,
        bus_drop_probability=preset.drop_probability if config.bus_drop_probability is None else config.bus_drop_probability,
    ), preset


class ScenarioEvents:
    """Schedule events on the same tick boundaries for each policy."""

    def __init__(self, preset):
        self.preset = preset
        self.events = []
        self._jam_ids = []
        self._closed_edge = None
        self._dispatch_paths = {}

    def before_tick(self, engine):
        tick = engine.current_tick
        preset = self.preset
        if tick == preset.dispatch_tick and preset.emergencies:
            self._dispatch(engine)
        if tick == preset.jam_tick:
            end = engine.config.grid_cols - 1
            edge = ("j_1_1", f"j_1_{min(end, 2)}")
            data = engine.sim.network.graph.edges[edge]
            count = int(data["length_m"] * data["lanes"] / 10)
            self._jam_ids = engine.inject_traffic_jam(*edge, count)
            for vehicle_id in self._jam_ids:
                engine.sim.vehicles[vehicle_id].max_speed = 0.0
                engine.sim.vehicles[vehicle_id].speed = 0.0
            self.events.append({"tick": tick, "type": "jam", "edge": list(edge), "vehicles": count})
        if tick == preset.closure_tick:
            for vehicle_id, path in sorted(self._dispatch_paths.items()):
                vehicle = engine.sim.vehicles.get(vehicle_id)
                if vehicle is not None and vehicle.edge[1] in path:
                    index = path.index(vehicle.edge[1])
                    if index + 1 < len(path):
                        self._closed_edge = (path[index], path[index + 1])
                        engine.sim.closed_edges.add(self._closed_edge)
                        self.events.append({"tick": tick, "type": "closure", "edge": list(self._closed_edge)})
                        break
        if tick == preset.clear_tick:
            if self._closed_edge is not None:
                engine.sim.closed_edges.discard(self._closed_edge)
                self.events.append({"tick": tick, "type": "reopen", "edge": list(self._closed_edge)})
            for vehicle_id in self._jam_ids:
                # Restore movement so these trips can complete through physics.
                vehicle = engine.sim.vehicles.get(vehicle_id)
                if vehicle is not None:
                    vehicle.max_speed = engine.sim.network.graph.edges[vehicle.edge]["speed_limit_mps"]
            if self._jam_ids:
                self.events.append({"tick": tick, "type": "release_jam"})

    def _dispatch(self, engine):
        from clearpath.agents.tokens import issue_token
        from clearpath.bus.messages import PreemptionRequest, Telemetry

        network = engine.sim.network
        origins = self.preset.origins or ("j_0_0", f"j_0_{engine.config.grid_cols - 1}")
        for index, origin in enumerate(origins[:self.preset.emergencies]):
            edge = next(iter(network.graph.out_edges(origin)))
            position = network.edge_position(edge, 0.0)
            vehicle_id = f"SCENARIO_AMB_{index + 1}"
            nonce = f"scenario-{engine.config.seed}-{engine.current_tick}-{index}"
            request = PreemptionRequest(
                vehicle_id=vehicle_id, nonce=nonce, incident_loc=position,
                severity=self.preset.severities[index] if index < len(self.preset.severities) else "HIGH",
                token=issue_token(vehicle_id, nonce, float(engine.current_tick), engine.config.hmac_secret),
                telemetry=Telemetry(
                    x=position[0], y=position[1], speed_mps=0.0, accel_mps2=0.0,
                    heading_deg=network.edge_bearing(*edge), edge_id="_".join(edge),
                    lane=0, vehicle_id=vehicle_id,
                ),
                sender="scenario",
            )
            response = engine.submit_emergency_request(
                request, "cardiac", ground_truth_valid=True, target_hospital_id="HOSP_RIVERSIDE",
            )
            dispatch = response.get("dispatch")
            path = list(dispatch["path"]) if dispatch and dispatch.get("dispatched") else []
            self._dispatch_paths[vehicle_id] = path
            self.events.append({
                "tick": engine.current_tick, "type": "dispatch",
                "vehicle_id": vehicle_id, "path": path,
            })

    def record_reroutes(self, engine):
        if not engine.sim.closed_edges:
            return
        for vehicle_id, initial in self._dispatch_paths.items():
            plan = engine.dispatcher._plans.get(vehicle_id)
            if plan is None or not any(edge in engine.sim.closed_edges for edge in zip(initial, initial[1:])):
                continue
            path = list(plan["path"])
            if path != initial and not any(edge in engine.sim.closed_edges for edge in zip(path, path[1:])):
                self.events.append({
                    "tick": engine.current_tick, "type": "reroute", "vehicle_id": vehicle_id, "path": path,
                })
                self._dispatch_paths[vehicle_id] = path
