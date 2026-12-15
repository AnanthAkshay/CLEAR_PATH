# CPU DQN versus MaskablePPO

Phase 09 adds an optional comparison and leaves the original NumPy DQN available. It targets the custom simulator. SUMO still supports the separate fixed-time and rule-based pilot.

## Feasibility and control architecture

`ClearPathGridEnv` already supplies synchronous joint transitions, per-junction rewards and four-action masks. `JointJunctionEnv` adapts it to Gymnasium using a stacked Box observation, MultiDiscrete action space, mean scalar Gymnasium reward and per-junction rewards in info. It preserves row-major junction ordering. The Gymnasium wrapper is a joint interface to the simulator. PPO training uses the separate `SharedJunctionVecEnv` adapter, which exposes one local Box and Discrete slot per junction. The SB3 vector step advances one grid tick for all slots and hands back each junction's **own** reward. All slots share an episode boundary and reset together. [Gymnasium environment contract](https://gymnasium.farama.org/api/env/) · [SB3 vector environment contract](https://stable-baselines3.readthedocs.io/en/master/guide/vec_envs.html)

MaskablePPO is the existing SB3-Contrib single-agent algorithm with a **parameter-shared local actor and critic**. Its inputs at inference are one junction observation and that junction's mask. There are no independent model weights per junction, no centralized critic and no MAPPO implementation. The rollout slots are correlated because the agents interact in the same traffic world. Each training grid has nine slots. The shared model is applied at every junction of the evaluation grid, including the unseen 6×6 grid.

Both algorithms use the same 36-feature schema 2 input, the Phase 03 multi-objective reward, and Hold, Switch, Extend and Preempt Green. A mask value of true means the action is eligible. PPO receives the local mask in every training rollout and each deterministic live prediction. The simulator and engine still validate action eligibility and enforce phase transitions outside the model. A live invalid output is counted and replaced with a valid fallback. The inspector identifies MaskablePPO decisions and leaves DQN Q-values unavailable for them. [MaskablePPO documentation](https://sb3-contrib.readthedocs.io/en/master/modules/ppo_mask.html)

## Reproduce locally

The optional requirements install CPU-only PyTorch 2.15.0, Gymnasium 1.4.0, Stable-Baselines3 2.9.2 and SB3-Contrib 2.9.2. This chapter's runs used Windows x64 and Python 3.14.3. The default app and DQN import none of these optional packages. The PPO trainer and loader force CPU and use one PyTorch thread. [PyTorch installation guidance](https://pytorch.org/get-started/locally/)

```console
python -m pip install -r requirements.txt -r requirements-ppo.txt
python -m clearpath.rl.ppo --output experiments/ppo-local --episodes 8 --ticks 120 --seed 42
python -m clearpath.scenarios.benchmark full --output experiments/phase09-repeat --arms dqn_revised ppo_maskable --sizes 3 6 --scenarios medium rush_hour --ambulances 1 --eval-seeds 101 202 303 --train-seed 42 --episodes 8 --train-ticks 120 --ticks 200
python -m pytest -q tests/test_ppo.py
```

Use a new output directory. The PPO ZIP contains the observation schema and training configuration, and the loader rejects incompatible shapes/schema identifiers. A training directory also contains episode reward components, optimization diagnostics, and a learning curve. Only load trusted local SB3 checkpoints. To select one from Python, set `SimConfig(junction_policy="ppo", ppo_checkpoint=".../junction_policy.zip")`. For the local API or Streamlit, set `CLEARPATH_PPO_CHECKPOINT` before starting the process and select `policy=ppo` via the existing reset endpoint or policy selector. The previous `rl` mode selects DQN.

## Comparison protocol

One model per algorithm was trained on medium demand, one ambulance, and the 3×3 grid. Each used eight 120-tick episodes from training seed 42, yielding **960 simulator ticks and 8,640 local junction transitions**. Both used 64- and 32-unit hidden layers, discount 0.95 and learning rate 0.001. PPO used separate actor and value networks, 60-tick rollouts, four optimization epochs, GAE 0.95, clip range 0.2 and minibatches of at most 64. DQN used replay updates every other tick and target synchronization every 40 ticks. The experience budget matches, while the number of optimization passes and parameters differ as a consequence of the algorithms. PPO uses SB3 time-limit bootstrapping at truncation. The existing DQN treats the horizon as done for its target.

Evaluation used the shared Phase 05 benchmark, with frozen demand schedules and deterministic masked action selection for both algorithms. Each of the four held-out cases used seeds 101, 202 and 303 and a 200-tick horizon. Rush-hour directional traffic and the 6×6 topology were both unseen during training. The benchmark records per-run outcomes, missing travel time for unfinished trips, paired uncertainty and inference latency. Inference timing covers one live junction call's model computation and action selection, excluding feature and mask construction. Training wall time includes artifact generation and setup. Small-sample intervals are descriptive. One model per algorithm cannot establish stability across training initializations.

See [Evaluation methodology](EVALUATION.md) for metrics and censoring rules.

## Measured results

The [recorded benchmark report](../experiments/phase09/report.md) covers 24 evaluations, with 12 paired schedules whose digests and offered-trip counts matched. Each entry below is a mean of three held-out seeds. Every run completed its requested ambulance trip. There were zero observed conflicting-green junction-ticks and zero mask-rejected live actions across these runs.

| Evaluation case | Ambulance travel DQN → PPO (s) | Mean civilian wait DQN → PPO (s) | Civilian p95 wait DQN → PPO (s) |
|---|---:|---:|---:|
| 3×3 medium | 49.33 → 54.00 | 9.86 → 8.24 | 36.05 → 23.83 |
| 3×3 rush hour | 64.67 → 79.00 | 11.25 → 13.19 | 33.70 → 35.13 |
| 6×6 medium | 69.33 → 70.67 | 16.35 → 15.46 | 45.35 → 40.60 |
| 6×6 rush hour | 62.67 → 54.00 | 21.96 → 24.22 | 57.88 → 68.92 |

PPO shortened ambulance travel in the unseen 6×6 rush-hour case while increasing civilian wait. It was slower for the ambulance in the other three cases. Civilian wait fell under PPO in both medium scenarios and rose in both rush-hour scenarios. This points to a traffic-dependent trade-off within this experiment.

| Training and runtime | NumPy DQN | MaskablePPO |
|---|---:|---:|
| CPU training wall time including artifacts | 3.17 s | 13.61 s |
| Training process CPU time | 3.08 s | 11.02 s |
| Mean live per-junction inference time across evaluation runs | 37 µs | 895 µs |
| Mean of episode mean rewards | −0.146 | −0.115 |
| Sample SD of episode mean rewards | 0.031 | 0.033 |

PPO's training returns varied between approximately −0.170 and −0.065, and DQN's between −0.189 and −0.097. Neither sequence establishes convergence. PPO's higher mean training return did not consistently translate into faster ambulances or lower held-out civilian disruption. The live CPU inference measurement includes each framework's prediction overhead, and PPO inference is currently called separately for each junction.

Validation: **163 Python tests passed in 32.92 seconds**. The focused tests checked Gymnasium conformance, per-junction reward and mask parity, synchronized truncation and terminal observations, checkpoint reload, switching between PPO and DQN through the API, and the independent invalid-action fallback. Artifact checks verified matched episode seeds and checkpoint hashes, on-disk arrival schedules, CSV row counts, and learning-curve PNGs. The default rule and DQN paths worked with all optional PPO imports blocked. The isolated frontend TypeScript check passed for the inspector's algorithm labelling.
