from dataclasses import replace

import numpy as np
import pytest

from clearpath.rl.env import ClearPathGridEnv
from clearpath.rl.observations import OBS_DIM
from clearpath.rl.train import LEGACY_MODEL_PATH, SharedJunctionPolicy


def test_empty_boundary_context_has_fixed_slots():
    env = ClearPathGridEnv(seed=11)
    obs, _ = env.reset()
    corner = obs["j_0_0"]
    assert corner.shape == (OBS_DIM,)
    assert corner.dtype == np.float32
    assert env.observation_space.contains(corner)
    assert tuple(corner[4:7]) == (0, 0, 0)
    assert not corner[15:22].any()  # Absent south.
    assert not corner[29:36].any()  # Absent west.
    assert corner[10] > 0 and corner[24] > 0  # North and east capacity.


def test_traffic_phase_timing_and_saturation():
    env = ClearPathGridEnv()
    env.reset()
    sim = env.sim
    node, north = "j_0_0", "j_1_0"
    incoming, outgoing = (north, node), (node, north)
    world = sim.get_world_view()
    world = replace(
        world, densities={incoming: 1e6, outgoing: 1e6},
        queues={incoming: 10_000, outgoing: 10_000},
        signals={node: "ALL_RED_TO_NS", north: "EW_GREEN"},
        signal_elapsed_s={node: env.config.max_preemption_hold_s / 2},
    )
    obs = env._get_junction_obs(node, world)
    np.testing.assert_array_equal(obs[:4], [0, 0, 1, 0.5])
    assert obs[7] == 1  # Saturated clearance estimate.
    assert obs[8] == obs[9] == 1
    np.testing.assert_array_equal(obs[11:15], [0, 1, 0, 1])
    assert env.observation_space.contains(obs)


def test_present_at_stop_line_is_distinct_from_unknown_ambulance():
    env = ClearPathGridEnv()
    env.reset()
    sim = env.sim
    edge = ("j_0_0", "j_0_1")
    env.ambulance_id = sim.spawn_ambulance(*edge)
    sim.vehicles[env.ambulance_id].offset_m = sim.network.graph.edges[edge]["length_m"]
    world = sim.get_world_view()
    np.testing.assert_array_equal(env._get_junction_obs(edge[1], world)[4:7], [1, 0, 0])
    unknown_world = replace(world, signals={}, signal_elapsed_s={})
    away = env._get_junction_obs("j_1_1", unknown_world)
    np.testing.assert_array_equal(away[:7], np.zeros(7))


def test_live_context_matches_training_for_same_snapshot():
    from clearpath.engine.orchestrator import ClearPathEngine

    class RecordingPolicy(SharedJunctionPolicy):
        def predict(self, obs, mask=None):
            self.observed = obs.copy()
            return 0

    env = ClearPathGridEnv()
    env.reset()
    sim = env.sim
    edge = ("j_0_0", "j_0_1")
    env.ambulance_id = sim.spawn_ambulance(*edge)
    policy = RecordingPolicy()
    engine = ClearPathEngine(env.config, junction_policy="rl", rl_model=policy)
    junction = engine.junctions[edge[1]]
    world = sim.get_world_view()
    junction._step_rl(world, 0)
    np.testing.assert_array_equal(policy.observed, env._get_junction_obs(edge[1], world))


def test_checkpoint_version_shape_and_missing_file(tmp_path):
    with pytest.raises(ValueError, match="schema 1; expected 2"):
        SharedJunctionPolicy.load(LEGACY_MODEL_PATH)
    legacy = SharedJunctionPolicy.load(LEGACY_MODEL_PATH, observation_schema=1)
    assert legacy.network.W1.shape[0] == 11

    path = tmp_path / "policy.npz"
    policy = SharedJunctionPolicy()
    policy.save(path)
    assert SharedJunctionPolicy.load(path).network.W1.shape[0] == OBS_DIM
    with pytest.raises(ValueError, match="schema 2; expected 1"):
        SharedJunctionPolicy.load(path, observation_schema=1)
    with pytest.raises(ValueError, match="Invalid W1"):
        SharedJunctionPolicy(weights=legacy.network.get_weights())
    with pytest.raises(FileNotFoundError):
        SharedJunctionPolicy.load(tmp_path / "missing.npz")
