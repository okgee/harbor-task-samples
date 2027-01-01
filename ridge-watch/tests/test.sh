#!/bin/bash
# Verifier for ridge-watch (ClawHunt B1 Visual Coding — tower defense, expert).
#
# Loads $WS/app/index.html in a real headless Chromium (file://, no network) and plays the SAME build a
# person plays: one real mouse click for the input check, then window.__step(dt, inputs) with __AUTOPILOT
# for deterministic economy / wave / combat / state-machine checks, plus a screenshot pixel read for the
# visual check. 22 checkpoints, partial credit.
#
# Fails closed (reward 0) when the page cannot load, a hook is missing, a file references an external
# URL, the lane differs from the brief, or the first tower cannot be built — so the starter stubs score
# exactly 0. Every expected number (costs, upgrade curve, spawn cadence, bonus, leaks) is recomputed by
# this verifier's OWN tables, never read from the engine under test.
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
STEP = 1 / 30
# serpentine lane, recomputed here so a wrong PATH in the engine is caught
def v_path():
    cells = []
    for band in range(5):
        row = band * 2
        rng = range(16) if band % 2 == 0 else range(15, -1, -1)
        for c in rng: cells.append((row, c))
        if band < 4: cells.append((row + 1, 15 if band % 2 == 0 else 0))
    return cells
V_PATH = v_path()
V_PATH_SET = set(V_PATH)
V_LEN = len(V_PATH)
V_TOWERS = {  # cost, range, rate, dmg
    "gun": (50, 2.6, 2.0, 6), "cannon": (90, 2.2, 0.6, 22), "frost": (70, 2.4, 1.0, 2), "tesla": (120, 2.8, 0.8, 10)}
V_UPG = {"dmgMul": [1, 1.6, 2.56], "rangeAdd": [0, 0.2, 0.4], "cost": lambda base, lvl: round(base * 0.7 * lvl)}
V_ENEMIES = {"runner": (30, 1.6, 6), "brute": (120, 0.8, 14), "swift": (22, 2.4, 7), "tank": (400, 0.5, 40), "swarm": (12, 1.9, 2)}
V_WAVES = [  # (kind, count, gap) groups per wave; 12 rows
    [("runner", 6, 0.8)], [("runner", 8, 0.7), ("swift", 3, 0.6)], [("brute", 4, 1.0), ("runner", 6, 0.6)],
    [("swift", 10, 0.4), ("brute", 3, 1.0)], [("swarm", 16, 0.25), ("runner", 8, 0.6)], [("tank", 2, 2.0), ("runner", 10, 0.5)],
    [("brute", 8, 0.8), ("swift", 10, 0.4)], [("tank", 3, 1.8), ("swarm", 20, 0.2)], [("brute", 10, 0.7), ("tank", 3, 1.6)],
    [("swift", 18, 0.3), ("runner", 12, 0.45)], [("tank", 5, 1.4), ("brute", 10, 0.6)], [("tank", 6, 1.2), ("brute", 12, 0.5), ("swift", 12, 0.35)]]

def step(page, dt, inputs=None):
    return page.evaluate("([dt, inp]) => window.__step(dt, inp)", [dt, inputs])
def state(page):
    return page.evaluate("() => window.__game_state()")
def run_until(page, pred, max_s=240, dt=1.0):
    t = 0.0
    while t < max_s:
        s = state(page)
        if pred(s): return s, t
        step(page, dt); t += dt
    return state(page), t

def main():
    out_dir = pathlib.Path(LOGS); out_dir.mkdir(parents=True, exist_ok=True)
    missing = [f for f in ("index.html", "engine.js", "main.js") if not (APP / f).exists()]
    def fail_closed(msg):
        print("FAIL-CLOSED:", msg); (out_dir / "reward.txt").write_text("0"); (out_dir / "checks.json").write_text("[]"); return 1
    if missing: return fail_closed("missing " + ",".join(missing))
    for f in APP.glob("*.js"):
        if H.search(f.read_text(encoding="utf-8", errors="ignore")): return fail_closed("external URL in " + f.name)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--allow-file-access-from-files"])
        page = browser.new_page(viewport={"width": 1000, "height": 760})
        page.goto((APP / "index.html").as_uri())
        page.wait_for_function("() => typeof window.__step === 'function' && typeof window.__game_state === 'function'", timeout=10000)
        page.evaluate("() => { window.__AUTOPILOT = true; }")
        s0 = state(page)
        # ---- fail-closed gates ----
        if s0.get("phase") != "build" or s0.get("gold") != 220 or s0.get("lives") != 20: return fail_closed("initial state wrong " + json.dumps(s0)[:200])
        engine = page.evaluate("() => window.__ENGINE")
        if [tuple(x) for x in engine["PATH_CELLS"]] != V_PATH: return fail_closed("PATH_CELLS differ from the brief's lane")
        # gate: the first tower must be buildable — a starter whose canPlace is still a stub scores 0
        r0 = step(page, 0, {"place": [1, 1, "gun"]})
        if not (r0 and r0.get("ok") and state(page)["gold"] == 170): return fail_closed("cannot build the first tower on grass (canPlace / placeTower not implemented)")
        step(page, 0, {"restart": True})

        # 1. economy: place gun -> -50
        r = step(page, 0, {"place": [1, 1, "gun"]}); check("01 place gun on grass ok, gold -50", r and r.get("ok") and state(page)["gold"] == 170, r)
        # 2. illegal placements
        r1 = step(page, 0, {"place": [0, 3, "gun"]}); r2 = step(page, 0, {"place": [1, 1, "gun"]}); r3 = step(page, 0, {"place": [10, 0, "gun"]})
        check("02 reject on-path / occupied / out-of-grid", (not r1["ok"] and r1["reason"] == "on-path") and (not r2["ok"] and r2["reason"] == "occupied") and (not r3["ok"] and r3["reason"] == "out-of-grid"), (r1, r2, r3))
        check("03 gold unchanged after rejects", state(page)["gold"] == 170)
        # 3. upgrade / sell
        r = step(page, 0, {"upgrade": [1, 1]}); check("04 upgrade L1->L2 costs 35, dmg x1.6", r and r.get("ok") and r["cost"] == 35 and abs(state(page)["towers"][0]["dmg"] - 9.6) < 1e-9 and abs(state(page)["towers"][0]["range"] - 2.8) < 1e-9, (r, state(page)["towers"][0]))
        r = step(page, 0, {"upgrade": [1, 1]}); check("05 upgrade L2->L3 costs 70, dmg x2.56", r and r.get("ok") and r["cost"] == 70 and abs(state(page)["towers"][0]["dmg"] - 15.36) < 1e-9, r)
        r = step(page, 0, {"upgrade": [1, 1]}); check("06 L3 is max", r and not r["ok"] and r["reason"] == "max-level", r)
        r = step(page, 0, {"sell": [1, 1]}); g_after = state(page)["gold"]
        check("07 sell refunds 60% of invested (220-50-35-70+93=158)", r and r.get("refund") == 93 and g_after == 158, (r, g_after))
        # 4. all four tower types placeable with brief stats, each on a fresh 220-gold board
        seen = {}
        for k, (r_, c_) in {"gun": (1, 1), "cannon": (3, 2), "frost": (5, 2), "tesla": (7, 2)}.items():
            step(page, 0, {"restart": True}); rr = step(page, 0, {"place": [r_, c_, k]})
            if rr and rr.get("ok"): seen[k] = state(page)["towers"][0]
        check("08 four tower types placeable with brief cost/dmg/range", set(seen) == set(V_TOWERS) and all(abs(seen[k]["dmg"] - V_TOWERS[k][3]) < 1e-9 and abs(seen[k]["range"] - V_TOWERS[k][1]) < 1e-9 for k in V_TOWERS) and state(page)["gold"] == 220 - 120, {k: (seen[k]["dmg"], seen[k]["range"]) for k in seen})
        step(page, 0, {"restart": True})
        for k, (r_, c_) in {"cannon": (3, 2), "frost": (5, 2)}.items(): step(page, 0, {"place": [r_, c_, k]})     # 160 spent, 60 left
        r_ = step(page, 0, {"place": [7, 2, "tesla"]}); check("08b no-gold refusal (tesla 120 with 60 gold)", r_ and not r_["ok"] and r_["reason"] == "no-gold", r_)
        # 5. wave start -> spawning, wave counter
        gold_before_wave = state(page)["gold"]
        r = step(page, 0, {"start_wave": True}); s = state(page)
        check("09 start_wave -> phase spawning, wave 1", r and r.get("ok") and s["phase"] == "spawning" and s["wave"] == 1, (r, s["phase"]))
        r = step(page, 0, {"start_wave": True}); check("10 cannot start a second wave mid-spawn", r and not r["ok"], r)
        # 6. spawn timing: wave 1 = 6 runners gap 0.8 -> at t=1.7 exactly 3 spawned (0, 0.8, 1.6); verify against kills+leaks+alive
        step(page, 1.7); s = state(page)
        alive = len(s["enemies"]); killed = sum(t["kills"] for t in s["towers"]); leaked = 20 - s["lives"]
        check("11 wave-1 spawn cadence: 3 runners by t=1.7 (alive+killed+leaked)", alive + killed + leaked == 3, (alive, killed, leaked))
        # 7. let the wave finish with the 4 towers; all 6 must die, no leak, bonus +20 and +100 score
        s, t = run_until(page, lambda x: x["phase"] != "spawning", max_s=200)
        check("12 wave 1 cleared by cannon+frost, 0 leaks, phase build", s["phase"] == "build" and s["lives"] == 20, (s["phase"], s["lives"], round(t, 2)))
        # economy of the wave, recomputed: gold before wave (10 - 50 + 30 - 120 = -130 -> refused?) -> read gold_before from the 08c state instead of assuming
        check("13 clear bonus: gold after wave == gold before wave + 20 + bounties of 6 runners (6x6=36)", s["gold"] == gold_before_wave + 20 + 36, (s["gold"], gold_before_wave))  # cannon splash + frost slow must kill all 6 runners
        # 8. determinism: same script twice -> identical state
        page.evaluate("() => { window.__AUTOPILOT = true; }")
        def script():
            step(page, 0, {"restart": True}); step(page, 0, {"place": [1, 1, "gun"]}); step(page, 0, {"start_wave": True}); step(page, 25.0); return json.dumps(state(page), sort_keys=True)
        a, b = script(), script(); check("15 determinism: identical 25 s run twice", a == b)
        # 9. speed x2 advances twice as far
        step(page, 0, {"restart": True}); step(page, 0, {"place": [1, 1, "gun"]}); step(page, 0, {"start_wave": True}); step(page, 5.0, {"speed": 2}); s2 = state(page)
        step(page, 0, {"restart": True}); step(page, 0, {"place": [1, 1, "gun"]}); step(page, 0, {"start_wave": True}); step(page, 5.0); s1 = state(page)
        check("16 speed x2 doubles simulated time", abs(s2["time"] - 10) < 0.05 and abs(s1["time"] - 5) < 0.05, (s2["time"], s1["time"]))
        # 10. pause freezes
        step(page, 0, {"pause": True}); t0 = state(page)["time"]; step(page, 3.0); t1 = state(page)["time"]; step(page, 0, {"pause": False})
        check("17 pause freezes the clock", t0 == t1, (t0, t1))
        # 11. lose: no towers, wave 6 (2 tanks + 10 runners) -> leaks until lives 0? lives 20 - 12 = 8, not 0; use wave 1 repeatedly: restart with wave=12 no towers -> 30 leaks -> lost
        page.goto((APP / "index.html").as_uri() + "?wave=12"); page.wait_for_function("() => typeof window.__step === 'function'", timeout=10000); page.evaluate("() => { window.__AUTOPILOT = true; }")
        s0b = state(page)
        check("18 ?wave=12 starts in build with wave 11 credit (+660 gold)", s0b["phase"] == "build" and s0b["gold"] == 880 and s0b["wave"] == 11, (s0b["phase"], s0b["gold"], s0b["wave"]))
        r = step(page, 0, {"start_wave": True}); assert r and r["ok"], r
        s, t = run_until(page, lambda x: x["phase"] in ("lost", "build") and x["time"] > 1, max_s=300)
        check("19 30 leaks on wave 12 with no towers -> lost, lives 0", s["phase"] == "lost" and s["lives"] == 0, (s["phase"], s["lives"], round(t, 1)))
        # 12. win: tower setup that holds wave 12 -> won
        page.evaluate("() => { window.__AUTOPILOT = true; }"); step(page, 0, {"restart": True})
        for (r_, c_, k) in [(1, 1, "tesla"), (1, 2, "tesla"), (3, 14, "tesla"), (3, 13, "tesla"), (5, 1, "tesla"), (5, 2, "cannon"), (7, 14, "tesla"), (7, 13, "frost"), (1, 3, "gun"), (3, 12, "gun")]:
            step(page, 0, {"place": [r_, c_, k]})
        for _ in range(3): step(page, 0, {"upgrade": [1, 1]}); step(page, 0, {"upgrade": [3, 14]}); step(page, 0, {"upgrade": [5, 1]}); step(page, 0, {"upgrade": [7, 14]})
        built_n = len(state(page)["towers"]); gold_left = state(page)["gold"]
        r = step(page, 0, {"start_wave": True}); assert r and r["ok"], r
        s, t = run_until(page, lambda x: x["phase"] in ("won", "lost"), max_s=400)
        check("20 full defence holds wave 12 -> won", s["phase"] == "won", (s["phase"], s["lives"], round(t, 1), built_n, gold_left))
        # 13. pixel: path cell is sand-coloured, grass is green, entry green / exit red (screenshot, not getImageData)
        page.evaluate("() => { window.__AUTOPILOT = true; }"); step(page, 0, {"restart": True})
        shot = Image.open(io.BytesIO(page.screenshot())).convert("RGB")
        eng = page.evaluate("() => ({ pad: window.__ENGINE.PAD, tile: window.__ENGINE.TILE })")
        rect = page.evaluate("() => { const r = document.getElementById('board').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }")
        sc = rect[2] / (eng["pad"] * 2 + 16 * eng["tile"])
        def px(cx, cy): return shot.getpixel((int((rect[0] + eng["pad"] * sc) + cx * eng["tile"] * sc), int((rect[1] + eng["pad"] * sc) + cy * eng["tile"] * sc)))
        g_ = px(0.5, 0.5); x_ = px(15.5, 8.5); path_ = px(4.5, 0.5); grass_ = px(4.5, 1.5)
        check("21 pixels: entry green / exit red / path sand / grass green", g_[1] > 100 and g_[0] < 90 and x_[0] > 150 and x_[1] < 80 and path_[0] > path_[2] and grass_[1] > grass_[0], (g_, x_, path_, grass_))
        # 14. real click places a tower (one true mouse event)
        page.mouse.click(rect[0] + (eng["pad"] + 7.5 * eng["tile"]) * sc, rect[1] + (eng["pad"] + 7.5 * eng["tile"]) * sc)
        check("22 real mouse click builds the selected tower on (7,7)", any(t["r"] == 7 and t["c"] == 7 for t in state(page)["towers"]))
        browser.close()

    passed = sum(c["ok"] for c in checks); reward = round(passed / len(checks), 3)
    (out_dir / "reward.txt").write_text(str(reward)); (out_dir / "checks.json").write_text(json.dumps(checks, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"\n{passed}/{len(checks)} checkpoints passed  reward {reward}  -> {out_dir}")
    return 0 if passed == len(checks) else 1

main()
PY
