"""Independent Q-Learning with Parameter Sharing for ClearPath Junctions.

Implements:
- Vectorized 2-layer MLP Q-Network with Adam optimizer in pure NumPy.
- Experience replay buffer with action masking.
- Multi-junction parameter sharing (all 9 junctions train one shared network).
- Epsilon-greedy exploration respecting the safety state machine.
- Generates training metrics CSV and training curves PNG.
- Evaluates and honestly reports comparison: Baseline vs Rules vs RL.
"""

from __future__ import annotations

import argparse
import csv
import json
from collections import Counter
from dataclasses import asdict
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np

from clearpath.config import SimConfig
from clearpath.rl.rewards import RewardConfig
from clearpath.rl.observations import LEGACY_SCHEMA, OBSERVATION_SCHEMA, SCHEMA_DIMENSIONS

MODEL_DIRECTORY = Path(__file__).resolve().parent / "models"
CONTEXT_MODEL_PATH = MODEL_DIRECTORY / "schema_v2" / "junction_policy.npz"
LEGACY_MODEL_PATH = MODEL_DIRECTORY / "junction_policy.npz"

from clearpath.rl.env import (
    ACTION_HOLD, ACTION_PREEMPT_GREEN, ACTION_SWITCH, ACTION_EXTEND,
    ClearPathGridEnv, NUM_ACTIONS, OBS_DIM,
)


# ─────────────────────────────────────────────────────────────────────────────
# NumPy Vectorized Q-Network with Adam Optimizer
# ─────────────────────────────────────────────────────────────────────────────

class QNetwork:
    """Multi-layer perceptron for per-junction Q-value estimation."""

    def __init__(
        self,
        in_dim: int = OBS_DIM,
        hidden1: int = 64,
        hidden2: int = 32,
        out_dim: int = NUM_ACTIONS,
        lr: float = 0.001,
        seed: int = 42,
    ) -> None:
        self.rng = np.random.default_rng(seed)
        self.lr = lr

        # He (Kaiming) normal initialization
        self.W1 = self.rng.normal(0, np.sqrt(2.0 / in_dim), (in_dim, hidden1)).astype(np.float32)
        self.b1 = np.zeros(hidden1, dtype=np.float32)

        self.W2 = self.rng.normal(0, np.sqrt(2.0 / hidden1), (hidden1, hidden2)).astype(np.float32)
        self.b2 = np.zeros(hidden2, dtype=np.float32)

        self.W3 = self.rng.normal(0, np.sqrt(2.0 / hidden2), (hidden2, out_dim)).astype(np.float32)
        self.b3 = np.zeros(out_dim, dtype=np.float32)

        # Adam optimizer state
        self.m = {
            "W1": np.zeros_like(self.W1), "b1": np.zeros_like(self.b1),
            "W2": np.zeros_like(self.W2), "b2": np.zeros_like(self.b2),
            "W3": np.zeros_like(self.W3), "b3": np.zeros_like(self.b3),
        }
        self.v = {
            "W1": np.zeros_like(self.W1), "b1": np.zeros_like(self.b1),
            "W2": np.zeros_like(self.W2), "b2": np.zeros_like(self.b2),
            "W3": np.zeros_like(self.W3), "b3": np.zeros_like(self.b3),
        }
        self.t = 0
        self.beta1 = 0.9
        self.beta2 = 0.999
        self.eps = 1e-8

    def forward(self, x: np.ndarray) -> np.ndarray:
        """Forward pass through network."""
        # Layer 1
        h1 = np.maximum(0, x @ self.W1 + self.b1)
        # Layer 2
        h2 = np.maximum(0, h1 @ self.W2 + self.b2)
        # Output layer (linear)
        q = h2 @ self.W3 + self.b3
        return q

    def get_weights(self) -> Dict[str, np.ndarray]:
        """Return a copy of the network parameters."""
        return {
            "W1": self.W1.copy(), "b1": self.b1.copy(),
            "W2": self.W2.copy(), "b2": self.b2.copy(),
            "W3": self.W3.copy(), "b3": self.b3.copy(),
        }

    def set_weights(self, weights: Dict[str, np.ndarray]) -> None:
        """Load network parameters."""
        self.W1 = weights["W1"].copy()
        self.b1 = weights["b1"].copy()
        self.W2 = weights["W2"].copy()
        self.b2 = weights["b2"].copy()
        self.W3 = weights["W3"].copy()
        self.b3 = weights["b3"].copy()

    def train_step(self, x: np.ndarray, actions: np.ndarray, targets: np.ndarray) -> float:
        """Compute gradients and perform Adam optimization step."""
        batch_size = x.shape[0]
        if batch_size == 0:
            return 0.0

        # Forward pass with cache for backprop
        z1 = x @ self.W1 + self.b1
        h1 = np.maximum(0, z1)

        z2 = h1 @ self.W2 + self.b2
        h2 = np.maximum(0, z2)

        q = h2 @ self.W3 + self.b3

        # Compute MSE loss on taken actions
        q_pred = q[np.arange(batch_size), actions]
        errors = q_pred - targets
        loss = float(np.mean(errors ** 2))

        # Backward pass
        dq = np.zeros_like(q)
        dq[np.arange(batch_size), actions] = (2.0 / batch_size) * errors

        # Layer 3 gradients
        dW3 = h2.T @ dq
        db3 = np.sum(dq, axis=0)
        dh2 = dq @ self.W3.T

        # Layer 2 gradients (ReLU derivative)
        dz2 = dh2 * (z2 > 0)
        dW2 = h1.T @ dz2
        db2 = np.sum(dz2, axis=0)
        dh1 = dz2 @ self.W2.T

        # Layer 1 gradients
        dz1 = dh1 * (z1 > 0)
        dW1 = x.T @ dz1
        db1 = np.sum(dz1, axis=0)

        # Adam parameter update
        self.t += 1
        grads = {
            "W1": dW1, "b1": db1,
            "W2": dW2, "b2": db2,
            "W3": dW3, "b3": db3,
        }
        params = {
            "W1": self.W1, "b1": self.b1,
            "W2": self.W2, "b2": self.b2,
            "W3": self.W3, "b3": self.b3,
        }

        # Clip gradients to avoid exploding values
        for k in grads:
            np.clip(grads[k], -5.0, 5.0, out=grads[k])

        for k in params:
            self.m[k] = self.beta1 * self.m[k] + (1 - self.beta1) * grads[k]
            self.v[k] = self.beta2 * self.v[k] + (1 - self.beta2) * (grads[k] ** 2)

            m_hat = self.m[k] / (1 - self.beta1 ** self.t)
            v_hat = self.v[k] / (1 - self.beta2 ** self.t)

            params[k] -= self.lr * m_hat / (np.sqrt(v_hat) + self.eps)

        return loss


# ─────────────────────────────────────────────────────────────────────────────
# Replay Buffer
# ─────────────────────────────────────────────────────────────────────────────

class ReplayBuffer:
    """Cyclic experience replay buffer for transitions with action masking."""

    def __init__(self, capacity: int = 20000, seed: int = 42) -> None:
        self.capacity = capacity
        self.rng = np.random.default_rng(seed)
        self.ptr = 0
        self.size = 0

        self.states = np.zeros((capacity, OBS_DIM), dtype=np.float32)
        self.actions = np.zeros(capacity, dtype=np.int32)
        self.rewards = np.zeros(capacity, dtype=np.float32)
        self.next_states = np.zeros((capacity, OBS_DIM), dtype=np.float32)
        self.dones = np.zeros(capacity, dtype=np.float32)
        self.next_masks = np.zeros((capacity, NUM_ACTIONS), dtype=bool)

    def add(
        self,
        s: np.ndarray,
        a: int,
        r: float,
        next_s: np.ndarray,
        done: bool,
        next_mask: np.ndarray,
    ) -> None:
        self.states[self.ptr] = s
        self.actions[self.ptr] = a
        self.rewards[self.ptr] = r
        self.next_states[self.ptr] = next_s
        self.dones[self.ptr] = 1.0 if done else 0.0
        self.next_masks[self.ptr] = next_mask

        self.ptr = (self.ptr + 1) % self.capacity
        self.size = min(self.size + 1, self.capacity)

    def sample(self, batch_size: int) -> Tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
        idx = self.rng.choice(self.size, size=batch_size, replace=False)
        return (
            self.states[idx],
            self.actions[idx],
            self.rewards[idx],
            self.next_states[idx],
            self.dones[idx],
            self.next_masks[idx],
        )


# ─────────────────────────────────────────────────────────────────────────────
# Shared Policy Interface for Simulation / Inference
# ─────────────────────────────────────────────────────────────────────────────

class SharedJunctionPolicy:
    """Inference wrapper for trained junction control policy."""

    def __init__(
        self,
        weights: Optional[Dict[str, np.ndarray]] = None,
        weights_path: Optional[str | Path] = None,
        observation_schema: int = OBSERVATION_SCHEMA,
        include_neighbors: bool = True,
    ) -> None:
        if observation_schema not in SCHEMA_DIMENSIONS:
            raise ValueError(f"Unsupported observation schema {observation_schema}")
        self.observation_schema = observation_schema
        self.include_neighbors = include_neighbors
        self.network = QNetwork(in_dim=SCHEMA_DIMENSIONS[observation_schema])
        if weights_path is not None:
            with np.load(weights_path, allow_pickle=False) as data:
                # The committed, metadata-free checkpoint predates schema versioning.
                stored_schema = data["observation_schema"].item() if "observation_schema" in data else LEGACY_SCHEMA
                if stored_schema != observation_schema:
                    raise ValueError(
                        f"{weights_path}: observation schema {stored_schema}; expected {observation_schema}"
                    )
                self.include_neighbors = bool(data["include_neighbors"].item()) if "include_neighbors" in data else True
                weights = {key: data[key] for key in self.network.get_weights()}
        if weights is not None:
            for key, expected in self.network.get_weights().items():
                if weights[key].shape != expected.shape or not np.isfinite(weights[key]).all():
                    raise ValueError(f"Invalid {key} weights for observation schema {observation_schema}")
            self.network.set_weights(weights)

    def action_values(self, obs: np.ndarray) -> np.ndarray:
        """Return the raw Q-values used by the policy before applying its mask."""
        if obs.ndim not in (1, 2) or obs.shape[-1] != SCHEMA_DIMENSIONS[self.observation_schema]:
            raise ValueError(f"Invalid input shape for observation schema {self.observation_schema}")
        if obs.ndim == 1:
            x = obs.reshape(1, -1)
        else:
            x = obs

        return self.network.forward(x)[0].copy()

    def predict(self, obs: np.ndarray, mask: Optional[np.ndarray] = None) -> int:
        """Select highest Q-value valid action respecting safety action mask."""
        return self.select_action(self.action_values(obs), mask)

    @staticmethod
    def select_action(q_vals: np.ndarray, mask: Optional[np.ndarray] = None) -> int:
        q_vals = q_vals.copy()

        if mask is not None:
            # Mask invalid actions with large negative value
            invalid = ~np.asarray(mask, dtype=bool)
            q_vals[invalid] = -1e9

        return int(np.argmax(q_vals))

    def save(self, path: str | Path) -> None:
        """Persist weights to compressed .npz archive."""
        p = Path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        w = self.network.get_weights()
        np.savez_compressed(p, observation_schema=self.observation_schema, include_neighbors=self.include_neighbors, **w)

    @classmethod
    def load(
        cls, path: str | Path, *, observation_schema: int = OBSERVATION_SCHEMA,
    ) -> SharedJunctionPolicy:
        """Load policy from .npz file."""
        return cls(weights_path=path, observation_schema=observation_schema)


# ─────────────────────────────────────────────────────────────────────────────
# Training Function
# ─────────────────────────────────────────────────────────────────────────────

def train_policy(
    episodes: int = 120,
    max_ticks: int = 150,
    batch_size: int = 64,
    gamma: float = 0.95,
    lr: float = 0.001,
    target_update_interval: int = 40,
    seed: int = 42,
    output_dir: Optional[Path | str] = None,
    reward_config: Optional[RewardConfig] = None,
    include_neighbors: bool = True,
) -> Tuple[SharedJunctionPolicy, List[Dict[str, Any]]]:
    """Train independent Q-learning policy with parameter sharing across junctions."""
    reward_config = reward_config or RewardConfig()
    if episodes < 1 or max_ticks < 1:
        raise ValueError("episodes and max_ticks must be positive")
    if output_dir is None:
        output_dir = CONTEXT_MODEL_PATH.parent / "rewards" / reward_config.mode
    out_path = Path(output_dir)
    if any((out_path / name).exists() for name in (
        "junction_policy.npz", "training_metrics.csv", "training_curve.png", "training_config.json",
    )):
        raise FileExistsError(f"Training artifacts already exist in {out_path}; choose a new output directory")
    out_path.mkdir(parents=True, exist_ok=True)

    rng = np.random.default_rng(seed)
    episode_seeds = np.random.default_rng(seed).integers(0, 1000000, size=episodes)
    env = ClearPathGridEnv(max_ticks=max_ticks, seed=seed, reward_config=reward_config, include_neighbors=include_neighbors)
    (out_path / "training_config.json").write_text(json.dumps({
        "reward": asdict(reward_config), "seed": seed, "episodes": episodes,
        "max_ticks": max_ticks, "batch_size": batch_size, "gamma": gamma,
        "learning_rate": lr, "target_update_interval": target_update_interval,
        "include_neighbors": include_neighbors,
        "observation_schema": env.observation_schema, "episode_seeds": episode_seeds.tolist(),
    }, indent=2) + "\n", encoding="utf-8")

    q_net = QNetwork(lr=lr, seed=seed)
    target_net = QNetwork(lr=lr, seed=seed)
    target_net.set_weights(q_net.get_weights())

    buffer = ReplayBuffer(capacity=20000, seed=seed)

    epsilon = 1.0
    epsilon_min = 0.05
    epsilon_decay = (epsilon_min / epsilon) ** (1.0 / max(1, episodes - 10))

    metrics_log: List[Dict[str, Any]] = []
    total_steps = 0

    print(f"=== Starting ClearPath RL Training ({episodes} episodes, seed={seed}) ===")

    for ep in range(1, episodes + 1):
        ep_seed = int(episode_seeds[ep - 1])
        obs_dict, info = env.reset(seed=ep_seed)
        masks = info["action_masks"]

        ep_rewards: List[float] = []
        component_totals: Counter = Counter()
        ep_losses: List[float] = []
        ep_violations = 0
        ep_queues: List[float] = []

        done = False
        step_count = 0

        while not done and step_count < max_ticks:
            step_count += 1
            total_steps += 1

            # Select actions for all junctions using shared Q-net + epsilon-greedy
            actions: Dict[str, int] = {}
            for node in env.nodes:
                mask = masks[node]
                valid_actions = np.flatnonzero(mask)

                if rng.uniform() < epsilon:
                    # Random valid action
                    actions[node] = int(rng.choice(valid_actions)) if len(valid_actions) > 0 else ACTION_HOLD
                else:
                    # Argmax Q-value among valid actions
                    q_vals = q_net.forward(obs_dict[node].reshape(1, -1))[0].copy()
                    q_vals[~mask] = -1e9
                    actions[node] = int(np.argmax(q_vals))

            # Step environment
            next_obs, rewards, term, trunc, step_info = env.step(actions)
            next_masks = step_info["action_masks"]
            done = term or trunc

            # Store transitions for all 9 junctions into the shared replay buffer
            for node in env.nodes:
                buffer.add(
                    s=obs_dict[node],
                    a=actions[node],
                    r=rewards[node],
                    next_s=next_obs[node],
                    done=done,
                    next_mask=next_masks[node],
                )
                ep_rewards.append(rewards[node])
                component_totals.update(step_info["reward_components"][node])

            ep_violations += step_info.get("safety_violations", 0)
            ep_queues.append(step_info.get("total_network_queue", 0.0))

            obs_dict = next_obs
            masks = next_masks

            # Train on mini-batch if buffer has enough samples
            if buffer.size >= batch_size and total_steps % 2 == 0:
                b_s, b_a, b_r, b_ns, b_d, b_nm = buffer.sample(batch_size)

                # Compute Double-Q / Target Q-values
                next_q = target_net.forward(b_ns)
                # Apply action masks to target Q
                next_q[~b_nm] = -1e9
                max_next_q = np.max(next_q, axis=1)

                targets = b_r + gamma * max_next_q * (1.0 - b_d)
                loss = q_net.train_step(b_s, b_a, targets)
                ep_losses.append(loss)

            # Update target network periodically
            if total_steps % target_update_interval == 0:
                target_net.set_weights(q_net.get_weights())

        # Decay exploration
        epsilon = max(epsilon_min, epsilon * epsilon_decay)

        mean_reward = float(np.mean(ep_rewards)) if ep_rewards else 0.0
        mean_loss = float(np.mean(ep_losses)) if ep_losses else 0.0
        avg_queue = float(np.mean(ep_queues)) if ep_queues else 0.0

        metrics_log.append({
            "episode": ep,
            "mean_reward": round(mean_reward, 3),
            "mean_loss": round(mean_loss, 4),
            "avg_queue": round(avg_queue, 2),
            "safety_violations": ep_violations,
            "epsilon": round(epsilon, 3),
            **{f"reward_{key}": round(total / len(ep_rewards), 6) for key, total in component_totals.items()},
        })

        if ep % 20 == 0 or ep == episodes:
            print(
                f"Ep {ep:3d}/{episodes} | "
                f"Reward: {mean_reward:6.2f} | "
                f"Loss: {mean_loss:6.4f} | "
                f"Avg Queue: {avg_queue:5.1f} | "
                f"Violations: {ep_violations} | "
                f"Eps: {epsilon:.2f}"
            )

    # Save trained model weights
    policy = SharedJunctionPolicy(weights=q_net.get_weights(), include_neighbors=include_neighbors)
    model_save_path = out_path / "junction_policy.npz"
    policy.save(model_save_path)
    print(f"Saved trained RL policy weights to: {model_save_path}")

    # Save CSV metrics
    csv_path = out_path / "training_metrics.csv"
    with open(csv_path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=list(metrics_log[0]))
        writer.writeheader()
        writer.writerows(metrics_log)
    print(f"Saved training metrics to: {csv_path}")

    # Plot and save training curves
    plot_path = out_path / "training_curve.png"
    _plot_curves(metrics_log, plot_path)
    print(f"Saved training curves to: {plot_path}")

    return policy, metrics_log


def _plot_curves(metrics: List[Dict[str, Any]], out_file: Path) -> None:
    """Plot episode reward, loss, queue and violations."""
    eps = [m["episode"] for m in metrics]
    rewards = [m["mean_reward"] for m in metrics]
    losses = [m["mean_loss"] for m in metrics]
    queues = [m["avg_queue"] for m in metrics]

    fig, axes = plt.subplots(3, 1, figsize=(8, 10), sharex=True)

    # Reward curve
    axes[0].plot(eps, rewards, color="#10b981", lw=1.5, label="Mean Step Reward")
    # Rolling mean
    if len(rewards) >= 10:
        kernel = np.ones(10) / 10.0
        rolling = np.convolve(rewards, kernel, mode="valid")
        axes[0].plot(eps[9:], rolling, color="#059669", lw=2.5, label="10-Ep Rolling Avg")
    axes[0].set_ylabel("Reward")
    axes[0].set_title("ClearPath RL Junction Training Curves")
    axes[0].grid(True, alpha=0.3)
    axes[0].legend(loc="upper left")

    # Loss curve
    axes[1].plot(eps, losses, color="#ef4444", lw=1.5, label="Q-Loss (MSE)")
    axes[1].set_ylabel("Loss")
    axes[1].grid(True, alpha=0.3)
    axes[1].legend(loc="upper right")

    # Queue length curve
    axes[2].plot(eps, queues, color="#3b82f6", lw=1.5, label="Network Avg Queue")
    axes[2].set_xlabel("Episode")
    axes[2].set_ylabel("Queue Length")
    axes[2].grid(True, alpha=0.3)
    axes[2].legend(loc="upper right")

    plt.tight_layout()
    plt.savefig(out_file, dpi=150)
    plt.close()


# ─────────────────────────────────────────────────────────────────────────────
# 3-Way Policy Evaluation (Honest Assessment)
# ─────────────────────────────────────────────────────────────────────────────

def evaluate_3way(seed: int = 42, ticks: int = 160, rl_model: Optional[SharedJunctionPolicy] = None) -> Dict[str, Any]:
    """Perform honest 3-way evaluation: Baseline vs Rule-Based vs RL.

    Runs all three modes on identical random seed and demand.
    """
    from clearpath.scenarios.run_emergency import _execute_run

    config = SimConfig(grid_rows=3, grid_cols=3, max_ticks=ticks, seed=seed)
    results = {}
    for name, enabled, policy in (
        ("baseline", False, "rule"),
        ("rule_based", True, "rule"),
        ("rl", True, "rl"),
    ):
        summary = _execute_run(
            seed, "med", ticks, enabled, junction_policy=policy, config=config, rl_model=rl_model if policy == "rl" else None,
        )
        summary.pop("_engine")
        summary.pop("_request_result")
        results[name] = summary

    _print_honest_report(results)
    return results


def _print_honest_report(res: Dict[str, Any]) -> None:
    """Print measured values and preserve missing arrivals."""
    from clearpath.scenarios.run_emergency import _fmt

    names = ("baseline", "rule_based", "rl")
    print(f"{'Metric':<35} | {'Baseline':>12} | {'Rule-based':>12} | {'RL':>12}")
    for label, key in (
        ("Ambulance travel time (s)", "ambulance_travel_time_s"),
        ("Ambulance trips finished", "ambulance_trips_completed"),
        ("Ambulance trips unfinished", "ambulance_trips_unfinished"),
        ("Civilian trips offered", "offered_civilian_trips"),
        ("Civilian trips rejected", "rejected_civilian_trips"),
        ("Civilian mean wait (s)", "civilian_wait_mean_s"),
        ("Max approach queue (vehicles)", "network_max_queue"),
        ("Throughput (vehicles/tick)", "network_throughput"),
        ("Conflicting green junction-ticks", "signal_safety_violations"),
    ):
        cells = " | ".join(f"{_fmt(res[name][key]):>12}" for name in names)
        print(f"{label:<35} | {cells}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Train and evaluate ClearPath RL junction policy")
    parser.add_argument("--episodes", type=int, default=100, help="Number of training episodes")
    parser.add_argument("--seed", type=int, default=42, help="RNG seed")
    parser.add_argument("--eval-only", action="store_true", help="Run 3-way evaluation only")
    parser.add_argument("--reward", choices=("legacy", "multi_objective"), default="multi_objective")
    parser.add_argument("--output-dir", type=Path)
    parser.add_argument("--checkpoint", type=Path, help="Schema 2 checkpoint for evaluation only")
    args = parser.parse_args()

    model = None
    if args.eval_only:
        if args.checkpoint is not None:
            model = SharedJunctionPolicy.load(args.checkpoint)
    else:
        model, _ = train_policy(
            episodes=args.episodes, seed=args.seed, output_dir=args.output_dir,
            reward_config=RewardConfig(mode=args.reward),
        )
    evaluate_3way(seed=args.seed, rl_model=model)
