# tinystore: checkpoint crashes after an eviction (stale frame-table entry)

## Background

`tinystore` is a small, dependency-free page cache in the shape of an embedded
storage engine's buffer manager. `PageCache` holds a fixed pool of frames
(`capacity`, default 8), keeps them in an LRU list keyed by page id, and also
indexes them in a **frame table** keyed by frame id — the structure a checkpoint
walks when it flushes dirty pages. `get(page_id)` returns a pinned frame; `unpin`
releases it; `evict()` picks the least-recently-used unpinned frame, writes it
back if dirty, and returns it to the heap. The heap is simulated: `free` removes
the frame, and any later touch raises `UseAfterFreeError` — same shape as a real
use-after-free, deterministic, no unsafe memory.

The public suite (`test/test_public.py`, 34 cases) is green on the shipped code.
It covers the WAL, pin/unpin, LRU order, eviction of pinned vs unpinned frames,
and checkpoint **when nothing has been evicted**. It does not exercise checkpoint
or close after an eviction.

## The report

A user runs a 4-frame cache, writes three pages, manually evicts one, and the
next checkpoint kills the process:

```
$ python -c "
from tinystore import PageCache
c = PageCache(frames=4)
c.write(1, 0, b'a'); c.write(2, 0, b'b'); c.write(3, 0, b'c')
c.evict()
c.checkpoint()
"
Traceback (most recent call last):
  File "<string>", line 5, in <module>
tinystore._core.UseAfterFreeError: frame 3 (page 1) was freed
```

Nothing in the user's code touches page 1 after the eviction. Two follow-up
observations from the same user:

* after evicting page 1 and reading it back, `frame_table_pages()` returns
  `[1, 1, 2, 3]` — the same page appears twice in the frame table;
* `len(cache._by_fid)` is one larger than `len(cache)` after every eviction,
  and only drops again once the frame id has been recycled by a later read.

## Your task

Find the root cause in `tinystore/_core.py` and fix it with the smallest change
that keeps the frame table consistent with the LRU list. You must:

1. Make `checkpoint()` and `close()` succeed after an eviction (manual or
   capacity-triggered) and flush exactly the pages that are still cached.
2. Make `frame_table_pages()` list each cached page exactly once after an
   evicted page is read back.
3. Keep `len(_by_fid) == len(cache)` after any sequence of evictions.
4. **Keep** every existing contract: eviction order, pinned frames are never
   evicted, `DoubleFreeError` and `UseAfterFreeError` are still raised on the
   heap, `PinLeakError` at close, dirty evictions still log to the WAL.
5. Keep the public suite green.

Do not change any public signature, the exception types, or the WAL record
format. Do not edit anything under `test/`.

## How it is verified

The verifier runs the public suite as a gate (any failure → reward 0) and then a
hidden module of 23 cases: 15 fail-to-pass cases across the three symptoms, and
8 regression nets (eviction order, pinned skip, heap checks, pin-leak, WAL on
dirty eviction, capacity-eviction consistency). Score = fraction of the 15
fail-to-pass cases that pass. A patch that only makes `checkpoint()` skip dead
frames scores 7/15 = 0.467 (the table still leaks). A patch that removes the
heap identity check fails the public suite and scores 0.

Reference difficulty: the fix is one line in `_evict_one()`. The report points
at `checkpoint()`, which is innocent; the real unlink omission is one function
away, and the FIFO frame-id reuse is what makes it surface intermittently.
