#!/bin/bash
# Verifier for kiln-breaker (ClawHunt B1 Visual Coding — breakout, expert).
#
# Loads $WS/app/index.html in a real headless Chromium (file://, no network) and plays the SAME build a
# person plays: one real mouse click for the input check, then window.__step(dt, inputs) with __AUTOPILOT
# (and the engine's own autopilot paddle mode for the long rallies) for deterministic physics / scoring /
# power-up / state-machine checks, plus a screenshot pixel read for the visual check. 26 checkpoints, partial credit.
#
# Fails closed (reward 0) when the page cannot load, a hook is missing, a file references an external
# URL, level 1 does not have 52 bricks, or the first launch does not produce an upward ball at BALL_SPEED
# — so the starter stubs score exactly 0. Every expected number (speeds, english angles, points, lives,
# ramp speed) is recomputed by this verifier's OWN constants, never read from the engine under test.
#
# Writes $LOGS/reward.txt (default /logs/verifier/reward.txt) and $LOGS/checks.json.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
WS="${WS:-/workspace}"
[ -f "$WS/app/index.html" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing $WS/app/index.html"; exit 0; }

python3 - "$WS" "$LOGS_DIR" <<'PY'
import json, os, pathlib, sys, io, re
from playwright.sync_api import sync_playwright
from PIL import Image
sys.stdout.reconfigure(encoding="utf-8")

WS, LOGS = sys.argv[1], sys.argv[2]
APP = pathlib.Path(WS) / "app"
H = re.compile(r"https?://", re.I)

checks = []
def check(name, ok, detail=""):
    checks.append({"name": name, "ok": bool(ok), "detail": str(detail)[:200]})
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:120] if detail else ""))

# ---- verifier-side rules (independent of the engine under test) ----
STEP = 1 / 120
V_W, V_H, V_PAD, V_TOP, V_CW, V_CH, V_BW, V_BH = 640, 480, 20, 60, 48, 24, 44, 20
V_BALL_R, V_BALL_SPEED, V_PADDLE_W, V_PADDLE_Y = 6, 260, 80, 444
V_BRICK_PTS = {"normal": 10, "two": 20, "three": 30, "armour": 0, "bomb": 50, "drop": 15}
V_LEVEL1_ROWS = ['.............', '.............', '.............', '.............', 'ttttttttttttt', 'nnnnnnnnnnnnn', 'nnnnnnnnnnnnn', 'nnnndddddnnnn']
V_LEVEL1_COUNT = sum(1 for row in V_LEVEL1_ROWS for ch in row if ch != '.')          # 52
V_LEVEL1_BREAKABLE = 52
V_PTS_LEVEL1 = 13 * 20 + 26 * 10 + 5 * 15                                           # two-hit row + 2 normal rows + drops = 260+260+75 = 595

def v_brick_rect(c, r): return (V_PAD + c * V_CW + 2, V_TOP + r * V_CH + 2, V_BW, V_BH)

def step(page, dt, inputs=None): return page.evaluate("([dt, inp]) => window.__step(dt, inp)", [dt, inputs])
def state(page): return page.evaluate("() => window.__game_state()")
def near(a, b, eps=1e-6): return abs(a - b) < eps

def main():
    out_dir = pathlib.Path(LOGS); out_dir.mkdir(parents=True, exist_ok=True)
    def fail_closed(msg):
        print("FAIL-CLOSED:", msg); (out_dir / "reward.txt").write_text("0"); (out_dir / "checks.json").write_text("[]"); return 1
    missing = [f for f in ("index.html", "engine.js", "main.js") if not (APP / f).exists()]
    if missing: return fail_closed("missing " + ",".join(missing))
    for f in APP.glob("*.js"):
        if H.search(f.read_text(encoding="utf-8", errors="ignore")): return fail_closed("external URL in " + f.name)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--allow-file-access-from-files"])
        page = browser.new_page(viewport={"width": 720, "height": 640})
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto((APP / "index.html").as_uri())
        page.wait_for_function("() => typeof window.__step === 'function' && typeof window.__game_state === 'function'", timeout=10000)
        page.evaluate("() => { window.__AUTOPILOT = true; }")
        s0 = state(page)
        if s0.get("status") != "serve" or s0.get("level") != 1 or s0.get("lives") != 3 or s0.get("score") != 0: return fail_closed("initial state wrong " + json.dumps(s0)[:200])
        if len(s0.get("bricks", [])) != V_LEVEL1_COUNT: return fail_closed(f"level 1 must have {V_LEVEL1_COUNT} bricks, got {len(s0.get('bricks', []))}")
        if not s0.get("balls") or not s0["balls"][0].get("stuck"): return fail_closed("no stuck ball at serve")
        # gate: launch must send the ball UP at exactly BALL_SPEED
        r = step(page, 0, {"launch": True}); s = state(page)
        if not (r and r.get("launched") == 1 and s["status"] == "playing" and s["balls"] and s["balls"][0]["vy"] < 0 and near((s["balls"][0]["vx"] ** 2 + s["balls"][0]["vy"] ** 2) ** 0.5, V_BALL_SPEED, 0.5)):
            return fail_closed("launch does not produce an upward ball at BALL_SPEED (launch / stepBalls not implemented)")
        check("01 launch: status playing, ball up at 260 px/s", True)
        step(page, 0, {"restart": True})
        # 2. determinism of launch (seeded angle)
        step(page, 0, {"launch": True}); a = state(page)["balls"][0]; step(page, 0, {"restart": True}); step(page, 0, {"launch": True}); b = state(page)["balls"][0]
        check("02 same seed -> identical launch vector", near(a["vx"], b["vx"], 0.01) and near(a["vy"], b["vy"], 0.01), (a["vx"], a["vy"]))
        # 3. speed stays at BALL_SPEED while flying (no drift) over 2 s under autopilot
        step(page, 0, {"restart": True}); step(page, 0, {"autopilot": True})
        for _ in range(4): step(page, 0.5)
        s = state(page); sp = [(x["vx"] ** 2 + x["vy"] ** 2) ** 0.5 for x in s["balls"]]
        check("03 flying speed stays at BALL_SPEED (260) over 2 s (autopilot)", s["status"] == "playing" and sp and all(near(v, V_BALL_SPEED, 0.5) for v in sp), [round(v, 2) for v in sp])
        # 4. wall bounce under autopilot: the ball reaches the left wall and comes back with vx > 0
        step(page, 0, {"restart": True}); step(page, 0, {"autopilot": True})
        flipped = False; minx = 9999; prev_vx = None; prev_x = None
        for _ in range(400):                                                   # up to 40 s, 0.1 s samples
            step(page, 0.1); s = state(page)
            if not s["balls"] or s["status"] != "playing": prev_vx = None; continue
            bb = s["balls"][0]; minx = min(minx, bb["x"])
            # left wall: between two samples the ball went from vx<0 near the wall to vx>0, still near the wall
            if prev_vx is not None and prev_vx < 0 and bb["vx"] > 0 and prev_x < 60 and bb["x"] < 60 and bb["x"] >= V_PAD + V_BALL_R - 0.5:
                flipped = True; break
            prev_vx, prev_x = bb["vx"], bb["x"]
        check("04 left wall reflects vx (near the wall vx flips from - to +, ball inside)", flipped, (flipped, round(minx, 2)))
        # 5. paddle english at the centre -> straight up (-90°), at the right edge -> about -30°
        def paddle_bounce(offset):
            step(page, 0, {"restart": True}); step(page, 0, {"launch": True})
            # wait for the first descent below the brick field, then align paddle with the offset and wait for bounce
            for _ in range(6000):
                s = state(page)
                if not s["balls"] or s["status"] not in ("playing", "serve"): return None
                bb = s["balls"][0]
                if bb["vy"] > 0 and bb["y"] > V_TOP + 8 * V_CH + 10 and bb["y"] < V_PADDLE_Y - 8:
                    step(page, 0, {"paddle_x": bb["x"] - offset * s["paddle"]["w"] / 2 - s["paddle"]["w"] / 2})
                prev_vy = bb["vy"]; step(page, STEP); nb = state(page)["balls"]
                if not nb: return None
                if prev_vy > 0 and nb[0]["vy"] < 0 and nb[0]["y"] > V_PADDLE_Y - 20:
                    import math; return math.degrees(math.atan2(nb[0]["vy"], nb[0]["vx"]))
                if s["status"] != "playing" and state(page)["status"] == "serve": step(page, 0, {"launch": True})
            return None
        ang_c = paddle_bounce(0); ang_r = paddle_bounce(1)
        check("05 paddle english: centre -> -90° (±3°)", ang_c is not None and abs(ang_c + 90) < 3.0, ang_c)
        check("06 paddle english: right edge -> about -30° (±3°)", ang_r is not None and abs(ang_r + 30) < 3.0, ang_r)
        # 7. bricks break under autopilot; score == sum of pts of broken bricks (recomputed here)
        step(page, 0, {"restart": True}); step(page, 0, {"autopilot": True})
        for _ in range(60): step(page, 0.5)                                                    # 30 s
        s = state(page); broken = [b["type"] for b in s["bricks"] if not b["alive"]]
        exp_score = sum(V_BRICK_PTS[t] for t in broken) + (100 if s["status"] == "clear" else 0)
        check("07 bricks broken >= 10 and score == sum(pts of broken bricks)", s["bricksBroken"] >= 10 and s["score"] == exp_score, (s["bricksBroken"], s["score"], exp_score))
        # 8. two-hit / three-hit bricks chip first: some alive brick with hp below its start
        chipped = [b for b in s["bricks"] if b["alive"] and b["type"] in ("two", "three") and b["hp"] < (2 if b["type"] == "two" else 3)]
        check("08 a two/three-hit brick is chipped but still alive (hp 2->1 or 3->2/3->1)", len(chipped) >= 1, [(b["type"], b["hp"]) for b in chipped])
        check("08b every broken brick's hp is 0 and no negative score", all((b["hp"] == 0 or b["type"] == "armour") for b in s["bricks"] if not b["alive"]) and s["score"] >= 0)
        # 9. armour never breaks
        s = state(page); check("09 armour bricks all still alive", all(b["alive"] for b in s["bricks"] if b["type"] == "armour"))
        # 10. power-ups via test hook: wide -> paddle 130; life -> lives +1; multi -> 3 balls; slow -> 60 % speed
        step(page, 0, {"restart": True}); step(page, 0, {"launch": True})
        r = step(page, 0, {"powerup": "wide"}); check("10 wide: paddle 130 px", r and r.get("ok") and state(page)["paddle"]["w"] == 130)
        r = step(page, 0, {"powerup": "life"}); check("11 life: lives 3 -> 4", state(page)["lives"] == 4)
        r = step(page, 0, {"powerup": "multi"}); check("12 multiball: 3 balls", len(state(page)["balls"]) == 3, len(state(page)["balls"]))
        r = step(page, 0, {"powerup": "slow"}); step(page, STEP); s = state(page); sp = [(x["vx"] ** 2 + x["vy"] ** 2) ** 0.5 for x in s["balls"]]
        check("13 slow: all balls at 156 px/s (60 %)", all(near(v, 156, 0.5) for v in sp), [round(v, 1) for v in sp])
        check("14 effectsOn.wide/slow countdown positive", s["effectsOn"]["wide"] > 11 and s["effectsOn"]["slow"] > 7, s["effectsOn"])
        # 15. wide expires after 12 s: paddle back to 80
        for _ in range(int(12.5 / STEP)): step(page, STEP)
        check("15 wide expires after 12 s -> paddle 80", state(page)["paddle"]["w"] == 80, state(page)["paddle"]["w"])
        # 16. laser fires 2 bolts per shot at 4 shots/s
        step(page, 0, {"restart": True}); step(page, 0, {"launch": True}); step(page, 0, {"powerup": "laser"})
        fired = 0; prev = 0
        for _ in range(60):                                                                        # 0.5 s -> 2 shots -> 4 bolts
            step(page, STEP); n = state(page)["lasers"]; fired = max(fired, n)
        check("16 laser: bolts present after activation (>=2)", fired >= 2, fired)
        # 17. fireball passes through bricks (no bounce): enable fire, drive into brick field, check vy stays negative after a break
        step(page, 0, {"restart": True}); step(page, 0, {"launch": True}); step(page, 0, {"powerup": "fire"})
        passed_through = False
        for _ in range(3000):
            s = state(page)
            if not s["balls"]: break
            b0 = s["balls"][0]; prev_broken = s["bricksBroken"]; prev_vy = b0["vy"]
            step(page, STEP); s2 = state(page)
            if s2["balls"] and s2["bricksBroken"] > prev_broken and prev_vy < 0 and s2["balls"][0]["vy"] < 0: passed_through = True; break
            if s2["status"] == "serve": step(page, 0, {"launch": True}); step(page, 0, {"powerup": "fire"})
        check("17 fireball breaks a brick without bouncing (vy unchanged sign)", passed_through)
        # 18. losing the last ball -> lives-1 and a new stuck ball; at 0 -> over
        step(page, 0, {"restart": True}); step(page, 0, {"launch": True})
        for _ in range(6000):
            s = state(page)
            if s["status"] != "playing": break
            step(page, 0, {"paddle_x": 0}); step(page, STEP)                                      # park paddle far left; ball will drop
        s = state(page); check("18 ball lost -> lives 2, status serve, new stuck ball", s["lives"] == 2 and s["status"] == "serve" and s["balls"] and s["balls"][0]["stuck"], (s["lives"], s["status"]))
        for k in range(2):
            step(page, 0, {"launch": True})
            for _ in range(6000):
                s = state(page)
                if s["status"] != "playing": break
                step(page, 0, {"paddle_x": 0}); step(page, STEP)
        check("19 three lost balls -> status over, lives 0", state(page)["status"] == "over" and state(page)["lives"] == 0)
        # 20. after over, launch does nothing
        r = step(page, 0, {"launch": True}); check("20 after over: launch returns 0 launched", r and r.get("launched") == 0, r)
        # 21. restart -> serve / 3 lives / score 0 / 52 bricks
        step(page, 0, {"restart": True}); s = state(page)
        check("21 restart -> serve, lives 3, score 0, 52 bricks", s["status"] == "serve" and s["lives"] == 3 and s["score"] == 0 and len(s["bricks"]) == 52 and all(b["alive"] for b in s["bricks"]))
        # 22. ?level=3 loads layout 3 (armour present, 16 armour bricks? count from rows)
        page.goto((APP / "index.html").as_uri() + "?level=3"); page.wait_for_function("() => typeof window.__step === 'function'", timeout=10000); page.evaluate("() => { window.__AUTOPILOT = true; }")
        s = state(page); armour = sum(1 for b in s["bricks"] if b["type"] == "armour")
        check("22 ?level=3 -> level 3 with 4 armour bricks and status serve", s["level"] == 3 and armour == 4 and s["status"] == "serve", (s["level"], armour))
        # 23. speed ramp: after 8 bricks the flying speed is 260 + 10*ramps
        step(page, 0, {"restart": True}); step(page, 0, {"autopilot": True})
        ramped = None
        for _ in range(120):                                                   # up to 60 s
            step(page, 0.5); s = state(page)
            if s["speedRamps"] >= 1 and s["balls"]: ramped = s; break
            if s["status"] == "over": break
        sp = [(x["vx"] ** 2 + x["vy"] ** 2) ** 0.5 for x in ramped["balls"]] if ramped and ramped["balls"] else []
        exp = 260 + 10 * (ramped["speedRamps"] if ramped else 0)
        check("23 speed ramp: bricksBroken >= 8, speedRamps >= 1, speed == 260 + 10*ramps", ramped is not None and ramped["bricksBroken"] >= 8 and ramped["speedRamps"] >= 1 and sp and all(near(v, exp, 0.5) for v in sp), ramped and (ramped["bricksBroken"], ramped["speedRamps"], [round(v, 1) for v in sp], exp))
        # 24. pixels: brick field has yellow (normal) and orange (two-hit) pixels; background dark; paddle light
        step(page, 0, {"restart": True})
        shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        rect = page.evaluate("() => { const r = document.getElementById('board').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        sc = rect[2] / V_W
        def px(x, y): return shot.getpixel((int(rect[0] + x * sc), int(rect[1] + y * sc)))
        two_px = px(V_PAD + 0 * V_CW + V_CW / 2, V_TOP + 4 * V_CH + V_CH / 2); n_px = px(V_PAD + 0 * V_CW + V_CW / 2, V_TOP + 5 * V_CH + V_CH / 2)
        bg_px = px(V_W / 2, V_TOP + 2 * V_CH); pad_px = px(V_W / 2, V_PADDLE_Y + 6)
        check("24 pixels: row 4 orange two-hit, row 5 yellow normal, empty rows dark, paddle light", two_px[0] > 200 and two_px[1] < 170 and n_px[0] > 200 and n_px[1] > 150 and sum(bg_px) < 150 and sum(pad_px) > 450, (two_px, n_px, bg_px, pad_px))
        # 25. real click launches
        page.mouse.click(rect[0] + rect[2] / 2, rect[1] + rect[3] / 2)
        check("25 real mouse click launches the ball", state(page)["status"] == "playing")
        browser.close()
    if errors: print("page errors:", errors[:3]); checks.append({"name": "page errors", "ok": False, "detail": str(errors[:2])})
    passed = sum(c["ok"] for c in checks); reward = round(passed / len(checks), 3)
    (out_dir / "reward.txt").write_text(str(reward)); (out_dir / "checks.json").write_text(json.dumps(checks, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{passed}/{len(checks)} checkpoints passed  reward {reward}  -> {out_dir}")
    return 0 if passed == len(checks) else 1

main()
PY
