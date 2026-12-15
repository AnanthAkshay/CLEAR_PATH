# CLEAR_PATH experimental evaluation

## Commands

Run from the repository root with the project requirements installed. Each experiment requires a fresh output directory. The local `experiments/` folder is ignored by Git.

```powershell
python -m clearpath.scenarios.benchmark quick --output experiments/quick
python -m clearpath.scenarios.benchmark quick --output experiments/quick-both --ambulances 1 2
python -m clearpath.scenarios.benchmark full --output experiments/full --sizes 3 6 --scenarios low medium high rush_hour --ambulances 1 2 --eval-seeds 101 202 303 404 505 --train-seed 42 --episodes 40 --train-ticks 150 --ticks 300
python -m clearpath.scenarios.benchmark report --output experiments/quick
```

Use `--arms` to select a subset of arm names from the table. Quick mode defaults to a 3×3 grid, medium and directional rush-hour demand, one ambulance, evaluation seeds 101 and 202, two training episodes of 60 ticks and a 110-tick evaluation horizon. Full mode defaults to the settings in the command above. Both modes can select one or two ambulances and either grid. Forty episodes provide a repeatable training budget. Model adequacy and convergence require separate evidence.

## Matched experiment design

A case fixes network size, traffic pattern, and emergency count. The paired unit is one evaluation seed in one case. The initial grid, empty road state, signal offsets, hospital target and emergency release boundary are shared. All requested scenario ambulances are dispatched at tick zero. Routing and admissions can change in response to what each policy does after that boundary.

The existing synthetic generator draws all civilian origin/destination routes before any controller runs. The ordered, immutable route list for every tick is saved under `demand/`. All arms replay that same schedule, including offers that cannot enter. The benchmark checks each run's offered count and records the schedule's SHA-256. Rejected offers and trip completions remain visible because they can explain differences in observed civilian waiting. The design follows the matched-network and demand comparisons used as a reference in SUMO-RL, while retaining CLEAR_PATH's simulator and incident protocol.

New DQN arms train on uniform medium demand with a single ambulance on the 3×3 grid. Evaluation seeds are checked against the master training seed, episode seeds and the simulator seeds derived from them. The directional rush-hour pattern, 6×6 grid and simultaneous-emergency cases lie outside that training setup. The bundled DQN is a historical comparator with partially documented training provenance. Its original data split cannot be certified by the new harness. Each run records the fitted checkpoint hash and schema through the manifest.

## Arms and ablations

| Arm | Definition |
|---|---|
| fixed_time | Fixed-time signals with emergency priority off. |
| max_pressure | Traffic-only max-pressure with emergency priority off. |
| full_clearpath | Rule-based CLEAR_PATH with congestion-aware routing, inter-agent green-wave coordination, authenticated preemption, guidance and recovery. |
| no_congestion_routing | Full rule system using free-flow link costs and suppressing congestion-triggered replanning. Physical closures are still honored. |
| no_green_wave_coordination | Full rule system with dispatcher ETA notices and independent junction control. Peer reservation chains and prepare updates are disabled. Local safety, release and recovery remain active. |
| bundled_dqn | The original schema 1 checkpoint and its matching encoder. |
| dqn_revised | A newly trained schema 2 DQN with the Phase 03 multi-objective reward. |
| dqn_legacy_reward | A newly trained schema 2 DQN using the legacy reward and the same training budget and seed. This isolates the reward version within the controlled training setup. |
| dqn_no_neighbors | A newly trained revised-reward DQN with the neighbor phase and queue slots zeroed in both training and inference. Local incident features and incident-link occupancy and capacity remain available, and the checkpoint records the mask. |
| dqn_no_civilian_delay | A newly trained revised-reward DQN with civilian waiting and starvation weights set to zero. Spillback and the other reward components remain active. |

DQN arms use the normal emergency-enabled engine. The rule ablations change deterministic control logic and require no training. The four trained DQN arms use the same architecture, optimizer, budget, master seed and episode seed sequence. No checkpoint is tuned on the evaluation seeds during the benchmark.

## Metrics and reports

- **Ambulance travel and completion.** Each record identifies the scheduled trip and reports insertion and destination-crossing ticks, elapsed observed seconds, and one of completed, unfinished or not dispatched. Travel time is the mean of completed trips within a run. Completion rate divides completions by requested trips. Always read travel time alongside completion and censoring counts.
- **Ambulance stopped time.** Total observed stopped seconds across that run's ambulances, including those unfinished at the horizon.
- **Civilian waiting.** Mean and interpolated p95 of accrued stopped seconds per observed civilian, including vehicles still on the network at the horizon. An unadmitted trip has no measured in-network waiting.
- **Queues and throughput.** Average queue is the mean vehicle count across directed approach-ticks, including empties. Maximum is the largest approach count. Throughput is completed vehicle trips per simulation tick.
- **Recovery and safety.** Recovery is the mean elapsed seconds for junction recovery cycles with matching start and completion events. No observed cycle yields an unavailable measurement. Signal safety counts observed conflicting-green junction-ticks.
- **Compute cost.** Per-run wall and process CPU seconds cover the engine step loop. Training wall and CPU seconds include training and artifact generation for each newly fitted model. Historical training costs are unavailable. One training measurement per arm is reported even when the same checkpoint is reused across many seeds.

`runs.csv` and `runs.json` contain raw per-run results and `trips.csv` carries the individual trip records. `summary.csv`, `summary.json` and `report.md` summarize each case. The report includes comparative bar charts. Training directories hold learning curves, component logs, exact hyperparameters and weights. The manifest links model artifacts and records checkpoint hashes, seeds and platform information.

For each case and arm, the summary reports the mean across evaluation seeds, sample standard deviation and a 95% percentile bootstrap interval over 4,000 seed-level resamples. A paired delta subtracts the reference arm at the same seed, with the same bootstrap applied to complete pairs for that metric. The rule ablations reference `full_clearpath`, and the DQN ablations reference `dqn_revised`. Missing observations are counted and omitted from that metric's mean. Fewer than two observed units yield no standard deviation or interval. Results are conditional on one fitted model per arm. Multiple independent training runs are needed to estimate training variability. Intervals from two evaluation seeds are descriptive and too sparse for performance claims. Complete-case ambulance travel can be selection-biased when policies finish different numbers of trips. The benchmark reports that limitation through separate completion and censoring fields.

## Verified smoke runs

The local run in [experiments/phase05-quick](../experiments/phase05-quick/report.md) evaluated all ten arms on medium and unseen rush-hour demand, with both one and two ambulances. It ran 80 controller evaluations on the 3×3 grid with seeds 101 and 202. Four DQN variants were trained from seed 42 for two episodes each. The artifact checks verified eight matched demand schedules, 120 requested trips, 105 completed trips, 15 unfinished trips and zero observed conflicting-green junction-ticks. Fixed-time, max-pressure and full CLEAR_PATH each completed 12/12 requested trips. The revised DQN completed 7/12 in this short-training smoke run. This supports pipeline verification, with no inference about converged policy performance.

A separate [6×6 smoke run](../experiments/phase05-grid-smoke/report.md) evaluated fixed-time and max-pressure on the same directional schedule with two simultaneous emergencies and a 35-tick horizon. All four requested trips were explicitly unfinished. Completion was zero and completed-trip travel time was unavailable. These outcomes verified censoring and the second grid size.

CSV and JSON row counts, trip statuses, arrival and checkpoint hashes, chart and learning-curve PNG headers, and regenerated reports were checked against the actual files. The full regression suite passed **144 tests in 30.56 seconds**. The full experimental configuration was documented and the smoke configurations were executed.

### DQN versus MaskablePPO

To add the optional MaskablePPO arm, select `--arms dqn_revised ppo_maskable` after installing the CPU dependencies. The benchmark records live inference latency and mask rejections in addition to the original metrics. See [CPU PPO comparison](PPO.md) for the architecture, commands, exact budget and measured results.

## Final integration benchmark

The archived local directory `experiments/final-audit-quick` contains a 44-run smoke experiment. It used a 3×3 grid, one ambulance, 110 ticks per run, medium and held-out rush-hour demand, training seed 42, and evaluation seeds 101 and 202. All eleven arms shared one pre-generated arrival hash within each of the four case-seed pairs. A fresh rerun matched all 44 per-run records on every field other than measured runtime, training time and inference latency. Training arms used two 60-tick episodes. See [readiness](READINESS_REPORT.md#reproduce) for the exact command and [results](RESULTS.md) for measured outcomes. Default quick mode uses the original ten arms, with PPO available as an explicit optional eleventh arm.
