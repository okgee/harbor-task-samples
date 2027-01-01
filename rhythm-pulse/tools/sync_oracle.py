#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js and solution/solve.sh
    python tools/sync_oracle.py --check   # exit 1 if any copy differs from what would be generated

app/engine.js is already a UMD module, so the oracle is the same file with its header replaced (the solver copy is
never shipped in environment/). solve.sh embeds the oracle in a quoted heredoc and writes it to $WS/app/engine.js.
--check also verifies that the three rule tables (JUDGE / SCORE / CHARTS) in the starter
(environment/app/engine.js) are line-for-line the tables in app/engine.js, so the starter can never disagree
with the brief about a window, a score or a note.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Rhythm Pulse — 4-lane vertical-scrolling rhythm game core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: a chart is a list of notes {lane, beat, type, len?} over a BPM. Every note has an ideal time
 * (beat * 60 / BPM) and the player's calibrated input offset shifts what "on time" means for this device:
 * a hit is judged against (ideal + offset). Everything is stepped at a fixed STEP (1/240 s) so a judgement
 * window of ±25 ms is a whole number of ticks. Nothing in the simulation depends on audio; the renderer may
 * synthesise metronome ticks from g.time, but the judge never reads the audio clock.
 *
 * Four lanes (D F J K). Tap notes are judged by the nearest unjudged note in the pressed lane. Hold notes have
 * a head judge and a tail judge; releasing early breaks the hold (combo resets, partial credit). Missing a
 * note (time passes the window without a press) is a Miss and costs HP. HP 0 ends the run; the last tail + 2 s
 * clears it. Combo raises the score multiplier every 10 notes, capped at 2.0.
 *
 * Exposed as window.RhythmEngine (UMD: node tests can require the same file). */
"""
SOLVE_HEAD = """#!/bin/bash
# Oracle for rhythm-pulse: complete engine.js (4-lane judge with perfect / great / good / miss windows and a
# calibrated input offset, nearest-note resolution, hold head / tail judges with early-release break, per-tick
# misses and auto-tail, HP, combo multiplier, clear / over, fixed-step step() and state()) written into $WS/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_RHYTHM_ORACLE'
"""
SOLVE_TAIL = """JS_RHYTHM_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

TABLES = [
    ("JUDGE",  r"var JUDGE = (\{[^\n]*\})"),
    ("SCORE",  r"var SCORE = (\{[^\n]*\})"),
    ("CHARTS", r"var CHARTS = \{\n(.*?)\n  \};"),
]

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n(?=\(function \(root, factory\) \{\n)", src, re.S)
    if not m: sys.exit("app/engine.js does not start with the expected header comment + UMD wrapper")
    body = src[m.end():]
    if not body.rstrip().endswith("});"): sys.exit("app/engine.js does not end with '});'")
    if "JS_RHYTHM_ORACLE" in body: sys.exit("app/engine.js contains the heredoc terminator")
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
