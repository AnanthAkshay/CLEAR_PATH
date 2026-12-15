"""Optional CPU MaskablePPO training and checkpoint support."""
import argparse
import csv
from dataclasses import asdict
from importlib.metadata import version
import json
from math import gcd
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from clearpath.rl.env import ClearPathGridEnv, NUM_ACTIONS, OBS_DIM
from clearpath.rl.observations import OBSERVATION_SCHEMA
from clearpath.rl.rewards import RewardConfig


class PPOJunctionPolicy:
    """Shared local actor for the existing junction inference contract."""

    algorithm = "MaskablePPO"
    observation_schema = OBSERVATION_SCHEMA

    def __init__(self, model):
        self.model = model
        metadata = getattr(model, "clearpath_metadata", {})
        if (metadata.get("observation_schema") != OBSERVATION_SCHEMA
                or model.observation_space.shape != (OBS_DIM,)
                or getattr(model.action_space, "n", None) != NUM_ACTIONS):
            raise ValueError("PPO checkpoint does not match the CLEAR_PATH junction schema")
        self.include_neighbors = bool(metadata.get("include_neighbors", True))

    def predict(self, obs, mask=None):
        mask = np.asarray(mask, dtype=bool)
        if mask.shape != (NUM_ACTIONS,) or not mask.any():
            raise ValueError("PPO inference requires a nonempty local action mask")
        action, _ = self.model.predict(obs, deterministic=True, action_masks=mask)
        return int(action)

    @classmethod
    def load(cls, path):
        import torch
        from sb3_contrib import MaskablePPO

        path = Path(path)
        if not path.is_file():
            raise FileNotFoundError(path)
        torch.set_num_threads(1)
        return cls(MaskablePPO.load(path, device="cpu"))


def train_ppo(output_dir, episodes=8, max_ticks=120, seed=42, reward_config=None, include_neighbors=True):
    import torch
    from sb3_contrib import MaskablePPO
    from stable_baselines3.common.logger import configure

    from clearpath.rl.ppo_env import JointJunctionEnv, SharedJunctionVecEnv

    if min(episodes, max_ticks) < 1:
        raise ValueError("Training budget must be positive")
    output = Path(output_dir)
    output.mkdir(parents=True, exist_ok=False)
    torch.set_num_threads(1)
    reward = reward_config or RewardConfig()
    grid = ClearPathGridEnv(max_ticks=max_ticks, seed=seed, reward_config=reward, include_neighbors=include_neighbors)
    env = SharedJunctionVecEnv(JointJunctionEnv(grid), seed)
    # Rollouts divide the total budget exactly, including for nonstandard horizons.
    rollout_ticks = gcd(60, episodes * max_ticks)
    budget = episodes * max_ticks * env.num_envs
    settings = {
        "seed": seed, "episodes": episodes, "max_ticks": max_ticks, "local_transitions": budget,
        "observation_schema": OBSERVATION_SCHEMA, "include_neighbors": include_neighbors,
        "reward": asdict(reward), "device": "cpu", "torch_threads": 1,
        "gamma": 0.95, "gae_lambda": 0.95, "clip_range": 0.2,
        "learning_rate": 0.001, "n_epochs": 4, "batch_size": min(64, rollout_ticks * env.num_envs),
        "rollout_ticks": rollout_ticks, "net_arch": [64, 32],
        "versions": {name: version(name) for name in ("gymnasium", "stable-baselines3", "sb3-contrib", "torch")},
    }
    model = MaskablePPO(
        "MlpPolicy", env, n_steps=rollout_ticks, batch_size=settings["batch_size"],
        n_epochs=settings["n_epochs"], gamma=settings["gamma"], gae_lambda=settings["gae_lambda"],
        clip_range=settings["clip_range"], learning_rate=settings["learning_rate"], seed=seed, device="cpu",
        policy_kwargs={"net_arch": {"pi": settings["net_arch"], "vf": settings["net_arch"]}},
    )
    model.set_logger(configure(str(output), ["csv"]))
    try:
        model.learn(total_timesteps=budget)
        model.logger.dump(model.num_timesteps)
        if model.num_timesteps != budget or len(env.episodes) != episodes:
            raise RuntimeError("PPO did not use the requested training budget")
        settings["episode_seeds"] = env.episode_seeds[:episodes]
        model.clearpath_metadata = settings
        model.save(output / "junction_policy.zip")
        (output / "training_config.json").write_text(json.dumps(settings, indent=2) + chr(10), encoding="utf-8")
        with (output / "training_metrics.csv").open("w", newline="", encoding="utf-8") as file:
            writer = csv.DictWriter(file, fieldnames=list(env.episodes[0]))
            writer.writeheader()
            writer.writerows(env.episodes)
        fig, ax = plt.subplots(figsize=(7, 3.5), layout="constrained")
        ax.plot([row["episode"] for row in env.episodes], [row["mean_reward"] for row in env.episodes], marker=".")
        ax.set(xlabel="Traffic episode", ylabel="Mean reward per junction-tick", title="MaskablePPO training")
        ax.grid(alpha=0.25)
        fig.savefig(output / "training_curve.png", dpi=140)
        plt.close(fig)
        return PPOJunctionPolicy(model), env.episodes
    finally:
        env.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--episodes", type=int, default=8)
    parser.add_argument("--ticks", type=int, default=120)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    train_ppo(args.output, episodes=args.episodes, max_ticks=args.ticks, seed=args.seed)
