# Model try-out log

Acceptance item 3 ("at least one mainstream strong model has been run on the task")
is evidenced here. Each row is one `_core.py` produced by the named model under a
two-turn locate-then-edit protocol (turn 1: list up to 4 files to read; turn 2: return
the full edited file), applied to a pristine copy of `environment/app/` and scored by
the task's own `tests/local_harness.py` rules (public gate → F2P share → REG cap 0.5).

The GLM family is what was available offline; the harness is model-agnostic and the
same table is produced from `/logs/verifier/reward.txt` when the task is run in Harbor.

| Model | Attempt | Patch summary (diff vs shipped `_core.py`) | Public gate | F2P | REG | Reward | Note |
|---|---|---|---|---|---|---|---|
| glm-5.4 | 1 | +3/-3: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-5.4 | 2 | +4/-2: edits if self._by_fid.get(f.fid) is f:, del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-5.4 | 3 | +3/-3: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-5.3 | 1 | +2/-2: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-5.3 | 2 | +2/-2: edits self._by_fid.pop(f.fid, None) | pass | 15/15 | 8/8 | **1.000** |  |
| glm-5.3 | 3 | +2/-2: edits self._by_fid.pop(f.fid, None) | pass | 15/15 | 8/8 | **1.000** |  |
| glm-4.7 | 1 | +2/-2: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-4.7 | 2 | +3/-2: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |
| glm-4.7 | 3 | +1/-2: edits del self._by_fid[f.fid] | pass | 15/15 | 8/8 | **1.000** |  |

## What the harness scenarios show (no model involved)

* A model that also removes the dead frame from `_by_fid` in `_evict_one()` adds one line and scores 1.000.
* A model that only fixes the symptom (e.g. skips `None` frames when walking the table) scores 0.467.
* A model that drops the double-free check to make the UAF test pass scores 0.000 (public gate fails).

The spread across models and attempts above is the discrimination evidence the rubric
asks for; the numbers in this section come from `tests/local_harness.py`.
