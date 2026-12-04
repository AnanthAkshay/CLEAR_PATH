"""Paired, CPU-friendly CLEAR_PATH experiments and ablations."""
from __future__ import annotations

import argparse
import csv
from dataclasses import asdict, dataclass, replace
from hashlib import sha256
from itertools import product
import json
from pathlib import Path
import platform
from statistics import mean, stdev
from time import perf_counter, process_time

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.rl.rewards import RewardConfig
from clearpath.rl.train import LEGACY_MODEL_PATH, SharedJunctionPolicy, train_policy
from clearpath.scenarios.traffic import SCENARIOS, resolve_scenario
from clearpath.sim.network import RoadNetwork
from clearpath.sim.traffic_gen import TrafficGenerator


@dataclass(frozen=True)
class Arm:
    name: str
    policy: str
    congestion_routing: bool = True
    coordination: bool = True
    reward: RewardConfig | None = None
    include_neighbors: bool = True
    reference: str = "full_clearpath"


ARMS = (
    Arm("fixed_time", "fixed_time"),
    Arm("max_pressure", "max_pressure"),
    Arm("full_clearpath", "rule"),
    Arm("no_congestion_routing", "rule", congestion_routing=False),
    Arm("no_green_wave_coordination", "rule", coordination=False),
    Arm("bundled_dqn", "rl"),
    Arm("dqn_revised", "rl", reward=RewardConfig()),
    Arm("dqn_legacy_reward", "rl", reward=RewardConfig(mode="legacy"), reference="dqn_revised"),
    Arm("dqn_no_neighbors", "rl", reward=RewardConfig(), include_neighbors=False, reference="dqn_revised"),
    Arm("dqn_no_civilian_delay", "rl", reward=RewardConfig(civilian_wait=0, starvation=0), reference="dqn_revised"),
)
PPO_ARM = Arm("ppo_maskable", "ppo", reward=RewardConfig(), reference="dqn_revised")
ALL_ARMS = (*ARMS, PPO_ARM)

METRICS = (
    "ambulance_travel_time_s", "ambulance_stopped_time_s", "ambulance_trip_completion_rate",
    "ambulance_trips_unfinished", "civilian_wait_mean_s", "civilian_wait_p95_s",
    "network_mean_queue", "network_max_queue", "network_throughput",
    "post_emergency_recovery_mean_s", "signal_safety_violations",
    "offered_civilian_trips", "rejected_civilian_trips", "runtime_wall_s", "runtime_cpu_s",
    "training_wall_s", "training_cpu_s", "inference_us_per_decision", "policy_mask_rejections",
)


def write_json(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + chr(10), encoding="utf-8")


def write_csv(path, rows):
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=list(rows[0]))
        writer.writeheader()
        writer.writerows(rows)


def interval(values):
    """Seed-level percentile bootstrap for mean, unavailable with fewer than two seeds."""
    n = len(values)
    if not n:
        return {"n": 0, "mean": None, "sd": None, "ci95_low": None, "ci95_high": None}
    low = high = None
    if n > 1:
        rng = np.random.default_rng(90210)
        sampled = rng.choice(values, size=(4000, n), replace=True).mean(axis=1)
        low, high = map(float, np.percentile(sampled, [2.5, 97.5]))
    return {"n": n, "mean": mean(values), "sd": stdev(values) if n > 1 else None, "ci95_low": low, "ci95_high": high}


def aggregate(rows):
    stats = []
    key = lambda row: (row["case"], row["arm"])
    index = {(r["case"], r["arm"], r["seed"]): r for r in rows}
    for case, arm in sorted({key(r) for r in rows}):
        group = [r for r in rows if key(r) == (case, arm)]
        for metric in METRICS:
            if metric.startswith("training_"):
                # One fitted model per arm. Reusing it does not replicate training time.
                observed = [group[0].get(metric)] if group[0].get(metric) is not None else []
                stats.append({
                    "case": case, "arm": arm, "metric": metric, "total_runs": len(group),
                    **interval(observed), "reference": group[0]["reference"],
                    **{f"paired_delta_{k}": v for k, v in interval([]).items()},
                })
                continue
            observed = [row[metric] for row in group if row.get(metric) is not None]
            reference = group[0]["reference"]
            pairs = []
            if arm != reference:
                for row in group:
                    other = index.get((case, reference, row["seed"]))
                    if other and row.get(metric) is not None and other.get(metric) is not None:
                        pairs.append(row[metric] - other[metric])
            stats.append({
                "case": case, "arm": arm, "metric": metric, "total_runs": len(group),
                **interval(observed), "reference": reference,
                **{f"paired_delta_{k}": v for k, v in interval(pairs).items()},
            })
    return stats


def plot_cases(output, stats, arms):
    metrics = {
        "ambulance_travel_time_s": "Completed ambulance trips (s)",
        "civilian_wait_mean_s": "Mean civilian wait (s)",
        "ambulance_trip_completion_rate": "Emergency trip completion rate",
    }
    for case in sorted({row["case"] for row in stats}):
        fig, axes = plt.subplots(len(metrics), 1, figsize=(11, 12), layout="constrained")
        for ax, (metric, label) in zip(axes, metrics.items()):
            rows = {r["arm"]: r for r in stats if r["case"] == case and r["metric"] == metric}
            for i, arm in enumerate(arms):
                row = rows[arm.name]
                value = row["mean"]
                if value is None:
                    ax.text(i, 0, "N/A", ha="center", va="bottom")
                    continue
                bounds = row["ci95_low"], row["ci95_high"]
                errors = None if bounds[0] is None else [[max(0, value - bounds[0])], [max(0, bounds[1] - value)]]
                ax.bar(i, value, yerr=errors, color="#286c80", capsize=3)
            ax.set_xticks(range(len(arms)), [arm.name for arm in arms], rotation=35, ha="right")
            ax.set_ylabel(label)
        fig.suptitle(case)
        fig.savefig(output / f"{case}.png", dpi=140)
        plt.close(fig)


def prepare_models(output, arms, train_seed, episodes, train_ticks, eval_seeds):
    episode_seeds = np.random.default_rng(train_seed).integers(0, 1_000_000, size=episodes)
    simulator_seeds = {int(np.random.default_rng(int(seed)).integers(0, 1_000_000)) for seed in episode_seeds}
    if set(eval_seeds) & ({train_seed, *map(int, episode_seeds)} | simulator_seeds):
        raise ValueError("Evaluation seeds must be disjoint from training and its derived seeds")
    models, metadata = {}, {}
    for arm in arms:
        info = {"checkpoint": None, "training_wall_s": None, "training_cpu_s": None}
        if arm.policy in {"rl", "ppo"}:
            if arm.reward is None:
                path = LEGACY_MODEL_PATH
                model = SharedJunctionPolicy.load(path, observation_schema=1)
            else:
                directory = output / "training" / arm.name
                wall, cpu = perf_counter(), process_time()
                if arm.policy == "ppo":
                    from clearpath.rl.ppo import PPOJunctionPolicy, train_ppo
                    train_ppo(
                        output_dir=directory, episodes=episodes, max_ticks=train_ticks, seed=train_seed,
                        reward_config=arm.reward, include_neighbors=arm.include_neighbors,
                    )
                    path = directory / "junction_policy.zip"
                    loader = PPOJunctionPolicy
                else:
                    train_policy(
                        episodes=episodes, max_ticks=train_ticks, seed=train_seed, output_dir=directory,
                        reward_config=arm.reward, include_neighbors=arm.include_neighbors,
                    )
                    path = directory / "junction_policy.npz"
                    loader = SharedJunctionPolicy
                info.update(training_wall_s=perf_counter() - wall, training_cpu_s=process_time() - cpu)
                model = loader.load(path)
                info["training_config"] = str((directory / "training_config.json").relative_to(output))
                info["learning_curve"] = str((directory / "training_curve.png").relative_to(output))
            checkpoint = str(path.relative_to(output)) if arm.reward is not None else "clearpath/rl/models/junction_policy.npz"
            info.update(checkpoint=checkpoint, checkpoint_sha256=sha256(path.read_bytes()).hexdigest(),
                        observation_schema=model.observation_schema, include_neighbors=model.include_neighbors, algorithm=
                        "MaskablePPO" if arm.policy == "ppo" else "DQN")
            models[arm.name] = model
        metadata[arm.name] = info
    return models, metadata


def evaluate_run(config, preset, arm, model, schedule, fingerprint, case, metadata):
    config = replace(config, junction_policy=arm.policy, congestion_aware_routing=arm.congestion_routing,
                     green_wave_coordination=arm.coordination)
    engine = ClearPathEngine(config, rl_model=model)
    engine.scenario_events.preset = preset
    engine.sim.traffic_gen.arrival_schedule = schedule
    wall, cpu = perf_counter(), process_time()
    for _ in range(config.max_ticks):
        engine.step()
    wall, cpu = perf_counter() - wall, process_time() - cpu
    metrics = engine.metrics.summary()
    if metrics["offered_civilian_trips"] != sum(map(len, schedule)):
        raise RuntimeError(f"{case}: policy {arm.name} did not replay all offered trips")
    started, completed = engine.sim.ambulance_starts, engine.sim.completed_ambulances
    trips = []
    for event in engine.scenario_events.events:
        if event["type"] != "dispatch":
            continue
        vid = event["vehicle_id"]
        start = started.get(vid)
        end = completed.get(vid)
        travel = (end - start) * config.tick_seconds if end is not None else None
        trips.append({
            "vehicle_id": vid, "start_tick": start, "end_tick": end, "travel_time_s": travel,
            "observed_duration_s": ((end if end is not None else config.max_ticks) - start) * config.tick_seconds if start is not None else None,
            "status": "completed" if end is not None else "unfinished" if start is not None else "not_dispatched",
        })
    travel_times = [trip["travel_time_s"] for trip in trips if trip["status"] == "completed"]
    calls = sum(junction.inference_calls for junction in engine.junctions.values())
    wall_inference_s = sum(junction.inference_wall_s for junction in engine.junctions.values())
    return {
        "case": case, "arm": arm.name, "policy": arm.policy, "reference": arm.reference,
        "seed": config.seed, "grid_size": config.grid_rows, "scenario": config.scenario,
        "ticks": config.max_ticks, "emergency_priority": engine.preemption_enabled,
        "arrival_sha256": fingerprint, "ambulance_trips_requested": preset.emergencies,
        "ambulance_trips_started": len(started), "ambulance_trips_completed": len(completed),
        "ambulance_trips_not_dispatched": preset.emergencies - len(started),
        **{key: metrics.get(key) for key in METRICS},
        "ambulance_travel_time_s": mean(travel_times) if travel_times else None,
        "ambulance_trip_completion_rate": len(completed) / preset.emergencies if preset.emergencies else None,
        "runtime_wall_s": wall, "runtime_cpu_s": cpu,
        "inference_us_per_decision": 1_000_000 * wall_inference_s / calls if calls else None,
        "policy_mask_rejections": sum(junction.policy_mask_rejections for junction in engine.junctions.values()) if calls else None,
        "training_wall_s": metadata["training_wall_s"], "training_cpu_s": metadata["training_cpu_s"],
        "ambulance_trips": trips,
    }


def run(output, *, arm_names, sizes, scenarios, ambulances, eval_seeds, train_seed, episodes, train_ticks, ticks):
    if min(episodes, train_ticks, ticks) < 1 or len(set(eval_seeds)) != len(eval_seeds):
        raise ValueError("Use positive training/evaluation budgets and unique evaluation seeds")
    output.mkdir(parents=True, exist_ok=False)
    arms = [arm for arm in ALL_ARMS if arm.name in arm_names]
    models, metadata = prepare_models(output, arms, train_seed, episodes, train_ticks, eval_seeds)
    write_json(output / "manifest.json", {
        "python": platform.python_version(), "numpy": np.__version__, "platform": platform.platform(),
        "train_seed": train_seed, "eval_seeds": eval_seeds, "ticks": ticks, "train_ticks": train_ticks,
        "episodes": episodes, "sizes": sizes, "scenarios": scenarios, "ambulances": ambulances,
        "arms": [asdict(arm) for arm in arms], "models": metadata,
    })
    runs = []
    demand_dir = output / "demand"
    demand_dir.mkdir()
    for size, scenario, count, seed in product(sizes, scenarios, ambulances, eval_seeds):
        case = f"{size}x{size}_{scenario}_{count}amb"
        config = SimConfig(grid_rows=size, grid_cols=size, scenario=scenario, seed=seed, max_ticks=ticks)
        config, preset = resolve_scenario(config)
        preset = replace(preset, emergencies=count, dispatch_tick=0)
        schedule = TrafficGenerator(config, RoadNetwork(config), preset.demand).freeze_arrivals(ticks)
        path = demand_dir / f"{case}_{seed}.json"
        write_json(path, schedule)
        fingerprint = sha256(path.read_bytes()).hexdigest()
        print(f"Evaluating {case}, seed {seed}", flush=True)
        for arm in arms:
            runs.append(evaluate_run(config, preset, arm, models.get(arm.name), schedule, fingerprint, case, metadata[arm.name]))

    write_json(output / "runs.json", runs)
    write_csv(output / "runs.csv", [{k: v for k, v in row.items() if k != "ambulance_trips"} for row in runs])
    write_csv(output / "trips.csv", [
        {"case": row["case"], "arm": row["arm"], "seed": row["seed"], **trip}
        for row in runs for trip in row["ambulance_trips"]
    ])
    generate_report(output)
    return runs


def generate_report(output):
    """Rebuild summaries and figures from stored raw observations."""
    runs = json.loads((output / "runs.json").read_text(encoding="utf-8"))
    manifest = json.loads((output / "manifest.json").read_text(encoding="utf-8"))
    names = [item["name"] for item in manifest["arms"]]
    arms = [arm for arm in ALL_ARMS if arm.name in names]
    stats = aggregate(runs)
    write_json(output / "summary.json", stats)
    write_csv(output / "summary.csv", stats)
    plot_cases(output, stats, arms)
    lines = ["# Benchmark summary", ""]
    for case in sorted({row["case"] for row in runs}):
        lines.extend([
            f"## {case}", "",
            "| Arm | Completed / requested | Unfinished | Not dispatched | Mean completed travel (s) | Mean civilian wait (s) |",
            "|---|---:|---:|---:|---:|---:|",
        ])
        for arm in arms:
            group = [row for row in runs if row["case"] == case and row["arm"] == arm.name]
            completed = sum(row["ambulance_trips_completed"] for row in group)
            requested = sum(row["ambulance_trips_requested"] for row in group)
            unfinished = sum(row["ambulance_trips_unfinished"] for row in group)
            not_dispatched = sum(row["ambulance_trips_not_dispatched"] for row in group)
            values = []
            for key in ("ambulance_travel_time_s", "civilian_wait_mean_s"):
                observed = [row[key] for row in group if row[key] is not None]
                values.append(f"{mean(observed):.2f}" if observed else "N/A")
            lines.append(f"| {arm.name} | {completed}/{requested} | {unfinished} | {not_dispatched} | {' | '.join(values)} |")
        lines.append("")
    (output / "report.md").write_text(chr(10).join(lines), encoding="utf-8")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=("quick", "full", "report"))
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--arms", nargs="+", choices=[arm.name for arm in ALL_ARMS])
    parser.add_argument("--sizes", nargs="+", type=int, choices=(3, 6))
    parser.add_argument("--scenarios", nargs="+", choices=("low", "medium", "high", "rush_hour"))
    parser.add_argument("--ambulances", nargs="+", type=int, choices=(1, 2))
    parser.add_argument("--eval-seeds", nargs="+", type=int)
    parser.add_argument("--train-seed", type=int, default=42)
    parser.add_argument("--episodes", type=int)
    parser.add_argument("--train-ticks", type=int)
    parser.add_argument("--ticks", type=int)
    args = parser.parse_args()
    if args.mode == "report":
        generate_report(args.output)
        return
    quick = args.mode == "quick"
    run(
        args.output, arm_names=args.arms or [arm.name for arm in ARMS],
        sizes=args.sizes or ([3] if quick else [3, 6]),
        scenarios=args.scenarios or (["medium", "rush_hour"] if quick else ["low", "medium", "high", "rush_hour"]),
        ambulances=args.ambulances or ([1] if quick else [1, 2]),
        eval_seeds=args.eval_seeds or ([101, 202] if quick else [101, 202, 303, 404, 505]),
        train_seed=args.train_seed, episodes=args.episodes if args.episodes is not None else (2 if quick else 40),
        train_ticks=args.train_ticks if args.train_ticks is not None else (60 if quick else 150),
        ticks=args.ticks if args.ticks is not None else (110 if quick else 300),
    )


if __name__ == "__main__":
    main()
