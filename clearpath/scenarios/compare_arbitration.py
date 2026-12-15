"""Compare legacy and queued emergency arbitration under paired traffic."""
import argparse
import json
from dataclasses import replace
from hashlib import sha256
from pathlib import Path

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.priority import EmergencyPriorityConfig
from clearpath.scenarios.traffic import resolve_scenario
from clearpath.sim.network import RoadNetwork
from clearpath.sim.traffic_gen import TrafficGenerator


def run(seeds, ticks):
    for name, severity, loss in (
        ("equal_severity", ("HIGH", "HIGH"), 0.0),
        ("different_severity", ("LOW", "CRITICAL"), 0.0),
        ("communication_loss", ("LOW", "CRITICAL"), 0.25),
        ("bus_blackout", ("LOW", "CRITICAL"), 1.0),
    ):
        for seed in seeds:
            config, preset = resolve_scenario(SimConfig(
                scenario="simultaneous_emergencies", grid_rows=3, grid_cols=3, seed=seed,
                max_ticks=ticks, bus_latency_ticks=2, bus_drop_probability=loss,
            ))
            preset = replace(preset, origins=("j_2_1", "j_1_2"), severities=severity)
            schedule = TrafficGenerator(config, RoadNetwork(config), preset.demand).freeze_arrivals(ticks)
            arrival_hash = sha256(json.dumps(schedule).encode()).hexdigest()
            for mode in ("legacy", "adaptive"):
                engine = ClearPathEngine(replace(config, emergency_priority=EmergencyPriorityConfig(mode=mode)))
                engine.scenario_events.preset = preset
                engine.sim.traffic_gen.arrival_schedule = schedule
                for _ in range(ticks):
                    engine.step()
                metrics = engine.metrics.summary()
                yield {
                    "case": name, "seed": seed, "mode": mode, "arrival_sha256": arrival_hash,
                    "offered_trips": metrics["offered_civilian_trips"],
                    "civilian_wait_mean_s": metrics["civilian_wait_mean_s"],
                    "signal_safety_violations": metrics["signal_safety_violations"],
                    "dropped_messages": len(engine.bus.dropped_messages),
                    "trips": [
                        {
                            "vehicle_id": vid, "start_tick": begin,
                            "completion_tick": engine.sim.completed_ambulances.get(vid),
                            "travel_time_s": engine.sim.completed_ambulances[vid] - begin
                            if vid in engine.sim.completed_ambulances else None,
                        }
                        for vid, begin in sorted(engine.sim.ambulance_starts.items())
                    ],
                    "dispatch_events": engine.scenario_events.events,
                    "conflict_events": engine.emergency_conflicts,
                    "reroutes": engine.dispatcher.reroute_events,
                    "lifecycle_events": engine.emergency_lifecycle,
                }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--seeds", nargs="+", type=int, default=(17, 42, 73))
    parser.add_argument("--ticks", type=int, default=140)
    args = parser.parse_args()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("x", encoding="utf-8") as output:
        json.dump(list(run(args.seeds, args.ticks)), output, indent=2, allow_nan=False)
