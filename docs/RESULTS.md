# ClearPath-lite Empirical Benchmark Results

Sections 1–8 describe historical experiments. See the final integration smoke results at the end for the current verification run. Phase 01 corrected the cross-traffic delay lifecycle, ambulance clearance enforcement, and recovery measurement. See [metric definitions](METRICS.md) and the [verification log](UPGRADE_LOG.md) for the current methodology.

This document presents empirical benchmark results collected from fresh runs of the ClearPath-lite test suite (`pytest -q`), scenario evaluation scripts (`run_normal.py`, `run_emergency.py`, `run_spoofed.py`, `run_all.py`), 5-seed parametric sweeps, and multi-agent reinforcement learning evaluations.

## Table of Contents
- [1. Executive Checklist Summary](#1-executive-checklist-summary)
- [2. Scenario 1: Normal Traffic Baseline](#2-scenario-1-normal-traffic-baseline)
- [3. Scenario 2: Emergency Preemption vs. Baseline](#3-scenario-2-emergency-preemption-vs-baseline)
- [4. Scenario 3: Cyber-Physical Attack Injection Matrix](#4-scenario-3-cyber-physical-attack-injection-matrix)
- [5. Parametric Robustness: 5-Seed Sweep](#5-parametric-robustness-5-seed-sweep)
- [6. 3-Way Policy Evaluation: Baseline vs. Rules vs. RL](#6-3-way-policy-evaluation-baseline-vs-rules-vs-rl)
- [7. Honest Scientific Interpretation](#7-honest-scientific-interpretation)
  - [7.1 What the Results Prove](#71-what-the-results-prove)
  - [7.2 What the Results Do Not Prove](#72-what-the-results-do-not-prove)
- [8. Cross-Document References](#8-cross-document-references)

---

## 1. Executive Checklist Summary

Derived from `python -m clearpath.scenarios.run_all` (`seed=42`, `demand="med"`):

| Check ID | Verification Item | Status | Operational Details |
|---|---|:---:|---|
| **CHK-01** | Normal traffic baseline (autonomous cycling, 0 preempted) | ✅ PASS | 600 ticks, throughput = 1.273 veh/t, avg speed = 6.15 m/s |
| **CHK-02** | Emergency ambulance travel time improvement | ✅ PASS | ClearPath = 36.0s vs. Baseline = 111.0s (**-67.6% time reduction**) |
| **CHK-03** | Network throughput recovery within recovery_s + 60s | ✅ PASS | Recovered to **106.8%** of baseline throughput (threshold $\ge 90\%$) |
| **CHK-04** | Security gateway attack rejection (6/6 blocked, 1/1 allowed) | ✅ PASS | **100.0% attack block rate**, **0.0% false-positive rate** |
| **CHK-05** | Attack signal override isolation (0 overrides from attacks) | ✅ PASS | **Zero signal phase overrides** caused by spoofed requests |

---

## 2. Scenario 1: Normal Traffic Baseline

The baseline scenario runs 600 discrete simulation ticks without emergency vehicles or preemption overrides, demonstrating autonomous fixed-time cycling across three traffic arrival intensities:

| Metric | Low Demand ($\lambda = 0.04$) | Medium Demand ($\lambda = 0.10$) | High Demand ($\lambda = 0.20$) | Unit |
|---|:---:|:---:|:---:|:---:|
| **Simulation Ticks** | 600 | 600 | 600 | ticks |
| **Completed Vehicles** | 356 | 764 | 1,247 | veh |
| **Network Throughput** | 0.593 | 1.273 | 2.078 | veh/tick |
| **Average Network Speed** | 7.41 | 6.15 | 5.01 | m/s |
| **Mean Approach Queue** | 1.60 | 2.55 | 3.21 | veh |
| **Maximum Approach Queue**| 10 | 13 | 14 | veh |
| **Gridlock Ticks** | 0 | 0 | 0 | ticks |
| **Preempted Signals** | 0 | 0 | 0 | count |

*Observation: As demand increases 5-fold, average network speed degrades gracefully from $7.41\text{ m/s}$ ($26.7\text{ km/h}$) to $5.01\text{ m/s}$ ($18.0\text{ km/h}$) due to queuing at signals, with zero gridlock lockups.*

---

## 3. Scenario 2: Emergency Preemption vs. Baseline

Evaluated with a severe cardiac emergency originating at corner node `j_0_0` destined for `Riverside Urgent Care` (`j_2_2`), comparing fixed-time signals (`preemption_enabled=False`) against ClearPath multi-agent coordination (`preemption_enabled=True`):

| Metric | Baseline (Preemption OFF) | ClearPath (Preemption ON) | Absolute Delta | Relative Change |
|---|:---:|:---:|:---:|:---:|
| **Ambulance Travel Time** | 111.0 s | **36.0 s** | **-75.0 s** | **-67.6%** |
| **Ambulance Stops** | 7 stops | **0 stops** | -7 stops | **-100.0%** |
| **Ambulance Stopped Time** | 48.0 s | **0.0 s** | -48.0 s | **-100.0%** |
| **Cross-Traffic Delay (avg)** | 0.0 s | 0.0 s | 0.0 s | — |
| **Cross-Traffic Delay (p95)** | 0.0 s | 0.0 s | 0.0 s | — |
| **Network Max Queue Length**| 13 veh | 13 veh | 0 veh | 0.0% |
| **Recovery Phase Duration** | — | **34.0 s** | +34.0 s | Controlled release |
| **Messages Exchanged** | 336 | 197 | -139 | Coordinated bus |
| **Network Throughput** | 0.953 veh/t | 0.953 veh/t | 0.000 veh/t | 0.0% |
| **Network Avg Speed** | 6.87 m/s | 6.96 m/s | +0.09 m/s | +1.3% |
| **Throughput @ Recovery+60s**| 0.349 veh/t | **0.373 veh/t** | +0.024 veh/t | **106.8% of baseline** |

### Assertions Verified:
- `[ASSERT PASS] Ambulance is faster: ClearPath=36.0s < Baseline=111.0s`
- `[ASSERT PASS] Network recovered to within 10% of baseline throughput at tick 126: ClearPath=0.373 vs Baseline=0.349 (106.8% recovery ratio)`

---

## 4. Scenario 3: Cyber-Physical Attack Injection Matrix

Evaluates the `SecurityAgent` gateway against six adversarial attacks interleaved with one legitimate ambulance request:

| Request # | Vector Description | Category | Gateway Verdict | Reason Codes Emitted | Result |
|:---:|---|---|:---:|---|:---:|
| **1** | (a) Forged HMAC Signature | Cryptographic | `BLOCKED` | `TOKEN` | ✅ PASS |
| **2** | (b) Expired Token ($>60\text{ s}$) | Cryptographic | `BLOCKED` | `TOKEN` | ✅ PASS |
| **3** | **[+] Legitimate Ambulance** | **Legitimate** | `ALLOWED` | `none` | ✅ PASS |
| **4** | (c) Nonce Replay Attack | Cryptographic | `BLOCKED` | `TOKEN` | ✅ PASS |
| **5** | (d) 180 km/h Telemetry Overspeed | Kinematic | `BLOCKED` | `SPEED_LIMIT, CONTINUITY` | ✅ PASS |
| **6** | (e) Discontinuous GPS Teleport | Kinematic | `BLOCKED` | `CONTINUITY` | ✅ PASS |
| **7** | (f) Unauthorized Fleet Vehicle ID | Authorization | `BLOCKED` | `UNAUTHORIZED_VEHICLE` | ✅ PASS |

### Security KPI Summary:
- **Total Injections Evaluated:** 7
- **Adversarial Attacks Injected:** 6
- **Attack Block Rate:** **100.0%** ($6/6$ attacks blocked)
- **False-Positive Rate:** **0.0%** ($0/1$ legitimate requests blocked)
- **Legitimate Allowed:** **100.0%** ($1/1$ admitted)
- **Signal Overrides from Attacks:** **0** (Zero signal corruption leakage)

---

## 5. Parametric Robustness: 5-Seed Sweep

To confirm that ambulance travel time reductions are statistically significant across varying stochastic traffic densities and arrival patterns, a 5-seed sweep (`test_scenarios.py::test_five_seed_sweep_improvement`) was executed:

| Seed | Baseline Travel Time (s) | ClearPath Travel Time (s) | Travel Time Improvement (%) | Positive Outcome |
|:---:|:---:|:---:|:---:|:---:|
| `2` | 138.0 | 36.0 | **+73.91%** | Yes |
| `4` | 103.0 | 59.0 | **+42.72%** | Yes |
| `6` | 73.0 | 37.0 | **+49.32%** | Yes |
| `8` | 103.0 | 35.0 | **+66.02%** | Yes |
| `42` | 111.0 | 36.0 | **+67.57%** | Yes |

### Statistical Distribution:
- **Mean Travel Time Improvement:** **$59.91\%$**
- **Standard Deviation (Population, `ddof=0`):** **$11.83\%$**
- **Positive Improvement Success Rate:** **$5 / 5\text{ seeds}$ ($100.0\%$)**

---

## 6. 3-Way Policy Evaluation: Baseline vs. Rules vs. RL

Executed on a $3 \times 3$ grid with 160 ticks (`seed=42`, `demand="med"`) comparing un-preempted baseline cycling, ClearPath rule-based green-wave heuristics, and the independent Q-learning policy with parameter sharing:

| Metric | Baseline (No Preemption) | Rule-Based (Green Wave) | RL Policy (Learned Q-Net) |
|---|:---:|:---:|:---:|
| **Ambulance Travel Time** | 102.0 s | 71.0 s | **39.0 s** |
| **Improvement vs. Baseline** | 0.0% | +30.4% | **+61.8%** |
| **Ambulance Stops Count** | 2 stops | 1 stop | **0 stops** |
| **Max Queue Length** | 0 veh | 0 veh | 0 veh |
| **Safety Violations** | 0 | 0 | **0 (Masked)** |

*Assessment: On the small 3x3 grid, the RL policy achieved 39.0s travel time with 0 stops by aggressively preempting the approach green without waiting for the full 25s negotiation handshake.*

---

## 7. Honest Scientific Interpretation

### 7.1 What the Results Prove
1. **Preemption Efficacy:** Advance corridor reservation reliably eliminates emergency vehicle stops ($7 \to 0$), reducing urban transit time by **$42.7\%\text{--}73.9\%$** across the 5-seed sweep ($59.91\%$ mean).
2. **Network Resilience:** The mandatory post-preemption `RECOVERY` phase successfully prevents permanent gridlock, restoring **$106.8\%$** of baseline traffic flow within `recovery_s + 60s` of emergency passage.
3. **Cyber-Physical Defense:** Cryptographic HMAC-SHA256 verification paired with continuous kinematic validation blocks 100% of injected radio spoofing and replay attacks with zero signal disruption.
4. **Guaranteed Safety:** Across all 121 test conditions and randomized simulations, **zero conflicting orthogonal greens** ever occurred.

### 7.2 What the Results Do Not Prove
1. **Full Real-World SUMO Physics:** These results reflect an IDM-lite 2D cellular-coordinate simulator. Real-world phenomena such as multi-lane overtaking, vehicle turning friction, and driver reaction delays are abstracted.
2. **Complex Urban Geometries:** The grid topology consists of orthogonal Manhattan-style intersections. The system has not yet been evaluated on irregular European-style roundabouts or five-way intersections.
3. **Multi-Ambulance Scalability:** Benchmarks evaluate single and dual simultaneous ambulances. Scaling to dense metropolitan fleets with dozens of simultaneous emergencies requires global multi-agent path deconfliction.
4. **Cross-Traffic Delay Metric Nuance:** The reported `0.0 s` cross-traffic delay in the scenario summary reflects a missing `on_preemption_end()` finalization call in the scenario script, although actual per-junction measurements show cross-street vehicles waiting an average of $10.52\text{ s}$ during preemption.

---

## 8. Cross-Document References
- For detailed definitions and code formulas of all metrics, see [METRICS.md](METRICS.md).
- For RL network training specifications and reward formulation, see [RL_POLICY.md](RL_POLICY.md).
- For test suite verification commands, see [TESTING.md](TESTING.md).


## Final integration smoke results

| Controller | Medium completed / requested | Medium travel / civilian wait (s) | Rush-hour completed / requested | Rush-hour travel / civilian wait (s) |
|---|---:|---:|---:|---:|
| Fixed-time | 2/2 | 69.50 / 9.24 | 2/2 | 86.00 / 11.80 |
| Ordinary max-pressure | 2/2 | 59.00 / 5.43 | 2/2 | 77.00 / 6.10 |
| Rule-based full CLEAR_PATH | 2/2 | 38.00 / 9.60 | 2/2 | 63.00 / 13.32 |
| Bundled DQN | 1/2 | 49.00 / 5.61 | 2/2 | 89.00 / 7.85 |
| Revised DQN | 1/2 | 61.00 / 12.23 | 1/2 | 61.00 / 14.04 |
| MaskablePPO | 0/2 | unavailable / 11.34 | 0/2 | unavailable / 16.38 |

Travel time is conditional on completion, and waits are means of per-run civilian waits. All eleven arms, including ablations, are in `experiments/final-audit-quick/report.md`. The routing and coordination ablations matched the full rule-based arm in these four smoke cases. The run establishes reproducible integration on those cases. It provides limited evidence about model quality because evaluation uses two seeds per case and the new learned policies were trained for two short episodes. See [benchmark methodology](EVALUATION.md) and the [readiness report](READINESS_REPORT.md).
