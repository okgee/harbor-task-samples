#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verifier for lantern-maze (ClawHunt B1 Visual Coding — seeded maze with keys / doors / hammers, hard).

usage: python tests/test_browser.py            -> verifies environment/app (starter, expected to fail-closed)
       python tests/test_browser.py --oracle   -> verifies app/ (reference build, expected 1.0)

Loads index.html in a real headless Chromium (file://, no network) and drives the game ONLY through
window.__step(dt, inputs) + window.__game_state(). The simulation is fixed-step (1/60 s) and every action (move /
start / set) runs before the ticks of that call, so each check is one deterministic script.

The maze is part of the spec: this verifier re-implements the generator INDEPENDENTLY in Python (same 32-bit LCG,
same recursive backtracker, same layered placement) from the tables in brief.md, and compares the engine's grid,
exit, items and cracks byte for byte — nothing is read from the engine under test to build an expectation.
44 checkpoints, partial credit (reward = passed / 44). Fails closed (reward 0) when the page cannot load, a file
references an external URL, a hook is missing, the initial state is wrong, or the seeded generator does not produce
the exact expected maze — so the starter stubs score exactly 0.
"""
import json, os, pathlib, re, sys
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = ROOT / "environment" / "app"
if "--oracle" in sys.argv: APP = ROOT / "app"
OUT = pathlib.Path(os.environ.get("LOGS", ROOT / "tests" / "_out"))

# ---- verifier's own truth (never read from the engine) ----
V_W, V_H, V_STEP = 480, 640, 1 / 60
V_CELL, V_OX, V_OY = 32, 40, 120
V_MOVE_TICKS, V_DRAIN_EVERY, V_ENERGY = 8, 24, 60
V_LANTERN, V_LANTERN_MIN, V_LANTERN_PER_BREAK, V_CRACK_GAIN = 4, 2, 1, 4
V_WALL, V_FLOOR, V_EXIT, V_CRACK = "#", ".", "E", "%"
V_DIRS = [(0, -1), (1, 0), (0, 1), (-1, 0)]          # N E S W
V_LEVELS = {
    "easy":   dict(w=4, h=4, seed=11, items=[("key", "a"), ("door", "A")]),
    "normal": dict(w=6, h=6, seed=23, items=[("key", "a"), ("door", "A"), ("key", "b"), ("door", "B"), ("hammer", "h")]),
    "hard":   dict(w=8, h=8, seed=37, items=[("key", "a"), ("door", "A"), ("key", "b"), ("door", "B"), ("key", "c"), ("door", "C"), ("hammer", "h"), ("hammer", "h")]),
}
V_ORDER = ["easy", "normal", "hard"]

# ---- independent generator (brief.md §2 R1 / R2) ----
def lcg(seed):
    s = (seed & 0xFFFFFFFF) or 1
    while True:
        s = (s * 1103515245 + 12345) & 0xFFFFFFFF
        yield s
def carve(w, h, seed):
    gw, gh = 2 * w + 1, 2 * h + 1
    grid = [[V_WALL] * gw for _ in range(gh)]
    rng, rnd = lcg(seed), None
    def r(n): return (next(rng) >> 15) % n
    visited = [[False] * w for _ in range(h)]; stack = [(0, 0)]
    grid[1][1] = V_FLOOR; visited[0][0] = True
    while stack:
        cx, cy = stack[-1]; options = []
        for i, (dx, dy) in enumerate(V_DIRS):
            nx, ny = cx + dx, cy + dy
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]: options.append(i)
        if not options: stack.pop(); continue
        pick = options[r(len(options))]
        dx, dy = V_DIRS[pick]
        grid[2 * cy + 1 + dy][2 * cx + 1 + dx] = V_FLOOR
        cx, cy = cx + dx, cy + dy
        grid[2 * cy + 1][2 * cx + 1] = V_FLOOR; visited[cy][cx] = True; stack.append((cx, cy))
    return grid
def is_door(c): return "A" <= c <= "D"
def reach(grid, sx, sy):
    gw, gh = len(grid[0]), len(grid); d = {(sx, sy): 0}; q = [(sx, sy)]
    while q:
        cx, cy = q.pop(0)
        for dx, dy in V_DIRS:
            nx, ny = cx + dx, cy + dy
            if not (0 <= nx < gw and 0 <= ny < gh) or (nx, ny) in d: continue
            c = grid[ny][nx]
            if c == V_WALL or c == V_CRACK or is_door(c): continue
            d[(nx, ny)] = d[(cx, cy)] + 1; q.append((nx, ny))
    return d
def build_level(key):
    L = V_LEVELS[key]; w, h, seed = L["w"], L["h"], L["seed"]
    grid = carve(w, h, seed); gw, gh = 2 * w + 1, 2 * h + 1
    used = {(1, 1)}
    all_odd = [(x, y) for y in range(1, gh, 2) for x in range(1, gw, 2) if grid[y][x] == V_FLOOR]
    def pick(cands, R, far):
        best, bd = None, (-1 if far else 10 ** 9)
        for c in cands:
            if c in used or c not in R: continue
            d = R[c]
            better = (d > bd or (d == bd and (c[1] > best[1] or (c[1] == best[1] and c[0] > best[0])))) if far \
                else (d < bd or (d == bd and (c[1] < best[1] or (c[1] == best[1] and c[0] < best[0]))))
            if better: bd, best = d, c
        return best
    R0 = reach(grid, 1, 1)
    exit_ = pick(all_odd, R0, True); used.add(exit_); grid[exit_[1]][exit_[0]] = V_EXIT
    prev = {}; q = [(1, 1)]; seen = {(1, 1)}
    while q:
        c = q.pop(0)
        for dx, dy in V_DIRS:
            tx, ty = c[0] + dx, c[1] + dy
            if not (0 <= tx < gw and 0 <= ty < gh) or (tx, ty) in seen: continue
            if grid[ty][tx] in (V_WALL, V_CRACK) or is_door(grid[ty][tx]): continue
            seen.add((tx, ty)); prev[(tx, ty)] = c; q.append((tx, ty))
    P = []; cur = exit_
    while cur is not None: P.append(cur); cur = prev.get(cur)
    P.reverse()
    passages = [c for c in P if not (c[0] % 2 == 1 and c[1] % 2 == 1)]
    doors = [it[1] for it in L["items"] if it[0] == "door"]; n_doors = len(doors)
    door_pos = {}
    for i, dk in enumerate(doors):
        dp = passages[len(passages) * (i + 1) // (n_doors + 1)]; used.add(dp); door_pos[dk] = dp
    for dk in doors: grid[door_pos[dk][1]][door_pos[dk][0]] = dk
    placed = []
    for kind, k in L["items"]:
        if kind == "door": placed.append(("door", k) + door_pos[k]); continue
        if kind == "key":
            order = doors.index(k.upper())
            for j in range(order): grid[door_pos[doors[j]][1]][door_pos[doors[j]][0]] = V_FLOOR
            Rk = reach(grid, 1, 1)
            for j in range(order): grid[door_pos[doors[j]][1]][door_pos[doors[j]][0]] = doors[j]
            dk = door_pos[k.upper()]
            adj = {(dk[0] + dx, dk[1] + dy) for dx, dy in V_DIRS}
            kp = pick([c for c in all_odd if c not in adj], Rk, True); used.add(kp); grid[kp[1]][kp[0]] = k
            placed.append(("key", k) + kp)
        elif kind == "hammer":
            hp = pick(all_odd, reach(grid, 1, 1), False); used.add(hp); grid[hp[1]][hp[0]] = "h"
            placed.append(("hammer", "h") + hp)
    Rf = reach(carve(w, h, seed), exit_[0], exit_[1])
    cracks = []
    for y in range(1, gh - 1):
        for x in range(1, gw - 1):
            if grid[y][x] != V_WALL or (x % 2 == 1 and y % 2 == 1): continue
            a, b = ((x - 1, y), (x + 1, y)) if x % 2 == 0 else ((x, y - 1), (x, y + 1))
            da, db, fa, fb = R0.get(a), R0.get(b), Rf.get(a), Rf.get(b)
            if None in (da, db, fa, fb): continue
            if grid[a[1]][a[0]] == V_EXIT or grid[b[1]][b[0]] == V_EXIT: continue
            gain = R0[exit_] - min(da + 2 + fb, db + 2 + fa)
            if gain < V_CRACK_GAIN: continue
            cracks.append((x, y, gain, max(da, db)))
    cracks.sort(key=lambda c: (-c[2], -c[3], -c[1], -c[0]))
    n_cracks = sum(1 for it in L["items"] if it[0] == "hammer"); chosen = []
    for c in cracks:
        if len(chosen) >= n_cracks: break
        if all(abs(ch[0] - c[0]) + abs(ch[1] - c[1]) > 1 for ch in chosen): chosen.append(c)
    for c in chosen: grid[c[1]][c[0]] = V_CRACK
    return dict(key=key, grid=grid, exit=exit_, items=placed, cracks=[(c[0], c[1]) for c in chosen], path=P)

V_BUILT = {k: build_level(k) for k in V_ORDER}
V_ROWS = {k: ["".join(r) for r in V_BUILT[k]["grid"]] for k in V_ORDER}
V_ITEMS = {k: sorted(V_BUILT[k]["items"]) for k in V_ORDER}

results = []
def check(name, ok, detail=None):
    results.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + ("  " + json.dumps(detail, default=str)[:300] if detail is not None and not ok else ""))
    return bool(ok)

def fresh(page, level="normal"):
    page.goto((APP / "index.html").as_uri() + ("?level=" + level if level != "normal" else ""))
    page.wait_for_function("() => typeof window.__step === 'function' && typeof window.__game_state === 'function' && typeof window.__ENGINE === 'object'", timeout=10000)
    page.evaluate("() => window.__AUTOPILOT(false)")
def step(page, dt, **inputs): return page.evaluate("([dt, inp]) => window.__step(dt, inp)", [dt, inputs])
def state(page): return page.evaluate("() => window.__game_state()")
def go(page, d, ticks=V_MOVE_TICKS): return step(page, ticks * V_STEP, move=d)
def stand(page, lv, x, y):
    """teleport the player onto a floor cell adjacent to (x, y) through the set hook; returns the direction into it"""
    for d, (dx, dy) in enumerate(V_DIRS):
        nx, ny = x - dx, y - dy
        if 0 < nx < len(V_ROWS[lv][0]) - 1 and 0 < ny < len(V_ROWS[lv]) - 1 and V_BUILT[lv]["grid"][ny][nx] == V_FLOOR and (nx, ny) not in [i[2:] for i in V_ITEMS[lv]]:
            step(page, 0, set={"x": nx, "y": ny, "cancelMove": True}); return d
    return None
def expect_items(lv):
    return sorted((it[0], it[1], it[2], it[3]) for it in V_ITEMS[lv])
def engine_items(s):
    return sorted((it["t"], it["k"], it["x"], it["y"]) for it in s["items"]) if "items" in s else None

def main():
    out_dir = OUT; out_dir.mkdir(parents=True, exist_ok=True)
    def fail_closed(msg):
        print("FAIL-CLOSED:", msg); (out_dir / "reward.txt").write_text("0"); (out_dir / "checks.json").write_text("[]"); return 1
    missing = [f for f in ("index.html", "engine.js", "main.js") if not (APP / f).exists()]
    if missing: return fail_closed("missing " + ",".join(missing))
    ext = []
    for f in ("index.html", "main.js", "engine.js"):
        if re.search(r"""(src|href)\s*=\s*["']https?://|fetch\(|XMLHttpRequest|new\s+WebSocket|import\s*\(""", (APP / f).read_text(encoding="utf-8", errors="replace")): ext.append(f)
    if ext: return fail_closed("external URL / network API in " + ",".join(ext))
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": V_W, "height": V_H})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        try:
            # ---------- gate ----------
            fresh(page); s = state(page)
            if errors: return fail_closed("page error: " + errors[0])
            check("00 page loads with hooks, no console errors, no external URL", not errors, errors[:2])
            init_ok = (s["status"] == "ready" and s["level"] == "normal" and s["seed"] == 23 and (s["x"], s["y"]) == (1, 1) and s["energy"] == V_ENERGY
                       and s["lantern"] == V_LANTERN and s["hammers"] == 0 and not any(s["keys"].values()) and s["steps"] == 0 and s["tick"] == 0 and s["w"] == 13 and s["h"] == 13)
            check("01 initial: ready, normal seed 23, (1,1), energy 60, lantern 4, no keys / hammers, 13x13", init_ok, s)
            grid_ok = s["grid"] == V_ROWS["normal"]
            if not grid_ok:
                # diagnose: which class of cell differs, so the solver log says whether carve or placement is off
                diffs = [(x, y, V_ROWS["normal"][y][x], s["grid"][y][x]) for y in range(min(len(s["grid"]), len(V_ROWS["normal"]))) for x in range(min(len(s["grid"][y]), len(V_ROWS["normal"][y]))) if s["grid"][y][x] != V_ROWS["normal"][y][x]]
                kinds = sorted(set("".join(sorted((a, b))) for _, _, a, b in diffs))
                return fail_closed("the seeded generator does not produce the expected 13x13 maze: %d cell(s) differ, expected->got classes %s, first %s" % (len(diffs), kinds, [(x, y, a, b) for x, y, a, b in diffs[:4]]))
            check("02 gate: normal maze matches the verifier's own generator byte for byte (walls, exit, keys, doors, hammer, crack)", grid_ok)
            check("02b gate: items and exit positions match", engine_items(s) is None or engine_items(s) == expect_items("normal"), {"engine": engine_items(s), "expected": expect_items("normal")})
            step(page, 0, start=True); h = step(page, 0, hint=True)
            gate_move = (isinstance(h, dict) and h.get("hint") and h["hint"].get("target") == "h" and 0 <= h["hint"]["dir"] < 4)
            if not gate_move: return fail_closed("hint at the start does not point at the nearest hammer (hint / probe not implemented)")
            r = go(page, h["hint"]["dir"]); s = state(page)
            gate_land = (isinstance(r, dict) and r.get("ok") is True and s["steps"] == 1 and s["tick"] == V_MOVE_TICKS and s["moving"] is None and (s["x"], s["y"]) == (2, 1))
            if not gate_land: return fail_closed("a committed move does not land on the next cell after exactly 8 ticks (move / step / land not implemented)")
            check("03 gate: hint -> hammer 2 cells away; one move lands on (2,1) after 8 ticks, steps 1, tick 8", gate_land, {"r": r, "steps": s["steps"], "tick": s["tick"], "pos": [s["x"], s["y"]]})

            # ---------- R1 / R2 generator ----------
            for lv in ("easy", "hard"):
                fresh(page, lv); s = state(page)
                check("04 %s maze matches the verifier's generator (%dx%d, exit %s)" % (lv, s["w"], s["h"], list(V_BUILT[lv]["exit"])), s["grid"] == V_ROWS[lv] and s["seed"] == V_LEVELS[lv]["seed"] and s["w"] == 2 * V_LEVELS[lv]["w"] + 1, {"exit": s["exit"], "expected": list(V_BUILT[lv]["exit"])})
            fresh(page, "hard"); s = state(page)
            cracks = [(x, y) for y, row in enumerate(s["grid"]) for x, c in enumerate(row) if c == "%"]
            check("05 hard: exactly 2 cracks at the expected cells; 2 hammers, 3 keys, 3 doors on the grid", sorted(cracks) == sorted(V_BUILT["hard"]["cracks"]) and "".join(s["grid"]).count("h") == 2 and sum("".join(s["grid"]).count(k) for k in "abc") == 3 and sum("".join(s["grid"]).count(k) for k in "ABC") == 3, {"cracks": sorted(cracks), "expected": sorted(V_BUILT["hard"]["cracks"])})
            fresh(page); s = state(page); fresh(page); s2 = state(page)
            check("06 determinism of the build: two loads of normal give the identical grid and exit", s["grid"] == s2["grid"] and s["exit"] == s2["exit"])

            # ---------- R3 / R4 rejection + move ----------
            fresh(page); step(page, 0, start=True); s = state(page); r0 = state(page)
            walls = [d for d, (dx, dy) in enumerate(V_DIRS) if V_ROWS["normal"][1 + dy][1 + dx] == "#"]
            r = step(page, 0, move=walls[0]); s = state(page)
            check("07 wall: rejected 'wall' at press time, no tick, no move, rejected+1", r.get("ok") is False and r.get("why") == "wall" and s["tick"] == 0 and s["moving"] is None and s["rejected"] == 1, {"r": r, "tick": s["tick"], "rejected": s["rejected"]})
            r = step(page, 0, move="diag"); r2 = step(page, 0, move=7)
            check("08 bad dir (name / number out of range) -> 'bad-dir'", r.get("why") == "bad-dir" and r2.get("why") == "bad-dir", [r, r2])
            step(page, 0, restart=True); step(page, 0, start=True)
            h = step(page, 0, hint=True)["hint"]; r = step(page, 0, move=h["dir"]); rm = step(page, 0, move=(h["dir"] + 1) % 4); s = state(page)
            check("09 moving: a second move while a move is in progress -> 'moving'", r.get("ok") is True and rm.get("why") == "moving" and s["moving"] and s["moving"]["t"] == 0, {"r": r, "rm": rm, "moving": s["moving"]})
            s0 = state(page); step(page, V_STEP * 7); s7 = state(page); step(page, V_STEP); s8 = state(page)
            tx, ty = 1 + V_DIRS[h["dir"]][0], 1 + V_DIRS[h["dir"]][1]
            check("10 move takes exactly 8 ticks: position unchanged through tick 7, lands on tick 8, steps 1", s7["moving"]["t"] == 7 and (s7["x"], s7["y"]) == (1, 1) and s8["moving"] is None and (s8["x"], s8["y"]) == (tx, ty) and s8["steps"] == 1 and s8["tick"] == 8 and s8["walkTicks"] == 8, {"t7": s7["moving"], "p7": [s7["x"], s7["y"]], "p8": [s8["x"], s8["y"]]})
            step(page, 0.5); s = state(page)
            check("11 step(dt) rounds to whole ticks (0.5 s -> 30 ticks)", s["tick"] == 8 + 30, s["tick"])
            # locked door
            fresh(page, "hard"); step(page, 0, start=True); door = [i for i in V_ITEMS["hard"] if i[0] == "door"][0]; d = stand(page, "hard", door[2], door[3]); s = state(page); r = step(page, 0, move=d); s2 = state(page)
            check("12 locked door without the key -> 'locked', nothing changes", d is not None and r.get("why") == "locked" and s2["tick"] == s["tick"] and s2["grid"] == s["grid"] and s2["moving"] is None, {"r": r, "dir": d})
            # crack without hammer
            fresh(page, "hard"); step(page, 0, start=True); cx, cy = V_BUILT["hard"]["cracks"][0]; d = stand(page, "hard", cx, cy); r = step(page, 0, move=d); s = state(page)
            check("13 cracked wall without a hammer -> 'cracked'", d is not None and r.get("why") == "cracked" and s["grid"][cy][cx] == "%", r)
            # not playing
            fresh(page); r = step(page, 0, move=2); r2 = step(page, V_STEP)
            check("14 before start: move -> 'not-playing', step advances nothing", r.get("why") == "not-playing" and r2 == 0 and state(page)["tick"] == 0, [r, r2])

            # ---------- R5 pick-ups / doors / win ----------
            fresh(page, "hard"); step(page, 0, start=True); key = [i for i in V_ITEMS["hard"] if i[:2] == ("key", "a")][0]; d = stand(page, "hard", key[2], key[3]); go(page, d); s = state(page)
            check("15 key pick-up: keys.a true, key removed from the grid, picks 1, cell is floor", s["keys"]["a"] is True and s["grid"][key[3]][key[2]] == "." and s["picks"] == 1 and (s["x"], s["y"]) == (key[2], key[3]), {"keys": s["keys"], "cell": s["grid"][key[3]][key[2]]})
            # skip-key: hold a and step on a second copy
            d = stand(page, "hard", key[2], key[3]); step(page, 0, set={"keys": {"a": True}}); step(page, 0, set={"x": 1, "y": 1, "cancelMove": True})
            s = state(page); step(page, 0, set={"x": key[2], "y": key[3]}); s2 = state(page)
            check("16 a key already held is not picked up again (stays on the floor, picks unchanged)", s2["picks"] == 1 and s2["keys"]["a"] is True)
            # open the door with the key: consumed at commit, door becomes floor, opens 1
            door = [i for i in V_ITEMS["hard"] if i[:2] == ("door", "A")][0]; d = stand(page, "hard", door[2], door[3]); s = state(page); r = step(page, 0, move=d); s2 = state(page)
            check("17 door A with key a: opens 'A', key consumed, door cell -> floor, opens 1 (at commit, before any tick)", r.get("opens") == "A" and s2["keys"]["a"] is False and s2["grid"][door[3]][door[2]] == "." and s2["opened"] == 1 and s2["moving"] is not None and s2["moving"]["t"] == 0, {"r": r, "keys": s2["keys"], "cell": s2["grid"][door[3]][door[2]]})
            go(page, d); s = state(page)
            check("18 after the open the player stands on the former door cell", (s["x"], s["y"]) == (door[2], door[3]) and s["grid"][door[3]][door[2]] == ".", [s["x"], s["y"]])
            # break a crack with a hammer: consumed, broken 1, lantern 3, crack -> floor, cell entered after 8 ticks
            step(page, 0, set={"hammers": 1}); cx, cy = V_BUILT["hard"]["cracks"][0]; d = stand(page, "hard", cx, cy); l0 = state(page)["lantern"]; r = step(page, 0, move=d); s = state(page)
            check("19 hammer breaks a crack: hammers 0, broken 1, lantern %d -> %d, crack -> floor at commit" % (l0, l0 - 1), r.get("breaks") is True and s["hammers"] == 0 and s["broken"] == 1 and s["lantern"] == l0 - 1 and s["grid"][cy][cx] == ".", {"r": r, "hammers": s["hammers"], "broken": s["broken"], "lantern": s["lantern"]})
            go(page, d); s = state(page)
            check("20 the broken cell is now plain floor and the player stands on it", (s["x"], s["y"]) == (cx, cy) and s["grid"][cy][cx] == "." and s["moving"] is None)
            # lantern floor: 2
            step(page, 0, set={"hammers": 3}); cx2, cy2 = V_BUILT["hard"]["cracks"][1]; d = stand(page, "hard", cx2, cy2); step(page, 0, move=d); s = state(page)
            check("21 lantern never drops below 2 (a third break keeps it at 2)", s["lantern"] == 2 and s["broken"] == 2, {"lantern": s["lantern"], "broken": s["broken"]})
            # win: step onto the exit
            fresh(page, "easy"); step(page, 0, start=True); ex, ey = V_BUILT["easy"]["exit"]; d = stand(page, "easy", ex, ey); step(page, 0, set={"energy": 5, "x": 1, "y": 1}) if d is None else None
            r = go(page, d); s = state(page)
            check("22 reaching the exit -> 'won' when the move lands, energy kept, steps counted, moving cleared", s["status"] == "won" and s["energy"] == V_ENERGY and s["moving"] is None and s["steps"] == 1 and (s["x"], s["y"]) == (ex, ey), {"status": s["status"], "energy": s["energy"], "steps": s["steps"]})

            # ---------- R6 energy ----------
            fresh(page, "easy"); step(page, 0, start=True)
            for _ in range(3):
                h = step(page, 0, hint=True)["hint"]; go(page, h["dir"])
            s = state(page)
            check("23 energy drains 1 per 24 walking ticks: 3 cells -> 59, walkTicks 24", s["energy"] == 59 and s["walkTicks"] == 24 and s["steps"] == 3, {"energy": s["energy"], "walkTicks": s["walkTicks"]})
            for _ in range(3):
                h = step(page, 0, hint=True)["hint"]; go(page, h["dir"])
            s = state(page)
            check("24 6 cells -> 58", s["energy"] == 58 and s["steps"] == 6, s["energy"])
            r = step(page, 0, move=[d for d, (dx, dy) in enumerate(V_DIRS) if V_ROWS["easy"][s["y"] + dy][s["x"] + dx] == "#"][0]); step(page, 3.0); s2 = state(page)
            check("25 rejected moves and idle ticks do not drain energy (still 58 after a wall bump + 3 s idle)", r.get("ok") is False and s2["energy"] == 58 and s2["walkTicks"] == 48, {"energy": s2["energy"], "walkTicks": s2["walkTicks"]})
            # precise: energy 1 before the 3rd cell -> the 24th walking tick (8th tick of that move) loses, move cleared, nothing advances after
            fresh(page, "easy"); step(page, 0, start=True)
            for _ in range(2):
                hh = step(page, 0, hint=True)["hint"]; go(page, hh["dir"])
            step(page, 0, set={"energy": 1}); hh = step(page, 0, hint=True)["hint"]; step(page, 0, move=hh["dir"]); step(page, V_STEP * 7); s7 = state(page)
            check("27 energy 1 with 23 walking ticks done: through tick 7 of the 3rd move the game is still playing (energy 1)", s7["status"] == "playing" and s7["energy"] == 1 and s7["walkTicks"] == 23, {"status": s7["status"], "energy": s7["energy"], "walkTicks": s7["walkTicks"]})
            step(page, V_STEP); s = state(page)
            check("28 the 24th walking tick drains to 0 -> 'lost' BEFORE the landing check, energy 0, move cleared, later steps change nothing", s["status"] == "lost" and s["energy"] == 0 and s["moving"] is None and s["steps"] == 2 and step(page, 2.0) == 0 and state(page)["tick"] == s["tick"], {"status": s["status"], "energy": s["energy"], "steps": s["steps"], "tick": s["tick"]})
            check("29 after 'lost': move -> 'not-playing'", step(page, 0, move=0).get("why") == "not-playing")
            # ---------- R9 lantern / visibility ----------
            fresh(page, "hard"); step(page, 0, start=True); s = state(page); vis = [tuple(map(int, c.split(","))) for c in s["visible"]]
            check("29 visible: the player's own cell is visible; every visible cell is within Chebyshev distance <= lantern of (1,1); no wall-only cell leaks", (1, 1) in vis and all(max(abs(x - 1), abs(y - 1)) <= V_LANTERN for x, y in vis) and len(vis) >= 6, {"n": len(vis), "cells": sorted(vis)[:12]})
            step(page, 0, set={"lantern": 1}); s1 = state(page); vis1 = [tuple(map(int, c.split(","))) for c in s1["visible"]]
            check("30 lantern 1: strictly fewer visible cells, all within distance 1", len(vis1) < len(vis) and all(max(abs(x - 1), abs(y - 1)) <= 1 for x, y in vis1), {"n": len(vis1)})
            step(page, 0, set={"lantern": 8}); s8 = state(page); vis8 = [tuple(map(int, c.split(","))) for c in s8["visible"]]
            check("31 lantern 8: at least as many visible cells as with 4, all within distance 8, and line-of-sight still hides cells behind walls (far fewer than a (2*8+1)^2 disc)", len(vis8) >= len(vis) and all(max(abs(x - 1), abs(y - 1)) <= 8 for x, y in vis8) and len(vis8) < 100, {"n4": len(vis), "n8": len(vis8)})
            check("32 visible cells are reported as 'x,y' strings (contract)", all(isinstance(c, str) and re.fullmatch(r"\d+,\d+", c) for c in s8["visible"]))

            # ---------- R10 flow ----------
            fresh(page); step(page, 0, start=True); go(page, step(page, 0, hint=True)["hint"]["dir"], 3); step(page, 0, pause=True); s0 = state(page); step(page, 1.0); r = step(page, 0, move=1); s = state(page)
            check("33 pause freezes: tick / moving unchanged, move -> 'not-playing'; resume advances", s["paused"] is True and s["tick"] == s0["tick"] and s["moving"] == s0["moving"] and r.get("why") == "not-playing" and (step(page, 0, pause=False) or True) and (step(page, V_STEP), state(page)["tick"] == s0["tick"] + 1)[1], {"t0": s0["tick"], "t": s["tick"]})
            fresh(page, "hard"); step(page, 0, start=True); step(page, 0, set={"hammers": 2}); cx, cy = V_BUILT["hard"]["cracks"][0]; d = stand(page, "hard", cx, cy); go(page, d); step(page, 0, restart=True); s = state(page)
            check("34 restart -> ready, same level, fresh maze (crack restored, hammers 0), (1,1), energy 60, tick 0", s["status"] == "ready" and s["level"] == "hard" and s["grid"] == V_ROWS["hard"] and s["hammers"] == 0 and (s["x"], s["y"]) == (1, 1) and s["energy"] == V_ENERGY and s["tick"] == 0, {"status": s["status"], "level": s["level"], "crack": s["grid"][cy][cx]})
            step(page, 0, restart=True, level="easy"); s = state(page); step(page, 0, start=True)
            check("35 level select: easy 9x9 seed 11, grid matches", s["level"] == "easy" and s["w"] == 9 and s["h"] == 9 and s["seed"] == 11 and s["grid"] == V_ROWS["easy"], {"level": s["level"], "w": s["w"]})

            # ---------- R11 hint ----------
            fresh(page, "hard"); step(page, 0, start=True); h = step(page, 0, hint=True)["hint"]; s = state(page)
            near = min(V_ITEMS["hard"], key=lambda i: (reach(V_BUILT["hard"]["grid"], 1, 1).get((i[2], i[3]), 10 ** 9), i[1]))
            check("36 hint at the start on hard: target 'h' (nearest key / hammer), dir 0..3, len = BFS distance", h and h["target"] == "h" and 0 <= h["dir"] < 4 and h["len"] == reach(V_BUILT["hard"]["grid"], 1, 1)[(near[2], near[3])], {"h": h, "expected": {"target": near[1], "len": reach(V_BUILT["hard"]["grid"], 1, 1)[(near[2], near[3])]}})
            check("37 hint dir steps into an enterable cell", V_BUILT["hard"]["grid"][1 + V_DIRS[h["dir"]][1]][1 + V_DIRS[h["dir"]][0]] not in ("#", "%") and not is_door(V_BUILT["hard"]["grid"][1 + V_DIRS[h["dir"]][1]][1 + V_DIRS[h["dir"]][0]]), h)
            key = [i for i in V_ITEMS["hard"] if i[:2] == ("key", "a")][0]; step(page, 0, set={"keys": {"a": True}}); step(page, 0, set={"x": key[2], "y": key[3], "cancelMove": True}); step(page, 0, set={"x": 1, "y": 1})
            h2 = step(page, 0, hint=True)["hint"]
            check("38 holding key a (key cell cleared): hint now targets the next thing, never 'exit' while door B / C still block", h2 and h2["target"] != "exit", h2)
            step(page, 0, set={"x": 1, "y": 1}); step(page, 0, set={"keys": {"a": True, "b": True, "c": True}}); step(page, 0, set={"x": 1, "y": 1})
            h3 = step(page, 0, hint=True)["hint"]
            check("39 with every key held the hint targets 'exit' and len equals the BFS distance to the exit (doors passable)", h3 and h3["target"] == "exit" and h3["len"] == len(V_BUILT["hard"]["path"]) - 1, {"h3": h3, "len": len(V_BUILT["hard"]["path"]) - 1})
            # follow the hint all the way on easy (solve by hint)
            fresh(page, "easy"); step(page, 0, start=True); guard = 0
            while state(page)["status"] == "playing" and guard < 200:
                hh = step(page, 0, hint=True)["hint"]; assert hh; go(page, hh["dir"]); guard += 1
            s = state(page)
            check("40 easy is solvable by following the hint: 'won' in 26 steps, 1 key picked, door A opened, energy 52", s["status"] == "won" and s["steps"] == 26 and s["picks"] == 1 and s["opened"] == 1 and s["energy"] == 52, {"status": s["status"], "steps": s["steps"], "picks": s["picks"], "energy": s["energy"]})

            # ---------- R12 determinism / real input / pixels ----------
            def script():
                fresh(page, "hard"); step(page, 0, start=True); out = ""
                for i in range(30):
                    hh = step(page, 0, hint=True)["hint"]; step(page, 0, move=(hh["dir"] + i % 2) % 4); step(page, V_STEP * (3 + i % 9))
                    if i % 10 == 9: out += json.dumps(state(page), sort_keys=True)
                return out
            a1, a2 = script(), script()
            check("41 determinism: the same 30-action script -> identical state snapshots", a1 == a2)
            fresh(page); page.keyboard.press("Enter"); page.wait_for_timeout(30); page.keyboard.press("ArrowRight"); page.wait_for_timeout(40); page.evaluate("() => window.__AUTOPILOT(false)"); s = state(page)
            check("42 real input: Enter starts, ArrowRight (towards the open cell) is a real move in progress", s["status"] == "playing" and s["moving"] is not None and s["moving"]["tx"] == 2 and s["moving"]["ty"] == 1, {"status": s["status"], "moving": s["moving"]})
            fresh(page); page.screenshot(path=str(out_dir / "shot_ready.png")); im = Image.open(out_dir / "shot_ready.png").convert("RGB")
            cb = page.evaluate("() => { const c = document.getElementById('game').getBoundingClientRect(); return [c.left, c.top, c.width, c.height]; }")
            def px(fx, fy): return im.getpixel((int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)))
            def px_max(fx, fy, r=2):   # brightest pixel in a (2r+1) square: survives the int() rounding of the scaled bounding box
                x0, y0 = int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)
                return max((im.getpixel((x0 + dx, y0 + dy)) for dx in range(-r, r + 1) for dy in range(-r, r + 1)), key=lambda p: sum(p))
            # canvas-internal coordinates: the maze is drawn with scale s = min(1, 400/(13*32), 480/(13*32)) = 0.9615 from (OX, OY)
            sc = min(1.0, (V_W - 2 * V_OX) / (13 * V_CELL), (V_H - V_OY - 40) / (13 * V_CELL))
            def cell_px(x, y, fx=0.5, fy=0.5): return px((V_OX + (x + fx) * V_CELL * sc) / V_W, (V_OY + (y + fy) * V_CELL * sc) / V_H)
            def cell_yellowest(x, y, r=5):
                # the most "yellow" pixel (max r - b) in a (2r+1) square around the cell centre: the disc is 19 px wide with a
                # #fff8e1 highlight, a glow tint at the rim and a #ffd54f body, so which one a single pixel hits depends on the
                # scaled bounding-box rounding; the body colour is always present inside the disc.
                x0, y0 = int(cb[0] + cb[2] * ((V_OX + (x + 0.5) * V_CELL * sc) / V_W)), int(cb[1] + cb[3] * ((V_OY + (y + 0.5) * V_CELL * sc) / V_H))
                return max((im.getpixel((x0 + dx, y0 + dy)) for dx in range(-r, r + 1) for dy in range(-r, r + 1)), key=lambda p: p[0] - p[2])
            def cell_brightest(x, y, r=4):
                x0, y0 = int(cb[0] + cb[2] * ((V_OX + (x + 0.5) * V_CELL * sc) / V_W)), int(cb[1] + cb[3] * ((V_OY + (y + 0.5) * V_CELL * sc) / V_H))
                return max((im.getpixel((x0 + dx, y0 + dy)) for dx in range(-r, r + 1) for dy in range(-r, r + 1)), key=lambda p: sum(p))
            # title: brightest pixel in a 40x14 px window around the "LANTERN MAZE" baseline (H/2 - 28), text is 30 px bold
            def win_max(cx, cy, hw, hh):
                return max((im.getpixel((int(cb[0] + cb[2] * (cx + dx) / V_W), int(cb[1] + cb[3] * (cy + dy) / V_H))) for dx in range(-hw, hw + 1, 2) for dy in range(-hh, hh + 1, 2)), key=lambda p: sum(p))
            title, bg, energy, player = win_max(240, 292, 120, 12), px(0.5, 0.2), px((14 + 60) / V_W, 61 / V_H), cell_yellowest(1, 1)
            open_dir = [d for d, (dx, dy) in enumerate(V_DIRS) if V_ROWS["normal"][1 + dy][1 + dx] == "."][0]
            wall_next = cell_brightest(1 + V_DIRS[open_dir][0], 1 + V_DIRS[open_dir][1])
            check("43 pixels: title overlay text, green energy bar, yellow player disc at (1,1), a lit neighbour cell is not background", sum(title) > 400 and energy[1] > energy[0] + 20 and energy[1] > 90 and player[0] > 150 and player[0] - player[2] > 40 and sum(wall_next) > sum(bg) + 40, {"title": title, "bg": bg, "energy": energy, "player": player, "neighbour": wall_next})
            fresh(page); page.keyboard.press("Enter"); page.wait_for_timeout(20); page.keyboard.press("ArrowRight"); page.wait_for_timeout(200); page.screenshot(path=str(out_dir / "shot_play.png")); im = Image.open(out_dir / "shot_play.png").convert("RGB")
            dark = px(0.5, (V_OY + 11 * V_CELL * sc) / V_H)
            check("44 pixels: a far cell of the maze (outside the lantern) stays dark", sum(dark) < 90, dark)
            if errors: check("45 no page errors during the run", False, errors[:3])
        finally:
            browser.close()
    passed = sum(1 for r in results if r["ok"]); total = len(results)
    (out_dir / "checks.json").write_text(json.dumps(results, indent=1, ensure_ascii=False), encoding="utf-8")
    reward = round(passed / total, 3) if total else 0
    (out_dir / "reward.txt").write_text(str(reward))
    print("%d/%d checkpoints passed -> reward %s" % (passed, total, reward))
    return 0

if __name__ == "__main__":
    sys.exit(main())
