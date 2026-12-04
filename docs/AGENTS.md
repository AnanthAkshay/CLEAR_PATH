# Agent responsibilities

| Component | Inputs and decisions | Outputs and constraints |
|---|---|---|
| Security gateway | Signed emergency request and telemetry. Validates HMAC, timestamp, nonce, plausibility and rate limits. Rechecks active simulated telemetry. | Authentication verdicts and revocation messages. Rejected duplicates do not remove existing dispatcher authorization. |
| Dispatcher | Authenticated incident, hospital capability and current directed-road costs. Uses A* and ranks eligible facilities. Replans for meaningful benefits or blocked links. | Route plans, per-junction ETA notices, candidate costs, hospital factors and reroute reasons. |
| Junction agent | Local phase and timers, queues, occupancy, nearby signal data, route claims and ACK/NACK messages. Chooses reservations and signal actions. | Conflict records, protected green transitions, releases and recovery. Adaptive arbitration keeps priority stable and uses elapsed waiting to prevent starvation where feasible. |
| Driver guidance | Authenticated route and corridor state. | Simulated VMS and yielding guidance to civilians. |
| Simulator and telemetry | Physical state, controller outputs and events. | Observed travel and waiting metrics, lifecycle events and inspector snapshots. The simulator and telemetry logger are infrastructure. |

A rule-based dispatch or arbitration score is determined by recorded inputs and weights. Adaptive conflict resolution considers severity, ETA, waiting, denied-service delay, overlap and alternatives, with deterministic selection and cooldowns. This is simulated severity. See [upgrade history](UPGRADE_LOG.md) for implementation and experimental limits.

For DQN and PPO each junction receives a local observation and action mask, with weights shared across junctions. Hard timing and phase actuation stay in the signal controller. [RL policy](RL_POLICY.md) describes the encodings and [API](API.md) describes inspector fields.
