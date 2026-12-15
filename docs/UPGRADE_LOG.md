# Phase 01 · Evaluation metrics and simulation correctness

Implemented on `codex/upgrade-audit` from `0aa0342`.

## Verified causes and corrections

- `ClearPathEngine.submit_emergency_request` opened the cross-delay window at dispatch. No engine call closed it, so the collector never finalized the cohort. `run_all._write_summaries` independently copied the intervention measurement into both columns and hard-coded zero deltas. The engine now follows actual emergency override activation and release. The report reads the two summaries independently. The no-preemption arm has an unavailable window measurement.
- The simulator previously let ambulances bypass a non-green approach during any override, including clearance and an override for the other axis. Movement and crossing now both require the approach to be green. The metric counts conflicting green junction-ticks at the movement boundary.
- Waiting time is charged once after signal and downstream occupancy checks. Civilian cohorts include zero waits and vehicles that leave before the evaluation horizon. Ambulance lifecycle metrics use actual insertion and destination crossings. A disappeared ambulance remains an unfinished trip.
- Queue means use all directed approaches, including empty ones. The legacy network throughput field keeps vehicles per tick. The post-arrival comparison uses civilian completion increments in the same 60-second window in both arms. Recovery duration uses matched start/done timestamps, with incomplete recoveries reported as pending.
- Reset starts with fresh simulation, metrics and bus-log cursor. The comparison entry point uses the same incident, initial setup, duration and seed for fixed-time, rule and RL. Offered demand is tracked independently of rejected arrivals. This is a whole-system comparison. Routes can diverge after the common incident.
- The API additions are additive. The Streamlit console renders unavailable cross-delay as N/A. RL training architecture, observations and rewards retain their original definitions. Corrected physics can affect the performance of existing checkpoints.

See [Metrics](METRICS.md) for exact definitions and aggregation. The tracked historical benchmark files and checkpoints were preserved.

## Verification

- Windows, Python 3.14.3, pytest 9.1.1 and Matplotlib 3.11.2 in a temporary copy. Scenario output used an isolated directory.
- Targeted run of the five deterministic metrics tests and the report integration test passed, **6 passed in 4.81 s**. The cases cover completion versus disappearance, a measured zero versus no sample, departure-inclusive cross-delay, queue denominator, clearance, tick duration, measured recovery and reset replay.
- The 40-tick three-policy smoke run recorded 21 offered civilian trips and one started ambulance in each arm. All three ambulances were unfinished and their travel times displayed N/A. This checks common setup and censoring. It establishes no policy ranking.
- `git diff --check` passed. Browser rendering and live deployment were outside this verification.
- The final full suite passed, **126 passed in 83.74 s**. The existing five-seed rule-based regression check passed on all five seeds. This is test evidence rather than a new experimental benchmark.

# Phase 02 · Context-aware RL observations

- Schema 2 uses 36 bounded float32 inputs from the local junction, its one-hop neighbours and any known ambulance approach. Training and live inference share the encoder. See [RL policy](RL_POLICY.md) for feature ordering, normalization, boundary representations and schema 1 compatibility.
- Schema 2 NPZ checkpoints carry a schema identifier. The loader validates tensor dimensions and finite weights. Explicit schema 1 loading uses the original input dimensions and encoder. New training defaults to a separate directory. Git reported no changes under the existing model artifact directory.
- Triage severity is absent from the training environment and the junction ETA contract. The encoder uses current approach telemetry. The reward calculation, four actions and hidden layer sizes retain their existing definitions.
- The focused RL suite passed **15 tests in 16.66 s**. Coverage included fixed ordering, boundary padding, empty and saturated traffic, unknown phase, zero-distance ambulance presence, same-snapshot training/inference parity, and checkpoint validation.
- The CPU smoke test on Windows with Python 3.14.3 used seed 42, two episodes and 35 ticks per episode. Mean training losses were 0.4791 and 0.5670, both finite. The saved schema 2 model reloaded and selected an action allowed by the reset-state mask. The checkpoint, CSV and plot were written in a separate temporary directory. This run verified execution and checkpoint round-tripping.
- The final full suite passed **131 tests in 136.04 s**. A source comparison confirmed the reward method is identical to the baseline.

# Phase 03 · Multi-objective reward engineering

The legacy formula remains selectable. Its main emergency bonus was a moving ambulance near a matching green, which could pay before the ambulance crossed. The revised reward uses simulator crossing and arrival events, stopped civilian vehicle-seconds, a separate starvation rate, downstream storage pressure and blocked transfers, and a cost for voluntary policy switches. Both arms use the same schema 2 inputs, independent replay and exploration, minimum-green and clearance checks, and fixed episode horizons. See [RL policy](RL_POLICY.md#phase-03-reward-formulation) for the equation and default coefficients.

## Controlled CPU experiment

Both arms trained for 16 episodes of 120 ticks on the 3×3 grid with medium demand, identical training episode seeds derived from seed 42, batch size 64, discount 0.95, learning rate 0.001 and target sync every 40 ticks. Held-out live-engine runs paired seeds 101, 202 and 303 at medium and high demand, with a 180-tick horizon and the same incident configuration. The logs and both reloaded checkpoints are under [Phase 03 artifacts](../clearpath/rl/models/schema_v2/phase03/). The [per-run results](../clearpath/rl/models/schema_v2/phase03/comparison.json) include offered and rejected trips.

| Seed | Demand | Ambulance travel, legacy → revised (s) | Mean civilian wait, legacy → revised (s) | Civilian wait p95, legacy → revised (s) |
|---:|---|---:|---:|---:|
| 101 | Medium | 46 → 37 | 16.09 → 8.89 | 47.0 → 31.0 |
| 101 | High | 37 → 42 | 16.63 → 10.84 | 52.0 → 46.8 |
| 202 | Medium | 40 → 38 | 15.07 → 9.01 | 47.2 → 37.9 |
| 202 | High | 76 → 87 | 15.94 → 9.77 | 59.0 → 44.0 |
| 303 | Medium | 45 → 39 | 13.46 → 9.24 | 44.2 → 36.5 |
| 303 | High | 69 → 70 | 13.39 → 8.95 | 51.4 → 39.8 |

Each arm completed all six ambulance trips and recorded zero conflicting-green junction-ticks. Mean ambulance travel time tied at 52.17 s. Across runs, mean civilian wait fell from 15.10 to 9.45 s and average run-level civilian p95 fell from 50.13 to 39.33 s. Mean ambulance stopped time rose from 2.17 to 5.50 s. Both arms received 1,074 offered civilian trips. Rejections rose from 81 to 83, while completed trips including ambulances rose from 617 to 687. These are descriptive results from one trained model per reward and six paired scenarios.

The revised controller was slower at high demand in all three pairs. A replay of high-demand seed 202 showed the same four-edge ambulance route for both policies. The revised ambulance stopped for 15 ticks on `j_2_0 → j_2_1` and 14 ticks on `j_2_1 → j_2_2`. The legacy ambulance stopped for one tick on the final edge. The trace classified all 29 revised-policy stopped ticks at the stop line as red (26) or yellow (3). None coincided with a blocked downstream transfer. This isolates the immediate delay to signal service on those approaches. The comparison does not isolate which reward component led to that timing. The civilian gains coexist with worse emergency timing at high demand, so the existing default model selection was retained.

## Regression verification

- Full suite ran in a temporary Python 3.14.3 environment with Matplotlib. **135 tests passed in 136.80 s**, including four new deterministic reward cases for actual passage, one-time completion, stopped time and starvation partitioning, spillback, and minimum-green/yellow behavior.
- The paired experiment was rerun after separating training demand seeds from exploration draws. The tables above use that final matched run. Checkpoint reload and the high-demand replay both succeeded.

- A focused repeat exposed an existing unseeded optimizer test that expected loss to decrease after one update. It now uses a fixed batch in the observation range and verifies finite losses and lower loss over 20 updates, without assuming each update is monotonic.
- The final full rerun passed **135 tests in 120.62 s**, and Git confirmed the previous tracked checkpoints and training artifacts were unchanged.

# Phase 04 · Traffic scenarios and baseline controllers

The traffic framework runs on the existing simulator, boundary arrival generator, dispatcher, authorization pipeline, message bus and signal controller. The supported preset names are shared by the Python configuration, Streamlit console and command-line runner. Both 3×3 and 6×6 grids run with the same controller code. Existing runners and direct demand selection still work.

| Preset | Traffic and scheduled events |
|---|---|
| low / medium / high | Uniform boundary Poisson offers at 0.04 / 0.10 / 0.20 per boundary node per tick, respectively. No scheduled emergencies. |
| rush_hour | High-demand base rate, weighted western origins and eastward destination preference. The sum of boundary Poisson rates is conserved before filtering same-origin destinations and checking admission. |
| spillback | High demand, a stationary queue injected on the outbound link from j_1_1 to j_1_2 at tick 0. Release the injected vehicles at tick 120 so that they can finish through normal movement. |
| road_blockage | Medium demand. Dispatch one ambulance at tick 10, close the next link on its planned route at tick 12, and reopen at 100. The dispatcher replans from the current edge's destination using the same A* machinery. New entries are blocked while the link is closed. Vehicles already on it can leave. Civilian routes remain assigned and may queue until reopening. |
| simultaneous_emergencies | Medium demand and two valid incidents at separate origins at tick 10. Both use the same hospital to exercise overlapping corridors. |
| communication_faults | Medium demand and one emergency at tick 10, with two ticks of latency and seeded 15% random message loss. |
| emergency_recovery | Medium demand and one emergency at tick 10. The run continues through arrival and junction recovery for policies that preempt. |

The blockage targets the ambulance's next planned link, so the realized edge can depend on the initial route. The CLI records the actual closure, reopen and replacement route. Use those events when interpreting paired reroute runs. Scenario timing is in ticks and event records identify the tick boundary before the next physics step. State responses show the selected policy, scenario, emergency-priority flag, events and closed directed links.

| Policy | Signal algorithm | Emergency signal priority |
|---|---|---|
| fixed_time | Existing offset fixed cycle | Disabled |
| rule | Existing green-wave reservation, hold and recovery | Enabled by default |
| rl | Existing DQN with safety masks and versioned observation encoder | Enabled by default |
| max_pressure | Traffic-only two-axis pressure | Disabled |
| emergency_max_pressure | Traffic-only pressure outside local green-wave reservations, holds and recovery | Enabled by default via the existing rule controller |

For max-pressure, each axis score is the sum of incoming normalized occupancy minus the sum of outgoing normalized occupancy along that axis. Link occupancy is vehicles/km divided by lane-adjusted jam density, clipped at one. Closed outgoing links count as full. This is an axis-level approximation for the simulator's two-phase signal model. The preferred axis must beat the current one by the configurable hysteresis (default 0.05), and requests apply only after minimum green and outside clearance or preemption. The ordinary transition runs yellow then all-red, without an emergency override lock. The existing nominal fixed green duration remains the upper bound for ordinary green, including ties and empty approaches.

### Running scenarios

Use `python -m clearpath.scenarios.run_traffic road_blockage --policy max_pressure --size 3 --seed 42 --ticks 200` for structured output. Python callers can use `SimConfig(scenario="road_blockage", junction_policy="max_pressure", grid_rows=3, grid_cols=3)`. The existing API reset accepts optional `scenario`, `policy` and `size` query parameters. Use `scenario=manual` to clear the preset. In Streamlit, select the preset and policy and reset the existing session to apply them.

### Demand calibration

Fixed-time control, seeds 11, 22 and 33, 240 ticks per run. Values are arithmetic means across seeds. Mean queue is vehicles per directed approach per tick, including empty approaches. Blocked-exit link-ticks count directed exits where space or a closure prevented a transfer, once per link per tick.

| Grid | Demand | Offered civilian trips | Mean queue | Blocked-exit link-ticks |
|---|---|---:|---:|---:|
| 3×3 | Low | 63.67 | 0.168 | 3.33 |
| 3×3 | Medium | 157.33 | 0.378 | 4.33 |
| 3×3 | High | 330.67 | 0.769 | 26.33 |
| 6×6 | Low | 177.00 | 0.172 | 35.33 |
| 6×6 | Medium | 461.33 | 0.419 | 150.33 |
| 6×6 | High | 903.67 | 0.806 | 334.67 |

The existing rate bands separate offered load, queue occupancy and blocked exits on both sizes, so they were retained. Mean wait per sampled civilian did not increase in every band. Queue occupancy and blocked exits measure network congestion directly, while per-vehicle wait also reflects which vehicles were admitted and how much of each trip fell within the observation horizon.

### Scenario and controller verification

Seed 42, 3×3 grid, 200 ticks. The spillback preset recorded 55 blocked-exit link-ticks. The blockage preset closed j_0_1 → j_0_2 at tick 12, rerouted the ambulance through j_1_1 at tick 13 and reopened at tick 100. The simultaneous-emergency preset completed both trips. The communication-fault preset dropped nine messages and completed the emergency trip. The emergency-recovery preset recorded 33.75 seconds mean observed junction recovery under the rule controller.

| Policy on emergency_recovery | Ambulance travel (s) | Mean queue | Conflicting-green junction-ticks |
|---|---:|---:|---:|
| fixed_time | 74 | 0.461 | 0 |
| rule | 51 | 0.423 | 0 |
| rl | 98 | 0.250 | 0 |
| max_pressure | 48 | 0.295 | 0 |
| emergency_max_pressure | 53 | 0.299 | 0 |

These values are a single-seed integration check. They do not establish a policy ranking. The comparison used identical initial configuration and offered-demand seeds, with policy-dependent traffic admissions.

The full Python suite passed 139 tests in 100.58 seconds. After adding demand-band and API-selection coverage and refining closed-link scoring, the final focused scenario and API suite passed 21 tests in 25.91 seconds. The deterministic tests cover eastbound demand bias, fixed offered-load ordering, downstream pressure, minimum green and clearance, protected emergency phases, closure avoidance, reproducible events and reset, and API selection. Browser rendering was outside validation.

# Phase 05 · Automated benchmarking and ablations

Added frozen traffic replay, paired evaluation, controlled retraining and report regeneration. The methodology, arm definitions and actual validation are in [Evaluation](EVALUATION.md). The 3×3 smoke run completed 80 evaluations and reported 15 unfinished trips out of 120 requested. The separate 6×6 run verified the second network and explicit censoring. The Python suite passed 144 tests.

# Phase 06 · Adaptive emergency conflict resolution

## Controller and selection

Enable the mode with `SimConfig(emergency_priority=EmergencyPriorityConfig(mode="adaptive"))` using rule-based junctions, or `POST /reset?policy=rule&arbitration=adaptive`. The existing `legacy` selection remains the default for historical comparisons and current demos. The rule path reuses the existing authorization, dispatcher, junction clearance state, queue checks, recovery and bus. Independent DQN junctions are outside the adaptive arbitration scope.

The dispatcher attaches the simulated request severity, a rough count of alternative routes and an expiry to ETA notices. A junction retains contending notices and recomputes ETA from present telemetry. An eligible arrival is within the existing approach window, 25 seconds by default. Same-axis arrivals are signal-compatible in the simulator's two-axis movement model. A shared exit is identified separately and physical headway still limits discharge. Orthogonal arrivals require mutually exclusive signal service. The overlap factor uses the fraction of shared directed links relative to the shorter remaining route near the conflict. There is no detailed protected-turn or lane-level conflict matrix.

The configurable score adds these weighted factors:

| Factor | Default contribution |
|---|---|
| Simulated severity | 4 × severity rank / 3, with LOW=0, MEDIUM=1, HIGH=2, CRITICAL=3. |
| ETA | 2 × (1 − clipped ETA / approach window). |
| Waiting | 5 × clipped waiting / 35 s. Waiting is the larger of time eligible and observed stopped time on the incoming approach. |
| Estimated denial | 1.5 × clipped denial / approach window. An orthogonal rival's ETA plus one minimum-green and clearance interval gives a local service estimate. |
| Movement conflict and overlap | 1 × (half remaining-link overlap + half orthogonal-conflict indicator). |
| Alternatives | 1 / (1 + estimated alternative count). The destination itself has no bypass. |

These labels and coefficients are for simulation and **have no clinical validation**. A valid token authenticates the emergency request. It provides no clinical validation of the simulated severity field.

After 35 seconds of eligible waiting, a request is considered before non-aged requests at the next safe opportunity. Aged contenders order by waiting time, stopped time, ETA and ID. Other ties resolve by score, ETA and vehicle ID. A non-aged change of selection normally requires a five-second cooldown and a 0.75 score lead. Committed clearance and holds retain their existing safety limits. Aging gives an ordering preference. Actual crossing remains subject to minimum green, yellow/all-red, recovery, downstream capacity and communication.

The dispatcher considers avoiding a future conflict only when an alternate route preserves the same destination and improves predicted travel plus denied time by at least eight seconds. Optional reroutes are at least 25 seconds apart, with at most two per request. A known road closure may require an immediate reroute. The route logic preserves the current edge and cannot bypass a conflict at its endpoint or the destination. Alternate counts are routing estimates and can overstate options once a vehicle reaches a branch.

Cancellation, completion, expiry and stream revocation remove queued reservations and dispatcher authorization in adaptive mode. Within a run, closed request IDs cannot be reused. Explicit cancellation clears the hold without deleting the physical vehicle. A completed destination hold hands off through existing minimum-green and recovery handling. The in-process engine directly clears stale reservations even if notification delivery fails. If notices are lost, affected junctions continue ordinary safe cycling. The existing silence and hold caps still apply. Timing validation used the simulator's standard one-second tick.

The state response exposes `emergency_conflicts`, `emergency_lifecycle` and `emergency_reroutes`. Conflict records contain request IDs, factor values and scores, the selected ID, selection reason, per-rival movement and delay estimate, and the outcome of the reroute check. They record a new contender set or selection, rather than one duplicate per tick. A selection is a reservation decision. Actual passage can still occur earlier through an already-green compatible approach.

## Paired evaluation

Run `python -m clearpath.scenarios.compare_arbitration --output experiments/phase06/new-run.json`. The [verified data](../experiments/phase06/arbitration-reviewed.json) contains 24 evaluations on a 3×3 grid, seeds 17, 42 and 73, 140 ticks, frozen medium demand and two simultaneous authenticated emergencies approaching the same hospital on orthogonal axes. Each pair used the same traffic schedule and fault settings. Loss outcomes can differ because the two protocols emit different messages. The legacy comparison uses its existing ETA notice behavior, which did not propagate request severity.

| Case | Mean ambulance travel, legacy → adaptive (s) | Mean second-request travel, legacy → adaptive (s) | Mean civilian wait, legacy → adaptive (s) |
|---|---:|---:|---:|
| Equal simulated severity | 19.33 → 14.50 | 29.67 → 20.00 | 11.56 → 11.76 |
| Low and critical | 19.33 → 17.17 | 29.67 → 18.00 | 11.56 → 11.83 |
| 25% loss, low and critical | 19.33 → 17.83 | 29.67 → 18.00 | 11.56 → 11.74 |
| Total blackout | 14.83 → 14.83 | 20.67 → 20.67 | 11.80 → 11.80 |

Both modes completed all 24 trips with zero observed conflicting-green junction-ticks. The adaptive controller selected the simulated critical request in all three no-loss cases. It passed first in two. In those two cases the lower-severity trip increased from 9 to 20 seconds. One partial-loss run had no conflict decision because a required notice was lost. No reroute was taken in this fixture because the conflict was at the shared hospital. A separate deterministic test verified that a future-junction detour is accepted only after the cooldown and required gain. The results are specific to this geometry and these seeds, and motivate keeping activation explicit.

Validation: all 151 Python tests passed in 56.50 s. The adaptive reset/state API was verified, and all 12 paired comparisons matched both demand hashes and offered-trip counts.

# Phase 07 · Explainable AI and decision inspector

The Next.js simulator opens the inspector through the existing junction phase list or its Inspect decisions button. The inspector selects an intersection, ambulance or the dispatcher. It shows current traffic separately from decision-time readings and uses the same checkpoint outputs and safety mask that selected each learned action. Q-values estimate return. They are not probabilities or feature attributions. The live reward diagnostic applies the Phase 03 objective to measured outcomes and is not used for live inference. Rule states, hospital selection, arbitration and rerouting use logged deterministic decisions. The recent activity feed retains up to 160 significant entries and returns at most 40 at a time. Inspector polling runs only while open, and unavailable live data yields an explicit empty state.

The Benchmarks page reads saved Phase 05 results from the API or from a local summary file. It compares the same metric within a selected scenario, includes observed-run counts and uncertainty intervals, and shows emergency completion alongside the selected measure. No mock results are used in either new view.

Validation used Python 3.14.3, with **154 tests passing in 30.14 seconds**. The isolated Next.js type check and production build passed. The shared workspace type check still finds the seven pre-existing errors in untracked `web/lib/mock.ts`. The isolated build omitted the two pre-existing unused untracked helpers, leaving them untouched. Browser checks verified live junction Q-values and masks, ambulance and dispatcher selection, actual candidate route costs, inspector closing, real benchmark filtering and local file import. Mobile and desktop inspector widths fit the viewport. The mobile benchmark table fit its own container after the responsive refinement. The existing dark theme was used for browser checks.

# Phase 08 · Optional SUMO validation pilot

Added a simulator factory boundary and optional local TraCI backend. The existing engine and agents ran both fixed-time and green-wave control on a generated 3×3 network. The custom simulator remains the application default. The [SUMO pilot documentation](SUMO.md) records installation, licensing, assumptions, limitations, commands and actual measured results. DQN transfer remains outside the validated scope.
Validation: 159 tests passed. The exported nine-intersection sample was replayed successfully, and the default FastAPI app was verified with SUMO-related imports blocked.

# Phase 09 · CPU reinforcement learning comparison

Added the Gymnasium wrapper and parameter-shared MaskablePPO rollout adapter. The NumPy DQN remains available without any optional dependencies. Both algorithms completed identical training experience budgets and 12 held-out pairs across medium and directional rush-hour traffic on two grid sizes. PPO was faster for the ambulance in one of four case means and had higher civilian wait in both rush-hour cases. All 24 ambulances completed with zero observed signal conflicts and zero mask-rejected actions. The full test suite passed 163 tests. See [PPO comparison](PPO.md) for methodology, installation, limitations, measured cost and artifact links.

## Final integration verification

The [readiness report](READINESS_REPORT.md) records the final test outcomes and corrected issues. The [presentation guide](PRESENTATION_GUIDE.md) describes the system and a repeatable demonstration.
