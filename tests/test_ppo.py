import numpy as np
import pytest

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.rl.env import ClearPathGridEnv, NUM_ACTIONS, OBS_DIM


def ppo_envs():
    pytest.importorskip("sb3_contrib")
    from clearpath.rl.ppo_env import JointJunctionEnv, SharedJunctionVecEnv
    return JointJunctionEnv, SharedJunctionVecEnv


def test_gymnasium_wrapper_matches_core_rewards_masks_and_truncation():
    joint, _ = ppo_envs()
    from gymnasium.utils.env_checker import check_env
    env = joint(ClearPathGridEnv(max_ticks=3))
    check_env(env, skip_render_check=True)
    reference = ClearPathGridEnv(max_ticks=3)
    obs, _ = env.reset(seed=11)
    reference_obs, _ = reference.reset(seed=11)
    np.testing.assert_array_equal(obs, np.stack(list(reference_obs.values())))
    assert obs.shape == (9, OBS_DIM)
    for _ in range(3):
        mask = env.action_masks()
        assert mask.shape == (9, NUM_ACTIONS)
        np.testing.assert_array_equal(mask, np.stack(list(reference.action_masks().values())))
        actions = np.flatnonzero(mask[0])[0] * np.ones(9, dtype=int)
        new_obs, scalar, term, trunc, info = env.step(actions)
        expected_obs, rewards, expected_term, expected_trunc, _ = reference.step(actions)
        np.testing.assert_array_equal(new_obs, np.stack(list(expected_obs.values())))
        np.testing.assert_allclose(info["junction_rewards"], list(rewards.values()))
        assert scalar == pytest.approx(np.mean(list(rewards.values())))
        assert (term, trunc) == (expected_term, expected_trunc)
    assert trunc and not term


def test_vec_slots_share_tick_and_preserve_terminal_observations():
    joint, vector = ppo_envs()
    from sb3_contrib.common.maskable.utils import get_action_masks
    grid = ClearPathGridEnv(max_ticks=2)
    env = vector(joint(grid), seed=42)
    env.reset()
    for i in range(2):
        actions = get_action_masks(env).argmax(axis=1)
        _, rewards, done, infos = env.step(actions)
        assert rewards.shape == (grid.num_junctions,)
        assert np.all(done == bool(i))
    assert grid.current_tick == 0
    assert len(env.episodes) == 1
    assert all(d["TimeLimit.truncated"] and d["terminal_observation"].shape == (OBS_DIM,) for d in infos)
    assert [*env.episode_seeds] == np.random.default_rng(42).integers(0, 1_000_000, size=2).tolist()


def test_ppo_checkpoint_and_live_policy_selection(tmp_path, monkeypatch):
    ppo_envs()
    from fastapi.testclient import TestClient
    from clearpath.api.server import app, create_engine
    from clearpath.rl.ppo import PPOJunctionPolicy, train_ppo

    output = tmp_path / "model"
    _, rows = train_ppo(output, episodes=1, max_ticks=4, seed=42)
    checkpoint = output / "junction_policy.zip"
    assert len(rows) == 1 and rows[0]["safety_violations"] == 0
    loaded = PPOJunctionPolicy.load(checkpoint)
    assert loaded.predict(np.zeros(OBS_DIM, dtype=np.float32), np.array([0, 0, 1, 0])) == 2
    with pytest.raises(ValueError, match="nonempty"):
        loaded.predict(np.zeros(OBS_DIM, dtype=np.float32), np.zeros(NUM_ACTIONS))
    monkeypatch.setenv("CLEARPATH_PPO_CHECKPOINT", str(checkpoint))
    try:
        client = TestClient(app)
        assert client.post("/reset?policy=ppo&size=3").status_code == 200
        assert client.post("/step?n=2").status_code == 200
        inspector = client.get("/inspector").json()
        assert inspector["policy"] == "ppo"
        assert inspector["decision"]["algorithm"] == "MaskablePPO"
        assert inspector["decision"]["q_values"] is None
        assert client.post("/reset?policy=rl&size=3").status_code == 200
        assert client.post("/step?n=1").status_code == 200
        assert client.get("/inspector").json()["decision"]["algorithm"] == "DQN"
    finally:
        create_engine()


def test_engine_rejects_invalid_policy_output_after_inference():
    class InvalidPolicy:
        observation_schema = 2
        include_neighbors = True

        def predict(self, obs, mask):
            return -1

    engine = ClearPathEngine(SimConfig(grid_rows=3, grid_cols=3, junction_policy="rl"), rl_model=InvalidPolicy())
    node = "j_1_1"
    engine.sim.signals[node].force_phase("NS_YELLOW")
    engine.step()
    decision = engine.junctions[node].latest_rl_decision
    assert decision["selected_action"] == 0
    assert engine.junctions[node].policy_mask_rejections == 1
    assert engine.metrics.summary()["signal_safety_violations"] == 0
