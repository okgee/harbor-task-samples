"""Core of tinystore: a tiny page cache with LRU eviction, pinning and a WAL.

The "heap" is simulated: page frames live in a dict keyed by frame id and
``free_frame`` deletes the entry, so any later touch of a freed frame raises
``UseAfterFreeError`` deterministically (no real memory unsafety, same shape).
"""

from __future__ import annotations

import struct
from collections import OrderedDict

__all__ = [
    "UseAfterFreeError",
    "DoubleFreeError",
    "PinLeakError",
    "PageCache",
    "Wal",
    "Frame",
]


class UseAfterFreeError(RuntimeError):
    """A frame was read or written after it was returned to the heap."""


class DoubleFreeError(RuntimeError):
    """A frame was freed twice without being reallocated in between."""


class PinLeakError(RuntimeError):
    """A frame still carries pins when the cache is closed."""


class Frame:
    """One fixed-size page frame.  ``pins`` counts explicit ``pin()`` calls."""

    __slots__ = ("fid", "page_id", "data", "pins", "dirty")

    def __init__(self, fid: int, page_id: int, size: int = 64):
        self.fid = fid
        self.page_id = page_id
        self.data = bytearray(size)
        self.pins = 0
        self.dirty = False

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"Frame(fid={self.fid}, page_id={self.page_id}, pins={self.pins}, dirty={self.dirty})"


class _Heap:
    """Simulated frame allocator.  ``free`` removes the frame; ``check`` is identity-based."""

    def __init__(self, frames: int):
        self._free = list(range(frames))
        self._live: dict[int, Frame] = {}

    def alloc(self, page_id: int) -> Frame:
        if not self._free:
            raise MemoryError("frame pool exhausted")
        fid = self._free.pop()          # take the oldest freed id (FIFO reuse)
        f = Frame(fid, page_id)
        self._live[fid] = f
        return f

    def free(self, f: Frame) -> None:
        if f.fid not in self._live:
            raise DoubleFreeError(f"frame {f.fid} freed twice")
        del self._live[f.fid]
        self._free.insert(0, f.fid)

    def check(self, f: Frame) -> Frame:
        live = self._live.get(f.fid)
        if live is None or live is not f:
            raise UseAfterFreeError(f"frame {f.fid} (page {f.page_id}) was freed")
        return f

    def live_count(self) -> int:
        return len(self._live)


class Wal:
    """Append-only log of (lsn, page_id, bytes) records."""

    def __init__(self):
        self._buf = bytearray()
        self._lsn = 0

    def append(self, page_id: int, data: bytes) -> int:
        self._lsn += 1
        self._buf += struct.pack("<QQQ", self._lsn, page_id, len(data)) + data
        return self._lsn

    def records(self):
        off = 0
        while off < len(self._buf):
            lsn, pid, n = struct.unpack_from("<QQQ", self._buf, off)
            off += 24
            yield lsn, pid, bytes(self._buf[off:off + n])
            off += n

    @property
    def lsn(self) -> int:
        return self._lsn

    def __len__(self) -> int:
        return sum(1 for _ in self.records())


class PageCache:
    """LRU page cache over a simulated heap.

    ``get(page_id)`` returns a pinned frame; the caller must ``unpin`` it.
    ``evict()`` picks the least-recently-used **unpinned** frame, writes it back
    if dirty, and returns it to the heap.  ``checkpoint()`` walks the frame
    table (``_by_fid``) and flushes every dirty frame it still holds.
    """

    def __init__(self, frames: int = 8, page_size: int = 64):
        if frames < 2:
            raise ValueError("need at least 2 frames")
        self._heap = _Heap(frames)
        self._frames = frames
        self._lru: OrderedDict[int, Frame] = OrderedDict()   # page_id -> Frame, LRU order
        self._by_fid: dict[int, Frame] = {}                    # frame table: fid -> Frame
        self.wal = Wal()
        self.page_size = page_size
        self.hits = 0
        self.misses = 0
        self.evictions = 0
        self._closed = False

    # -- introspection ---------------------------------------------------- #

    @property
    def capacity(self) -> int:
        return self._frames

    def __len__(self) -> int:
        return len(self._lru)

    def pinned_pages(self) -> list[int]:
        return sorted(pid for pid, f in self._lru.items() if f.pins > 0)

    def lru_order(self) -> list[int]:
        return list(self._lru.keys())

    def frame_table_pages(self) -> list[int]:
        """Page ids reachable from the frame table (checkpoint's view)."""
        return sorted(f.page_id for f in self._by_fid.values())

    # -- core ------------------------------------------------------------- #

    def get(self, page_id: int) -> Frame:
        if self._closed:
            raise RuntimeError("cache is closed")
        f = self._lru.get(page_id)
        if f is not None:
            self._heap.check(f)
            self.hits += 1
            self._lru.move_to_end(page_id)
            f.pins += 1
            return f
        self.misses += 1
        if len(self._lru) >= self._frames:
            self._make_room()
        f = self._heap.alloc(page_id)
        f.pins = 1
        self._lru[page_id] = f
        self._by_fid[f.fid] = f
        return f

    def unpin(self, page_id: int, *, dirty: bool = False) -> None:
        f = self._lru.get(page_id)
        if f is None:
            raise KeyError(f"page {page_id} not cached")
        self._heap.check(f)
        if f.pins <= 0:
            raise PinLeakError(f"page {page_id} unpinned without a pin")
        f.pins -= 1
        if dirty:
            f.dirty = True

    def write(self, page_id: int, offset: int, data: bytes) -> int:
        """Write ``data`` at ``offset`` of ``page_id`` and log it.  Returns LSN."""
        f = self.get(page_id)
        try:
            self._heap.check(f)
            if offset < 0 or offset + len(data) > len(f.data):
                raise ValueError("write outside page")
            f.data[offset:offset + len(data)] = data
            f.dirty = True
            return self.wal.append(page_id, bytes(f.data))
        finally:
            f.pins -= 1

    def read(self, page_id: int, offset: int, length: int) -> bytes:
        f = self.get(page_id)
        try:
            self._heap.check(f)
            if offset < 0 or offset + length > len(f.data):
                raise ValueError("read outside page")
            return bytes(f.data[offset:offset + length])
        finally:
            f.pins -= 1

    # -- eviction --------------------------------------------------------- #

    def _make_room(self) -> None:
        if not self._evict_one():
            raise MemoryError("all frames pinned; cannot evict")

    def _evict_one(self) -> bool:
        victim = None
        for pid, f in self._lru.items():
            if f.pins == 0:
                victim = (pid, f)
                break
        if victim is None:
            return False
        pid, f = victim
        if f.dirty:
            self.wal.append(pid, bytes(f.data))
        # Unlink from the LRU list.
        del self._lru[pid]
        # BUG (seeded): the frame table entry (``_by_fid``) is not removed, so a
        # checkpoint that walks the frame table still reaches this dead frame.
        self._heap.free(f)
        self.evictions += 1
        return True

    def evict(self) -> int | None:
        """Manually evict one unpinned LRU frame; returns its page id."""
        pid = next((p for p, f in self._lru.items() if f.pins == 0), None)
        if pid is None:
            return None
        self._evict_one()
        return pid

    # -- flush ----------------------------------------------------------- #

    def dirty_pages(self) -> list[int]:
        return sorted(pid for pid, f in self._lru.items() if f.dirty)

    def flush_page(self, page_id: int) -> int | None:
        f = self._lru.get(page_id)
        if f is None or not f.dirty:
            return None
        lsn = self.wal.append(page_id, bytes(f.data))
        f.dirty = False
        return lsn

    def checkpoint(self) -> int:
        """Walk the frame table, flush every dirty frame, truncate the WAL.

        Returns the number of pages flushed.  A frame that was evicted since the
        table was built must not be touched: touching it is a use-after-free.
        """
        flushed = 0
        for f in list(self._by_fid.values()):
            self._heap.check(f)
            if f.dirty:
                self.wal.append(f.page_id, bytes(f.data))
                f.dirty = False
                flushed += 1
        self.wal = Wal()
        return flushed

    def close(self) -> None:
        leaked = self.pinned_pages()
        if leaked:
            raise PinLeakError(f"pages still pinned at close: {leaked}")
        self.checkpoint()
        self._closed = True
