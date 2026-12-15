import pytest

from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.scenarios.run_sumo_pilot import run_pilot
from clearpath.sim.simulator import Simulator
from clearpath.sim.sumo import SumoSimulator, executable


def require_sumo():
    pytest.importorskip("traci")
    try:
        executable("sumo")
        executable("netconvert")
    except FileNotFoundError as exc:
        pytest.skip(str(exc))


def pilot_config():
    return SimConfig(grid_rows=3, grid_cols=3, seed=42)


def test_default_backend_and_route_contract():
    engine = ClearPathEngine(pilot_config())
    assert type(engine.sim) is Simulator
    vid = engine.sim.spawn_ambulance("j_0_0", "j_0_2", vehicle_id="TEST_AMB")
    engine.sim.update_route(vid, ["j_1_1", "j_1_2", "j_0_2"])
    assert engine.sim.vehicles[vid].route[0] == "j_1_1"
    engine.close()


def test_sumo_signal_respected_and_completion_requires_crossing(monkeypatch):
    require_sumo()
    sim = SumoSimulator(pilot_config(), demand_level="low")
    try:
        monkeypatch.setattr(sim.traffic_gen, "offered_paths", lambda: iter(()))
        origin, destination = "j_0_0", "j_1_0"
        vid = sim.spawn_ambulance(origin, destination, vehicle_id="TEST_AMB")
        sim.force_signal_phase(destination, "EW_GREEN")
        for _ in range(30):
            sim.step()
        assert sim.connection.simulation.getTime() == sim.current_tick == 30
        assert sim.vehicles[vid].is_stopped
        assert sim.vehicles[vid].edge == (origin, destination)
        assert sim.get_world_view().queues[(origin, destination)] == 1
        assert vid not in sim.completed_ambulances

        sim.set_signal_override(destination, "NS", reason="test")
        states = []
        for _ in range(5):
            sim.step()
            states.append(sim.connection.trafficlight.getRedYellowGreenState(destination))
        assert set(states[0]) == {"r", "y"}
        assert set(states[2]) == {"r"}
        assert set(states[3]) == {"r", "g"}
        for _ in range(20):
            sim.step()
        assert sim.completed_ambulances[vid] > 30
        assert sim.signal_safety_violations == sim.collision_vehicle_ticks == sim.teleports == 0
    finally:
        sim.close()
        sim.close()


def test_sumo_route_update_changes_native_route(monkeypatch):
    require_sumo()
    sim = SumoSimulator(pilot_config())
    try:
        monkeypatch.setattr(sim.traffic_gen, "offered_paths", lambda: iter(()))
        vid = sim.spawn_ambulance("j_0_0", "j_2_2", route=["j_0_0", "j_0_1", "j_0_2", "j_1_2", "j_2_2"])
        sim.step()
        sim.update_route(vid, ["j_1_1", "j_1_2", "j_2_2"])
        assert "j_0_1__j_1_1" in sim.connection.vehicle.getRoute(vid)
        sim.step()
        assert sim.vehicles[vid].route == ["j_1_1", "j_1_2", "j_2_2"]
    finally:
        sim.close()


def test_sumo_engine_reuses_authenticated_dispatch_and_green_wave():
    require_sumo()
    fixed, rule = run_pilot(seed=42, ticks=180)
    assert fixed["arrival_sha256"] == rule["arrival_sha256"]
    assert fixed["metrics"]["offered_civilian_trips"] == rule["metrics"]["offered_civilian_trips"]
    assert fixed["ambulance_arrivals"] and rule["ambulance_arrivals"]
    assert not fixed["metrics"]["preemption_durations_s"]
    assert rule["metrics"]["preemption_durations_s"]
    assert rule["metrics"]["post_emergency_recovery_mean_s"] is not None
    assert fixed["metrics"]["signal_safety_violations"] == rule["metrics"]["signal_safety_violations"] == 0

def test_sumo_rejects_dqn_before_starting_an_external_process():
    with pytest.raises(ValueError, match="does not support rl"):
        ClearPathEngine(pilot_config(), junction_policy="rl", simulator_factory=SumoSimulator)
