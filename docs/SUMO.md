# Optional SUMO validation pilot

Phase 08 integrates a local SUMO backend into `ClearPathEngine` for fixed-time and existing rule-based green-wave evaluation on a purpose-built 3×3 grid. The default API, web deployment, Streamlit dashboard, training pipeline and existing experiments continue to select the custom simulator. The optional backend is exercised via the pilot CLI.

## Feasibility and scope

The reusable parts are the world snapshot, coordinate-based dispatcher, authenticated request path, message bus, two-axis signal controller, junction state machine and metrics collector. The original engine renamed inserted ambulances and edited their route lists directly. SUMO owns both, so the backend boundary now accepts a stable ID on insertion and a route-update operation. The engine takes a simulator factory and can close its resources. `SimulationBackend` documents the shared operations. The custom simulator implements these without external dependencies.

The main portability constraints are:

| Existing assumption | Pilot treatment |
|---|---|
| Junction IDs encode a rectangular grid, with signal decisions grouped by incoming NS or EW approach. | Generate the same nine junction IDs, grid coordinates and road classes with `netconvert`. Validate that controlled link indices map unambiguously to NS or EW. Arbitrary imported maps do not meet this contract. |
| Vehicles occupy directed grid edges, including while approaching a destination. | TraCI supplies road, lane, lane position, speed and route. Lane progress is projected onto the grid coordinates. On an internal or destination connector the adapter retains the last grid edge at its end. The dispatcher uses this projected geometry and its existing ETA heuristic. |
| Destination completion implies crossing the last signal. | Short egress links extend each route beyond its final grid junction. TraCI departure and arrival events drive trip timing. A pending insertion remains pending and is not counted as a departure or completion. |
| Preemption, phase timing and recovery are coordinated in the CLEAR_PATH state machine. | Apply its signal states to SUMO via TraCI, with one-second ticks and separate green, yellow and all-red states. The adapter maps permitted movements to permissive green so SUMO can apply junction yielding. |
| Ambulances must obey the tested signals. | Use a distinct ambulance vehicle type with passenger-class driving rules, default speed-mode safety checks and no blue-light device. SUMO's blue-light device can ignore red, and emergency vehicle class can enable special overtaking behavior. |
| Agent route updates and civilian yielding mutate local state. | Route updates are translated to `vehicle.setRoute` for an active external edge. Internal-connector changes are deferred; immediate U-turns are outside the pilot. Guidance uses a temporary TraCI speed cap for the selected civilian, restored at expiry. |
| Metrics require a common interpretation of waits, queues, loads and completed trips. | Use measured SUMO vehicle observations and the existing stopped-time, queue and density definitions over projected grid links. SUMO can delay admissions, while the custom backend can reject them. The report records pending SUMO offers separately. |

TraCI supports vehicle state retrieval and per-vehicle subscriptions, route changes and traffic-light state changes. It also offers lane-level halting counts, occupancy and waiting measurements. The pilot uses subscribed vehicle data to retain the project's approach queue definition, rather than equating that definition with SUMO's lane halting number. It counts SUMO-reported collision vehicle-ticks and teleports separately from orthogonal green commands. [TraCI vehicle changes](https://sumo.dlr.de/docs/TraCI/Change_Vehicle_State.html) · [Signal retrieval](https://sumo.dlr.de/docs/TraCI/Traffic_Lights_Value_Retrieval.html) · [Lane observations](https://sumo.dlr.de/docs/TraCI/Lane_Value_Retrieval.html) · [Emergency behavior](https://sumo.dlr.de/docs/Simulation/Emergency.html)

## Install and run

Use a separate Python environment if you want to keep the default application's dependencies small. On Windows x64 and supported Linux systems, the pinned optional pip packages provide the headless executables and matching TraCI client. The tested combination was Windows x64, Python 3.14.3, SUMO 1.29.0 and TraCI 1.29.0. Linux instructions are provided for reproduction, but the Linux runtime was not exercised here. [SUMO package release](https://pypi.org/project/eclipse-sumo/1.29.0/)

```console
python -m pip install -r requirements.txt -r requirements-sumo.txt
python -m clearpath.scenarios.run_sumo_pilot --backend both --seeds 17 42 73 --ticks 200 --output experiments/phase08/reproduction.json
python -m pytest -q tests/test_sumo_backend.py
```

Windows alternative: install or unpack the official 64-bit SUMO distribution and set `SUMO_HOME` to the extracted installation directory. Linux alternative: install `sumo` and `sumo-tools` from the distribution or use another official package. Ensure `sumo` and `netconvert` are available and use a matching TraCI Python package or the installation's tools on `PYTHONPATH`. The adapter checks PATH, the Python executable directory and `SUMO_HOME/bin`. Binaries from older system packages were not validated here. [Official installation guide](https://sumo.dlr.de/docs/Installing/index.html)

The sample uses deterministic boundary Poisson traffic with the existing low, medium and high presets. Roads follow the original arterial and residential lane/speed settings. At tick 10 the scenario submits an authenticated ambulance incident targeting Riverside Hospital. The CLI creates a network locally with nine signals and an egress connector for each node. Pass a fresh `--network-dir` to retain the generated node, edge and network XML files for SUMO tools inspection:

```console
python -m clearpath.scenarios.run_sumo_pilot --backend sumo --seeds 42 --ticks 200 --network-dir experiments/phase08/my-network --output experiments/phase08/my-scenario.json
```

The CLI writes to a fresh file or stdout. SUMO-specific tests skip when TraCI or the binaries are absent. Network generation and the SUMO process require no production or cloud changes.

## Licensing

CLEAR_PATH retains its MIT license. The pilot adapter and generated grid are original project work. SUMO is distributed separately under EPL 2.0, with the tested release listing GPL 2.0-or-later as a license option. Use the upstream distribution with its notices. The adapter invokes the separate executable over TraCI and does not vendor SUMO binaries, source, or datasets. SUMO-RL's MIT-licensed project was a reference for the environment boundary, seed handling and fixed-versus-adaptive comparison. The pilot does not include SUMO-RL code or require its RL dependencies. [SUMO license text](https://github.com/eclipse-sumo/sumo/blob/main/LICENSE) · [SUMO release license metadata](https://pypi.org/project/eclipse-sumo/1.29.0/) · [SUMO-RL license](https://github.com/LucasAlegre/sumo-rl/blob/main/LICENSE)

## Actual paired pilot

Each seed used 200 one-second ticks and identical pre-generated civilian arrival routes across the four backend/policy combinations. All 12 ambulance trips completed. The destination egress adds movement in SUMO, and microscopic kinematics, lane changes, admission and clearance behavior differ. Compare policies within a backend before interpreting absolute differences across simulators.

| Seed | Sampled civilian trip offers | Custom fixed → green wave, ambulance travel (s) | SUMO fixed → green wave, ambulance travel (s) | SUMO mean civilian wait fixed → green wave (s) |
|---:|---:|---:|---:|---:|
| 17 | 151 | 74 → 40 | 138 → 73 | 18.32 → 20.46 |
| 42 | 152 | 74 → 51 | 139 → 76 | 24.52 → 22.61 |
| 73 | 137 | 109 → 93 | 120 → 79 | 17.56 → 17.37 |

SUMO recorded no collision vehicle-ticks, teleports or simultaneous orthogonal green commands in these six runs. Its ambulance stopped times were 67, 58 and 52 seconds with fixed-time control and one second in each green-wave run. One civilian offer was still awaiting insertion at the horizon in the fixed-time seed-42 SUMO run. Queue and civilian waiting metrics describe the observed admitted population. This is a small synthetic experiment alongside real microscopic physics. It does not establish field effectiveness.

On the Windows test machine, average initialization was approximately 2.63 seconds with SUMO, including `netconvert`, process launch and TraCI initialization, versus approximately 0.005 seconds for the custom backend. Average 200-tick stepping was 2.41 seconds versus 0.36 seconds, about 6.6 times the observed cost. These are local wall measurements from the paired run, with per-vehicle subscriptions enabled. [Raw pilot results](../experiments/phase08/paired.json)

## Unsupported and unvalidated

DQN transfer and training, adaptive emergency conflict arbitration, custom jam injection, explicit physical link closures and arbitrary SUMO networks remain outside this pilot. RL configuration is rejected at the backend boundary. Physical positions, turn permissions, headway, stop-line projection, occupancy and reward-trigger timing differ enough that custom checkpoint evaluation would be premature. The next evidence needed for RL is matched observation fixtures, validated legal actions and transition timing under controlled routes, then a separately trained and evaluated SUMO policy. Phase 08 implements a working engine backend for the defined rule-based pilot, with no claim of full simulator interchangeability.

## Verification

The full suite passed **159 tests in 42.14 seconds**, including the five backend contract and SUMO tests. The native signal test verified a stopped ambulance on red, actual TraCI yellow and all-red states, subsequent green, and completion only after crossing. Another test verified that a route change reached SUMO's native route state. The engine test ran fixed-time and authenticated rule-based preemption under matched offers. The exported sample contained nine traffic lights and its two policy runs both recorded an arrival. A separate check blocked all TraCI and sumolib imports and verified that the custom pilot and FastAPI health and simulation step still worked.
