from dataclasses import replace

from clearpath.config import SimConfig
from clearpath.rl.env import ClearPathGridEnv
from clearpath.rl.train import SharedJunctionPolicy
from clearpath.scenarios.benchmark import ARMS, aggregate, evaluate_run
from clearpath.scenarios.traffic import resolve_scenario
from clearpath.sim.network import RoadNetwork
from clearpath.sim.traffic_gen import TrafficGenerator


def test_frozen_offer_replay_is_independent_of_admission():
    config = SimConfig(grid_rows=3, grid_cols=3, seed=11)
    network = RoadNetwork(config)
    frozen = TrafficGenerator(config, network, "high").freeze_arrivals(20)
    generator = TrafficGenerator(config, network, "high")
    generator.arrival_schedule = frozen
    closed = set(network.graph.edges)
    assert all(generator.generate_step(tick, [], closed) == [] for tick in range(1, 21))
    assert generator.rejected_arrivals == sum(map(len, frozen))
    fresh = TrafficGenerator(config, network, "high")
    assert frozen == fresh.freeze_arrivals(20)


def test_neighbor_ablation_persists_checkpoint_and_removes_only_neighbor_slots(tmp_path):
    env = ClearPathGridEnv(include_neighbors=False)
    obs, _ = env.reset(seed=4)
    vector = obs["j_1_1"]
    for start in (8, 15, 22, 29):
        assert vector[start + 2] > 0
        assert not vector[start + 3:start + 7].any()
    checkpoint = tmp_path / "ablated.npz"
    SharedJunctionPolicy(include_neighbors=False).save(checkpoint)
    assert not SharedJunctionPolicy.load(checkpoint).include_neighbors


def test_paired_runs_expose_unfinished_trips_and_missing_travel():
    config, scenario = resolve_scenario(SimConfig(
        scenario="medium", grid_rows=3, grid_cols=3, max_ticks=1,
    ))
    scenario = replace(scenario, emergencies=2, dispatch_tick=0)
    schedule = TrafficGenerator(config, RoadNetwork(config), scenario.demand).freeze_arrivals(1)
    rows = [
        evaluate_run(config, scenario, arm, None, schedule, "fixture", "case", {
            "training_wall_s": None, "training_cpu_s": None,
        })
        for arm in ARMS[:3]
    ]
    assert all(row["arrival_sha256"] == "fixture" for row in rows)
    for row in rows:
        assert row["ambulance_trip_completion_rate"] == 0
        assert row["ambulance_trips_unfinished"] == 2
        assert row["ambulance_travel_time_s"] is None
        assert all(trip["status"] == "unfinished" for trip in row["ambulance_trips"])
    result = next(r for r in aggregate(rows) if r["arm"] == "fixed_time" and r["metric"] == "ambulance_travel_time_s")
    assert result["n"] == 0 and result["ci95_low"] is None
