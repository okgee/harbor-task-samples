#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js and solution/solve.sh
    python tools/sync_oracle.py --check   # exit 1 if any copy differs from what would be generated

app/engine.js is already a UMD module, so the oracle is the same file with its header replaced (the solver copy is
never shipped in environment/). solve.sh embeds the oracle in a quoted heredoc and writes it to $WS/app/engine.js.
--check also verifies that the three rule tables (WEAPONS / ENEMIES / WAVES) in the starter
(environment/app/engine.js) are line-for-line the tables in app/engine.js, so the starter can never disagree
with the brief about what a weapon or an enemy does.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Starfall Vanguard — inertia-driven vertical space shooter core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: the player ship has a velocity vector and drifts (thrust + damping) inside a 480x640 field.
 * Everything is stepped at a fixed STEP (1/120 s). All randomness comes from the seeded generator, so the
 * same seed + the same input script always produces the same state.
 *
 * Weapons build heat; at 100 the gun locks for LOCK seconds and heat must drain below 40 to unlock.
 * Enemies arrive from a seeded wave table (10 waves); bosses have 3 phases with different bullet patterns.
 * Combo (kills without being hit) multiplies score; bombs clear bullets and damage everything on screen.
 *
 * Exposed as window.StarEngine (UMD: node tests can require the same file). */
"""
SOLVE_HEAD = """#!/bin/bash
# Oracle for starfall-vanguard: complete engine.js (inertia drift with wall bumps, heat / lock weapon system with
# lock-on nova and splash, seeded wave spawner, six enemy behaviours incl. armour / split / 3-phase boss, combo
# scoring, shield / lives / respawn invulnerability, bombs, item drops, fixed-step step() and state()) written
# into $WS/app/. Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_STARFALL_ORACLE'
"""
SOLVE_TAIL = """JS_STARFALL_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

TABLES = [
    ("WEAPONS", r"var WEAPONS = \{\n(.*?)\n  \};"),
    ("ENEMIES", r"var ENEMIES = \{\n(.*?)\n  \};"),
    ("WAVES",   r"var WAVES = \[\n(.*?)\n  \];"),
]

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n(?=\(function \(root, factory\) \{\n)", src, re.S)
    if not m: sys.exit("app/engine.js does not start with the expected header comment + UMD wrapper")
    body = src[m.end():]
    if not body.rstrip().endswith("});"): sys.exit("app/engine.js does not end with '});'")
    if "JS_STARFALL_ORACLE" in body: sys.exit("app/engine.js contains the heredoc terminator")
    oracle = ORACLE_HEAD + body
    solve = SOLVE_HEAD + oracle + SOLVE_TAIL
    return oracle, solve

def table_block(path, name, rx):
    src = open(path, encoding="utf-8").read()
    m = re.search(rx, src, re.S)
    if not m: return None
    return [l.rstrip() for l in m.group(1).split("\n")]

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
    src_app = open(APP, encoding="utf-8").read()
    for name, rx in TABLES:
        to = table_block(APP, name, rx)
        if to is None: bad += 1; print("BAD       %s table not found in app/engine.js" % name); continue
        n = len([l for l in to if re.match(r"\s*\[?'?[\w-]+'?\]?\s*:", l) or re.match(r"\s*\[\[", l)])
        print("OK        %s table in app/engine.js: %d lines" % (name, len(to)))
        if os.path.exists(STARTER):
            ts = table_block(STARTER, name, rx)
            if ts != to:
                bad += 1; print("%s differ between app/engine.js and the starter:" % name)
                for i, (a, b) in enumerate(zip(to, ts or [])):
                    if a != b: print("  line", i, repr(a), "vs", repr(b))
            else: print("OK        %s identical in oracle and starter (%d lines)" % (name, len(to)))
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
