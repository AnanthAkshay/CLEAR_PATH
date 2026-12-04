from dataclasses import replace

from clearpath.bus.messages import EtaNotice
from clearpath.config import SimConfig
from clearpath.engine.orchestrator import ClearPathEngine
from clearpath.priority import EmergencyPriorityConfig


def engine_for_conflict(**overrides):
    return ClearPathEngine(SimConfig(
        grid_rows=3, grid_cols=3,
        emergency_priority=EmergencyPriorityConfig(mode="adaptive", **overrides),
    ))


def local_fixture(levels=("HIGH", "HIGH"), axes=("j_1_0", "j_0_1"), **config):
    engine = engine_for_conflict(**config)
    junction = engine.junctions["j_1_1"]
    notices = []
    for origin, severity in zip(axes, levels):
        vehicle_id = engine.sim.spawn_ambulance(origin, junction.id)
        vehicle = engine.sim.vehicles[vehicle_id]
        vehicle.offset_m = engine.sim.network.graph.edges[vehicle.edge]["length_m"] - 5.0
        notices.append(EtaNotice(
            vehicle_id=vehicle_id, junction_id=junction.id, severity=severity,
            approach_edge="_".join(vehicle.edge), eta_t=1, ts=0, sender="dispatcher",
        ))
    return engine, junction, notices


def test_equal_score_is_deterministic_under_reversed_simultaneous_delivery():
    engine, junction, notices = local_fixture()
    for notice in reversed(notices):
        junction.on_message(notice)
    junction._resolve_priority(engine.sim.get_world_view(), 1)
    event = junction.conflict_events[-1]
    first, second = [notice.vehicle_id for notice in notices]
    assert event["selected_emergency"] == first
    assert event["priority_scores"][first] == event["priority_scores"][second]
    assert event["estimated_impact"][second]["movement"] == "mutually_exclusive"


def test_severity_and_starvation_override_a_soft_selection():
    engine, junction, notices = local_fixture(("LOW", "CRITICAL"), wait_limit_s=3.0)
    for notice in notices:
        junction.on_message(notice)
    world = engine.sim.get_world_view()
    low, critical = [notice.vehicle_id for notice in notices]
    junction._resolve_priority(world, 1)
    assert junction.conflict_events[-1]["selected_emergency"] == critical
    # The low-severity vehicle waits on its incoming edge while the other is moving.
    engine.sim.vehicles[low].is_stopped = True
    engine.sim.signals[junction.id].force_phase("EW_GREEN")
    for tick in range(2, 5):
        junction._resolve_priority(engine.sim.get_world_view(), tick)
    assert junction._reservation["vehicle_id"] == low
    assert junction.conflict_events[-1]["reason"] == "aged request served first"


def test_same_axis_movements_are_signal_compatible():
    engine, junction, notices = local_fixture(axes=("j_1_0", "j_1_2"))
    for notice in notices:
        junction.on_message(notice)
    junction._resolve_priority(engine.sim.get_world_view(), 1)
    impact = next(iter(junction.conflict_events[-1]["estimated_impact"].values()))
    assert impact == {"movement": "compatible_signal_phase", "estimated_delay_s": 0.0}


def test_cancellation_and_expiry_discard_queued_or_replayed_notices():
    engine, junction, notices = local_fixture()
    ended, expires = notices
    junction.on_message(ended)
    junction.on_message(replace(expires, expires_at=2))
    junction.cancel_reservation(ended.vehicle_id, 1, "cancelled")
    junction.on_message(ended)
    junction._resolve_priority(engine.sim.get_world_view(), 2)
    assert not junction._priority_queue
    assert junction._reservation is None


def test_blackout_keeps_physical_trips_and_local_cancellation_works():
    engine = ClearPathEngine(SimConfig(
        grid_rows=3, grid_cols=3, scenario="simultaneous_emergencies",
        bus_drop_probability=1.0, emergency_priority=EmergencyPriorityConfig(mode="adaptive"),
    ))
    for _ in range(13):
        engine.step()
    assert len(engine.sim.ambulance_starts) == 2
    assert len(engine.bus.dropped_messages) > 0
    vehicle = "SCENARIO_AMB_1"
    assert engine.cancel_emergency(vehicle)
    assert not engine.cancel_emergency(vehicle)
    assert vehicle in engine.sim.vehicles
    assert vehicle not in engine.dispatcher._plans
    for _ in range(120):
        engine.step()
    assert not engine.emergency_conflicts
    assert engine.metrics.summary()["signal_safety_violations"] == 0
    assert any(event["vehicle_id"] == vehicle and event["reason"] == "cancelled"
               for event in engine.emergency_lifecycle)


def test_conflict_reroute_requires_gain_and_honors_cooldown():
    engine = ClearPathEngine(SimConfig(
        grid_rows=3, grid_cols=3, seed=42, scenario="simultaneous_emergencies",
        emergency_priority=EmergencyPriorityConfig(mode="adaptive"),
    ))
    for _ in range(11):
        engine.step()
    vid = "SCENARIO_AMB_1"
    dispatcher = engine.dispatcher
    initial = list(dispatcher._plans[vid]["path"])
    junction = initial[2]
    world = engine.sim.get_world_view()
    dispatcher.consider_conflict_reroute(vid, junction, 100, world)
    assert dispatcher._plans[vid]["path"] == initial  # Still within cooldown.

    later = replace(world, tick=40)
    dispatcher.consider_conflict_reroute(vid, junction, 0, later)
    assert dispatcher._plans[vid]["path"] == initial  # No meaningful gain.
    dispatcher.consider_conflict_reroute(vid, junction, 100, later)
    event = dispatcher.reroute_events[-1]
    assert junction not in event["new_path"]
    assert event["estimated_gain_s"] >= engine.config.emergency_priority.reroute_gain_s
    assert dispatcher._plans[vid]["reroute_count"] == 1


def test_destination_completion_preserves_safe_recovery_handoff():
    engine, junction, notices = local_fixture()
    notice = notices[0]
    junction.on_message(notice)
    junction._resolve_priority(engine.sim.get_world_view(), 1)
    junction._request_green(1, junction._reservation)
    # The bus may later deliver the same close notification.
    junction.cancel_reservation(notice.vehicle_id, 3, "completed")
    junction.cancel_reservation(notice.vehicle_id, 4, "completed")
    assert junction._release_at == 3
    assert notice.vehicle_id not in junction._priority_queue
    assert junction._reservation is not None
