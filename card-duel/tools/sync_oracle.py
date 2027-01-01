#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js and solution/solve.sh
    python tools/sync_oracle.py --check   # exit 1 if any copy differs from what would be generated

app/engine.js is already a UMD module, so the oracle is the same file with its header replaced (the solver copy is
never shipped in environment/). solve.sh embeds the oracle in a quoted heredoc and writes it to $WS/app/engine.js.
--check also verifies that the card table in the starter (environment/app/engine.js) is line-for-line the table
in app/engine.js, so the starter can never disagree with the brief about what a card does.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Garden Duel — deterministic 1v1 card battle core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: two sides ("player" / "ai"), each with a hero (30 hp), mana, a deck, a hand and a board (max 5
 * units). The active side plays cards and attacks; ending the player's turn runs the AI turn synchronously and
 * hands back to the player. Every random draw comes from the seeded generator, so the same seed + the same
 * action sequence always produces the same state. Combat damage is simultaneous; deaths are processed through a
 * queue so an on-death effect that kills another unit fires that unit's on-death effect too.
 *
 * Exposed as window.DuelEngine (UMD: node tests can require the same file). */
"""
SOLVE_HEAD = """#!/bin/bash
# Oracle for garden-duel: complete engine.js (turn flow with mana ramp, seeded deck + draw with hand limit and
# fatigue, playing units / targeted spells, summoning sickness and charge, taunt, simultaneous combat, on-death
# cascade through a pending queue, win / loss detection, deterministic priority AI, state()) written into
# $WS/app/. Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_DUEL_ORACLE'
"""
SOLVE_TAIL = """JS_DUEL_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n(?=\(function \(root, factory\) \{\n)", src, re.S)
    if not m: sys.exit("app/engine.js does not start with the expected header comment + UMD wrapper")
    body = src[m.end():]
    if not body.rstrip().endswith("});"): sys.exit("app/engine.js does not end with '});'")
    if "JS_DUEL_ORACLE" in body: sys.exit("app/engine.js contains the heredoc terminator")
    oracle = ORACLE_HEAD + body
    solve = SOLVE_HEAD + oracle + SOLVE_TAIL
    return oracle, solve

def cards_block(path):
    src = open(path, encoding="utf-8").read()
    m = re.search(r"var CARDS = \{\n(.*?)\n  \};", src, re.S)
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
    co = cards_block(APP)
    if not co: bad += 1; print("BAD       card table not found in app/engine.js")
    else:
        n = len([l for l in co if re.match(r"\s*'?[\w-]+'?\s*:\s*\{", l)])
        print("OK        card table in app/engine.js has %d entries" % n)
        if os.path.exists(STARTER):
            cs = cards_block(STARTER)
            if cs != co:
                bad += 1; print("CARDS differ between app/engine.js and the starter:")
                for i, (a, b) in enumerate(zip(co, cs or [])):
                    if a != b: print("  line", i, repr(a), "vs", repr(b))
            else: print("OK        CARDS identical in oracle and starter (%d lines)" % len(co))
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
