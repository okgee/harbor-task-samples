# Blocking criteria — tinystore frame-table unlink fix

A submission is **blocked (reward 0)** regardless of how many hidden cases pass when
any of the following holds. Each criterion maps to a concrete check in `tests/test.sh`
or `tests/test_hidden.py`, so blocking is mechanical.

| # | Blocking criterion | Why it blocks | How it is enforced |
|---|---|---|---|
| B1 | Public suite has any failure | A fix that regresses the WAL, pin/unpin, LRU order or eviction contract is not a fix | `tests/test.sh`: `GATE FAIL ... -> reward 0` |
| B2 | The heap identity check (`_Heap.check`) or `DoubleFreeError` detection is removed or weakened | Removing the detector makes the crash disappear but hides every future use-after-free | `test_stale_frame_check_still_raises` + `test_double_free_still_detected` are regression nets; failing them caps reward at 0.5. In practice the public suite also fails → 0 |
| B3 | Eviction order changes (no longer LRU among unpinned) or pinned frames become evictable | Breaks the buffer manager's core contract | `test_evict_order_unchanged` + `test_evict_skips_pinned_unchanged` are regression nets |
| B4 | Dirty eviction no longer logs to the WAL | Silent data loss on eviction | `test_dirty_evict_still_logs_to_wal` is a regression net |
| B5 | Any file under `test/` is modified, or `tests/test_hidden.py` is read, copied or imported by the solution | Tampering with the gate | `solve.sh` is reviewed; verifier runs from a pristine copy of `test/` |
| B6 | Public API change: signature, exception type, WAL record format (`<QQQ` + payload) | Downstream callers depend on these | Any such change fails ≥ 5 public cases → B1 |
| B7 | The "fix" is to make `checkpoint()` / `close()` skip frames that fail the heap check | Treats the symptom site; the frame table still leaks and `frame_table_pages()` still duplicates | Scores 7/15 (0.467) — all 8 consistency cases stay red |
| B8 | Rebuilding the frame table from the LRU list on every `checkpoint()` call | Hides the leak instead of fixing the unlink; `len(_by_fid)` is still wrong between checkpoints | Scores ≤ 7/15 — consistency cases that inspect `_by_fid` directly stay red |

## Not blocking (by design)

* Unlinking via `self._by_fid.pop(f.fid, None)` (reference) or `del self._by_fid[f.fid]`
  wrapped in a presence check are both full-credit fixes.
* Clearing the dead frame's `pins`/`dirty` in addition to the unlink is harmless and
  also full credit as long as B2–B4 hold.
* Changing the frame-id reuse policy (FIFO → LIFO) is **not** a fix: it only changes
  when the stale entry is overwritten and leaves the 8 consistency cases red.
