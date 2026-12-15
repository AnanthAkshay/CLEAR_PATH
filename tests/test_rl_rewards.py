from dataclasses import replace

import numpy as np
import pytest

from clearpath.rl.env import ACTION_HOLD, ACTION_PREEMPT_GREEN, ACTION_SWITCH, ClearPathGridEnv
from clearpath.rl.rewards import MultiObjectiveReward, RewardConfig


def test_clearance_and_completion_only_after_crossing(monkeypatch):
    env = ClearPathGridEnv(ambulance_spawn_tick=99, max_ticks=6)
    env.reset()
    sim = env.sim
    monkeypatch.setattr(sim.traffic_gen, "generate_step", lambda *_: [])
    origin, destination = "j_0_0", "j_0_1"
    edge = (origin, destination)
    env.ambulance_id = sim.spawn_ambulance(*edge)
    ambulance = sim.vehicles[env.ambulance_id]
    ambulance.offset_m = sim.network.graph.edges[edge]["length_m"] - 0.5
    signal = sim.signals[destination]
    signal.force_phase("NS_GREEN")

    # An invalid preemption request cannot bypass the configured minimum green.
    assert not env.action_mask(destination)[ACTION_PREEMPT_GREEN]
    _, rewards, term, trunc, info = env.step({destination: ACTION_PREEMPT_GREEN})
    blocked = info["reward_components"][destination]
    assert blocked["intersection_clearance"] == 0
    assert blocked["corridor_completion"] == 0
    assert blocked["ambulance_delay"] == -2
    assert info["safety_violations"] == 1
    assert rewards[destination] == sum(blocked.values())
    assert not term and not trunc

    signal.force_phase("EW_GREEN")
    _, _, term, trunc, info = env.step({})
    passed = info["reward_components"][destination]
    assert passed["intersection_clearance"] == 1
    assert passed["corridor_completion"] == 2
    assert info["ambulance_completed"]
    assert not term and not trunc

    _, _, _, _, info = env.step({})
    assert info["reward_components"][destination]["intersection_clearance"] == 0
    assert info["reward_components"][destination]["corridor_completion"] == 0


def test_wait_increment_starvation_and_downstream_spillback():
    env = ClearPathGridEnv()
    env.reset()
    sim = env.sim
    origin, node = "j_0_0", "j_0_1"
    outbound = (node, origin)
    car_id = sim.spawn_ambulance(origin, node)
    car = sim.vehicles[car_id]
    car.kind = "car"
    car.is_stopped = True
    world = sim.get_world_view()
    # Six stopped civilian vehicles add six vehicle-seconds in this tick.
    world = replace(world, vehicles=[replace(world.vehicles[0], id=str(i)) for i in range(6)])
    reward = MultiObjectiveReward(RewardConfig(starvation_after_s=1))
    first = reward.components(sim, world, None, None, set())[node]
    assert first["civilian_wait"] == pytest.approx(-0.5)
    assert first["starvation"] == 0
    assert first["spillback"] == 0

    sim.blocked_exits_this_tick.add(outbound)
    second = reward.components(sim, world, None, None, {node})[node]
    assert second["civilian_wait"] == 0
    assert second["starvation"] == pytest.approx(-1)
    assert second["spillback"] == -0.5
    assert second["switching"] == -0.1

    empty = replace(world, vehicles=[], densities={outbound: 1e6})
    third = reward.components(sim, empty, None, None, set())[node]
    assert third["civilian_wait"] == third["starvation"] == 0
    assert third["spillback"] == -0.5


@pytest.mark.parametrize("mode", ["legacy", "multi_objective"])
def test_switch_keeps_yellow_and_reward_modes_do_not_change_mask(mode):
    env = ClearPathGridEnv(max_ticks=2, reward_config=RewardConfig(mode=mode))
    env.reset()
    node = "j_0_1"
    signal = env.sim.signals[node]
    signal.force_phase("NS_GREEN")
    signal.clear_override()
    signal.time_in_phase_s = env.config.min_green_for_cross_s
    assert env.action_mask(node)[ACTION_SWITCH]
    _, _, term, trunc, info = env.step({node: ACTION_SWITCH})
    assert not term and not trunc
    assert signal.phase.value == "NS_YELLOW"
    if mode == "multi_objective":
        assert info["reward_components"][node]["switching"] == -0.1
    np.testing.assert_array_equal(env.action_mask(node), [True, False, False, False])
    _, _, term, trunc, info = env.step({node: ACTION_HOLD})
    assert not term and trunc
