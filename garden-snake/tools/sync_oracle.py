#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js and solution/solve.sh
    python tools/sync_oracle.py --check   # exit 1 if any copy differs from what would be generated
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Garden Snake — grid snake core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: the snake is an array of cells [{r, c}], head first. It moves one cell per *snake tick*; the
 * engine is stepped at a fixed STEP (1/120 s) and accumulates time until one tick (1 / tickRate) has passed.
 * Every random draw (food kind, food cell) comes from the seeded generator. Input is a bounded queue of
 * directions (max 2) so two quick turns inside one tick are honoured but a 180° reversal is never applied.
 *
 * Exposed as window.SnakeEngine so main.js can drive it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnakeEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
"""
ORACLE_TAIL = "});\n"
SOLVE_HEAD = """#!/bin/bash
# Oracle for garden-snake: complete engine.js (tick accumulator, direction queue with 180° guard, food placement
# avoiding body / walls / existing food, apple / golden / slow / shrink / ghost / life effects, combo multiplier,
# speed ramp, self / wall collision with wrap-around and ghost exemption, lives + half-length respawn, pause,
# state()) written into $WS/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_SNAKE_ORACLE'
"""
SOLVE_TAIL = """JS_SNAKE_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n\(function \(root\) \{\n  'use strict';\n(.*?)\n  root\.SnakeEngine = \{\n(.*?)\n  \};\n\}\)\(typeof window !== 'undefined' \? window : globalThis\);\n", src, re.S)
    if not m: sys.exit("app/engine.js does not have the expected IIFE shape")
    body, exports = m.group(1), m.group(2)
    oracle = ORACLE_HEAD + body + "\n  return {\n" + exports + "\n  };\n" + ORACLE_TAIL
    solve = SOLVE_HEAD + oracle + SOLVE_TAIL
    return oracle, solve

def layouts_of(path):
    src = open(path, encoding="utf-8").read()
    block = re.search(r"var LAYOUTS = \[(.*?)\n  \];", src, re.S).group(1)
    return re.findall(r"'([.#]+)'", block)

def main():
    check = "--check" in sys.argv
    oracle, solve = derive()
    bad = 0
    for path, text in ((ORACLE, oracle), (SOLVE, solve)):
        cur = open(path, encoding="utf-8").read() if os.path.exists(path) else None
        if cur == text: print("OK       ", os.path.relpath(path, ROOT)); continue
        if check: bad += 1; print("STALE    ", os.path.relpath(path, ROOT)); continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f: f.write(text)
        print("rewritten", os.path.relpath(path, ROOT))
    if os.path.exists(STARTER):
        lo, ls = layouts_of(APP), layouts_of(STARTER)
        if lo != ls:
            bad += 1; print("LAYOUTS differ between app/engine.js and the starter:")
            for i, (a, b) in enumerate(zip(lo, ls)):
                if a != b: print("  row", i, repr(a), "vs", repr(b))
        else: print("OK        LAYOUTS identical in oracle and starter (%d rows)" % len(lo))
    for r in layouts_of(APP):
        if len(r) != 24: bad += 1; print("BAD ROW   ", repr(r), "length", len(r))
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
