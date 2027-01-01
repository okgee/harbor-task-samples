# Provenance — tinystore frame-table unlink fix

Every file in this package is first-party and was written for this task. No
third-party source code is included.

| File | Origin | Licence | Notes |
|---|---|---|---|
| `environment/app/tinystore/_core.py` | Written for this task (2026-01-01) | MIT (`environment/app/LICENSE`) | Pure-Python page cache with LRU, pinning, frame table, simulated heap and WAL. The shape follows the classic buffer-manager description (LRU list + hash table + pin count) as taught in database-engine textbooks; no code copied from SQLite, PostgreSQL, LevelDB or any other project. The frame-table unlink omission in `_evict_one()` is deliberate and is the subject of the task. |
| `environment/app/tinystore/__init__.py` | Written for this task | MIT | Re-exports the public API. |
| `environment/app/test/test_public.py` | Written for this task | MIT | 34 cases, all original. |
| `tests/test_hidden.py` | Written for this task | MIT | 23 cases (15 fail-to-pass + 8 regression nets). Original. |
| `tests/test.sh` | Written for this task, pattern after the Harbor SWE-bench template used in `datetimerange-contains-boundary` | MIT | Public gate → F2P fraction → regression-net cap. |
| `tests/local_harness.py` | Written for this task | MIT | Local replay of `test.sh` scoring across 4 patch scenarios. Not shipped into the container. |
| `solution/solve.sh` | Written for this task | MIT | One-statement oracle patch + public suite + smoke asserts. |
| `instruction.md`, `Rubric.md`, `BLOCKING.md`, `README.md`, `task.toml`, `environment/Dockerfile`, `environment/app/LICENSE` | Written for this task | MIT | — |
| Base image `python:3.12-slim@sha256:df5f432…` | Docker Official Image (Python Software Foundation licence) | Docker Official Image licence | Digest pinned; same digest as the 24-task Harbor portfolio. |
| `pytest==8.3.4` | pytest-dev (MIT) | MIT | Installed via pip at build time; no vendored copy. |

## What is *not* included

No third-party test suites, no copied issue text from public repositories, no
customer data. The bug report in `instruction.md` is a fictional but realistic
transcript generated from the shipped code's actual behaviour. The "heap" is a
Python dict; no real memory unsafety is involved.
