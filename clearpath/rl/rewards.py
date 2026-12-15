"""Central configuration and component accounting for junction rewards."""
from dataclasses import dataclass


@dataclass(frozen=True)
class RewardConfig:
    mode: str = "multi_objective"
    ambulance_delay: float = 2.0
    intersection_clearance: float = 1.0
    civilian_wait: float = 1.0
    spillback: float = 0.5
    switching: float = 0.10
    starvation: float = 2.0
    corridor_completion: float = 2.0
    starvation_after_s: float = 30.0
    wait_scale: float = 12.0
    spillback_threshold: float = 0.80
    legacy_delay: float = 5.0
    legacy_queue: float = 0.05
    legacy_bonus: float = 20.0
    legacy_rejection: float = 10.0

    def __post_init__(self):
        import math

        if self.mode not in {"legacy", "multi_objective"}:
            raise ValueError(f"Unknown reward mode: {self.mode}")
        for name, value in vars(self).items():
            if name != "mode" and (not math.isfinite(value) or value < 0):
                raise ValueError(f"{name} must be finite and nonnegative")
        if self.wait_scale == 0 or not 0 <= self.spillback_threshold < 1:
            raise ValueError("wait_scale must be positive and spillback_threshold below one")


class MultiObjectiveReward:
    """Account for local tick costs and one-time ambulance events."""

    def __init__(self, config):
        self.config = config
        self.consecutive_wait = {}
        self.credited_junctions = set()
        self.credited_completion = set()

    def components(self, sim, world, ambulance, approach, switched, *, additional_approaches=()):
        cfg = self.config
        graph = sim.network.graph
        dt = sim.config.tick_seconds
        result = {
            node: dict.fromkeys((
                "ambulance_delay", "intersection_clearance", "civilian_wait",
                "spillback", "switching", "starvation", "corridor_completion",
            ), 0.0)
            for node in graph
        }

        # Cohorts partition this tick's increment of cumulative stopped seconds.
        waiting_now = {}
        for vehicle in world.vehicles:
            if vehicle.kind == "ambulance" or not vehicle.is_stopped:
                continue
            previous = self.consecutive_wait.get(vehicle.id, 0.0)
            elapsed = previous + dt
            waiting_now[vehicle.id] = elapsed
            regular = min(dt, max(0.0, cfg.starvation_after_s - previous))
            local = result[vehicle.edge[1]]
            local["civilian_wait"] -= cfg.civilian_wait * regular / cfg.wait_scale
            local["starvation"] -= cfg.starvation * (dt - regular) / cfg.wait_scale
        self.consecutive_wait = waiting_now

        for node, local in result.items():
            pressure = 0.0
            for edge in graph.out_edges(node):
                data = graph.edges[edge]
                jam_density = 1000 * data.get("lanes", 1) / (sim.config.vehicle_length_m + sim.config.avg_gap_m)
                occupancy = world.densities.get(edge, 0.0) / jam_density
                high_occupancy = (occupancy - cfg.spillback_threshold) / (1 - cfg.spillback_threshold)
                blocked = edge in sim.blocked_exits_this_tick
                pressure = max(pressure, min(1.0, high_occupancy), float(blocked))
            local["spillback"] = -cfg.spillback * dt * pressure
            local["switching"] = -cfg.switching if node in switched else 0.0

        approaches = [(ambulance, approach)] if ambulance is not None else []
        for vehicle, node_at_start in approaches + list(additional_approaches):
            lost_progress = 1.0 - min(1.0, max(0.0, vehicle.speed / sim.config.ambulance_max_mps))
            result[node_at_start]["ambulance_delay"] -= cfg.ambulance_delay * dt * lost_progress
            for node in sim.ambulance_crossings_this_tick.get(vehicle.id, ()):
                key = (vehicle.id, node)
                if key not in self.credited_junctions:
                    result[node]["intersection_clearance"] += cfg.intersection_clearance
                    self.credited_junctions.add(key)
            if vehicle.id in sim.completed_ambulances and vehicle.id not in self.credited_completion:
                result[node_at_start]["corridor_completion"] += cfg.corridor_completion
                self.credited_completion.add(vehicle.id)
        return result
