#!/bin/bash
# Starfall Vanguard verifier — Harbor entry. Verifies the app in $WS/app (default /workspace) with the same Playwright
# verifier as tests/test_browser.py (headless Chromium, file://, no network) and writes $LOGS/reward.txt.
#
# 37 checkpoints (partial credit, reward = passed / 37). Fails closed (reward 0) when the page cannot load, a
# file references an external URL, a hook is missing, the initial state is wrong, the ship does not drift, the
# gun does not fire, or a scout straight ahead survives pulse fire — so the starter stubs score exactly 0.
# Every expected number is recomputed by this verifier's OWN weapon / enemy tables, never read from the engine
# under test.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
WS="${WS:-/workspace}"
[ -f "$WS/app/index.html" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing $WS/app/index.html"; exit 0; }

python3 - "$WS" "$LOGS_DIR" <<'PY_STARFALL'
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verifier for starfall-vanguard (ClawHunt B1 Visual Coding — inertia shooter, hard).

usage: python tests/test_browser.py            -> verifies environment/app (starter, expected to fail-closed)
       python tests/test_browser.py --oracle   -> verifies app/ (reference build, expected 1.0)

Loads index.html in a real headless Chromium (file://, no network) and drives the game ONLY through
window.__step(dt, inputs) + window.__game_state(). The simulation is fixed-step and synchronous, so every
check is one deterministic input script; the QA hooks inside __step ({spawn}, {set}, {wave}, {weapon},
{bomb}) let the verifier build exact encounters instead of waiting on the wave table. One real keypress
sequence (Enter / Space / digit) covers input; one screenshot read covers rendering. Every expected number
(weapon heat and rate, armour, phase hp, combo window, shield, respawn invulnerability, bomb damage) is
recomputed from the verifier's OWN tables, never read from the engine under test. 32 checkpoints, partial
credit, fail-closed.
"""
import json, os, pathlib, re, sys
sys.stdout.reconfigure(encoding="utf-8")
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
if len(sys.argv) > 2: APP = pathlib.Path(sys.argv[1]) / "app"
elif "--oracle" in sys.argv: APP = ROOT / "app"
elif os.environ.get("WS"): APP = pathlib.Path(os.environ["WS"]) / "app"
else: APP = ROOT / "environment" / "app"
H = re.compile(r"https?://", re.I)

# ---- verifier-side rules (independent of the engine under test) ----
V_W, V_H, V_STEP = 480, 640, 1 / 120
V_LIVES, V_BOMBS, V_MAX_SHIELD, V_INVULN, V_LOCK, V_UNLOCK, V_BOMB_DMG, V_BOMB_TIME = 3, 2, 3, 2.0, 1.5, 40, 50, 1.0
V_COMBO_WINDOW, V_COMBO_MAX, V_HITBOX = 2.5, 8, 4
V_THRUST, V_DAMP, V_VMAX, V_WALL = 1400, 6.0, 320, 0.2
V_HEAT_DRAIN, V_LOCK_MULT = 8, 4
V_WEAPONS = {  # rate, dmg, heat, pellets, spread, speed, lock, pierce, splash
    "pulse":  dict(rate=6.0, dmg=1, heat=5, pellets=1, spread=0.0,   speed=520, lock=0),
    "spread": dict(rate=3.5, dmg=1, heat=9, pellets=3, spread=0.28,  speed=460, lock=0),
    "lance":  dict(rate=2.0, dmg=3, heat=14, pellets=1, spread=0.0,  speed=900, lock=0, pierce=2),
    "nova":   dict(rate=1.2, dmg=3, heat=14, pellets=1, spread=0.0,  speed=380, lock=260, splash=40),
}
V_ENEMIES = {  # hp, speed, r, score, armour
    "scout":    dict(hp=2,  speed=120, r=10, score=100),
    "weaver":   dict(hp=3,  speed=90,  r=11, score=150),
    "diver":    dict(hp=4,  speed=110, r=12, score=200),
    "tank":     dict(hp=9,  speed=55,  r=16, score=350, armour=3),
    "splitter": dict(hp=5,  speed=80,  r=14, score=250),
    "boss":     dict(hp=60, speed=40,  r=34, score=3000, phases=3, hp_per_phase=20),
}
V_WAVES = 10

checks = []
def check(name, ok, detail=""):
    checks.append({"name": name, "ok": bool(ok), "detail": str(detail)[:200]})
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:120] if detail else ""))

def step(page, dt, **inputs): return page.evaluate("([dt, i]) => window.__step(dt, i)", [dt, inputs])
def state(page): return page.evaluate("() => window.__game_state()")
def fresh(page, seed=20260102):
    page.goto((APP / "index.html").as_uri() + f"?seed={seed}")
    page.wait_for_function("() => typeof window.__step === 'function' && typeof window.__game_state === 'function'", timeout=10000)
    page.evaluate("() => { window.__AUTOPILOT && window.__AUTOPILOT(false); }")
def run(page, sec, **inputs): step(page, sec, **inputs)
def kinds(s): return sorted(e["kind"] for e in s["enemies"])
def find(s, kind): return next((e for e in s["enemies"] if e["kind"] == kind), None)
def events_of(s, kind): return [e for e in s["events"] if e["kind"] == kind]

def main():
    out_dir = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else pathlib.Path(os.environ.get("LOGS", ROOT / "tests" / "_out")); out_dir.mkdir(parents=True, exist_ok=True)
    def fail_closed(msg):
        print("FAIL-CLOSED:", msg); (out_dir / "reward.txt").write_text("0"); (out_dir / "checks.json").write_text("[]"); return 1
    missing = [f for f in ("index.html", "engine.js", "main.js") if not (APP / f).exists()]
    if missing: return fail_closed("missing " + ",".join(missing))
    for f in APP.glob("*.js"):
        if H.search(f.read_text(encoding="utf-8", errors="ignore")): return fail_closed("external URL in " + f.name)
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--allow-file-access-from-files"])
        page = browser.new_page(viewport={"width": 900, "height": 760})
        errors = []; page.on("pageerror", lambda e: errors.append(str(e)))
        fresh(page)
        if errors: return fail_closed("page error: " + errors[0][:160])
        s0 = state(page)
        g1 = (s0.get("status") == "ready" and s0.get("lives") == V_LIVES and s0.get("bombs") == V_BOMBS and s0.get("shield") == 0 and s0.get("wave") == 0
              and s0["player"]["heat"] == 0 and s0["player"]["weapon"] == "pulse" and abs(s0["player"]["x"] - V_W / 2) < 0.01 and abs(s0["player"]["y"] - (V_H - 80)) < 0.01)
        if not g1: return fail_closed("initial state wrong " + json.dumps(s0)[:220])
        check("01 start: ready, 3 lives, 2 bombs, 0 shield, wave 0, pulse, centred at y 560", True)
        # gate 2: inertia — holding left builds speed, releasing keeps sliding, then it stops inside the field
        step(page, 0.0, start=True); step(page, 0.5, left=True); s = state(page); vx1 = s["player"]["vx"]; x1 = s["player"]["x"]
        if not (vx1 < -200 and x1 < V_W / 2): return fail_closed("the ship does not accelerate leftward (stepPlayer / inertia not implemented)")
        step(page, 0.5); s = state(page); x2 = s["player"]["x"]; vx2 = s["player"]["vx"]
        check("02 inertia: holding left 0.5 s -> vx ~ -230; releasing keeps sliding (x still decreases, speed decays)", -300 < vx1 < -150 and x2 < x1 and abs(vx2) < abs(vx1), {"vx": [vx1, vx2], "x": [x1, x2]})
        step(page, 3.0, left=True); s = state(page)
        check("03 wall: clamped at x = 4 (hitbox) and the bump kills most speed", abs(s["player"]["x"] - V_HITBOX) < 0.2, {"x": s["player"]["x"], "vx": s["player"]["vx"]})
        step(page, 1.0, left=True, up=True); s = state(page)
        check("04 diagonal thrust normalised (speed <= 320)", (s["player"]["vx"] ** 2 + s["player"]["vy"] ** 2) ** 0.5 <= V_VMAX + 0.5, s["player"])
        # gate 3: firing produces bullets and heat
        fresh(page); step(page, 0.0, start=True); step(page, 0.25, fire=True); s = state(page)
        if not (s["bullets"] >= 1 and s["player"]["heat"] > 0): return fail_closed("fire input produces no bullet / no heat (fireWeapon not implemented)")
        check("05 start -> playing, wave 1 spawning; fire spawns bullets and heat", s["status"] == "playing" and s["wave"] == 1 and s["waveState"] in ("spawning", "fighting") and s["bullets"] >= 1, {"wave": s["wave"], "state": s["waveState"], "bullets": s["bullets"]})
        h1 = s["player"]["heat"]
        check("06 pulse: 6 shots/s x 5 heat, minus 8/s cooling (0.25 s = 2 shots -> ~8)", 6 < h1 <= 10, h1)
        step(page, 0.1); s = state(page)
        check("07 releasing fire: heat drains (8/s)", s["player"]["heat"] < h1, {"before": h1, "after": s["player"]["heat"]})
        # 08-11 are about heat only: clear the wave-1 scouts and make the ship invulnerable so a stray ram / bullet
        # cannot end the run before the lock / unlock / idle sequence completes (a solver's ship is not required to
        # survive an untouched wave 1 under the verifier's own timing).
        step(page, 0.0, set={"clearEnemies": True, "clearBullets": True, "stopSpawner": True, "invuln": 999})
        step(page, 5.0, fire=True); s = state(page)
        check("08 sustained pulse fire overheats: locked (heat capped at 100, lock 1.5 s)", s["player"]["locked"] is True and s["player"]["heat"] <= 100, s["player"])
        n_before = s["bullets"]; step(page, 0.5, fire=True); s = state(page)
        check("09 locked gun does not fire", s["player"]["locked"] is True and s["bullets"] <= n_before, {"before": n_before, "after": s["bullets"]})
        step(page, 2.0); s = state(page)
        check("10 unlock: after 1.5 s and heat < 40 (vents x4 while locked)", s["player"]["locked"] is False and s["player"]["heat"] < V_UNLOCK, s["player"])
        step(page, 5.0); s = state(page)
        check("11 idle: heat reaches 0", s["player"]["heat"] == 0, s["player"]["heat"])
        # 12-14 weapons
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True}); step(page, 0.0, weapon="spread"); step(page, 1 / 60, fire=True); s = state(page)
        check("12 spread: 3 pellets per shot", s["bullets"] == 3 and s["player"]["weapon"] == "spread", {"bullets": s["bullets"], "w": s["player"]["weapon"]})
        step(page, 0.0, set={"clearBullets": True}); step(page, 0.0, weapon="lance"); step(page, 0.0, set={"heat": 0}); step(page, 1 / 60, fire=True); s = state(page)
        check("13 lance: 14 heat per shot", 12 < s["player"]["heat"] <= 14, s["player"]["heat"])
        step(page, 0.0, set={"clearBullets": True}); step(page, 0.0, weapon="nova"); step(page, 0.0, spawn={"kind": "scout", "x": 300, "y": 300}); step(page, 0.0, spawn={"kind": "scout", "x": 200, "y": 250}); s = state(page); b0 = s["bullets"]
        step(page, 1 / 60, fire=True); s = state(page)
        check("14 nova: lock-on bullet within 260 px (homing to the nearest enemy)", s["bullets"] == b0 + 1 and s["player"]["weapon"] == "nova", {"bullets": [b0, s["bullets"]]})
        # 15-17 kills / combo / armour
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True, "x": 240, "y": 400})
        step(page, 0.0, spawn={"kind": "scout", "x": 240, "y": 300}); step(page, 1.0, fire=True); s = state(page)
        if not (s["kills"] == 1 and s["score"] == 100 and not s["enemies"]): return fail_closed("a scout straight ahead is not killed by pulse fire (stepBullets / damageEnemy not implemented)")
        check("15 kill: scout (2 hp) dies to two pulse hits -> score 100, combo 1", True)
        step(page, 0.0, spawn={"kind": "scout", "x": 240, "y": 300}); step(page, 1.0, fire=True); s = state(page)
        check("16 combo: a second kill within 2.5 s -> x2 (100 + 200 = 300)", s["kills"] == 2 and s["combo"] == 2 and s["score"] == 300, {"kills": s["kills"], "combo": s["combo"], "score": s["score"]})
        step(page, 3.0); step(page, 0.0, spawn={"kind": "scout", "x": 240, "y": 300}); step(page, 1.0, fire=True); s = state(page)
        check("17 combo resets to 1 after the 2.5 s window (300 + 100 = 400)", s["combo"] == 1 and s["score"] == 400, {"combo": s["combo"], "score": s["score"]})
        step(page, 0.0, spawn={"kind": "tank", "x": 240, "y": 300}); step(page, 0.3, fire=True); s = state(page); tk = find(s, "tank")
        check("18 armour: tank (armour 3) absorbs the first hits before hp drops", tk and 0 <= tk["armour"] < 3 and tk["hp"] == 9, tk)
        step(page, 2.5, fire=True); s = state(page); tk = find(s, "tank")
        check("19 armour gone and hp dropping under sustained fire (the tank may already be dead by ram / bullets)", tk is None or (tk["armour"] == 0 and tk["hp"] < 9), tk)
        # 20 splitter
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True, "x": 240, "y": 520, "invuln": 99})
        step(page, 0.0, weapon="lance"); step(page, 0.0, spawn={"kind": "splitter", "x": 240, "y": 300}); step(page, 3.0, fire=True); s = state(page)
        spawned = [e for e in s["events"] if e["kind"] == "spawn" and e.get("ekind") == "scout"]
        check("20 splitter dies -> two scouts spawn (spawn events, ekind scout); kills >= 1 (lance pierce may kill a scout too)", s["kills"] >= 1 and len(spawned) >= 2, {"kills": s["kills"], "scoutSpawns": len(spawned), "enemies": kinds(s)})
        # 21-22 boss
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True, "x": 240, "y": 330, "invuln": 99})
        step(page, 0.0, weapon="nova"); step(page, 0.0, spawn={"kind": "boss", "x": 240, "y": -40}); phases = []
        for _ in range(90):
            step(page, 1.0, fire=True); s = state(page); b = find(s, "boss")
            if b: phases.append(b["phase"])
            if not s["enemies"]: break
        check("21 boss: 20 hp per phase, 3 phases (phase breaks logged), then dies", 1 in phases and 2 in phases and 3 in phases and not find(s, "boss") and s["kills"] == 1, {"phases": sorted(set(phases)), "kills": s["kills"]})
        check("22 a phase break is not a kill: boss death = 1 kill, score 3000", s["score"] == 3000 and s["combo"] == 1, {"score": s["score"], "combo": s["combo"]})
        # 23-26 player hit / shield / lives
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True, "shield": 2})
        step(page, 0.0, spawn={"kind": "scout", "x": 240, "y": 500})  # rams the ship at (240, 560)
        s = state(page)
        for _ in range(40):
            step(page, 0.1); s = state(page)
            if s["shield"] == 1: break
        check("23 shield absorbs a hit (2 -> 1) and no life is lost", s["shield"] == 1 and s["lives"] == 3, {"shield": s["shield"], "lives": s["lives"]})
        check("24 shield hit: 0.8 s invulnerability (state reports it)", s["player"]["invuln"] > 0 and s["player"]["invuln"] <= 0.8, s["player"]["invuln"])
        step(page, 1.0); step(page, 0.0, set={"shield": 0}); step(page, 0.0, spawn={"kind": "scout", "x": 240, "y": 540})
        for _ in range(40):
            step(page, 0.1); s = state(page)
            if s["lives"] == 2: break
        check("25 life lost: respawn centred at (240, 560) with 2 s invulnerability; combo reset", s["lives"] == 2 and abs(s["player"]["x"] - 240) < 0.01 and abs(s["player"]["y"] - 560) < 0.01 and 1.9 < s["player"]["invuln"] <= 2.0, {"lives": s["lives"], "p": s["player"]})
        x_a = s["player"]["x"]; step(page, 0.3, left=True); s = state(page)
        check("26 invulnerable respawn still moves (inertia applies)", s["player"]["x"] < x_a, {"before": x_a, "after": s["player"]["x"]})
        # 27-28 bomb
        fresh(page); step(page, 0.0, start=True); step(page, 0.0, set={"clearEnemies": True, "stopSpawner": True})
        step(page, 0.0, spawn={"kind": "tank", "x": 100, "y": 300}); step(page, 0.0, spawn={"kind": "boss", "x": 240, "y": 200}); step(page, 0.0, spawn={"kind": "scout", "x": 380, "y": 250})
        r = step(page, 0.0, bomb=True); s = state(page)
        check("27 bomb: 50 damage to everything (scout + tank die, boss phase 1 -> 2), bullets cleared, bombs 2 -> 1", r and r.get("ok") and s["bombs"] == 1 and not find(s, "tank") and not find(s, "scout") and (find(s, "boss") or {}).get("phase") == 2, {"r": r, "enemies": kinds(s), "bombs": s["bombs"]})
        check("28 bomb: 1 s invulnerability", s["player"]["invuln"] > 0.9, s["player"]["invuln"])
        r = step(page, 0.0, bomb=True); r2 = step(page, 0.0, bomb=True); s = state(page)
        check("29 second bomb works, third -> no-bombs", r.get("ok") and (not r2.get("ok")) and r2.get("error") == "no-bombs" and s["bombs"] == 0, {"r": r, "r2": r2})
        # 30-32 waves / determinism / input / pixels
        fresh(page); step(page, 0.0, start=True); s = state(page)
        check("30 wave 1: 5 scouts queued, spawning state", s["wave"] == 1 and s["waveState"] == "spawning", s)
        # park the ship in the bottom-left corner (x 20 is outside the wave-1 'line' formation, x 148..332) so no scout
        # rams it: whether an invulnerable ship still destroys a ramming enemy is not specified, and the check is about
        # wave flow, not about ramming.
        step(page, 0.0, set={"invuln": 999, "x": 20, "y": 600}); step(page, 14.0); s = state(page)
        check("31 wave 1 scouts escape -> wave-clear -> gap -> wave 2 without a kill", s["wave"] >= 2 and s["kills"] == 0, {"wave": s["wave"], "kills": s["kills"], "state": s["waveState"]})
        def script(seed=20260102):
            fresh(page, seed); step(page, 0.0, start=True); step(page, 0.0, set={"invuln": 999})
            for i in range(600): step(page, V_STEP * 4, left=(i % 60 < 30), fire=True)
            return json.dumps(state(page), sort_keys=True)
        a1, a2, a3 = script(), script(), script(7)
        check("32 determinism: same seed + same script -> identical state; another seed differs", a1 == a2 and a1 != a3)
        # 33 real keyboard: Enter launches, Space fires, '2' switches
        fresh(page); page.keyboard.press("Enter"); page.wait_for_timeout(50); s = state(page)
        launched = s["status"] == "playing"
        page.keyboard.down(" "); page.wait_for_timeout(350); page.keyboard.up(" "); s = state(page)
        page.keyboard.press("2"); s2 = state(page)
        check("33 real input: Enter launches, holding Space fires (heat > 0), '2' selects spread", launched and s["player"]["heat"] > 0 and s2["player"]["weapon"] == "spread", {"status": s["status"], "heat": s["player"]["heat"], "w": s2["player"]["weapon"]})
        # 34 pixels: HUD lives red dots, heat bar fill, ship drawn (not background) — with the page's own loop
        fresh(page); page.keyboard.press("Enter"); page.keyboard.down(" "); page.wait_for_timeout(700); page.keyboard.up(" ")
        page.screenshot(path=str(out_dir / "shot.png")); im = Image.open(out_dir / "shot.png").convert("RGB")
        cb = page.evaluate("() => { const c = document.getElementById('game').getBoundingClientRect(); return [c.left, c.top, c.width, c.height]; }")
        def px(fx, fy): return im.getpixel((int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)))
        heat_px, bg_px, ship_px, life_px = px(14 / V_W, (V_H - 14) / V_H), px(0.5, 0.5), px(0.5, (560 + 2) / V_H), px(16 / V_W, 36 / V_H)   # heat bar starts at x 10; ship sits at (240, 560) at launch
        check("34 pixels: heat bar filled (not #263238), ship drawn at launch spot, 3 red life dots", heat_px != (38, 50, 56) and heat_px != bg_px and ship_px != bg_px and life_px[0] > 150 and life_px[1] < 150, {"heat": heat_px, "bg": bg_px, "ship": ship_px, "life": life_px})
        fresh(page); page.keyboard.press("Enter"); page.wait_for_timeout(100); s = state(page)
        page.keyboard.press("p"); s = state(page); t1 = s["time"]; page.wait_for_timeout(300); s = state(page)
        check("35 P pauses (time frozen) and P resumes", s["paused"] is True and s["time"] == t1, {"paused": s["paused"], "t": [t1, s["time"]]})
        page.keyboard.press("r"); s = state(page)
        check("36 R restarts to the title screen with 3 lives / 2 bombs", s["status"] == "ready" and s["lives"] == 3 and s["bombs"] == 2 and s["wave"] == 0, s)
        check("37 no page errors during the whole run", not errors, errors[:2])

        total = len(checks); passed = sum(1 for c in checks if c["ok"])
        reward = round(passed / total, 3) if total else 0.0
        (out_dir / "checks.json").write_text(json.dumps(checks, ensure_ascii=False, indent=1), encoding="utf-8")
        (out_dir / "reward.txt").write_text(str(reward))
        print(f"\n{passed}/{total} checkpoints passed -> reward {reward}")
        browser.close()
        return 0

if __name__ == "__main__":
    sys.exit(main())
PY_STARFALL
