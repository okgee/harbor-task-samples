#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js and solution/solve.sh
    python tools/sync_oracle.py --check   # exit 1 if any copy differs from what would be generated

app/engine.js                 the reference implementation (browser IIFE, sets window.KilnEngine)
solution/engine.oracle.js     the same body wrapped in a UMD so node tests can require() it
solution/solve.sh             heredoc that writes the UMD file into $WS/app/engine.js

The starter (environment/app/engine.js) is NOT generated — it is the hand-written teaching skeleton — but
we assert that every LEVELS row in it equals the oracle's, because a layout typo there breaks the verifier.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Kiln Breaker — breakout / arkanoid core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: bricks occupy a grid (13 cols x 8 rows, cell 48x24 px). The ball is a circle with a
 * velocity in px/s; the paddle is a rect moved by keyboard. Everything is stepped at a fixed STEP so the
 * same input script always produces the same state. Collisions resolve by axis: the ball's centre is
 * tested against brick / paddle rects expanded by its radius, and the side is picked from penetration
 * depth (smaller penetration wins), which is what makes paddle "english" possible.
 *
 * Exposed as window.KilnEngine so main.js can drive it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KilnEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
"""
ORACLE_TAIL = "});\n"
SOLVE_HEAD = """#!/bin/bash
# Oracle for kiln-breaker: complete engine.js (launch, ball integration with sub-steps, wall / paddle / brick
# collisions with side resolution, paddle english, brick damage + blast, power-up drop / fall / activate,
# lasers, speed ramp, lives, level clear / over, autopilot) written into $WS/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_KILN_ORACLE'
"""
SOLVE_TAIL = """JS_KILN_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n\(function \(root\) \{\n  'use strict';\n(.*?)\n  root\.KilnEngine = \{\n(.*?)\n  \};\n\}\)\(typeof window !== 'undefined' \? window : globalThis\);\n", src, re.S)
    if not m: sys.exit("app/engine.js does not have the expected IIFE shape")
    body, exports = m.group(1), m.group(2)
    oracle = ORACLE_HEAD + body + "\n  return {\n" + exports + "\n  };\n" + ORACLE_TAIL
    solve = SOLVE_HEAD + oracle + SOLVE_TAIL
    return oracle, solve

def levels_of(path):
    src = open(path, encoding="utf-8").read()
    block = re.search(r"var LEVELS = \[(.*?)\n  \];", src, re.S).group(1)
    return re.findall(r"'([.a-zA-Z]+)'", block)

def main():
    check = "--check" in sys.argv
    oracle, solve = derive()
    want = {ORACLE: oracle, SOLVE: solve}
    bad = 0
    for path, text in want.items():
        cur = open(path, encoding="utf-8").read() if os.path.exists(path) else None
        if cur == text: print("OK       ", os.path.relpath(path, ROOT)); continue
        if check: bad += 1; print("STALE    ", os.path.relpath(path, ROOT)); continue
        with open(path, "w", encoding="utf-8", newline="\n") as f: f.write(text)
        print("rewritten", os.path.relpath(path, ROOT))
    lo, ls = levels_of(APP), levels_of(STARTER)
    if lo != ls:
        bad += 1; print("LEVELS differ between app/engine.js and the starter:")
        for i, (a, b) in enumerate(zip(lo, ls)):
            if a != b: print("  row", i, repr(a), "vs", repr(b))
    else: print("OK        LEVELS identical in oracle and starter (%d rows)" % len(lo))
    for r in lo:
        if len(r) != 13: bad += 1; print("BAD ROW   ", repr(r), "length", len(r))
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
