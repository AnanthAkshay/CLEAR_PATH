# Current CLEAR_PATH architecture

```mermaid
flowchart TD
    UI[Next.js or Streamlit] --> API[FastAPI or local engine]
    API --> Engine[ClearPathEngine]
    Engine --> Sim[Custom simulator]
    Engine --> Bus[Seeded message bus]
    Bus --> Security[Security gateway]
    Bus --> Dispatch[Dispatcher and routing]
    Bus --> Junction[Junction agents and phase controllers]
    Bus --> Guidance[Driver guidance]
    Junction --> Sim
    Sim --> Metrics[Trip metrics and decision telemetry]
    Metrics --> API
    Sim -. optional pilot interface .-> SUMO[SUMO and TraCI]
```

`ClearPathEngine` in `clearpath/engine/orchestrator.py` owns a run. It advances scheduled scenario events, vehicle movement, local controller decisions and queued messages, and records snapshots and metric events. FastAPI serializes mutations of its process-local simulation. Next.js polls REST state, bus messages and selected-agent data. Training and experiment runners instantiate isolated engines or training environments. The default runtime requires neither SUMO nor PyTorch.

The security gateway validates the signed request, nonce, timing, limits and simulated telemetry. Once authenticated, the dispatcher ranks hospitals and uses congestion-aware A* over directed links. It sends route and ETA notices through the seeded bus. Junction agents check movement compatibility, reserve or reject approaches, execute protected transitions, and release holds on passage, expiry, revocation or loss of coordination. Guidance publishes simulated VMS messages. [Agent responsibilities](AGENTS.md) and [message contracts](MESSAGE_PROTOCOL.md) describe the boundary between components.

Fixed-time and ordinary max-pressure let authenticated ambulances travel under ordinary signal control. Rule-based green wave and emergency-aware max-pressure enable priority. The learned policies select local actions with shared weights and use safety masks and the underlying phase controller. The adaptive arbitration mode is currently restricted to compatible non-learning policies. The SUMO adapter is validated locally for fixed-time and green wave only.

The engine records observed state separately from historical controller decisions. DQN Q-values are estimates of future return. PPO uses masked policy selection and exposes no DQN values. The Phase 03 live diagnostic reward is observational telemetry. The research view reads saved benchmark summaries with a manifest and can import a local summary. See the [API](API.md), [RL policy](RL_POLICY.md) and [evaluation methodology](EVALUATION.md).
