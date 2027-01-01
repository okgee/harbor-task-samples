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
| `orchard-lines` | medium / browser-game (Canvas 2D match-3) | **18** 项，PASS / 总项 = reward | **1.0** | 0 | glm-5.4 **3/3** · glm-5.3 **1/3** · glm-4.7 **3/3** |
| [ridge-watch](ridge-watch/) | fixed-path tower defense, 16x10 serpentine lane, 4 tower archetypes, 5 enemy types, 12-wave table, upgrade economy | 22 | 1.0 / 0 | glm-5.4 3/3 · glm-5.3 2/3 · glm-4.7 1/3 |
| [kiln-breaker](kiln-breaker/) | breakout on a 13x8 brick field, 6 brick types (multi-hit / armour / bomb / drop), 6 power-ups with timers, paddle english, speed ramp, engine autopilot | 26 | 1.0 / 0 | glm-5.4 2/3 · glm-5.3 3/3 · glm-4.7 2/3 |
| [garden-snake](garden-snake/) | grid snake on a 24x18 board, 6 food kinds (apple / golden / slow / shrink / ghost / life), combo window in seconds, speed ramp every 5 apples, 3 lives + wall-free respawn, 3 obstacle layouts, seeded determinism, `food` / `special` QA hooks | 22 | 1.0 / 0 | glm-5.4 3/3 · glm-5.3 2/3 · glm-4.7 3/3 (expert tier as ordered; both pre- and post-tightening passes scored 1.0 on every valid run — see PROVENANCE) |
| [card-duel](card-duel/) | 1v1 card battle, 14 cards (8 units / 6 spells), 30-card seeded decks, taunt / charge / on-death with a cascading death queue, four spell target classes, simultaneous combat, mana ramp, escalating fatigue, hand burn, deterministic priority AI, `give` / `summon` / `set` QA hooks | 35 | 1.0 / 0 | glm-5.4 2/3 · glm-5.3 2/3 · glm-4.7 3/3 (both misses are implementation errors under unambiguous rules — see `card-duel/attempts/README.md`) |

`container-results.json` in this repo is the raw artifact from that CI run (`tasks.<name>.oracle` / `.nop`).

## Layout

```
threejs-dungeon-run
threejs-block-stacker
threejs-room-layout
orchard-lines             # Canvas 2D match-3 (no three.js); oracle/NOP/model numbers measured locally, see its README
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

`attempts/README.md` in each folder is the filled model try-out log (glm-5.4 / glm-5.3 / glm-4.7 × 3 attempts; each row is one `_core.py` produced under a two-turn locate-then-edit protocol and scored by the harness rules). Both one-line bug-fix tasks saturate across models (18/18 = 1.0 — the form rewards finding the line); their discrimination evidence is the four harness scenarios above.

## Canvas 2D match-3 sample (`orchard-lines`)

A complete "Visual Coding" task in the same shape: an original client brief with numbered rules (R1–R18) and two revision rounds, code-generated reference tile sketches (`assets/`, CC0, `tools/gen_assets.py --check` reproduces every SHA-256), a runnable reference build (`app/`, open `index.html` from `file://`), a starter whose `engine.js` leaves six functions as TODOs, a reference solve, and an 18-checkpoint Playwright verifier. The verifier re-implements the match-3 rules in Python so the grading never trusts the solver's own `findMatches`; a starter that returns an empty board fails closed with reward 0. Numbers (oracle 1.0 / NOP 0 / invariants 22/22 / glm-5.4 3/3 · glm-5.3 1/3 · glm-4.7 3/3) were measured on the author's machine with the commands in `orchard-lines/README.md`; raw model responses are kept under `orchard-lines/attempts/`.

## Canvas 2D breakout sample (`kiln-breaker`)

Same shape, expert difficulty: 13x8 brick field, six brick types, six power-ups, a speed ramp every 8 bricks, hit-position paddle english (`-90° + hit × 60°`), sub-stepped ball integration, and an engine-level **autopilot** so the verifier can clear a level in ~30 s (a per-step `evaluate` loop would take 5+ minutes). 26 checkpoints; the verifier recomputes every angle and speed from its own tables. Numbers (oracle 1.0 / NOP 0 / invariants 31/31 / glm-5.4 2/3 · glm-5.3 3/3 · glm-4.7 2/3 — the glm-5.4 miss is an 8° english error on checks 05/06) were measured with the commands in `kiln-breaker/README.md`; raw model responses under `kiln-breaker/attempts/`.

## Canvas 2D snake sample (`garden-snake`)

Same shape, **expert tier as ordered** (measurement note below): 24x18 grid, six food kinds, a combo window measured in seconds rather than ticks, a speed ramp every 5 apples, three lives with an immediate move to a wall-free respawn row followed by a 1 s pause, three obstacle layouts, and `food` / `special` QA hooks so combo and power-up checks are deterministic instead of waiting on the RNG. 22 checkpoints; the verifier recomputes every head position, score and respawn length from its own tables. An earlier instruction spelled out each boundary rule (tail-cell safety, accumulator epsilon, queue bound, respawn formula) and every valid frontier run scored 1.0; the instruction was reduced to observable phenomena and the verifier left unchanged, and the result was the same — the two failures that surfaced in between (checkpoint 08 length off by one, checkpoint 15 respawn timing) were specification ambiguity, fixed in R13 and by accepting both legal eat-timing orders. Numbers (oracle 1.0 / NOP 0 / invariants 33/33 / glm-5.4 3/3 · glm-5.3 2/3 · glm-4.7 3/3) were measured with the commands in `garden-snake/README.md`; raw model responses under `garden-snake/attempts/` and the pre-tightening baseline under `garden-snake/attempts-v1-baseline/`.

## Canvas 2D card-battle sample (`card-duel`)

Same shape, medium difficulty, and the first sample whose engine is **action-driven rather than tick-driven**: `window.__act(action)` is synchronous, so every check is one deterministic action sequence. 14 cards, 30-card seeded decks, taunt / charge / on-death, four spell target classes with distinct error codes, simultaneous combat, a pending-queue death cascade (an on-death effect that kills another unit fires that unit's on-death too), mana ramp, escalating fatigue, hand burn, and a priority AI that must go through the same `play()` / `attack()` as the player. The verifier builds exact positions with `give` / `summon` / `set` QA hooks instead of waiting on the shuffle, recomputes every cost / attack / health / mana / fatigue number from its own card table, and performs one real mouse click (End turn, with canvas scaling applied) plus one real keypress (R). 35 checkpoints. Numbers (oracle 1.0 / NOP 0 / invariants 19/19 over 60 seeds × whole-state invariants after every action / glm-5.4 2/3 · glm-5.3 2/3 · glm-4.7 3/3) were measured with the commands in `card-duel/README.md`. The two misses were read from the written engines: one pushed deck id strings into the hand without instantiating (renderer crash, fail-closed), one hard-coded `attacksLeft = 0` in `summon` so charge never attacked — implementation errors, not specification ambiguity. Raw model responses under `card-duel/attempts/`.

## License

Task source in this repository is released under the Apache-2.0 license. `three.min.js` is MIT-licensed (three.js, r158) and vendored unchanged for offline execution.
