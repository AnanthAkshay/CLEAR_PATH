"""Run the same fixed-time and rule-based pilot with either simulator."""
from __future__ import annotations

import argparse
import json
from functools import partial
from hashlib import sha256
from pathlib import Path
from time import perf_counter

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.scenarios.traffic import ScenarioEvents, TrafficScenario
from clearpath.sim.network import RoadNetwork
from clearpath.sim.simulator import Simulator
from clearpath.sim.sumo import SumoSimulator, build_network
from clearpath.sim.traffic_gen import TrafficGenerator


def run_pilot(seed=42, ticks=200, backend="sumo", demand="med", network_path=None):
    config = SimConfig(grid_rows=3, grid_cols=3, max_ticks=ticks, seed=seed)
    schedule = TrafficGenerator(config, RoadNetwork(config), demand).freeze_arrivals(ticks)
    digest = sha256(json.dumps(schedule).encode()).hexdigest()
    rows = []
    factory = partial(SumoSimulator, network_path=network_path) if backend == "sumo" else Simulator
    for policy in ("fixed_time", "rule"):
        start = perf_counter()
        engine = ClearPathEngine(config, demand_level=demand, junction_policy=policy,
                                 simulator_factory=factory)
        try:
            initialization_s = perf_counter() - start
            engine.scenario_events = ScenarioEvents(TrafficScenario(demand, emergencies=1))
            sim = engine.sim
            sim.traffic_gen.arrival_schedule = schedule
            start = perf_counter()
            for _ in range(ticks):
                engine.step()
            elapsed_s = perf_counter() - start
            metrics = engine.metrics.summary()
            if metrics["offered_civilian_trips"] != sum(map(len, schedule)):
                raise RuntimeError("Pilot did not replay the full offered arrival schedule")
            rows.append({
                "backend": backend, "version": getattr(sim, "version", None), "seed": seed,
                "policy": policy, "demand": demand, "ticks": ticks, "arrival_sha256": digest,
                "initialization_wall_s": initialization_s, "stepping_wall_s": elapsed_s,
                "ambulance_departures": sim.ambulance_starts,
                "ambulance_arrivals": sim.completed_ambulances,
                "ambulance_requests": [item for item in engine.scenario_events.events if item["type"] == "dispatch"],
                "pending_ambulances": sorted(getattr(sim, "pending_ambulances", ())),
                "pending_civilian_departures": (
                    metrics["offered_civilian_trips"] - sim.civilian_departures if backend == "sumo" else None
                ),
                "phase_junction_ticks": dict(getattr(sim, "phase_counts", {})),
                "collision_vehicle_ticks": getattr(sim, "collision_vehicle_ticks", None),
                "teleports": getattr(sim, "teleports", None),
                "metrics": metrics,
            })
        finally:
            engine.close()
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--backend", choices=("custom", "sumo", "both"), default="sumo")
    parser.add_argument("--seeds", type=int, nargs="+", default=[42])
    parser.add_argument("--ticks", type=int, default=200)
    parser.add_argument("--demand", choices=("low", "med", "high"), default="med")
    parser.add_argument("--output", type=Path)
    parser.add_argument("--network-dir", type=Path, help="Save the generated network and reuse it across runs")
    options = parser.parse_args()
    if options.ticks < 1:
        parser.error("--ticks must be positive")
    backends = ("custom", "sumo") if options.backend == "both" else (options.backend,)
    network_path = None
    if options.network_dir:
        if "sumo" not in backends:
            parser.error("--network-dir requires a SUMO run")
        options.network_dir.mkdir(parents=True, exist_ok=False)
        network_path = build_network(RoadNetwork(SimConfig(grid_rows=3, grid_cols=3)), options.network_dir)
    results = [row for seed in options.seeds for backend in backends
               for row in run_pilot(seed, options.ticks, backend, options.demand, network_path)]
    report = json.dumps(results, indent=2, allow_nan=False)
    if options.output:
        options.output.parent.mkdir(parents=True, exist_ok=True)
        with options.output.open("x", encoding="utf-8") as file:
            file.write(report + chr(10))
    else:
        print(report)
