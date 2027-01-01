#!/usr/bin/env python3
"""Re-derive the oracle copies from app/engine.js so the three copies can never drift.

    python tools/sync_oracle.py           # rewrites solution/engine.oracle.js, solution/solve.sh AND environment/app/engine.js (starter)
    python tools/sync_oracle.py --check   # exit 1 if any of the three copies differs from what would be generated

app/engine.js is already a UMD module, so the oracle is the same file with its header replaced (the solver copy is
never shipped in environment/). solve.sh embeds the oracle in a quoted heredoc and writes it to $WS/app/engine.js.
The STARTER is derived too: the oracle body with exactly the seven TODO functions replaced by their stubs (STUBS
below) and the header replaced by STARTER_HEAD. Everything else -- tables, buildLevel and its placement rules,
reach / reachFrom, createGame, start / pause / restart, los / losWall, state -- is byte-identical to the oracle.
Deriving all three from one source is the point: a hand-made starter had drifted from the oracle inside buildLevel
(Rf computed on the gridded maze instead of the carved copy) and six frontier-model attempts failed the maze gate
for a reason that was the author's, not the models'. --check also compares the rule tables line by line and
prints the first differing line when a copy is stale.
"""
import os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
APP = os.path.join(ROOT, "app", "engine.js")
ORACLE = os.path.join(ROOT, "solution", "engine.oracle.js")
SOLVE = os.path.join(ROOT, "solution", "solve.sh")
STARTER = os.path.join(ROOT, "environment", "app", "engine.js")

ORACLE_HEAD = """/* Lantern Maze — deterministic grid-maze game core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: a level is a (2w+1) x (2h+1) cell grid carved by a seeded recursive backtracker. The generator is
 * part of the spec (same seed -> same maze on every platform), so the PRNG is a 32-bit LCG and every draw is
 * integer arithmetic. Walls are '#', floor '.', start 'S', exit 'E', cracked walls '%'. Keys 'a'..'d', doors
 * 'A'..'D' and hammers 'h' sit on floor cells placed by the same generator. A key opens the matching door and is
 * consumed; a hammer breaks one adjacent cracked wall and is consumed. You cannot pick up a second key of a kind
 * you already hold (it stays on the floor).
 *
 * Movement is NOT a teleport: pressing a direction starts a move of MOVE_TICKS fixed ticks (1/60 s each) to the
 * adjacent cell; direction cannot change until the move lands. Walking into a wall, a locked door or a cracked
 * wall without a hammer is rejected when the key is pressed (the move never starts, no tick passes). Energy
 * drains by 1 every DRAIN_EVERY walking ticks; reaching the exit wins, energy 0 anywhere else loses. The lantern
 * radius shrinks by LANTERN_PER_BREAK per cracked wall broken (shortcuts cost information).
 *
 * Exposed as window.MazeEngine (UMD: node tests can require the same file). */
"""
SOLVE_HEAD = """#!/bin/bash
# Oracle for lantern-maze: complete engine.js (seeded recursive-backtracker generator, layered key / door / hammer /
# crack placement, fixed-tick moves with rejection at press time, energy drain, lantern line-of-sight, BFS hint,
# state()) written into $WS/app/. Everything else (main.js, index.html) is the starter's own renderer and is left
# untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_MAZE_ORACLE'
"""
SOLVE_TAIL = """JS_MAZE_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
"""

STARTER_HEAD = """/* Lantern Maze — deterministic grid-maze game core (STARTER: seven functions are TODOs).
 *
 * World model: a level is a (2w+1) x (2h+1) cell grid carved by a seeded recursive backtracker. The generator is
 * part of the spec (same seed -> same maze on every platform), so the PRNG is a 32-bit LCG and every draw is
 * integer arithmetic. Walls are '#', floor '.', start 'S', exit 'E', cracked walls '%'. Keys 'a'..'d', doors
 * 'A'..'D' and hammers 'h' sit on floor cells placed by the same generator. A key opens the matching door and is
 * consumed; a hammer breaks one adjacent cracked wall and is consumed. You cannot pick up a second key of a kind
 * you already hold (it stays on the floor).
 *
 * Movement is NOT a teleport: pressing a direction starts a move of MOVE_TICKS fixed ticks (1/60 s each) to the
 * adjacent cell; direction cannot change until the move lands. Walking into a wall, a locked door or a cracked
 * wall without a hammer is rejected when the key is pressed (the move never starts, no tick passes). Energy
 * drains by 1 every DRAIN_EVERY walking ticks; reaching the exit wins, energy 0 anywhere else loses. The lantern
 * radius shrinks by LANTERN_PER_BREAK per cracked wall broken (shortcuts cost information).
 *
 * Everything outside the TODOs (tables, LEVELS, the item placement in buildLevel, createGame, start / pause /
 * restart, state) is complete and must not be changed. Exposed as window.MazeEngine (UMD). */
"""

# The seven TODO functions: name -> the stub that replaces the oracle's function (same signature, body is a TODO).
STUBS = {
    "carve": """  function carve(w, h, seed) {
    // TODO(R1): carve a (2w+1) x (2h+1) grid with a seeded recursive backtracker; every draw comes from
    // rnd(n) = (rng() >>> 15) % n in the order the brief specifies. Return the grid (array of rows of '#' / '.')
    // with a wall border and every odd,odd cell open. The placeholder below opens EVERYTHING so the page still
    // loads; it is not a maze.
    var gw = 2 * w + 1, gh = 2 * h + 1, grid = [], y, x;
    for (y = 0; y < gh; y++) { grid.push([]); for (x = 0; x < gw; x++) grid[y].push(x === 0 || y === 0 || x === gw - 1 || y === gh - 1 ? WALL : FLOOR); }
    return grid;
  }
""",
    "probe": """  function probe(g, x, y) {
    // TODO(R3): decide what happens when the player tries to step into (x, y) — pure, no state change.
    // {ok:true} | {ok:true, breaks:true} | {ok:true, opens:'A'} | {ok:false, why:'wall'|'cracked'|'locked'}
    return { ok: true };
  }
""",
    "move": """  function move(g, dir) {
    // TODO(R4): validate the direction and the target with probe(); a rejected move costs nothing (no tick);
    // a committed move consumes the key / hammer NOW, starts g.move and returns {ok:true, breaks, opens}.
    return { ok: false, why: 'not-implemented' };
  }
""",
    "land": """  function land(g) {
    // TODO(R5): the move has landed on (tx, ty): update x / y / steps, pick up a key / hammer (a key already
    // held stays on the floor), and end the game on the exit (won).
    return;
  }
""",
    "step": """  function step(g, dt) {
    // TODO(R6): advance whole ticks; while moving, count walking ticks, drain energy every DRAIN_EVERY of them,
    // lose at energy 0, land when the move reaches MOVE_TICKS. Return false when nothing may advance.
    return false;
  }
""",
    "visible": """  function visible(g) {
    // TODO(R9): the cells inside the lantern radius that are in line of sight (los / losWall are given).
    // The player's own cell must be first.
    return [[g.x, g.y]];
  }
""",
    "hint": """  function hint(g) {
    // TODO(R11): BFS with probe(); exit when reachable, otherwise the nearest key / hammer (order a,b,c,d,h).
    // Return {dir, len, target} or null.
    return null;
  }
""",
}

def derive_starter(body):
    """Oracle body with the seven TODO functions swapped for their stubs; everything else byte-identical."""
    out = body
    for name, stub in STUBS.items():
        m = re.search(r"  function %s\([^)]*\) \{.*?\n  \}\n" % name, out, re.S)
        if not m: sys.exit("oracle body has no function %s" % name)
        out = out[:m.start()] + stub + out[m.end():]
    return STARTER_HEAD + out

TABLES = [
    ("CONST", r"(  var W = \d+, H = \d+.*?var DIR_NAMES = \[[^\n]*\];)"),
    ("LEVELS", r"(  var LEVELS = \{\n.*?\n  \};\n  var LEVEL_ORDER = \[[^\n]*\];)"),
]

def derive():
    src = open(APP, encoding="utf-8").read()
    m = re.search(r"/\*.*?\*/\n(?=\(function \(root, factory\) \{\n)", src, re.S)
    if not m: sys.exit("app/engine.js does not start with the expected header comment + UMD wrapper")
    body = src[m.end():]
    if not body.rstrip().endswith("});"): sys.exit("app/engine.js does not end with '});'")
    if "JS_MAZE_ORACLE" in body: sys.exit("app/engine.js contains the heredoc terminator")
    oracle = ORACLE_HEAD + body
    solve = SOLVE_HEAD + oracle + SOLVE_TAIL
    return oracle, solve, derive_starter(body)

def table_block(path, name, rx):
    src = open(path, encoding="utf-8").read()
    m = re.search(rx, src, re.S)
    if not m: return None
    return m.group(1)

def main():
    check = "--check" in sys.argv
    oracle, solve, starter = derive()
    bad = 0
    for path, text in ((ORACLE, oracle), (SOLVE, solve), (STARTER, starter)):
        cur = open(path, encoding="utf-8", newline="").read() if os.path.exists(path) else None
        if cur == text: print("OK       ", os.path.relpath(path, ROOT)); continue
        if check: bad += 1; print("STALE    ", os.path.relpath(path, ROOT)); continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8", newline="\n") as f: f.write(text)
        print("rewritten", os.path.relpath(path, ROOT))
    try: os.chmod(SOLVE, 0o755)
    except OSError: pass
    ta = table_block(APP, "x", TABLES[0][1]), table_block(APP, "x", TABLES[1][1])
    for (name, rx), a in zip(TABLES, ta):
        if a is None: bad += 1; print("BAD       %s table not found in app/engine.js" % name); continue
        print("OK        %s in app/engine.js (%d lines)" % (name, a.count("\n")))
        if os.path.exists(STARTER):
            b = table_block(STARTER, name, rx)
            if b != a:
                bad += 1; print("%s differ between app/engine.js and the starter" % name)
                for i, (x, y) in enumerate(zip(a.split("\n"), (b or "").split("\n"))):
                    if x != y: print("  line", i, repr(x), "vs", repr(y))
            else: print("OK        %s identical in oracle and starter (%d lines)" % (name, a.count("\n")))
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
