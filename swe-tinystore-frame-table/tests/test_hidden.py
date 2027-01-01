"""Hidden verifier module for tinystore (copied in only by the verifier).

Every F2P case fails on the shipped buggy ``_core.py`` and passes after the
frame-table unlink fix.  Cases are parametrized so the score is a clean fraction.

Bug being verified: ``PageCache._evict_one()`` removes the victim from the LRU
list and frees its frame, but never removes it from the frame table
(``_by_fid``).  Because frame ids are reused FIFO, the dead entry survives until
its id is recycled, so:

  S1  ``checkpoint()`` / ``close()`` walk the frame table, hit the dead frame
      and raise ``UseAfterFreeError``;
  S2  the same page id appears twice in ``frame_table_pages()`` after the page
      is re-read following an eviction;
  S3  ``len(_by_fid)`` exceeds ``len(_lru)`` (the frame table leaks one entry
      per eviction until ids are recycled).

Fix: one line in ``_evict_one`` — ``self._by_fid.pop(f.fid, None)``.
"""

import pytest

from tinystore import (
    DoubleFreeError,
    PageCache,
    PinLeakError,
    UseAfterFreeError,
)


def table_size(c: PageCache) -> int:
    return len(c._by_fid)


# --------------------------------------------------------------------------- #
# S1 — checkpoint / close after an eviction
# --------------------------------------------------------------------------- #

class TestCheckpointAfterEvict:
    def test_checkpoint_after_manual_evict(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b"); c.write(3, 0, b"c")
        c.evict()                                   # page 1 out of LRU
        assert c.checkpoint() == 2                  # must not raise

    def test_close_after_manual_evict(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b")
        c.evict()
        c.close()                                   # must not raise

    @pytest.mark.parametrize("evictions", [1, 2, 3])
    def test_checkpoint_after_n_evictions(self, evictions):
        c = PageCache(frames=6)
        for p in range(1, 6):
            c.write(p, 0, b"x")
        for _ in range(evictions):
            c.evict()
        assert c.checkpoint() == 5 - evictions

    def test_checkpoint_after_n_evictions_then_reread(self):
        c = PageCache(frames=6)
        for p in range(1, 6):
            c.write(p, 0, b"x")
        for _ in range(2):
            c.evict()
        c.write(1, 0, b"x")        # reread one evicted page: new fid, stale entry stays
        assert c.checkpoint() == 4

    def test_read_after_evict_then_checkpoint(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"old")
        c.evict()
        c.write(1, 0, b"new")
        assert c.read(1, 0, 3) == b"new"
        c.checkpoint()
        assert c.read(1, 0, 3) == b"new"


# --------------------------------------------------------------------------- #
# S2 — frame table consistency
# --------------------------------------------------------------------------- #

class TestFrameTableConsistency:
    def test_no_duplicate_page_after_reread(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b"); c.write(3, 0, b"c")
        c.evict()                 # page 1 evicted
        c.write(1, 0, b"z")      # page 1 re-read: new frame
        assert c.frame_table_pages() == [1, 2, 3]

    def test_table_size_equals_lru_after_evict(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.write(p, 0, b"x")
        c.evict()
        assert table_size(c) == len(c)

    def test_table_size_equals_lru_after_reread(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.write(p, 0, b"x")
        c.evict()
        c.write(1, 0, b"x")
        assert table_size(c) == len(c)

    @pytest.mark.parametrize("evictions", [1, 2, 3])
    def test_table_size_after_n_evictions(self, evictions):
        c = PageCache(frames=8)
        for p in range(1, 6):
            c.write(p, 0, b"x")
        for _ in range(evictions):
            c.evict()
        assert table_size(c) == 5 - evictions

    def test_table_pages_subset_of_lru_after_evict(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3, 4):
            c.write(p, 0, b"x")
        c.evict(); c.evict()
        assert set(c.frame_table_pages()) <= set(c.lru_order())

    def test_evicted_page_absent_from_table(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b")
        victim = c.evict()
        assert victim == 1
        assert 1 not in c.frame_table_pages()


# --------------------------------------------------------------------------- #
# Regression nets — must hold before and after
# --------------------------------------------------------------------------- #

class TestRegressionNets:
    def test_evict_order_unchanged(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.write(p, 0, b"x")
        assert [c.evict(), c.evict()] == [1, 2]

    def test_evict_skips_pinned_unchanged(self):
        c = PageCache(frames=4)
        c.get(1)
        c.write(2, 0, b"x")
        assert c.evict() == 2
        assert c.lru_order() == [1]

    def test_double_free_still_detected(self):
        c = PageCache(frames=4)
        f = c.get(1); c.unpin(1)
        c.evict()
        with pytest.raises(DoubleFreeError):
            c._heap.free(f)

    def test_stale_frame_check_still_raises(self):
        c = PageCache(frames=4)
        f = c.get(1); c.unpin(1)
        c.evict()
        with pytest.raises(UseAfterFreeError):
            c._heap.check(f)

    def test_pin_leak_at_close_still_detected(self):
        c = PageCache(frames=4)
        c.get(1)
        with pytest.raises(PinLeakError):
            c.close()

    def test_dirty_evict_still_logs_to_wal(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"z")
        c.evict()
        assert [pid for _, pid, _ in c.wal.records()] == [1, 1]

    # Capacity-triggered eviction recycles the freed id immediately, so the
    # stale entry is overwritten in the shipped code too.  These pass before
    # and after; a patch that drops the frame table entirely fails them.
    def test_capacity_evict_keeps_table_consistent(self):
        c = PageCache(frames=2)
        c.write(1, 0, b"a"); c.write(2, 0, b"b"); c.write(3, 0, b"c")
        assert c.checkpoint() == 2
        assert c.frame_table_pages() == [2, 3]

    def test_capacity_evict_then_close(self):
        c = PageCache(frames=2)
        c.write(1, 0, b"a"); c.write(2, 0, b"b"); c.write(3, 0, b"c")
        c.close()
        assert c.frame_table_pages() == [2, 3]
