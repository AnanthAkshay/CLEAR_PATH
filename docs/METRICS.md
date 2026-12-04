# ClearPath-lite Metrics & Telemetry Glossary

This document details the mathematical definitions, source code references, temporal windows, and vehicle cohorts used to calculate all performance, safety, and security metrics in ClearPath-lite.

## Evaluation metrics

All engine samples follow a physics tick. A simulation tick lasts `SimConfig.tick_seconds`. The table defines the current implementation. Stored reports and screenshots produced before Phase 01 use historical definitions.

| Metric | Units and aggregation |
|---|---|
| Ambulance travel time | Seconds from actual insertion to destination crossing for the first completed ambulance. A removed or still-active ambulance contributes no arrival time. |
| Ambulance stopped time and stops | Sum of stopped tick durations across observed ambulances, including unfinished trips. A stop counts a transition into a stopped tick. |
| Ambulance completion rate | Completed ambulance trips divided by started ambulance trips. The response includes both counts and their difference. |
| Civilian waiting time mean and p95 | One sample per civilian seen during physics, including those that arrive and those still active at the horizon. A stopped tick adds its duration in seconds after resolving spillback and signal movement. Zero-wait civilians count. P95 uses linear interpolation between ranks. These are accrued waits at the observation horizon. |
| Queue maximum and mean | Count of vehicles below 1 m/s within 60 m of a stop line, aggregated across lanes per directed approach. Maximum is across all approaches and ticks. Mean gives equal weight to approach-tick pairs, including empty approaches. Ambulances are included, preserving the queue definition used by the policy. |
| Trips completed and active | A trip counts as completed only on destination crossing. Completed trips include all vehicle types. Active trips are vehicles still in the simulation at the last recorded tick. Offered and rejected civilian trips distinguish demand from admissions. |
| Network throughput | Cumulative completed trips divided by recorded ticks, in vehicles per tick. The post-arrival comparison uses civilian completions only during the same first 60 simulated seconds after the intervention ambulance arrives, in both arms. A missing arrival, incomplete window, or zero baseline throughput makes the ratio unavailable. |
| Signal safety violations | Number of junction-ticks where orthogonal approaches both report green at the movement boundary. Ambulances and civilians require their approach to be green before crossing. This metric covers signal conflicts observable in the two-axis simulator. |
| Preemption duration | Seconds from application of the first emergency override to release of the last active emergency override in each contiguous window. Recovery overrides and ordinary RL signal choices are excluded. A window open at the horizon is marked active and has no finalized duration. |
| Cross-traffic delay mean and p95 | Observed civilian wait accrued during finalized emergency override windows, one sample per exposed civilian per window. Include zeros, vehicles entering during the window and vehicles that finish before release. Coverage is network-wide. This is a measured window burden. Whole-run civilian waiting is available for comparing policy arms on the same horizon. |
| Post-emergency recovery time | Seconds from a junction's RecoveryStarted event to its matching RecoveryDone event. The mean uses completed junction recoveries, with pending junctions counted separately. This measures the observed control recovery process. Use the separate post-arrival throughput ratio to describe network flow. |

An observed zero represents a measured absence of wait, conflicts or completions as applicable. Empty cohorts and unavailable ratios use JSON null in the new fields. The legacy numeric cross-delay keys remain available for existing clients. Use `cross_delay_observed_mean_s`, `cross_delay_observed_p95_s` and `cross_delay_sample_count` to distinguish zero from unavailable. The Markdown report formats unavailable values as N/A.

The fixed-time, rule and RL comparison reuses one scenario entry point with the same grid, initial state, incident, duration, demand level and seed. Civilian attempted origin/destination draws occur before admission checks and retain stable offered-trip identifiers. Report rejected trips because entrance congestion can change admissions. Routing and later preemption decisions can diverge after the common incident. Interpret this comparison as whole-system performance under each policy setting. Compare relative runs at the same horizon and retain unfinished outcomes. Historical demonstration percentages remain historical.

## 4. Cyber-Physical Security Gateway Metrics

### 4.1 Attack Block Rate
- **Definition:** The proportion of malicious or invalid preemption requests successfully intercepted and blocked by the `SecurityAgent`.
- **Formula:**
  $$\text{Block Rate} = \frac{N_{\text{blocked\_attacks}}}{N_{\text{total\_attacks}}} \times 100\%$$
- **Code Reference:** [clearpath/agents/security.py](file:///a:/CLEARPATH/clearpath/agents/security.py#L340-L355), [clearpath/scenarios/run_spoofed.py](file:///a:/CLEARPATH/clearpath/scenarios/run_spoofed.py#L120-L135)
- **Unit:** Percentage ($\%$). Benchmarked at **$100.0\%$** ($6/6$ attacks blocked).

### 4.2 False-Positive Rate
- **Definition:** The proportion of genuine, authorized emergency preemption requests incorrectly blocked by the security gateway.
- **Formula:**
  $$\text{FPR} = \frac{N_{\text{blocked\_legitimate}}}{N_{\text{total\_legitimate}}} \times 100\%$$
- **Code Reference:** [clearpath/scenarios/run_spoofed.py](file:///a:/CLEARPATH/clearpath/scenarios/run_spoofed.py#L136-L140)
- **Unit:** Percentage ($\%$). Benchmarked at **$0.0\%$** ($0/1$ legitimate requests blocked).

### 4.3 Signal Overrides from Attacks
- **Definition:** Count of unauthorized traffic signal phase changes or preemption holds caused by spoofed requests.
- **Formula:** Strictly must equal **0**. Verified in `test_engine.py::test_spoofed_request_no_signal_override`.

---

## 5. Distributed Coordination Metrics

### 5.1 Negotiation Messages Exchanged
- **Definition:** Total count of coordination messages (`ReserveCorridor`, `ReserveAck`, `ReserveNack`, `GreenWavePrepare`, `PassedNotice`) routed through the `MessageBus` during the corridor run.
- **Code Reference:** [clearpath/engine/metrics.py](file:///a:/CLEARPATH/clearpath/engine/metrics.py#L370-L375)
- **Benchmarked Count:** 74 messages exchanged during the ClearPath emergency run.

### 5.2 Negotiation Nack Count & Latency
- **Definition:**
  - **Nack Count:** Total reservation refusals emitted due to undrainable cross queues or concurrency conflicts.
  - **Average Latency:** Mean simulated transit delay experienced by bus messages.
- **Unit:** Integer count / seconds.

---

## 7. Cross-Document References
- For experimental numbers from scenario runs, see [RESULTS.md](RESULTS.md).
- For security audit reason codes, see [SECURITY.md](SECURITY.md).
- For the underlying traffic equations and IDM parameters, see [SIMULATION.md](SIMULATION.md).

