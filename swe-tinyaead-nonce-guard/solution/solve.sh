#!/bin/bash
# Oracle: clear the used-nonce set on rotation so the reuse guard compares a
# generation's counter only against nonces consumed in that same generation.
# Runs as the non-root `agent` user: public-suite log goes to /tmp and the
# result marker is stdout only.
set -e
cd "${APP_DIR:-/workspace/app}"
export PYTHONPATH="$PWD"
python3 - <<'PY'
import io
p = "tinyaead/_core.py"
s = io.open(p, encoding="utf-8").read()
old = """        self._generation += 1
        self._keys = {self._generation: self._derive(self._generation)}
        self._counter = 0
        return self._generation"""
new = """        self._generation += 1
        self._keys = {self._generation: self._derive(self._generation)}
        self._counter = 0
        self._used = set()
        return self._generation"""
assert s.count(old) == 1, "rotate() body not found exactly once"
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("patched rotate(): used-set now cleared on rotation")
PY
python3 -m pytest test/test_public.py -q -p no:cacheprovider > /tmp/oracle_public.log 2>&1
python3 - <<'PY'
from tinyaead import KeyVault, NonceReuseError
v = KeyVault(bytes(range(32)))
v.seal(b"before")
v.rotate()
blob = v.seal(b"after")                      # S1: must not raise
assert v.open(b"\x00" * 16 + (1).to_bytes(8, "big"), blob) == b"after"
assert v.seen(b"\x00" * 16 + (1).to_bytes(8, "big")) is True
v2 = KeyVault(bytes(range(32)))
v2.seal(b"old", nonce=b"\x00" * 24)
v2.rotate()
v2.seal(b"new", nonce=b"\x00" * 24)          # S3: pre-rotation nonce is free now
try:
    v2.seal(b"again", nonce=b"\x00" * 24)
    raise SystemExit("guard did not fire within generation")
except NonceReuseError:
    pass
print("smoke asserts ok")
PY
echo "oracle ok"
