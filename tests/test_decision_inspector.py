import json

import numpy as np
import pytest
from fastapi.testclient import TestClient

from clearpath.api.server import app, create_engine
from clearpath.config import SimConfig
from clearpath.rl.train import SharedJunctionPolicy


@pytest.fixture
def live_client():
    yield TestClient(app)
    create_engine()


def test_inspector_reports_actual_q_values_mask_and_observed_reward(live_client):
    engine = create_engine(SimConfig(grid_rows=3, grid_cols=3, junction_policy="rl"))
    node = "j_1_1"
    controller = engine.sim.signals[node]
    controller.force_phase("NS_YELLOW")
    engine.step()
    data = live_client.get("/inspector", params={"identifier": node}).json()
    decision = data["decision"]
    assert data["phase"] in {"NS_YELLOW", "ALL_RED_TO_EW"}
    assert decision["kind"] == "learned"
    assert len(decision["observation"]) == 11
    assert decision["input_signal_phase"] in {"NS_YELLOW", "ALL_RED_TO_EW"}
    assert decision["q_values"] and len(decision["q_values"]) == 4
    assert decision["mask"] == [True, False, False, False]
    assert decision["selected_action"] == 0
    assert "clearance" in decision["mask_reasons"][1].lower()
    assert data["diagnostic_tick"] == 1
    assert data["diagnostic_reward"]["ambulance_delay"] == 0
    assert len(data["incoming"]) == len(data["outgoing"]) == len(data["neighbors"]) == 4
    assert live_client.get("/inspector?identifier=does-not-exist").status_code == 404

    policy = SharedJunctionPolicy()
    obs = np.zeros(36, dtype=np.float32)
    mask = np.array([False, True, False, True])
    values = policy.action_values(obs)
    assert policy.predict(obs, mask) == policy.select_action(values, mask)


def test_vehicle_and_dispatcher_reports_use_dispatched_plan(live_client):
    engine = create_engine(SimConfig(grid_rows=3, grid_cols=3, scenario="simultaneous_emergencies"))
    for _ in range(12):
        engine.step()
    response = live_client.get("/inspector?kind=vehicle&identifier=SCENARIO_AMB_1")
    assert response.status_code == 200
    data = response.json()
    assert data["vehicle"]
    assert data["dispatch"]["selected_hospital"] == "HOSP_RIVERSIDE"
    assert data["dispatch"]["requested_hospital"] == "HOSP_RIVERSIDE"
    assert data["dispatch"]["alternatives"][0]["cost_s"] > 0
    assert data["route_links"]
    assert any(event["kind"] == "dispatcher" for event in data["timeline"])
    timeline_ticks = [event["tick"] for event in data["timeline"]]
    assert timeline_ticks == sorted(timeline_ticks)
    assert live_client.get("/inspector?kind=dispatcher").json()["vehicle_id"] == "SCENARIO_AMB_2"
    assert live_client.get("/inspector").json()["decision"] is None


def test_evaluation_reads_recorded_files_and_missing_source_is_explicit(live_client, tmp_path, monkeypatch):
    monkeypatch.setenv("CLEARPATH_BENCHMARK_DIR", str(tmp_path))
    assert live_client.get("/evaluation").status_code == 404
    row = {"case": "test", "arm": "fixed_time", "metric": "network_throughput", "mean": 0.25}
    (tmp_path / "manifest.json").write_text(json.dumps({"eval_seeds": [101]}), encoding="utf-8")
    (tmp_path / "summary.json").write_text(json.dumps([row]), encoding="utf-8")
    data = live_client.get("/evaluation").json()
    assert data["rows"] == [row]
    assert data["evaluation_seeds"] == [101]
