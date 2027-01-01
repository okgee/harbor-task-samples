"""tinystore: a tiny LRU page cache with pinning, WAL and checkpoint.

Public API: ``PageCache``, ``Wal``, ``Frame`` and the exception hierarchy.
"""

from ._core import (
    DoubleFreeError,
    Frame,
    PageCache,
    PinLeakError,
    UseAfterFreeError,
    Wal,
)

__all__ = [
    "DoubleFreeError",
    "Frame",
    "PageCache",
    "PinLeakError",
    "UseAfterFreeError",
    "Wal",
]

__version__ = "0.2.3"
