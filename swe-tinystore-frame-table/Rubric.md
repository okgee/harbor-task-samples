# Rubric — tinystore frame-table unlink fix

Each of the four acceptance items is scored **pass / fail** against the delivered
task package. Evidence column names the file and the check that demonstrates it.

| # | Acceptance item | What the reviewer looks for | Evidence in this package | Verified value |
|---|---|---|---|---|
| 1 | Task, environment, reference solution, rubric and blocking criteria are all present and runnable | `instruction.md` states a concrete bug + 5 numbered requirements; `environment/` builds; `solution/solve.sh` runs as non-root and exits 0; `tests/test.sh` writes `reward.txt`; this rubric and `BLOCKING.md` exist | `task.toml`, `instruction.md`, `environment/Dockerfile` (digest-pinned, `USER agent`), `environment/app/` (library + 34-case public suite), `solution/solve.sh`, `tests/test.sh`, `tests/test_hidden.py` | oracle run: `oracle ok`, public 34/34, hidden 23/23 |
| 2 | Rubric covers code quality, test quality, scope of change, and code conventions | Four rows below, each with a measurable criterion | rows 2a–2d | see rows |
| 2a | Code quality | Fix is minimal and addresses the root cause (the unlink), not the symptom site (`checkpoint`) | `_evict_one()` gains exactly one statement (`self._by_fid.pop(f.fid, None)`); `checkpoint()` untouched | diff = 1 line |
| 2b | Test quality | Hidden tests are parametrized, deterministic, each targets one observable symptom; regression nets guard the obvious cheats | 15 F2P (checkpoint/close ×7, frame-table consistency ×8) + 8 REG; parametrized over 1–3 evictions; no randomness | `tests/test_hidden.py` |
| 2c | Scope of change | Only the file needed for the root cause is touched; public API, exception types, WAL format unchanged | oracle patch is one line in `tinystore/_core.py`; `__init__.py` and `test/` untouched | `solution/solve.sh` asserts exactly one anchor match |
| 2d | Code conventions | Patch matches surrounding style (4-space indent, same quoting, `newline="\n"`) and solve script writes LF | `solve.sh` opens with `newline="\n"`; inserted line mirrors existing `del self._lru[pid]` indentation | file is LF-only |
| 3 | At least one mainstream strong model has been run on the task and its result recorded | 3 models × 3 attempts in `attempts/`, each with reward and a one-line note | `attempts/README.md` | see attempts table (filled at delivery time) |
| 4 | Source and licensing of all code, tests and environment stated | Every file traced to an origin with licence | `PROVENANCE.md` | MIT, all first-party |

## Scoring the rubric

* A submission that makes `checkpoint()` skip dead frames (symptom S1 only) scores
  7/15 = 0.467: the frame table still leaks and `frame_table_pages()` still shows
  duplicates. This is the intended "symptom-only" floor.
* A submission that removes the heap identity check scores 0 (public suite fails on
  `test_stale_frame_check_raises_uaf`).
* Reference solution scores 1.000. Unmodified starter scores 0.000.

These values were produced by `tests/local_harness.py` and are reproduced in
`README.md`.
