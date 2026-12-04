"""Gymnasium and SB3 adapters for synchronous, parameter-shared junction control."""
from collections import Counter

import gymnasium as gym
from gymnasium import spaces
import numpy as np
from stable_baselines3.common.vec_env import VecEnv

from clearpath.rl.env import ClearPathGridEnv, NUM_ACTIONS, OBS_DIM


class JointJunctionEnv(gym.Env):
    """Expose a single grid step as a Gymnasium joint action."""

    def __init__(self, grid: ClearPathGridEnv):
        self.grid = grid
        self.render_mode = None
        nodes = grid.num_junctions
        self.observation_space = spaces.Box(0.0, 1.0, (nodes, OBS_DIM), np.float32)
        self.action_space = spaces.MultiDiscrete(np.full(nodes, NUM_ACTIONS))
        self._masks = None

    def reset(self, *, seed=None, options=None):
        super().reset(seed=seed)
        observations, info = self.grid.reset(seed=seed)
        return self._pack(observations, info), info

    def step(self, action):
        observations, rewards, terminated, truncated, info = self.grid.step(action)
        info["junction_rewards"] = np.array([rewards[node] for node in self.grid.nodes], dtype=np.float32)
        return self._pack(observations, info), float(info["junction_rewards"].mean()), terminated, truncated, info

    def _pack(self, observations, info):
        self._masks = np.stack([info["action_masks"][node] for node in self.grid.nodes])
        return np.stack([observations[node] for node in self.grid.nodes])

    def action_masks(self):
        if self._masks is None:
            raise RuntimeError("Reset the junction environment before reading masks")
        return self._masks.copy()


class SharedJunctionVecEnv(VecEnv):
    """Use junctions as correlated rollout slots within one shared traffic episode."""

    def __init__(self, joint: JointJunctionEnv, seed: int):
        self.joint = joint
        self.render_mode = None
        self._episode_rng = np.random.default_rng(seed)
        self._actions = None
        self.episodes = []
        self.episode_seeds = []
        super().__init__(
            joint.grid.num_junctions, spaces.Box(0.0, 1.0, (OBS_DIM,), np.float32),
            spaces.Discrete(NUM_ACTIONS),
        )

    def reset(self):
        if self._seeds[0] is not None:
            self._episode_rng = np.random.default_rng(self._seeds[0])
        seed = int(self._episode_rng.integers(0, 1_000_000))
        self.episode_seeds.append(seed)
        observations, _ = self.joint.reset(seed=seed)
        self._reset_seeds()
        self._reset_options()
        self.reset_infos = [{} for _ in range(self.num_envs)]
        self._reward_total = 0.0
        self._queue_total = 0.0
        self._mask_rejections = 0
        self._steps = 0
        self._components = Counter()
        return observations

    def step_async(self, actions):
        self._actions = actions

    def step_wait(self):
        observations, reward, terminated, truncated, info = self.joint.step(self._actions)
        self._reward_total += reward
        self._queue_total += info["total_network_queue"]
        self._mask_rejections += info["safety_violations"]
        self._steps += 1
        for values in info["reward_components"].values():
            self._components.update(values)

        done = terminated or truncated
        infos = [{"TimeLimit.truncated": bool(truncated and not terminated)} for _ in range(self.num_envs)]
        if done:
            self.episodes.append({
                "episode": len(self.episodes) + 1,
                "mean_reward": self._reward_total / self._steps,
                "avg_queue": self._queue_total / self._steps,
                "safety_violations": self._mask_rejections,
                **{f"reward_{name}": total / (self._steps * self.num_envs) for name, total in self._components.items()},
            })
            for i, result in enumerate(infos):
                result["terminal_observation"] = observations[i].copy()
            observations = self.reset()
        return observations, info["junction_rewards"], np.full(self.num_envs, done), infos

    def close(self):
        self.joint.close()

    def get_attr(self, attr_name, indices=None):
        value = getattr(self.joint, attr_name)
        return [value for _ in self._get_indices(indices)]

    def set_attr(self, attr_name, value, indices=None):
        if len(self._get_indices(indices)) != self.num_envs:
            raise ValueError("Junction slots share one environment")
        setattr(self.joint, attr_name, value)

    def env_method(self, method_name, *args, indices=None, **kwargs):
        if method_name != "action_masks":
            raise NotImplementedError(f"Method {method_name} is not supported on individual junction slots")
        masks = self.joint.action_masks()
        return [masks[i] for i in self._get_indices(indices)]

    def env_is_wrapped(self, wrapper_class, indices=None):
        return [False for _ in self._get_indices(indices)]
