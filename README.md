# CLEAR_PATH

CLEAR_PATH is a CPU-based academic testbed for emergency vehicle prioritization. It combines authenticated emergency requests, congestion-aware hospital routing, decentralized signal control and reproducible traffic experiments on synthetic road networks.

## Run locally

From the repository root, create a Python virtual environment, activate it, and run:

```text
python -m pip install -r requirements.txt
python -m uvicorn clearpath.api.server:app --host 127.0.0.1 --port 8000
```

In another terminal with Node.js and npm available:

```text
cd web
npm ci
npm run dev
```

Open [the simulator](http://localhost:3000/simulator), then [the benchmark view](http://localhost:3000/benchmarks) for recorded evaluation data. A separate Streamlit console is available through `python -m streamlit run streamlit_app.py`. See [installation and configuration](docs/SETUP.md) for environment variables, optional dependencies and production build commands.

## System status

| Status | Capability |
|---|---|
| Implemented | Custom simulator and deterministic traffic scenarios, authenticated emergency requests, A* routing and hospital selection, fixed-time and max-pressure baselines, rule-based green wave and recovery, shared NumPy DQN, decision inspector and benchmark runner |
| Implemented with scope limits | Adaptive arbitration on the custom simulator with rule-based priority. The REST API supports synthetic 3×3 through 6×6 grids, while the web map illustrates the demo grid. |
| Experimental | Optional shared MaskablePPO on CPU and a 3×3 SUMO/TraCI pilot for fixed-time and rule-based green wave |
| Deferred | DQN/PPO on SUMO, deployment against real road controllers, clinically validated severity and field performance claims |

The bundled 11-input DQN remains available. New DQN training uses the versioned 36-input schema. The controller independently enforces signal safety for rule-based and learned decisions.

## Reproduce verification

```text
python -m pytest -q
python -m clearpath.scenarios.benchmark quick --output experiments/quick
python -m clearpath.scenarios.benchmark report --output experiments/quick
```

Generated experiment files are local and ignored. The benchmark manifest identifies the seeds, demand schedules, controller arms and checkpoint metadata. Report completion together with travel time because unfinished trips have no completed-trip travel measurement.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) and [agent responsibilities](docs/AGENTS.md)
- [RL observations, actions, rewards and safety](docs/RL_POLICY.md) and [PPO comparison](docs/PPO.md)
- [Experimental methodology](docs/EVALUATION.md), [recorded results](docs/RESULTS.md) and [metric definitions](docs/METRICS.md)
- [REST API and inspector](docs/API.md), [SUMO pilot](docs/SUMO.md) and [limitations](docs/LIMITATIONS_AND_FUTURE_WORK.md)
- [Readiness report](docs/READINESS_REPORT.md), [presentation and demo guide](docs/PRESENTATION_GUIDE.md) and [upgrade history](docs/UPGRADE_LOG.md)

CLEAR_PATH uses the [MIT license](LICENSE). SUMO-RL informed the observation, reward and benchmark design. See the [attribution and dependency review](docs/READINESS_REPORT.md#attribution-and-repository-hygiene).
