"""Train and compare the two reward configurations under matched conditions."""
import argparse
import json
from pathlib import Path

from clearpath.config import SimConfig
from clearpath.rl.rewards import RewardConfig
from clearpath.rl.train import SharedJunctionPolicy, train_policy
from clearpath.scenarios.run_emergency import _execute_run


def run(output: Path, episodes: int = 16):
    training_seed = 42
    models = {}
    for mode in ("legacy", "multi_objective"):
        directory = output / mode
        train_policy(
            episodes=episodes, max_ticks=120, seed=training_seed,
            output_dir=directory, reward_config=RewardConfig(mode=mode),
        )
        models[mode] = SharedJunctionPolicy.load(directory / "junction_policy.npz")

    rows = []
    ticks = 180
    for seed in (101, 202, 303):
        config = SimConfig(grid_rows=3, grid_cols=3, max_ticks=ticks, seed=seed)
        for demand in ("med", "high"):
            pair = []
            for mode, model in models.items():
                summary = _execute_run(
                    seed, demand, ticks, preemption_enabled=True,
                    junction_policy="rl", config=config, rl_model=model,
                )
                row = {
                    "reward": mode, "seed": seed, "demand": demand, "ticks": ticks,
                    **{key: summary[key] for key in (
                        "ambulance_trips_started", "ambulance_trips_completed",
                        "ambulance_travel_time_s", "ambulance_stopped_time_s",
                        "civilian_wait_mean_s", "civilian_wait_p95_s", "network_mean_queue",
                        "offered_civilian_trips", "rejected_civilian_trips",
                        "completed_vehicle_trips", "signal_safety_violations",
                    )},
                }
                rows.append(row)
                pair.append(row)
            if pair[0]["offered_civilian_trips"] != pair[1]["offered_civilian_trips"]:
                raise RuntimeError("Paired controllers received different offered demand")
    (output / "comparison.json").write_text(json.dumps(rows, indent=2) + chr(10), encoding="utf-8")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--episodes", type=int, default=16)
    args = parser.parse_args()
    run(args.output, args.episodes)
