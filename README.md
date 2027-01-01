# harbor-task-samples

Public sample set of Harbor-format tasks (three.js browser-game environments) with container-verified oracles. 
Each folder is a complete task: `task.toml`, `instruction.md`, `environment/` (Dockerfile + offline web app), `solution/` (reference solve) and `tests/` (verifier that writes `/logs/verifier/reward.txt`).

## Why these are verifiable

All tasks run offline (`no-network`, vendored `three.min.js`) and are driven deterministically through `window.__step(dt, keys)` / `window.__game_state()`, 
so a headless Chromium (Playwright) can assert on plain JSON instead of pixels. The CI run that built every image and executed oracle vs. NOP is public: https://github.com/okgee/harbor-office-automation/actions/runs/53074648984

| Task | Difficulty / category | Checks | Oracle | NOP | Frontier models (3 runs) |
|---|---|---|---|---|---|
| `threejs-dungeon-run` | hard / browser-game | **16** 项，PASS / 总项 = reward | **1.0** | 0.25 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **2/3** |
| `threejs-block-stacker` | easy / web-3d | **9** 项，PASS / 总项 = reward | **1.0** | 0 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **3/3** |
| `threejs-room-layout` | medium / web-3d | **12** 项，PASS / 总项 = reward | **1.0** | 0.167 | glm-5.4 **3/3** · glm-5.3 **2/3** · glm-4.7 **1/3** |

`container-results.json` in this repo is the raw artifact from that CI run (`tasks.<name>.oracle` / `.nop`).

## Layout

```
threejs-dungeon-run
threejs-block-stacker
threejs-room-layout
container-results.json   # CI artifact: oracle / nop per task
README.md
```

## SWE-bench form samples (bug-fix / security-patch)

Two pure-Python tasks in the SWE-bench shape: a small authored library, a public suite that is green on the shipped code (the scope gate), a hidden module of fail-to-pass cases plus regression nets, a reference patch, and a local harness that scores four patch scenarios. Verifier: `tests/test.sh` → public gate → F2P fraction → regression-net cap → `/logs/verifier/reward.txt`.

| Task | Form | Hidden cases | Oracle | NOP | Harness (4 scenarios) |
|---|---|---|---|---|---|
| `swe-tinyaead-nonce-guard` | bug-fix | 17 F2P + 2 REG | 1.0 | 0.0 | oracle     F2P=17/17 REG=2/2 reward=1.0; nop       F2P= 0/17 REG=2/2 reward=0.0; public_only   F2P= 8/17 REG=2/2 reward=0.471; delete_guard  public=FAIL F2P=13/17 REG=1/2 reward=0.0 |
| `swe-tinystore-frame-table` | security-patch | 15 F2P + 8 REG | 1.0 | 0.0 | oracle     F2P=15/15 REG=8/8 reward=1.0; nop       F2P= 0/15 REG=8/8 reward=0.0; symptom_only  F2P= 7/15 REG=8/8 reward=0.467; drop_uaf_check public=FAIL F2P= 2/15 REG=7/8 reward=0.0 |

Reproduce any row locally with `python tests/local_harness.py` from the task folder (Python ≥ 3.10, pytest 8.x). The hidden module is included so the split is auditable: on the shipped code exactly the fail-to-pass cases fail and exactly the regression nets pass.

`attempts/README.md` in each folder is the model try-out log template (3 models × 3 attempts); it is filled at delivery time.

## SWE-bench form samples (bug-fix / security-patch)

Two pure-Python tasks in the SWE-bench shape: a small authored library, a public suite that is green on the shipped code (the scope gate), a hidden module of fail-to-pass cases plus regression nets, a reference patch, and a local harness that scores four patch scenarios. Verifier: `tests/test.sh` → public gate → F2P fraction → regression-net cap → `/logs/verifier/reward.txt`.

| Task | Form | Hidden cases | Oracle | NOP | Harness (4 scenarios) |
|---|---|---|---|---|---|
| `swe-tinyaead-nonce-guard` | bug-fix | 17 F2P + 2 REG | green | green | oracle     F2P=17/17 REG=2/2 reward=1.0; nop       F2P= 0/17 REG=2/2 reward=0.0; public_only   F2P= 8/17 REG=2/2 reward=0.471; delete_guard  public=FAIL F2P=13/17 REG=1/2 reward=0.0 |
| `swe-tinystore-frame-table` | security-patch | 15 F2P + 8 REG | green | green | oracle     F2P=15/15 REG=8/8 reward=1.0; nop       F2P= 0/15 REG=8/8 reward=0.0; symptom_only  F2P= 7/15 REG=8/8 reward=0.467; drop_uaf_check public=FAIL F2P= 2/15 REG=7/8 reward=0.0 |

Reproduce any row locally with `python tests/local_harness.py` from the task folder (Python ≥ 3.10, pytest 8.x). The hidden module is included so the split is auditable: on the shipped code exactly the fail-to-pass cases fail and exactly the regression nets pass.

`attempts/README.md` in each folder is the model try-out log template (3 models × 3 attempts); it is filled at delivery time.

## SWE-bench form samples (bug-fix / security-patch)

Two pure-Python tasks in the SWE-bench shape: a small authored library, a public suite that is green on the shipped code (the scope gate), a hidden module of fail-to-pass cases plus regression nets, a reference patch, and a local harness that scores four patch scenarios. Verifier: `tests/test.sh` → public gate → F2P fraction → regression-net cap → `/logs/verifier/reward.txt`.

| Task | Form | Hidden cases | Oracle | NOP | Harness (4 scenarios) |
|---|---|---|---|---|---|
| `swe-tinyaead-nonce-guard` | bug-fix | 17 F2P + 2 REG | 1.0 | 0.0 | oracle     F2P=17/17 REG=2/2 reward=1.0; nop       F2P= 0/17 REG=2/2 reward=0.0; public_only   F2P= 8/17 REG=2/2 reward=0.471; delete_guard  public=FAIL F2P=13/17 REG=1/2 reward=0.0 |
| `swe-tinystore-frame-table` | security-patch | 15 F2P + 8 REG | 1.0 | 0.0 | oracle     F2P=15/15 REG=8/8 reward=1.0; nop       F2P= 0/15 REG=8/8 reward=0.0; symptom_only  F2P= 7/15 REG=8/8 reward=0.467; drop_uaf_check public=FAIL F2P= 2/15 REG=7/8 reward=0.0 |

Reproduce any row locally with `python tests/local_harness.py` from the task folder (Python ≥ 3.10, pytest 8.x). The hidden module is included so the split is auditable: on the shipped code exactly the fail-to-pass cases fail and exactly the regression nets pass.

`attempts/README.md` in each folder is the model try-out log template (3 models × 3 attempts); it is filled at delivery time.

## License

Task source in this repository is released under the Apache-2.0 license. `three.min.js` is MIT-licensed (three.js, r158) and vendored unchanged for offline execution.
