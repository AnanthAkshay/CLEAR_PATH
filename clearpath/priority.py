"""Deterministic dispatch-support scores for synthetic emergencies."""
from dataclasses import dataclass
import math


@dataclass(frozen=True)
class EmergencyPriorityConfig:
    mode: str = "legacy"
    severity_weight: float = 4.0
    eta_weight: float = 2.0
    waiting_weight: float = 5.0
    denial_weight: float = 1.5
    conflict_weight: float = 1.0
    alternatives_weight: float = 1.0
    wait_limit_s: float = 35.0
    switch_margin: float = 0.75
    selection_cooldown_s: float = 5.0
    request_lifetime_s: float = 300.0
    reroute_gain_s: float = 8.0
    reroute_cooldown_s: float = 25.0
    max_reroutes: int = 2

    def __post_init__(self):
        if self.mode not in {"legacy", "adaptive"}:
            raise ValueError(f"Unknown priority mode: {self.mode}")
        if any(not math.isfinite(value) or value < 0 for name, value in vars(self).items() if name != "mode"):
            raise ValueError("Emergency priority parameters must be finite and nonnegative")
        if not self.wait_limit_s or not self.request_lifetime_s:
            raise ValueError("Waiting threshold and request lifetime must be positive")


SEVERITY_RANK = {"CRITICAL": 3, "HIGH": 2, "MEDIUM": 1, "LOW": 0}


def priority_factors(candidate, rivals, paths, now, window, denial_s, config):
    vehicle_id = candidate["vehicle_id"]
    eta = max(0.0, candidate["eta_t"] - now)
    wait = max(candidate["wait_s"], now - candidate["eligible_since"])
    path = paths.get(vehicle_id, ())
    edges = set(zip(path, path[1:]))
    overlap = 0.0
    for other in rivals:
        other_path = paths.get(other["vehicle_id"], ())
        other_edges = set(zip(other_path, other_path[1:]))
        if edges and other_edges:
            overlap = max(overlap, len(edges & other_edges) / min(len(edges), len(other_edges)))
    orthogonal = any(other["phase"] != candidate["phase"] for other in rivals)
    severity = str(candidate["severity"]).upper()
    priority = (
        config.severity_weight * SEVERITY_RANK.get(severity, 2) / 3
        + config.eta_weight * (1 - min(1.0, eta / window))
        + config.waiting_weight * min(1.0, wait / config.wait_limit_s)
        + config.denial_weight * min(1.0, denial_s / window)
        + config.conflict_weight * (0.5 * overlap + 0.5 * orthogonal)
        + config.alternatives_weight / (1 + candidate["alternatives"])
    )
    return {
        "severity": severity, "eta_s": eta, "waiting_s": wait, "stopped_wait_s": candidate["wait_s"],
        "estimated_denial_s": denial_s, "route_overlap": overlap,
        "orthogonal_conflict": orthogonal, "alternative_routes": candidate["alternatives"],
        "score": priority, "aged": wait >= config.wait_limit_s,
    }
