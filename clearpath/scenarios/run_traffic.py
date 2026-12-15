"""Run a selected traffic scenario through the normal engine."""
import argparse
import json

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.scenarios.traffic import POLICIES, SCENARIOS


def run(scenario, policy="rule", seed=42, size=6, ticks=300):
    engine = ClearPathEngine(SimConfig(
        scenario=scenario, junction_policy=policy, grid_rows=size, grid_cols=size,
        seed=seed, max_ticks=ticks,
    ))
    for _ in range(ticks):
        engine.step()
    return {
        "scenario": scenario, "policy": policy, "emergency_priority": engine.preemption_enabled,
        "seed": seed, "grid_size": size, "ticks": ticks,
        "dropped_messages": len(engine.bus.dropped_messages),
        "events": engine.scenario_events.events,
        "metrics": engine.metrics.summary(),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenario", choices=SCENARIOS)
    parser.add_argument("--policy", choices=POLICIES, default="rule")
    parser.add_argument("--size", type=int, choices=(3, 6), default=6)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--ticks", type=int, default=300)
    args = parser.parse_args()
    print(json.dumps(run(args.scenario, args.policy, args.seed, args.size, args.ticks), indent=2))
