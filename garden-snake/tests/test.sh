#!/bin/bash
# Garden Snake verifier — Harbor entry. Verifies the app in $WS/app (default /workspace) with the same Playwright
# verifier as tests/test_browser.py (headless Chromium, file://, no network) and writes $LOGS/reward.txt.
#
# 22 checkpoints (partial credit, reward = passed / 22). Fails closed (reward 0) when the page cannot load, a hook
# is missing, a file references an external URL, the initial state is wrong, or the snake does not move 8 cells in
# the first second after start — so the starter stubs score exactly 0. Every expected number is recomputed by
# this verifier's OWN constants, never read from the engine under test.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
WS="${WS:-/workspace}"
[ -f "$WS/app/index.html" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing $WS/app/index.html"; exit 0; }

python3 - "$WS" "$LOGS_DIR" <<'PY_GARDEN_SNAKE'
#!/usr/bin/env python3
"""Garden Snake verifier (Playwright, headless Chromium, file://, no network).

usage: python tests/test_browser.py            -> verifies environment/app (starter, expected to fail-closed)
       python tests/test_browser.py --oracle   -> verifies app/ (reference build, expected 1.0)
       WS=<dir containing app/> LOGS=<out dir>  -> arbitrary workspace

The same verifier body is embedded in tests/test.sh (Harbor entry). 22 checkpoints (21 numbered + 03b), partial
credit: reward = passed / 22, rounded to 3 decimals.
Fails closed (reward 0) when the page cannot load, a hook is missing, a file references an external URL,
the initial state is wrong, or the snake does not move 8 cells in the first second after start — so the
starter stubs score exactly 0. Every expected number (tick rate, points, combo, growth, respawn length,
speed ramp) is recomputed from this verifier's OWN constants, never read from the engine under test.
Writes $LOGS/reward.txt (default tests/_out/reward.txt) and $LOGS/checks.json.
"""
import json, os, pathlib, sys, io, re
from playwright.sync_api import sync_playwright
from PIL import Image
sys.stdout.reconfigure(encoding="utf-8")

ROOT = pathlib.Path(sys.argv[1])
APP = pathlib.Path(sys.argv[1]) / "app"   # $WS/app

# ---- verifier's own tables (must agree with brief.md; never read from the engine) ----
V_COLS, V_ROWS = 24, 18
V_TICK_RATE, V_TICK_MAX, V_SPEED_EVERY = 8, 16, 5
V_START_LEN, V_START_LIVES, V_RESPAWN_LEN = 4, 3, 3
V_COMBO_WINDOW, V_COMBO_MAX = 4, 4
V_SLOW_DUR, V_GHOST_DUR, V_FOOD_LIFE = 5, 5, 8
V_PTS = {"apple": 10, "golden": 50, "slow": 15, "shrink": 20, "ghost": 25, "life": 30}
V_GROW = {"apple": 1, "golden": 3}
V_LAYOUTS = [
    ["........................"] * 18,
    ["........................", "........................", "........................", "...####..........####...", "...#................#...", "...#................#...",
     "...........##...........", "...........##...........", "...........##...........", "...........##...........", "...........##...........", "...#................#...",
     "...#................#...", "...####..........####...", "........................", "........................", "........................", "........................"],
    ["........................", "..##................##..", "..##................##..", "........................", "........................", "..........####..........",
     "..........####..........", "........................", "......##........##......", "......##........##......", "......##........##......", "........................",
     "..........####..........", "..........####..........", "........................", "........................", "..##................##..", "..##................##.."]]
V_HEAD0 = (9, 11)      # spawn head cell in layout 1

results = []
def check(name, cond, detail=None):
    results.append({"name": name, "pass": bool(cond), "detail": detail})
    print(("PASS " if cond else "FAIL ") + name + ("" if cond else "  <- " + json.dumps(detail, ensure_ascii=False, default=str)[:200]))
    return bool(cond)

def fail_closed(reason):
    print("FAIL-CLOSED:", reason)
    out_dir = pathlib.Path(pathlib.Path(sys.argv[2])); out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "reward.txt").write_text("0")
    (out_dir / "checks.json").write_text(json.dumps({"fail_closed": reason, "results": results}, ensure_ascii=False, indent=1))
    print("reward 0 ->", out_dir / "reward.txt")
    sys.exit(0)

def main():
    url_re = re.compile(r"https?://", re.I)
    for f in APP.glob("*"):
        if f.suffix in (".html", ".js", ".css") and url_re.search(f.read_text(encoding="utf-8", errors="ignore")):
            fail_closed(f"external URL in {f.name}")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 900, "height": 700})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.goto((APP / "index.html").as_uri() + "?seed=20260102&layout=1")
        try:
            page.wait_for_function("typeof window.__game_state === 'function' && typeof window.__step === 'function'", timeout=8000)
        except Exception as e:
            fail_closed("hooks missing: %s" % e)
        if errors: fail_closed("page error: " + errors[0])
        page.evaluate("window.__AUTOPILOT = true")

        def state(): return page.evaluate("window.__game_state()")
        def step(dt, inputs=None): return page.evaluate("([dt, i]) => window.__step(dt, i)", [dt, inputs])
        def run(seconds, inputs=None):
            # batch-advance in 0.5 s chunks (one evaluate per chunk) to avoid per-step IPC cost
            left = seconds
            while left > 1e-9:
                d = min(0.5, left); step(d, inputs); inputs = None; left -= d
        def occupied_cells(s):
            return {(p["r"], p["c"]) for p in s["snake"]} | {(r, c) for r in range(V_ROWS) for c in range(V_COLS) if V_LAYOUTS[s["layout"] - 1][r][c] == "#"}

        # ---- gate ----
        s = state()
        if s["status"] != "ready" or s["lives"] != V_START_LIVES or len(s["snake"]) != V_START_LEN or s["tickRate"] != V_TICK_RATE:
            fail_closed("initial state wrong: %s" % {k: s[k] for k in ("status", "lives", "tickRate", "layout")})
        if (s["snake"][0]["r"], s["snake"][0]["c"]) != V_HEAD0: fail_closed("spawn head not at %s" % (V_HEAD0,))
        for row in V_LAYOUTS[0]:
            if len(row) != V_COLS: fail_closed("verifier layout table broken")
        step(0, {"start": True}); run(1.0)
        s = state()
        if s["status"] != "playing" or s["snakeTick"] != V_TICK_RATE or s["snake"][0]["c"] != V_HEAD0[1] + V_TICK_RATE:
            fail_closed("snake did not move %d cells in the first second (tick %s, head %s)" % (V_TICK_RATE, s["snakeTick"], s["snake"][0]))

        # 01 start -> playing, 8 cells in 1 s (already true, record it)
        check("01 start -> playing; 1 s = 8 ticks, head advanced 8 cells", s["status"] == "playing" and s["snake"][0]["c"] == V_HEAD0[1] + 8, {"tick": s["snakeTick"], "head": s["snake"][0]})

        # 02 direction queue: two quick turns inside one tick are both honoured
        step(0, {"restart": True}); step(0, {"start": True}); run(0.5)
        step(0, {"turn": "up"}); step(0, {"turn": "left"})
        run(0.5)   # 4 ticks: up, left, left, left
        s = state()
        check("02 two quick turns queued: after 4 ticks head is up 1 and left 3", s["snake"][0] == {"r": V_HEAD0[0] - 1, "c": V_HEAD0[1] + 4 - 3}, {"head": s["snake"][0], "dir": s["dir"]})

        # 03 180° reversal ignored
        r = step(0, {"turn": "right"}); check("03 180° reversal (right while heading left) rejected -> turned false", r and r.get("turned") is False, r)
        r = step(0, {"turn": "down"}); check("03b opposite-of-queued accepted (down while heading left)", r and r.get("turned") is True, r)

        # 04 wrap-around on the right edge: restart, go right 3 s (24 cells from c=11 -> wraps to c=11 again)
        step(0, {"restart": True}); step(0, {"start": True}); run(3.0)
        s = state()
        check("04 wrap-around: 24 cells right from c=11 lands on c=11, lives still 3", s["snake"][0]["c"] == 11 and s["lives"] == 3, {"head": s["snake"][0], "lives": s["lives"]})

        # 05 eat apple directly in front
        step(0, {"restart": True}); step(0, {"start": True})
        step(0, {"food": {"r": 9, "c": 12, "kind": "apple"}})
        run(0.125 * 2)   # eat on tick 1, growth visible after tick 2
        s = state()
        food_ok = s["food"] is not None and (s["food"]["r"], s["food"]["c"]) not in occupied_cells(s)
        check("05 apple: +10, combo 1, length 5, apples 1, new apple placed on a free cell", s["score"] == 10 and s["combo"] == 1 and len(s["snake"]) == 5 and s["apples"] == 1 and food_ok,
              {"score": s["score"], "len": len(s["snake"]), "apples": s["apples"], "food": s["food"]})

        # 06 combo: second apple within 4 s -> x2
        step(0, {"food": {"r": 9, "c": s["snake"][0]["c"] + 2, "kind": "apple"}})
        run(0.125 * 2)
        s = state()
        check("06 combo: second apple within 4 s scores 20 (combo x2)", s["score"] == 30 and s["combo"] == 2 and s["comboLeft"] > 3, {"score": s["score"], "combo": s["combo"], "left": s["comboLeft"]})

        # 07 combo window expires -> back to x1
        run(4.5)
        s = state()
        step(0, {"food": {"r": 9, "c": (s["snake"][0]["c"] + 2) % V_COLS, "kind": "apple"}})
        run(0.125 * 2)
        s = state()
        check("07 combo resets after 4 s: third apple scores 10 (combo 1)", s["score"] == 40 and s["combo"] == 1, {"score": s["score"], "combo": s["combo"]})

        # 08 golden: +50, grows 3
        step(0, {"food": {"r": 9, "c": s["snake"][0]["c"] + 2, "kind": "golden"}})
        run(0.125 * 4)
        s = state()
        check("08 golden apple inside the combo window: +50 x2 = 100, +3 length", s["score"] == 140 and len(s["snake"]) in (9, 10) and s["combo"] == 2, {"score": s["score"], "len": len(s["snake"]), "combo": s["combo"]})

        # 09 slow: tick rate halves for 5 s
        step(0, {"food": {"r": 9, "c": s["snake"][0]["c"] + 2, "kind": "slow"}})
        run(0.125 * 2)
        s = state()
        slow_on = s["tickRate"] == 4 and s["effectsOn"]["slow"] > 4
        run(5.2)
        s = state()
        check("09 slow: tickRate 4 while active (>4 s left), back to 8 after 5 s", slow_on and s["tickRate"] == 8 and s["effectsOn"]["slow"] == 0, {"on": slow_on, "now": s["tickRate"], "left": s["effectsOn"]["slow"]})

        # 10 shrink: cuts 3 segments, never below 3
        len_before = len(s["snake"])
        step(0, {"food": {"r": 9, "c": s["snake"][0]["c"] + 2, "kind": "shrink"}})
        run(0.125 * 2)
        s = state()
        check("10 shrink: length %d -> %d (never below 3)" % (len_before, max(V_RESPAWN_LEN, len_before - 3)), len(s["snake"]) == max(V_RESPAWN_LEN, len_before - 3), {"before": len_before, "after": len(s["snake"])})

        # 11 ghost: pass through your own body
        step(0, {"restart": True}); step(0, {"start": True})
        # grow to 10 quickly with golden apples straight ahead
        for _ in range(2):
            step(0, {"food": {"r": 9, "c": state()["snake"][0]["c"] + 1, "kind": "golden"}}); run(0.125 * 2)
        s = state(); base_len = len(s["snake"])
        step(0, {"special": {"r": 9, "c": s["snake"][0]["c"] + 1, "kind": "ghost"}}); run(0.125 * 2)   # eat ghost
        s = state()
        ghost_on = s["effectsOn"]["ghost"] > 4
        # loop: up 2, left 6 (crosses the body), down 2 -> with ghost the snake survives; then wait for ghost to expire and repeat -> death
        step(0, {"turn": "up"}); run(0.125 * 1); step(0, {"turn": "left"}); run(0.125 * 2); step(0, {"turn": "down"}); run(0.125 * 1)
        s = state()
        passed_through = any(e["kind"] == "ghost-pass" for e in s["events"])
        check("11 ghost: passing through own body while active does not kill (lives 3, ghost-pass event, len >= %d)" % base_len, ghost_on and passed_through and s["lives"] == 3 and len(s["snake"]) >= base_len and s["status"] == "playing", {"ghost": ghost_on, "pass": passed_through, "lives": s["lives"], "len": len(s["snake"]), "status": s["status"]})

        # 12 life: +1
        step(0, {"restart": True}); step(0, {"start": True})
        step(0, {"special": {"r": 9, "c": 12, "kind": "life"}}); run(0.125 * 2)
        s = state()
        check("12 life fruit: lives 3 -> 4, +30", s["lives"] == 4 and s["score"] == 30, {"lives": s["lives"], "score": s["score"]})

        # 13 speed ramp every 5 apples
        step(0, {"restart": True}); step(0, {"start": True})
        rates = []
        for k in range(10):
            step(0, {"food": {"r": 9, "c": state()["snake"][0]["c"] + 1, "kind": "apple"}})
            # at 8..10 ticks/s one tick is <= 0.125 s; advance 0.2 s so exactly one cell is eaten (apple is adjacent, eaten on the first tick)
            run(0.2 if state()["tickRate"] >= 8 else 0.2)
            rates.append(state()["tickRate"])
        s = state()
        check("13 speed ramp: tickRate 8 -> 9 after 5 apples -> 10 after 10 (speedUps 2)", s["apples"] == 10 and s["speedUps"] == 2 and s["tickRate"] == 10 and rates[4] == 9 and rates[9] == 10, {"apples": s["apples"], "ups": s["speedUps"], "rate": s["tickRate"], "rates": rates})

        # 14 self collision -> death, respawn with max(3, ceil(len/2))
        step(0, {"restart": True}); step(0, {"start": True})
        for _ in range(3):
            step(0, {"food": {"r": 9, "c": state()["snake"][0]["c"] + 1, "kind": "golden"}}); run(0.125 * 2)
        run(0.125 * 3)   # let the golden growth finish
        s = state(); len_before = len(s["snake"])
        step(0, {"turn": "up"}); run(0.125 * 1); step(0, {"turn": "left"}); run(0.125 * 2); step(0, {"turn": "down"}); run(0.125 * 1)
        s = state()
        death_ev = next((e for e in s["events"] if e["kind"] == "death" and e["cause"] == "self"), None)
        died = death_ev is not None
        expect = max(V_RESPAWN_LEN, -(-(death_ev["len"] if death_ev else len_before) // 2))
        run(1.2)   # respawn pause is 1 s
        s = state()
        check("14 self collision: death(self), lives 2, respawn after 1 s with length %d" % expect, died and s["lives"] == 2 and s["status"] == "playing" and len(s["snake"]) == expect, {"died": died, "lives": s["lives"], "status": s["status"], "len": len(s["snake"]), "before": len_before})

        # 16 third death -> over; over freezes the clock (a length-3 snake cannot hit itself, so grow it first)
        for _ in range(2):
            for _k in range(2):
                step(0, {"food": {"r": state()["snake"][0]["r"], "c": (state()["snake"][0]["c"] + 1) % V_COLS, "kind": "golden"}}); run(0.125 * 2)
            run(0.125 * 3)
            step(0, {"turn": "up"}); run(0.125 * 1); step(0, {"turn": "left"}); run(0.125 * 2); step(0, {"turn": "down"}); run(0.125 * 1); run(1.2)
        s = state()
        frozen = None
        if s["status"] == "over":
            t0 = s["time"]; run(1.0); frozen = state()["time"] == t0
        check("16 third death -> over at 0 lives; step after over does not advance time", s["status"] == "over" and s["lives"] == 0 and frozen is True, {"status": s["status"], "lives": s["lives"], "frozen": frozen})

        # 17 pause freezes
        step(0, {"restart": True}); step(0, {"start": True}); run(0.5); step(0, {"pause": True}); t0 = state()["time"]; run(2.0)
        s = state(); paused_ok = s["paused"] is True and s["time"] == t0
        step(0, {"pause": False}); run(0.5)
        check("17 pause: time frozen while paused, resumes after", paused_ok and state()["time"] > t0 and state()["paused"] is False, {"paused_ok": paused_ok, "t0": t0, "now": state()["time"]})

        # 18 restart
        step(0, {"restart": True}); s = state()
        check("18 restart -> ready, lives 3, score 0, length 4, head at spawn", s["status"] == "ready" and s["lives"] == 3 and s["score"] == 0 and len(s["snake"]) == 4 and (s["snake"][0]["r"], s["snake"][0]["c"]) == V_HEAD0, {k: s[k] for k in ("status", "lives", "score")})

        # 19 determinism: same 20 s script twice -> identical state (events carry the same t, so byte-for-byte)
        def scripted():
            step(0, {"restart": True}); step(0, {"start": True})
            seq = ["up", "right", "down", "right", "up", "left", "down", "right"]
            for i in range(40):
                if i % 5 == 0: step(0, {"turn": seq[(i // 5) % len(seq)]})
                run(0.5)
            return json.dumps(state(), sort_keys=True)
        a, b = scripted(), scripted()
        check("19 determinism: same 20 s input script twice -> identical state", a == b, {"same": a == b, "len": len(a)})

        # 15 wall death on layout 2 (Hedges): straight right from spawn hits the hedge column at c=15 after 4 ticks (c0-3=8 -> 8+4=12? compute from table)
        page.goto((APP / "index.html").as_uri() + "?seed=20260102&layout=2")
        page.wait_for_function("typeof window.__game_state === 'function'", timeout=8000)
        page.evaluate("window.__AUTOPILOT = true")
        s = state()
        # find the first wall cell to the right of the spawn head on the spawn row
        row = V_LAYOUTS[1][s["snake"][0]["r"]]; hc = s["snake"][0]["c"]
        wall_c = next((c for c in range(hc, V_COLS) if row[c] == "#"), None)
        step(0, {"start": True}); run(0.125 * ((wall_c - hc) + 0.5) if wall_c else 1.0)
        s = state()
        died_wall = any(e["kind"] == "death" and e["cause"] == "wall" for e in s["events"])
        hr, hc2 = s["snake"][0]["r"], s["snake"][0]["c"]
        check("15 hedges: running into a wall kills (cause wall), lives 2, respawned on a wall-free row with a free cell ahead", wall_c is not None and died_wall and s["lives"] == 2 and V_LAYOUTS[1][hr][hc2] == "." and hc2 + 1 < V_COLS and V_LAYOUTS[1][hr][hc2 + 1] == ".", {"wall_c": wall_c, "lives": s["lives"], "head": s["snake"][0]})

        # 20 pixels: floor light green, snake head green, wall grey-blue, HUD strip present
        step(0, {"restart": True}); step(0, {"start": True}); run(0.125 * 2)
        shot = pathlib.Path(pathlib.Path(sys.argv[2])); shot.mkdir(parents=True, exist_ok=True)
        png = shot / "board.png"; page.screenshot(path=str(png))
        im = Image.open(png).convert("RGB"); canvas = page.evaluate("(() => { const c = document.getElementById('board'); const r = c.getBoundingClientRect(); return {x: r.left, y: r.top}; })()")
        def px(r, c):
            return im.getpixel((int(canvas["x"]) + 32 + c * 24 + 12, int(canvas["y"]) + 24 + r * 24 + 12))
        s = state(); head = s["snake"][0]
        wall_px = next(((r, c) for r in range(V_ROWS) for c in range(V_COLS) if V_LAYOUTS[1][r][c] == "#"), None)
        floor = px(1, 1); headp = px(head["r"], head["c"]); wallp = px(*wall_px)
        check("20 pixels: floor light green, head dark green, wall grey-blue", floor[1] > 200 and floor[0] > 190 and headp[1] > headp[0] and headp[1] > 80 and headp[0] < 90 and abs(wallp[0] - 107) < 25 and abs(wallp[1] - 122) < 25 and wallp[2] > wallp[0], {"floor": floor, "head": headp, "wall": wallp})

        # 21 real keyboard: ArrowUp changes the heading
        before = state()["dir"]
        page.focus("#board"); page.keyboard.down("ArrowUp"); page.wait_for_timeout(150); page.keyboard.up("ArrowUp")
        queued = state()["queue"]
        run(0.15)   # the queued turn is applied on the next tick
        after = state()["dir"]
        check("21 real keyboard ArrowUp queues a turn and the heading becomes up on the next tick", queued == 1 and before != after and after == {"r": -1, "c": 0}, {"before": before, "queued": queued, "after": after})

        browser.close()

    passed = sum(1 for r in results if r["pass"]); TOTAL = len(results)
    reward = round(passed / TOTAL, 3)
    out_dir = pathlib.Path(pathlib.Path(sys.argv[2])); out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "reward.txt").write_text(str(reward))
    (out_dir / "checks.json").write_text(json.dumps({"passed": passed, "total": TOTAL, "reward": reward, "results": results}, ensure_ascii=False, indent=1))
    print(f"\n{passed}/{TOTAL} checkpoints passed  reward {reward}")
    print("->", out_dir)

main()

PY_GARDEN_SNAKE
