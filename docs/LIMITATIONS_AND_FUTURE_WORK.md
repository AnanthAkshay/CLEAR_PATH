# Limitations and future work

| Scope | Current limitation | Future validation |
|---|---|---|
| Traffic | Synthetic grids and demand, simplified motion and route choices. The web scene is built for the demo grid. | Calibrate against real counts and geometry, including turning and storage behavior. |
| Evidence | Short experiments, few evaluation seeds and typically one training initialization per arm. Completed-trip means are conditional on completion. | Repeat full paired experiments across training seeds, unseen demands and longer horizons. Analyze completion and tail civilian wait jointly. |
| Arbitration | Adaptive scoring is a deterministic simulation policy. The adaptive mode is unavailable for learned controllers. Loss and latency scenarios are modelled locally. | Validate more conflict topologies, service bounds and interoperability with learned policies. |
| Execution | FastAPI operates a process-local simulation and the web client polls it. The public demo signer is for local simulation. | Develop separate multi-user session and authorization boundaries before any operational use. |
| Interoperability | SUMO is a fixed-time and rule-based pilot. PPO runs on the custom simulator. | Verify observation, action and timing parity in SUMO before any learned-policy transfer. |
| Explainability | The inspector shows recorded decisions, costs, masks and timing. Measurements and estimates have separate fields. | Evaluate feature effects through controlled ablations and check usability with domain reviewers. |

The [readiness report](READINESS_REPORT.md) separates tested local functionality, partially implemented integrations and deferred validation.
