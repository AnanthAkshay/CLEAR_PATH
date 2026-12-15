from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine


def small_engine():
    return ClearPathEngine(
        SimConfig(grid_rows=2, grid_cols=2, tick_seconds=2, seed=7),
        preemption_enabled=False, demand_level="low",
    )


def test_completion_comes_from_destination_and_uses_simulated_seconds(monkeypatch):
    engine = small_engine()
    monkeypatch.setattr(engine.sim.traffic_gen, "generate_step", lambda *_: [])
    sim = engine.sim
    first = sim.spawn_ambulance("j_0_0", "j_0_1")
    second = sim.spawn_ambulance("j_1_0", "j_1_1")
    sim.vehicles[first].offset_m = sim.network.graph["j_0_0"]["j_0_1"]["length_m"] - 0.5
    sim.signals["j_0_1"].force_phase("EW_GREEN")
    del sim.vehicles[second]

    engine.step()
    summary = engine.metrics.summary()
    assert summary["ambulance_travel_time_s"] == 2
    assert summary["completed_vehicle_trips"] == 1
    assert summary["ambulance_trips_unfinished"] == 1
    assert summary["ambulance_trip_completion_rate"] == 0.5
    assert summary["civilian_wait_mean_s"] is None
    assert summary["network_mean_queue"] == 0
    assert summary["signal_safety_violations"] == 0


def test_override_window_closes_and_records_zero_wait(monkeypatch):
    engine = small_engine()
    sim = engine.sim
    edge = ("j_0_0", "j_0_1")
    vehicle_id = sim.spawn_ambulance(*edge)
    sim.vehicles[vehicle_id].kind = "car"
    sim.ambulance_starts.clear()
    monkeypatch.setattr(sim.traffic_gen, "generate_step", lambda *_: [])
    sim.set_signal_override(edge[1], "EW", reason="ambulance demo")
    engine.step()
    assert engine.metrics.summary()["cross_delay_observed_mean_s"] is None
    sim.clear_signal_override(edge[1])
    engine.step()

    summary = engine.metrics.summary()
    assert summary["preemption_durations_s"] == [2]
    assert summary["cross_delay_sample_count"] == 1
    assert summary["cross_delay_observed_mean_s"] == 0
    assert summary["civilian_wait_p95_s"] == 0


def test_reset_replays_seed_and_clears_metrics():
    engine = small_engine()
    for _ in range(30):
        engine.step()
    expected = engine.metrics.summary()
    engine.reset()
    assert engine.metrics.summary()["completed_vehicle_trips"] == 0
    assert engine.metrics.summary()["civilian_wait_mean_s"] is None
    for _ in range(30):
        engine.step()
    assert engine.metrics.summary() == expected


def test_clearance_blocks_ambulance_and_counts_wait(monkeypatch):
    engine = small_engine()
    sim = engine.sim
    monkeypatch.setattr(sim.traffic_gen, "generate_step", lambda *_: [])
    edge = ("j_0_0", "j_0_1")
    vehicle_id = sim.spawn_ambulance(*edge)
    sim.vehicles[vehicle_id].offset_m = sim.network.graph[edge[0]][edge[1]]["length_m"] - 0.5
    sim.signals[edge[1]].force_phase("NS_GREEN")
    sim.set_signal_override(edge[1], "EW", reason="ambulance demo")
    engine.step()

    assert vehicle_id in sim.vehicles
    assert sim.vehicles[vehicle_id].wait_time == 2
    assert engine.metrics.ambulance_stopped_time_s == 2
    summary = engine.metrics.summary()
    assert summary["network_max_queue"] == 1
    assert summary["network_mean_queue"] == 1 / 8

def test_cross_delay_keeps_departures_and_zero_wait_in_cohort():
    from types import SimpleNamespace

    from clearpath.engine.metrics import MetricsCollector

    metrics = MetricsCollector(SimConfig(tick_seconds=2))
    car = SimpleNamespace(id="a", kind="car", wait_time_s=6, speed_mps=0)
    view = SimpleNamespace(vehicles=[car], queues={})
    sim = SimpleNamespace(civilian_waits={"a": 6, "old": 100})
    metrics.record(3, view, sim)
    metrics.on_preemption_start(3, view)
    view.vehicles = []
    sim.civilian_waits.update(a=8, b=0)
    metrics.record(5, view, sim)
    metrics.on_preemption_end(5, view)
    metrics.on_recovery_start("junction", 5)
    assert metrics.summary()["post_emergency_recovery_mean_s"] is None
    metrics.on_recovery_end("junction", 8)

    summary = metrics.summary()
    assert summary["cross_delay_sample_count"] == 2
    assert summary["cross_delay_observed_mean_s"] == 1
    assert summary["cross_delay_observed_p95_s"] == 1.9
    assert summary["preemption_durations_s"] == [4]
    assert summary["post_emergency_recovery_mean_s"] == 6
