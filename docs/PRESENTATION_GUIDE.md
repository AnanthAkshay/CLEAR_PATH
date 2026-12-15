# CLEAR_PATH presentation guide

## Problem and proposed solution

An ambulance can lose time behind civilian queues, especially if consecutive intersections serve different directions. Giving every ambulance automatic green can disrupt other approaches and can create competing claims at a junction. Fixed schedules are predictable but ignore demand. Single-junction actuation does not coordinate downstream signals. Volume-based max-pressure responds to queue imbalance but ordinary max-pressure has no emergency objective.

CLEAR_PATH combines authenticated activation, congestion-aware hospital routing, local signal coordination, measured recovery and an inspector for tracing what happened. The research question is how these components affect emergency trip completion, ambulance delay and civilian traffic under controlled conditions.

## Architecture and each component's contribution

| Component | Contribution to explain |
|---|---|
| Security gateway | Checks signatures, timestamps, nonces, rate limits and simulated motion plausibility before authorizing emergency priority. Revocation releases active reservations through safe transitions. |
| Dispatcher | Ranks feasible hospitals with travel and facility factors, calculates a road route and sends timed corridor notices. Replans for closures or sufficiently better alternatives. |
| Junctions and message bus | Agents exchange route and reservation messages. A junction compares concurrent claims, protects yellow and all-red transitions, limits emergency holds and recovers the cross street. The bus can inject reproducible latency and loss. |
| RL controller | A shared small model maps each intersection's own contextual observation to a local action. It provides a learned alternative to rule-based and pressure-based decisions. |
| Simulator and benchmark | Synthetic traffic, common arrival schedules, finite episode horizons, recorded completions and explicitly identified unfinished trips enable reproducible comparisons. |
| Inspector | Connects live decisions to observed inputs, mask reasons, route estimates, scores, events and outcomes an examiner can verify. |

### A* pathfinding

The network is a directed graph. A* orders its frontier by accumulated cost plus estimated remaining cost. In `clearpath/agents/dispatcher.py`, link weights use travel estimates from the snapshot and closed links are excluded. The routing heuristic uses distance and a speed bound. Candidate hospitals are filtered and scored separately from finding a route, so the nearest hospital need not be the final dispatch destination. Rerouting replans from the ambulance's current road position under cooldown and benefit checks. Demonstrate with the `road_blockage` preset.

### DQN, observations and action safety

The NumPy network has 64- and 32-unit ReLU layers, then four action values. The bundled schema 1 model uses 11 inputs. Schema 2 uses 36 normalized inputs covering signal and timing, ambulance presence/distance/ETA, a queue clearance proxy, lane occupancies, downstream capacity and nearest-neighbor phase and queues. Boundary blocks are zero, and ambulance presence distinguishes absence from an estimate of zero. Observations are based on current state and announced routing. Training uses experience replay, a target network, epsilon-greedy exploration and masked Bellman targets. Weight sharing pools samples from several junctions. Each inference decision is local.

Actions are hold, switch, extend and request emergency green. Masks and the actuator enforce timing and legal transitions, including minimum green, yellow and all-red. Inspector Q-values estimate discounted return under the learned model. They are neither action probabilities nor measurements of why a feature mattered.

### Reward engineering and conflict resolution

The default reward adds weighted path-progress loss, one-time junction clearance, incremental stopped civilian time, spillback, switching, prolonged starvation and one-time corridor completion. The regular waiting and starvation penalties use disjoint increments. The original reward is retained for a controlled ablation. A live diagnostic reward is calculated after observing the tick and does not drive the selected action. See [RL definitions and weights](RL_POLICY.md).

When two authenticated ambulances compete for perpendicular movements, adaptive arbitration considers severity, ETA, waiting, denied-service delay, corridor overlap and alternatives. Compatible movements can share service. Waiting pressure, commitment windows, deterministic ties and reroute cooldowns curb oscillation. Communication failure or request cancellation causes conservative local behavior and recovery. The severity weights are assumptions of the simulation.

### Evidence to present

- Quick final integration benchmark, 44 runs on medium and held-out rush-hour patterns. There were 34 completed and 10 unfinished ambulance trips, with zero observed conflicting-green junction-ticks. All controller arms shared the same demand hash within each case and seed.
- Rule-based CLEAR_PATH completed 4/4 trips in that smoke run. Mean completed travel was 38 s on medium and 63 s on rush-hour demand, compared with 69.5 s and 86 s for fixed-time. Civilian waiting was higher under the rule-based arm in both cases. Ordinary max-pressure had lower civilian mean waiting than either.
- Briefly trained DQN and PPO runs are useful for pipeline checking. The longer matched PPO experiment in [PPO comparison](PPO.md) found mixed results across conditions. The [SUMO pilot](SUMO.md) supports a limited fixed-time and green-wave comparison.
- Present completion and waiting together. Two evaluation seeds per condition and one training seed support a smoke check. Keep the earlier one-seed historical result separate.

## Repeatable demonstration

1. Start FastAPI and Next.js using [setup](SETUP.md). Open `/simulator`, confirm the live source, select Normal, and run a few ticks. Click a junction to show its state and lane queues.
2. Reset and select Emergency. Start the simulation. Follow the signed activation, dispatch and approach messages. Select Dispatcher in the inspector and show the recorded hospital options and route cost. Repeat with Spoofed to show a rejected request.
3. To show adaptive traffic control with repeatable high demand, call `POST /reset?scenario=high&policy=max_pressure&size=3&seed=42&arbitration=legacy`. Use `POST /step?n=20`, then show observed signal phases and queues through `GET /state` and the junction inspector.
4. Reproduce a perpendicular emergency conflict with the command below. Inspect the saved `adaptive` conflict events for the selected vehicle, the scores, and any rerouting outcome. The web simulator's manual controls cover normal/emergency/spoofed modes. Use the API or fixture for multi-ambulance presets.
5. Call `POST /reset?scenario=emergency_recovery&policy=rule&size=3&seed=42&arbitration=legacy`. Advance with four calls to `POST /step?n=50`. Check `GET /metrics` for trip completion and local recovery duration and `GET /messages` for recovery events. Increase the message limit if earlier events have scrolled out.
6. Reset to `scenario=medium&policy=rl&size=3&seed=42&arbitration=legacy`, step and inspect `j_1_1`. Point out the observed state, the decision timestamp, the chosen action, masked actions and the separate reward breakdown. End at `/benchmarks` using a real saved summary.

```text
python -m clearpath.scenarios.compare_arbitration --seeds 17 --ticks 140 --output experiments/demo/arbitration.json
```

Start the API with `CLEARPATH_BENCHMARK_DIR` set to an existing benchmark output directory, or import its `summary.json` on the benchmark page. For controller presets, the FastAPI `/docs` page provides interactive REST calls.

## Likely viva questions

| Question | Answer |
|---|---|
| Why use A* with congestion instead of shortest distance? | Distance alone ignores slow links and blocked roads. A* uses the cost of links already traversed and a lower-bound estimate to prioritize promising paths. Hospital suitability is scored separately. |
| Why DQN? | The action space is small and discrete. A compact shared NumPy network gives a reproducible CPU baseline with inspectable Q-values. |
| Is PPO multi-agent PPO? | It uses one shared MaskablePPO policy for local decisions. The Gymnasium adapter presents a joint simulator tick as successive local choices before advancing the world. It uses no separate multi-agent optimizer or centralized critic. |
| Can an unsafe policy turn two perpendicular axes green? | Masks reject invalid choices and the actuator enforces phase transitions. Tests check observed conflicts, yellow, all-red and release behavior. This evidence applies to the modelled controller and scenarios. |
| How do you avoid favoring a faster-looking policy that finishes fewer trips? | Report completion and unfinished trips alongside travel time, which exists only for completed trips. Use the same arrival schedule, initial state, horizon and evaluation seeds across policies. |
| What did the reward and PPO comparisons show? | Reward tuning and PPO outcomes differed by traffic condition. Refer to the documented budgets and matched results. Neither experiment establishes a universal winner. |
| Does a large Q-value explain which input mattered most? | It estimates expected return for the action. The inspector displays the observation, candidate values and applicable constraints. A causal feature claim would require an intervention or a separate analysis. |
| How would you extend this to real traffic? | First validate vehicle and queue measurements, timing and demand on a calibrated network with more seeds. Field operation would also require verified controller safety, an operational security design and medically governed urgency criteria. |
