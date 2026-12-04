# Final integration readiness

Verified on Windows on 4 December 2026, with Python 3.14.3, Node.js 24.14.1, npm 11.11.0 and Next.js 14.2.35. The verification covered the phase changes in the working tree on `codex/upgrade-audit`.

**Ready for a local academic demonstration and reproducible smoke evaluation.** The current checkout has a frontend type-check blocker from an unused untracked file, and the experiments are too small to support deployment or broad performance claims.

## Verification results

| Check | Observed outcome |
|---|---|
| Backend unit and integration suite | **165 passed in 37.83 s**. Covered authentication, revocation, bus loss, corridor safety, metric accounting, deterministic arrivals, schema and reward checks, policy masks, optional PPO and SUMO tests. |
| Frontend type check and production build | Passed in an isolated copy of the application, including the phase additions. Next.js generated 11 pages. The raw checkout type check reported seven pre-existing errors in the unused, untracked `web/lib/mock.ts`. The copy omitted it and the unused, untracked `web/lib/format.ts`. Neither working-tree file was edited. |
| Browser and REST integration | Verified the live simulator, incoming and neighboring junction telemetry, decision timeline, and actual benchmark rows on the research view. FastAPI was exercised for fixed-time, ordinary max-pressure, green wave, adaptive arbitration, DQN and PPO over 200 ticks each. |
| Emergency lifecycle | The recovery preset completed one emergency and reported 33.75 s mean junction recovery. The simultaneous preset completed both emergency trips. The deterministic arbitration fixture produced structured conflicts in equal-severity, unequal-severity and communication-loss runs. None of those smoke scenarios recorded conflicting greens. |
| RL inference and metadata | Loaded the bundled schema 1 NPZ, a fresh schema 2 NPZ, and a MaskablePPO ZIP. An explicit schema 1 load rejected the schema 2 checkpoint. REST returned a learned decision for both DQN and PPO. |
| Default dependency isolation | The custom API started and stepped a simulation with Gymnasium, PyTorch, SB3, SB3 Contrib, TraCI and sumolib imports blocked. |
| Optional SUMO pilot | Seed 42, 200 ticks, matched offered traffic. Fixed-time and green-wave travel were 74 and 51 s in the custom simulator, 139 and 76 s in SUMO. All four rows completed the ambulance trip with zero observed conflicting greens. |
| Quick benchmark | 44 runs, eleven arms, four case-seed pairs, one common arrival hash per pair, 34 completed and 10 unfinished emergency trips. Zero conflicting-green junction-ticks recorded. Verified 44 run records in both CSV and JSON, 44 trip rows, 418 aggregate rows and PNG signatures. A fresh rerun matched all 44 per-run records on every field other than measured runtime, training time and inference latency. |

REST uses HTTP polling and an in-process bus. Inspection is tied to real backend observations and completed decisions. PPO has no DQN Q-values. Mask reasons report feasibility and safety restrictions. The diagnostic reward reports the measured post-action components and does not establish causality.

## Integration corrections

- Dispatcher authorization survives a rejected request claiming an already authorized ambulance identifier. The dedicated revocation path still removes authorization.
- Legacy junction revocation clears an uncommitted reservation and rejects older ETA messages for the revoked request. A committed hold still exits through recovery.
- Simulation mutations and inspector reads resolve the current engine within the server lock. A successful policy or scenario replacement closes the previous simulator.
- A failed live web mutation surfaces an error. Route display prefers the current ambulance's latest route notice and computes progress from its observed link and offset. The old one-seed landing figure is labelled as historical.
- The Python requirements now declare HTTPX, which the API test suite imports directly.

## Interpretation and remaining issues

The functional custom simulator, fixed-time and ordinary max-pressure, rule-based priority, DQN and the inspector are implemented. Adaptive arbitration is available for the custom rule-based path. Optional MaskablePPO and the fixed-time/green-wave SUMO pilot are experimental. Learned-policy SUMO integration, operational security, validated emergency triage, real-world calibration and field deployment remain deferred.

The web map uses demo-grid geometry and illustrates one emergency vehicle at a time. Use the REST inspector and arbitration output for multiple emergency vehicles or alternate network sizes. The quick benchmark uses one training initialization per learned arm and two evaluation seeds. Longer runs and more training seeds are needed for comparative claims. See [limitations](LIMITATIONS_AND_FUTURE_WORK.md) for details.

## Reproduce

Use [setup](SETUP.md) to install the default dependencies and the [PPO](PPO.md) and [SUMO](SUMO.md) instructions for optional checks. The example outputs use fresh directories. The default quick command omits PPO unless it is explicitly selected.

```text
python -m pytest -q -p no:cacheprovider
python -m clearpath.scenarios.benchmark quick --output experiments/final-repeat --arms fixed_time max_pressure full_clearpath no_congestion_routing no_green_wave_coordination bundled_dqn dqn_revised dqn_legacy_reward dqn_no_neighbors dqn_no_civilian_delay ppo_maskable
python -m clearpath.scenarios.benchmark report --output experiments/final-repeat
python -m clearpath.scenarios.compare_arbitration --seeds 17 --ticks 140 --output experiments/final-repeat-conflict/arbitration.json
python -m clearpath.scenarios.run_sumo_pilot --backend both --seeds 42 --ticks 200 --output experiments/final-repeat-sumo/paired.json
```

From `web/`, use `npm ci`, `npm run typecheck` and `npm run build`. On PowerShell use `npm.cmd` if script execution policy blocks `npm.ps1`. If the extra untracked drafts are present, reproduce the application build in a scratch copy that excludes those two files. The [demonstration](PRESENTATION_GUIDE.md#repeatable-demonstration) provides the REST sequence and inspector checks. Set `CLEARPATH_BENCHMARK_DIR` to the generated directory before starting the API.

## Attribution and repository hygiene

CLEAR_PATH is MIT licensed. SUMO-RL's lane observations and waiting-based rewards were conceptual references. CLEAR_PATH uses its own encoders, reward bookkeeping, controllers and runner. The optional SUMO adapter drives the installed executor via TraCI. SUMO's published licensing is EPL-2.0 with GPL-2.0-or-later as a secondary option. Keep notices with any distributed upstream code or binaries. [CLEAR_PATH license](../LICENSE), [SUMO-RL license](https://github.com/LucasAlegre/sumo-rl/blob/main/LICENSE), [Eclipse SUMO licensing](https://eclipse.dev/sumo/docs/Downloads.html#note_on_licensing).

Gymnasium, Stable-Baselines3 and SB3 Contrib use MIT. PyTorch has a BSD-style license and bundled third-party notices. The Python stack also uses BSD, MIT, Apache and PSF-style licenses. Next.js, React and Three.js declare MIT in their installed manifests. The Node lockfile fixes the frontend dependency versions. A redistributed environment or bundle should retain the applicable package notices. This was an attribution and direct-dependency review. [Gymnasium](https://github.com/Farama-Foundation/Gymnasium/blob/main/LICENSE), [SB3](https://github.com/DLR-RM/stable-baselines3/blob/master/LICENSE), [SB3 Contrib](https://github.com/Stable-Baselines-Team/stable-baselines3-contrib/blob/master/LICENSE), [PyTorch](https://github.com/pytorch/pytorch/blob/main/LICENSE).

The tracked-file and diff review found no package caches, run logs, generated experiment directories or provider/private-key patterns in the checked scope. The expected example environment file is tracked. The development HMAC value is public by design. Local benchmark files are ignored, and the bundled legacy model and small selected schema 2 reference artifacts have explicit roles. The upgrades remain working-tree changes. Confirm intended new files when preparing a commit. This review did not include a full Git-history secret scan or a complete transitive license inventory.
