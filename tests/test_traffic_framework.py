from collections import Counter
from dataclasses import replace

import numpy as np

from clearpath.agents.max_pressure import apply_max_pressure, select_phase
from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.scenarios.run_traffic import run
from clearpath.sim.signals import SignalPhase
from clearpath.sim.simulator import Simulator


def test_directional_demand_is_reproducible_and_eastbound():
    config = SimConfig(grid_rows=3, grid_cols=3, seed=17, traffic_direction_bias=4)
    first = Simulator(config, demand_level="high")
    second = Simulator(config, demand_level="high")

    def offered_routes(sim):
        graph = sim.network.graph
        directions = Counter()
        for tick in range(200):
            for vehicle in sim.traffic_gen.generate_step(tick, []):
                origin = vehicle.edge[0]
                destination = vehicle.route[-1] if vehicle.route else vehicle.edge[1]
                delta = graph.nodes[destination]["x"] - graph.nodes[origin]["x"]
                directions[int(np.sign(delta))] += 1
        return directions

    directions = offered_routes(first)
    assert directions == offered_routes(second)
    assert directions[1] > 2 * directions[-1]


def test_pressure_prefers_available_downstream_and_respects_clearance():
    config = SimConfig(grid_rows=3, grid_cols=3)
    sim = Simulator(config)
    node = "j_1_1"
    incoming = ("j_1_0", node)
    outgoing = (node, "j_1_2")
    north = ("j_2_1", node)
    world = replace(sim.get_world_view(), densities={incoming: 60, north: 20})
    assert select_phase(sim.network, config, node, world, SignalPhase.NS_GREEN) == "EW"
    backed_up = replace(world, closed_edges=frozenset({outgoing}))
    assert select_phase(sim.network, config, node, backed_up, SignalPhase.NS_GREEN) == "NS"

    signal = sim.signals[node]
    signal.force_phase("NS_GREEN")
    signal.clear_override()
    apply_max_pressure(sim, world, set())
    assert signal.phase == SignalPhase.NS_GREEN
    signal.time_in_phase_s = config.min_green_for_cross_s
    apply_max_pressure(sim, world, {node})
    assert signal.phase == SignalPhase.NS_GREEN
    apply_max_pressure(sim, world, set())
    assert signal.phase == SignalPhase.NS_YELLOW
    for _ in range(config.yellow_s):
        apply_max_pressure(sim, backed_up, set())
        signal.step()
    assert signal.phase == SignalPhase.ALL_RED_TO_EW
    for _ in range(config.all_red_s):
        signal.step()
    assert signal.phase == SignalPhase.EW_GREEN
    assert not signal.is_preempted


def test_closure_reroutes_and_repeat_matches():
    result = run("road_blockage", "max_pressure", seed=42, size=3, ticks=35)
    assert not result["emergency_priority"]
    assert result == run("road_blockage", "max_pressure", seed=42, size=3, ticks=35)
    events = {event["type"]: event for event in result["events"]}
    assert "reroute" in events
    closed = tuple(events["closure"]["edge"])
    route = events["reroute"]["path"]
    assert closed not in zip(route, route[1:])
    assert result["metrics"]["signal_safety_violations"] == 0


def test_scenario_dispatch_and_bus_configuration_reset():
    config = SimConfig(grid_rows=3, grid_cols=3, scenario="simultaneous_emergencies")
    engine = ClearPathEngine(config)
    for _ in range(12):
        engine.step()
    assert len(engine.sim.ambulance_starts) == 2
    assert len(set(engine.sim.ambulance_starts.values())) == 1
    engine.reset()
    assert not engine.sim.ambulance_starts and not engine.scenario_events.events

    faults = ClearPathEngine(replace(config, scenario="communication_faults"))
    assert faults.bus.latency_ticks == 2
    assert faults.bus.drop_probability == 0.15

def test_standard_demand_rates_separate_offered_load():
    config = SimConfig(grid_rows=3, grid_cols=3, seed=11)
    counts = []
    for demand in ("low", "med", "high"):
        generator = Simulator(config, demand_level=demand).traffic_gen
        counts.append(sum(len(generator.generate_step(tick, [])) for tick in range(160)))
    assert counts[0] < counts[1] < counts[2]
