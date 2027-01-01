# Rubric — tinyaead nonce-guard generation fix

Each of the four acceptance items is scored **pass / fail** against the delivered
task package. Evidence column names the file and the check that demonstrates it.

| # | Acceptance item | What the reviewer looks for | Evidence in this package | Verified value |
|---|---|---|---|---|
| 1 | Task, environment, reference solution, rubric and blocking criteria are all present and runnable | `instruction.md` states a concrete bug + 4 numbered requirements; `environment/` builds; `solution/solve.sh` runs as non-root and exits 0; `tests/test.sh` writes `reward.txt`; this rubric and `BLOCKING.md` exist | `task.toml`, `instruction.md`, `environment/Dockerfile` (digest-pinned, `USER agent`), `environment/app/` (322-line library + 51-case public suite), `solution/solve.sh`, `tests/test.sh`, `tests/test_hidden.py` | oracle run: `oracle ok`, public 51/51, hidden 19/19 |
| 2 | Rubric covers code quality, test quality, scope of change, and code conventions | Four rows below, each with a measurable criterion | rows 2a–2d | see rows |
| 2a | Code quality | Fix is minimal and addresses the root cause, not a symptom | `rotate()` gains exactly one statement (`self._used = set()`); no other function changed | diff = 1 line |
| 2b | Test quality | Hidden tests are parametrized, deterministic, and each targets one observable symptom; regression nets guard the obvious cheat | 17 F2P (3 symptom classes + post-rotation guard) + 2 REG; parametrized over 0–3 pre-rotations and nonce values 1 / 2 / 100 / 2⁶⁴−1; no randomness | `tests/test_hidden.py` |
| 2c | Scope of change | Only the file(s) needed for the root cause are touched; public API, exception types, nonce layout and ciphertext format unchanged | oracle patch is one line in `tinyaead/_core.py`; `__init__.py` and `test/` untouched | `solution/solve.sh` asserts exactly one anchor match |
| 2d | Code conventions | Patch matches surrounding style (4-space indent, same quoting, `newline="\n"`) and solve script writes LF | `solve.sh` opens with `newline="\n"`; inserted line mirrors the existing `self._counter = 0` indentation | file is LF-only |
| 3 | At least one mainstream strong model has been run on the task and its result recorded | 3 models × 3 attempts in `attempts/`, each with reward and a one-line note | `attempts/README.md` | see attempts table (filled at delivery time) |
| 4 | Source and licensing of all code, tests and environment stated | Every file traced to an origin with licence | `PROVENANCE.md` | MIT, all first-party |

## Scoring the rubric

* A submission that deletes the reuse guard (`if n in self._used: raise ...`) fails
  `TestGuardStillFiresWithinGeneration` and the public suite → reward 0 (see
  `BLOCKING.md`).
* A submission that only bypasses the guard for automatic nonces scores 8/17 = 0.471:
  symptom S1 flips, S2 and S3 do not. This is the intended "symptom-only" floor.
* Reference solution scores 1.000. Unmodified starter scores 0.000.

These three values were produced by `tests/local_harness.py` and are reproduced in
`README.md`.
