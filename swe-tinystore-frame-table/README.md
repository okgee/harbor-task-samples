# tinystore — checkpoint crashes after an eviction (stale frame-table entry)

Harbor task package. Category `swe-bench` (Security Patching form), difficulty
`medium`. Pure Python, no network, no third-party runtime dependencies (only
`pytest` in the image).

## What the agent sees

`environment/app/` — a page cache in the shape of an embedded storage engine's
buffer manager (`tinystore/_core.py`) plus a 34-case public suite that is **green
on the shipped code**. `instruction.md` gives a 7-line failing transcript
(`checkpoint()` after `evict()` raises `UseAfterFreeError: frame 3 (page 1) was
freed`) and five numbered requirements.

## The bug

`PageCache._evict_one()` removes the victim from the LRU list and frees its frame,
but never removes it from the frame table (`_by_fid`). Frame ids are reused FIFO,
so the dead entry survives until its id is recycled. `checkpoint()` and `close()`
walk the frame table and hit the dead frame (S1); the same page appears twice in
`frame_table_pages()` after a re-read (S2); `len(_by_fid)` exceeds `len(cache)`
after every eviction (S3). Root cause is one missing statement; the oracle adds
`self._by_fid.pop(f.fid, None)` to `_evict_one()`.

## Verification

`tests/test.sh` runs the public suite as a gate, then a 23-case hidden module.

* **15 fail-to-pass** cases (checkpoint/close after evict ×7, frame-table
  consistency ×8) decide the score.
* **8 regression nets** (eviction order, pinned skip, `DoubleFreeError`,
  `UseAfterFreeError`, `PinLeakError`, WAL on dirty eviction, capacity-eviction
  consistency ×2) pass before and after; failing them caps the reward at 0.5.

Rewards measured locally with `tests/local_harness.py` (Python 3.12.9, pytest 8.3.4):

| Scenario | Public gate | F2P | REG | Reward |
|---|---|---|---|---|
| Oracle (`solution/solve.sh`) | green | 15/15 | 8/8 | **1.000** |
| Unmodified starter (NOP) | green | 0/15 | 8/8 | **0.000** |
| `checkpoint()` skips dead frames (symptom S1 only) | green | 7/15 | 8/8 | 0.467 |
| Remove heap identity check | FAIL (`test_stale_frame_check_raises_uaf`) | 2/15 | 7/8 | 0.000 |

Hidden-module split on the shipped code was confirmed directly: exactly 15 FAILED +
8 PASSED.

## Layout

```
task.toml                      independent/tinystore-frame-table-unlink, medium, no-network
instruction.md                 bug report + 5 requirements + what is verified
Rubric.md                      4 acceptance items, each with file-level evidence
BLOCKING.md                    8 mechanical blocking criteria + accepted alternatives
PROVENANCE.md                  per-file origin + licence
environment/Dockerfile         python:3.12-slim (digest-pinned), pytest 8.3.4, non-root `agent`
environment/app/tinystore/     the library (buggy on purpose)
environment/app/test/          34-case public suite (green on shipped code)
solution/solve.sh              one-line oracle patch + public suite + smoke asserts
tests/test.sh                  verifier: gate → F2P → regression cap → reward.txt
tests/test_hidden.py           23 hidden cases
tests/local_harness.py         local 4-scenario replay (not shipped)
attempts/README.md             model try-out log (filled at delivery)
```

## Reproduce locally

```bash
# from the task root, with `python` on PATH (Python ≥ 3.10)
python tests/local_harness.py
```

Expected last line: `ALL HARNESS ASSERTIONS PASSED`.

## Known limitations

* The heap is a Python dict and "use-after-free" is an explicit exception, not
  real memory unsafety. The task is about the unlink omission, not about memory
  safety in general.
* `tests/local_harness.py` is a development aid and is not executed inside the
  verifier container.
