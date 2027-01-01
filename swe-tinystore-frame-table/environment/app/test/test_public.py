"""Public test suite for tinystore (scope gate for the hidden verifier).

Run:  python -m pytest test/test_public.py -q
"""

import pytest

from tinystore import (
    DoubleFreeError,
    Frame,
    PageCache,
    PinLeakError,
    UseAfterFreeError,
    Wal,
)


# --------------------------------------------------------------------------- #
# Wal
# --------------------------------------------------------------------------- #

class TestWal:
    def test_append_returns_increasing_lsn(self):
        w = Wal()
        assert [w.append(1, b"a"), w.append(2, b"bb"), w.append(1, b"c")] == [1, 2, 3]

    def test_records_roundtrip(self):
        w = Wal()
        w.append(7, b"\x00\x01"); w.append(9, b"xyz")
        assert list(w.records()) == [(1, 7, b"\x00\x01"), (2, 9, b"xyz")]

    def test_len_counts_records(self):
        w = Wal()
        for i in range(5):
            w.append(i, b"")
        assert len(w) == 5 and w.lsn == 5

    def test_empty(self):
        assert len(Wal()) == 0 and list(Wal().records()) == []


# --------------------------------------------------------------------------- #
# PageCache basics — no eviction
# --------------------------------------------------------------------------- #

class TestCacheBasics:
    def test_capacity_enforced_min(self):
        with pytest.raises(ValueError):
            PageCache(frames=1)

    def test_get_pins_and_unpin_releases(self):
        c = PageCache(frames=4)
        c.get(1)
        assert c.pinned_pages() == [1]
        c.unpin(1)
        assert c.pinned_pages() == []

    def test_get_hit_moves_to_mru(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.get(p); c.unpin(p)
        c.get(1); c.unpin(1)
        assert c.lru_order() == [2, 3, 1]

    def test_hits_and_misses(self):
        c = PageCache(frames=4)
        c.get(1); c.unpin(1); c.get(1); c.unpin(1)
        assert c.hits == 1 and c.misses == 1

    def test_read_write_roundtrip(self):
        c = PageCache(frames=4)
        c.write(5, 8, b"hello")
        assert c.read(5, 8, 5) == b"hello"

    def test_write_outside_page_rejected(self):
        c = PageCache(frames=4)
        with pytest.raises(ValueError):
            c.write(1, 60, b"0123456789")

    def test_read_outside_page_rejected(self):
        c = PageCache(frames=4)
        with pytest.raises(ValueError):
            c.read(1, 0, 65)

    def test_unpin_without_pin_rejected(self):
        c = PageCache(frames=4)
        c.get(1)
        c.unpin(1)
        with pytest.raises(PinLeakError):
            c.unpin(1)

    def test_unpin_unknown_page_rejected(self):
        with pytest.raises(KeyError):
            PageCache(frames=4).unpin(99)

    def test_unpin_dirty_flag(self):
        c = PageCache(frames=4)
        c.get(1); c.unpin(1, dirty=True)
        assert c.dirty_pages() == [1]

    def test_write_logs_to_wal(self):
        c = PageCache(frames=4)
        lsn = c.write(1, 0, b"ab")
        assert lsn == 1 and len(c.wal) == 1

    def test_evict_order_is_lru(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.get(p); c.unpin(p)
        assert c.evict() == 1 and c.evict() == 2 and c.evict() == 3

    def test_evict_skips_pinned(self):
        c = PageCache(frames=4)
        c.get(1)                # pinned
        c.get(2); c.unpin(2)
        assert c.evict() == 2
        assert c.lru_order() == [1]

    def test_evict_returns_none_when_all_pinned(self):
        c = PageCache(frames=2)
        c.get(1); c.get(2)
        assert c.evict() is None

    def test_eviction_of_dirty_page_logs_to_wal(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"z")
        c.evict()
        assert [pid for _, pid, _ in c.wal.records()] == [1, 1]   # write + eviction

    def test_lru_order_after_evict(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.get(p); c.unpin(p)
        c.evict()
        assert c.lru_order() == [2, 3]

    def test_close_flushes_and_marks_closed(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"x")
        c.close()
        with pytest.raises(RuntimeError):
            c.get(1)

    def test_close_with_pin_leak_rejected(self):
        c = PageCache(frames=4)
        c.get(1)
        with pytest.raises(PinLeakError):
            c.close()

    def test_all_pinned_cannot_make_room(self):
        c = PageCache(frames=2)
        c.get(1); c.get(2)
        with pytest.raises(MemoryError):
            c.get(3)

    def test_frame_pool_recycled_after_evict(self):
        c = PageCache(frames=2)
        c.get(1); c.unpin(1); c.get(2); c.unpin(2)
        c.evict()
        c.get(3); c.unpin(3)     # must not raise MemoryError
        assert sorted(c.lru_order()) == [2, 3]

    def test_len_is_cached_pages(self):
        c = PageCache(frames=4)
        c.get(1); c.get(2)
        assert len(c) == 2


# --------------------------------------------------------------------------- #
# Checkpoint — without any eviction (stays green on shipped code)
# --------------------------------------------------------------------------- #

class TestCheckpointNoEviction:
    def test_checkpoint_flushes_dirty(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b")
        assert c.checkpoint() == 2
        assert c.dirty_pages() == []

    def test_checkpoint_truncates_wal(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a")
        c.checkpoint()
        assert len(c.wal) == 0

    def test_checkpoint_with_nothing_dirty(self):
        c = PageCache(frames=4)
        c.get(1); c.unpin(1)
        assert c.checkpoint() == 0

    def test_flush_page_single(self):
        c = PageCache(frames=4)
        c.write(1, 0, b"a"); c.write(2, 0, b"b")
        assert c.flush_page(1) is not None
        assert c.dirty_pages() == [2]

    def test_flush_page_clean_returns_none(self):
        c = PageCache(frames=4)
        c.get(1); c.unpin(1)
        assert c.flush_page(1) is None

    def test_frame_table_matches_lru_without_eviction(self):
        c = PageCache(frames=4)
        for p in (1, 2, 3):
            c.write(p, 0, b"x")
        assert c.frame_table_pages() == c.lru_order() or sorted(c.frame_table_pages()) == sorted(c.lru_order())


# --------------------------------------------------------------------------- #
# Heap-level exception contract
# --------------------------------------------------------------------------- #

class TestHeapContract:
    def test_double_free_detected(self):
        c = PageCache(frames=4)
        f = c.get(1); c.unpin(1)
        c.evict()
        with pytest.raises(DoubleFreeError):
            c._heap.free(f)

    def test_stale_frame_check_raises_uaf(self):
        c = PageCache(frames=4)
        f = c.get(1); c.unpin(1)
        c.evict()
        with pytest.raises(UseAfterFreeError):
            c._heap.check(f)

    def test_frame_repr(self):
        assert "page_id=1" in repr(Frame(0, 1))
