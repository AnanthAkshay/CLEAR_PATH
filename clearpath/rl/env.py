"""Gym-style multi-junction RL environment using versioned local observations."""

from __future__ import annotations

import math
from dataclasses import replace
from typing import Any, Dict, List, Optional, Tuple, Union

import numpy as np

from clearpath.config import SimConfig
from clearpath.rl.rewards import MultiObjectiveReward, RewardConfig
from clearpath.rl.observations import OBS_DIM, OBSERVATION_SCHEMA, ambulance_approach, encode_observation
from clearpath.sim.signals import SignalController, SignalPhase
from clearpath.sim.simulator import Simulator


# ─────────────────────────────────────────────────────────────────────────────
# Minimal Gym-compatible Space Interfaces (zero external dependencies)
# ─────────────────────────────────────────────────────────────────────────────

class Discrete:
    """Discrete action space [0, n - 1]."""

    def __init__(self, n: int, seed: Optional[int] = None) -> None:
        self.n = int(n)
        self._rng = np.random.default_rng(seed)

    def sample(self, mask: Optional[np.ndarray] = None) -> int:
        if mask is not None:
            valid = np.flatnonzero(mask)
            if len(valid) > 0:
                return int(self._rng.choice(valid))
        return int(self._rng.integers(0, self.n))

    def contains(self, x: Any) -> bool:
        return isinstance(x, (int, np.integer)) and 0 <= x < self.n

    def __repr__(self) -> str:
        return f"Discrete({self.n})"


class Box:
    """Continuous bounded or unbounded observation space."""

    def __init__(
        self,
        low: Union[float, np.ndarray],
        high: Union[float, np.ndarray],
        shape: Tuple[int, ...],
        dtype: type = np.float32,
        seed: Optional[int] = None,
    ) -> None:
        self.shape = shape
        self.dtype = dtype
        self.low = np.full(shape, low, dtype=dtype) if np.isscalar(low) else np.asarray(low, dtype=dtype)
        self.high = np.full(shape, high, dtype=dtype) if np.isscalar(high) else np.asarray(high, dtype=dtype)
        self._rng = np.random.default_rng(seed)

    def sample(self) -> np.ndarray:
        return self._rng.uniform(self.low, self.high).astype(self.dtype)

    def contains(self, x: Any) -> bool:
        arr = np.asarray(x)
        return arr.shape == self.shape and np.all(arr >= self.low) and np.all(arr <= self.high)

    def __repr__(self) -> str:
        return f"Box(shape={self.shape}, dtype={self.dtype})"


# ─────────────────────────────────────────────────────────────────────────────
# Actions enumeration & constants
# ─────────────────────────────────────────────────────────────────────────────

ACTION_HOLD = 0
ACTION_SWITCH = 1
ACTION_EXTEND = 2
ACTION_PREEMPT_GREEN = 3
NUM_ACTIONS = 4



# ─────────────────────────────────────────────────────────────────────────────
# ClearPathGridEnv
# ─────────────────────────────────────────────────────────────────────────────

class ClearPathGridEnv:
    """Gym-style Multi-Junction Environment wrapping the Simulator on a 3x3 grid."""

    observation_schema = OBSERVATION_SCHEMA

    def __init__(
        self,
        config: Optional[SimConfig] = None,
        demand_level: str = "med",
        max_ticks: int = 200,
        ambulance_spawn_tick: int = 15,
        ambulance_origin: str = "j_0_0",
        ambulance_destination: str = "j_2_2",
        w1: Optional[float] = None,
        w2: Optional[float] = None,
        w3: Optional[float] = None,
        w4: Optional[float] = None,
        seed: int = 42,
        reward_config: Optional[RewardConfig] = None,
        include_neighbors: bool = True,
    ) -> None:
        self.include_neighbors = include_neighbors
        self.base_seed = seed
        self.demand_level = demand_level
        self.max_ticks = max_ticks
        self.ambulance_spawn_tick = ambulance_spawn_tick
        self.ambulance_origin = ambulance_origin
        self.ambulance_destination = ambulance_destination
        legacy_overrides = {
            name: value for name, value in zip(
                ("legacy_delay", "legacy_queue", "legacy_bonus", "legacy_rejection"), (w1, w2, w3, w4),
            ) if value is not None
        }
        if reward_config is not None and legacy_overrides:
            raise ValueError("Set legacy weights through RewardConfig when passing reward_config")
        self.reward_config = reward_config or RewardConfig(
            mode="legacy" if legacy_overrides else "multi_objective", **legacy_overrides,
        )

        # Configure 3x3 grid
        if config is None:
            self.config = SimConfig(
                grid_rows=3,
                grid_cols=3,
                block_length_m=200.0,
                max_ticks=max_ticks,
                seed=seed,
            )
        else:
            self.config = config

        self.nodes = [f"j_{r}_{c}" for r in range(self.config.grid_rows) for c in range(self.config.grid_cols)]
        self.num_junctions = len(self.nodes)

        # Standard spaces
        self.action_space = Discrete(NUM_ACTIONS, seed=seed)
        self.observation_space = Box(low=0.0, high=1.0, shape=(OBS_DIM,), dtype=np.float32, seed=seed)

        self.sim: Optional[Simulator] = None
        self.ambulance_id: Optional[str] = None
        self.ambulance_passed_junctions: set[str] = set()
        self.current_tick: int = 0
        self._episode_rng = np.random.default_rng(seed)

    # ─────────────────────────────────────────────────────────────────────────
    # Environment Reset
    # ─────────────────────────────────────────────────────────────────────────

    def reset(self, seed: Optional[int] = None) -> Tuple[Dict[str, np.ndarray], Dict[str, Any]]:
        """Reset the simulation environment to the initial state."""
        if seed is not None:
            self.base_seed = seed
            self._episode_rng = np.random.default_rng(seed)

        # Create fresh simulator
        cfg = replace(
            self.config, max_ticks=self.max_ticks,
            seed=int(self._episode_rng.integers(0, 1000000)),
        )
        self.sim = Simulator(cfg, demand_level=self.demand_level)
        self.current_tick = 0
        self.ambulance_id = None
        self.ambulance_passed_junctions = set()
        self._multi_reward = MultiObjectiveReward(self.reward_config)

        obs = self._get_all_observations()
        info = {
            "tick": self.current_tick,
            "action_masks": self.action_masks(),
            "observation_schema": self.observation_schema,
        }
        return obs, info

    # ─────────────────────────────────────────────────────────────────────────
    # Action Masking (Safety State Machine)
    # ─────────────────────────────────────────────────────────────────────────

    def action_mask(self, junction_id: str) -> np.ndarray:
        """Compute boolean validity mask [hold, switch, extend, preempt] for a junction.

        Strictly enforces clearance intervals and bounds:
        - When in yellow or all-red clearance: only HOLD is valid.
        - When in green:
            * SWITCH is valid only if min_green elapsed.
            * EXTEND is valid if elapsed < max_preemption_hold_s.
            * PREEMPT_GREEN is valid only if an ambulance is approaching.
            * HOLD is valid if elapsed < max_preemption_hold_s.
        """
        assert self.sim is not None, "Call reset() before action_mask()"
        controller = self.sim.signals.get(junction_id)
        if controller is None:
            return np.array([True, False, False, False], dtype=bool)

        mask = np.zeros(NUM_ACTIONS, dtype=bool)
        phase = controller.phase
        elapsed = controller.time_in_phase_s

        is_clearance = phase in (
            SignalPhase.NS_YELLOW,
            SignalPhase.EW_YELLOW,
            SignalPhase.ALL_RED_TO_EW,
            SignalPhase.ALL_RED_TO_NS,
        )

        if is_clearance:
            # Must finish clearance; only HOLD is safe
            mask[ACTION_HOLD] = True
            return mask

        # We are in green (NS_GREEN or EW_GREEN)
        max_hold = float(self.config.max_preemption_hold_s)
        min_green = float(self.config.min_green_for_cross_s)

        # Check if an ambulance is approaching this junction
        amb_info = self._get_ambulance_info(junction_id)
        has_approaching_amb = amb_info is not None and amb_info["eta"] <= float(self.config.window_s)


        # Action 0: HOLD
        if elapsed < max_hold:
            mask[ACTION_HOLD] = True
        else:
            mask[ACTION_HOLD] = False  # Must switch if max hold reached

        # Action 1: SWITCH
        if elapsed >= min_green:
            mask[ACTION_SWITCH] = True
        else:
            mask[ACTION_SWITCH] = False

        # Action 2: EXTEND
        if elapsed < max_hold:
            mask[ACTION_EXTEND] = True
        else:
            mask[ACTION_EXTEND] = False

        # Action 3: PREEMPT_GREEN
        same_axis = amb_info is not None and phase.value.startswith(amb_info["axis"])
        if has_approaching_amb and (elapsed < max_hold if same_axis else elapsed >= min_green):
            mask[ACTION_PREEMPT_GREEN] = True
        else:
            mask[ACTION_PREEMPT_GREEN] = False

        # Fallback: at least one action must always be valid
        if not np.any(mask):
            mask[ACTION_HOLD] = True

        return mask

    def action_masks(self) -> Dict[str, np.ndarray]:
        """Return action masks for all junctions."""
        return {node: self.action_mask(node) for node in self.nodes}

    # ─────────────────────────────────────────────────────────────────────────
    # Environment Step
    # ─────────────────────────────────────────────────────────────────────────

    def step(
        self,
        actions: Union[Dict[str, int], List[int], np.ndarray],
    ) -> Tuple[Dict[str, np.ndarray], Dict[str, float], bool, bool, Dict[str, Any]]:
        """Advance the environment by 1 tick given actions for junctions."""
        assert self.sim is not None, "Call reset() before step()"
        self.current_tick += 1
        t = float(self.current_tick)

        # Normalize actions to dict
        act_dict: Dict[str, int] = {}
        if isinstance(actions, dict):
            act_dict = actions
        else:
            act_list = list(actions)
            for idx, node in enumerate(self.nodes):
                act_dict[node] = int(act_list[idx]) if idx < len(act_list) else ACTION_HOLD

        # Check action masks and apply safety interventions
        safety_violations: Dict[str, int] = {node: 0 for node in self.nodes}
        current_masks = self.action_masks()
        switched = set()

        for node in self.nodes:
            raw_act = act_dict.get(node, ACTION_HOLD)
            mask = current_masks[node]
            controller = self.sim.signals[node]

            # Intercept invalid unsafe action
            if not self.action_space.contains(raw_act) or not mask[raw_act]:
                safety_violations[node] = 1
                safe_act = int(np.flatnonzero(mask)[0])
            else:
                safe_act = raw_act

            # Apply safe actuation to signal controller
            previous_phase = controller.phase
            self._apply_action(node, safe_act, controller, t)
            if controller.phase != previous_phase and mask[ACTION_HOLD]:
                switched.add(node)

        # Spawn ambulance if scheduled
        if self.current_tick == self.ambulance_spawn_tick and self.ambulance_id is None:
            self.ambulance_id = self.sim.spawn_ambulance(
                self.ambulance_origin,
                self.ambulance_destination,
            )

        # Advance simulator physics by 1 tick
        ambulance = self.sim.vehicles.get(self.ambulance_id)
        approach = ambulance.edge[1] if ambulance is not None else None
        self.sim.step()
        world_view = self.sim.get_world_view()

        # Compute rewards and metrics
        if self.reward_config.mode == "legacy":
            components = self._legacy_reward_components(safety_violations, world_view)
        else:
            components = self._multi_reward.components(self.sim, world_view, ambulance, approach, switched)
        rewards = {node: sum(values.values()) for node, values in components.items()}

        # Observations for next state
        next_obs = self._get_all_observations()

        # A common fixed horizon keeps civilian costs observable after arrival.
        terminated = False
        ambulance_finished = self.ambulance_id in self.sim.completed_ambulances
        truncated = self.current_tick >= self.max_ticks

        info = {
            "tick": self.current_tick,
            "action_masks": self.action_masks(),
            "observation_schema": self.observation_schema,
            "safety_violations": sum(safety_violations.values()),
            "ambulance_active": self.ambulance_id in self.sim.vehicles,
            "ambulance_completed": ambulance_finished,
            "reward_components": components,
            "total_network_queue": sum(world_view.queues.values()),
        }

        return next_obs, rewards, terminated, truncated, info

    # ─────────────────────────────────────────────────────────────────────────
    # Actuation Helper
    # ─────────────────────────────────────────────────────────────────────────

    def _apply_action(
        self,
        junction_id: str,
        action: int,
        controller: SignalController,
        t: float,
    ) -> None:
        """Translate action into safe SignalController override."""
        phase = controller.phase
        is_ns_green = phase == SignalPhase.NS_GREEN

        if action == ACTION_HOLD:
            # If in override, maintain it; otherwise regular cycle continues
            pass

        elif action == ACTION_SWITCH:
            # Transition to cross axis
            target_phase = "EW" if is_ns_green else "NS"
            self.sim.set_signal_override(junction_id, target_phase, reason="rl_switch")

        elif action == ACTION_EXTEND:
            # Extend current green axis
            current_axis = "NS" if is_ns_green else "EW"
            self.sim.set_signal_override(junction_id, current_axis, reason="rl_extend")

        elif action == ACTION_PREEMPT_GREEN:
            # Preempt green for approaching ambulance
            amb_info = self._get_ambulance_info(junction_id)
            if amb_info is not None:
                approach_axis = amb_info["axis"]
                self.sim.set_signal_override(junction_id, approach_axis, reason="rl_preempt")

    # ─────────────────────────────────────────────────────────────────────────
    # Observations Helper
    # ─────────────────────────────────────────────────────────────────────────

    def _get_all_observations(self) -> Dict[str, np.ndarray]:
        """Compute the per-junction observation vector for all junctions."""
        world_view = self.sim.get_world_view()
        return {node: self._get_junction_obs(node, world_view) for node in self.nodes}

    def _get_junction_obs(self, junction_id: str, world_view: Any) -> np.ndarray:
        ambulance = self.sim.vehicles.get(self.ambulance_id)
        approach = None
        if ambulance is not None:
            approach = ambulance_approach(
                self.sim.network, self.config, junction_id, ambulance.edge,
                ambulance.offset_m, ambulance.speed, ambulance.route,
            )
        return encode_observation(
            self.sim.network, self.config, junction_id, world_view, approach,
            include_neighbors=self.include_neighbors,
        )

    def _get_ambulance_info(self, junction_id: str) -> Optional[Dict[str, Any]]:
        """Return distance, ETA and entry axis for an ambulance approaching this junction."""
        if self.ambulance_id is None:
            return None
        amb = self.sim.vehicles.get(self.ambulance_id)
        if amb is None:
            return None

        # Build full route sequence: [curr_u, curr_v, ...route]
        full_route = [amb.edge[0], amb.edge[1]] + list(amb.route)
        if junction_id not in full_route:
            return None

        j_idx = full_route.index(junction_id)
        if j_idx == 0:
            # Ambulance already passed this junction
            return None

        # Previous node on route entering this junction
        prev_node = full_route[j_idx - 1]
        entry_edge = (prev_node, junction_id)

        # Determine if entry is North-South or East-West
        u_p = prev_node.split("_")
        v_p = junction_id.split("_")
        axis = "NS" if u_p[2] == v_p[2] else "EW"

        # Calculate distance along route to junction stopline
        graph = self.sim.network.graph
        dist = 0.0
        if amb.edge == entry_edge:
            edge_len = float(graph[amb.edge[0]][amb.edge[1]]["length_m"])
            dist = max(0.0, edge_len - amb.offset_m)
        elif full_route.index(amb.edge[0]) < j_idx:
            curr_edge_len = float(graph[amb.edge[0]][amb.edge[1]]["length_m"])
            dist += max(0.0, curr_edge_len - amb.offset_m)
            curr_v_idx = full_route.index(amb.edge[1])
            for i in range(curr_v_idx, j_idx):
                u, v = full_route[i], full_route[i + 1]
                dist += float(graph[u][v]["length_m"])
        else:
            return None

        speed = max(float(amb.speed), float(self.config.min_speed_mps))
        eta = dist / speed

        return {
            "dist": dist,
            "eta": eta,
            "axis": axis,
            "entry_edge": entry_edge,
        }

    # ─────────────────────────────────────────────────────────────────────────
    # Reward Calculation
    # ─────────────────────────────────────────────────────────────────────────

    def _legacy_reward_components(
        self,
        safety_violations: Dict[str, int],
        world_view: Any,
    ) -> Dict[str, Dict[str, float]]:
        """Calculate per-junction reward R:

        R = -(w1 * ambulance_delay) - (w2 * total_queue) + (w3 * preemption_success_bonus)
            - (w4 * safety_violation_penalty)
        """
        rewards: Dict[str, Dict[str, float]] = {}
        cfg = self.reward_config

        # Ambulance delay
        amb = self.sim.vehicles.get(self.ambulance_id) if self.ambulance_id else None

        for node in self.nodes:
            parts = node.split("_")
            r, c = int(parts[1]), int(parts[2])

            incoming_edges = [
                (f"j_{r+1}_{c}", node) if r < self.config.grid_rows - 1 else None,
                (f"j_{r-1}_{c}", node) if r > 0 else None,
                (f"j_{r}_{c+1}", node) if c < self.config.grid_cols - 1 else None,
                (f"j_{r}_{c-1}", node) if c > 0 else None,
            ]
            valid_edges = [e for e in incoming_edges if e is not None]

            # 1. Local queue at this junction
            node_queue = sum(world_view.queues.get(edge, 0) for edge in valid_edges)

            # 2. Local ambulance delay
            amb_delay = 0.0
            preempt_bonus = 0.0
            if amb is not None:
                # If ambulance is approaching or on approach to this node
                amb_info = self._get_ambulance_info(node)
                if amb_info is not None and amb_info["dist"] < 250.0:
                    if amb.is_stopped:
                        amb_delay = 1.0
                    else:
                        amb_delay = max(0.0, 1.0 - (amb.speed / self.config.ambulance_max_mps))

                    # Preemption success bonus if ambulance is passing freely through green
                    controller = self.sim.signals[node]
                    curr_axis = "NS" if controller.phase == SignalPhase.NS_GREEN else (
                        "EW" if controller.phase == SignalPhase.EW_GREEN else None
                    )
                    if amb_info["dist"] < 30.0 and curr_axis == amb_info["axis"] and not amb.is_stopped:
                        if node not in self.ambulance_passed_junctions:
                            preempt_bonus = 1.0
                            self.ambulance_passed_junctions.add(node)

            # 3. Safety penalty
            safety_pen = float(safety_violations.get(node, 0))

            rewards[node] = {
                "legacy_delay": -cfg.legacy_delay * amb_delay,
                "legacy_queue": -cfg.legacy_queue * node_queue,
                "legacy_bonus": cfg.legacy_bonus * preempt_bonus,
                "legacy_rejection": -cfg.legacy_rejection * safety_pen,
            }

        return rewards

