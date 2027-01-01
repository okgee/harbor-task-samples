#!/bin/bash
# Oracle: unlink the evicted frame from the frame table so checkpoint() and
# close() never reach a freed frame.  Runs as the non-root `agent` user: the
# public-suite log goes to /tmp and the result marker is stdout only.
set -e
cd "${APP_DIR:-/workspace/app}"
export PYTHONPATH="$PWD"
python3 - <<'PY'
import io
p = "tinystore/_core.py"
s = io.open(p, encoding="utf-8").read()
old = """        del self._lru[pid]
        # BUG (seeded): the frame table entry (``_by_fid``) is not removed, so a
        # checkpoint that walks the frame table still reaches this dead frame.
        self._heap.free(f)"""
new = """        del self._lru[pid]
        self._by_fid.pop(f.fid, None)
        self._heap.free(f)"""
assert s.count(old) == 1, "evict unlink block not found exactly once"
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("patched _evict_one(): frame table entry now removed on eviction")
PY
python3 -m pytest test/test_public.py -q -p no:cacheprovider > /tmp/oracle_public.log 2>&1
python3 - <<'PY'
from tinystore import PageCache
c = PageCache(frames=4)
c.write(1, 0, b"a"); c.write(2, 0, b"b"); c.write(3, 0, b"c")
c.evict()                                   # page 1 out
assert c.checkpoint() == 2                  # must not raise
assert c.frame_table_pages() == [2, 3]
c.write(1, 0, b"z")                         # reread evicted page
assert c.frame_table_pages() == [1, 2, 3]   # no duplicate
assert len(c._by_fid) == len(c)
print("smoke asserts ok")
PY
echo "oracle ok"
