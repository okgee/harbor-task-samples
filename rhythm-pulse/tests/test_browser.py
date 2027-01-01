#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verifier for rhythm-pulse (ClawHunt B1 Visual Coding — 4-lane rhythm game, medium).

usage: python tests/test_browser.py            -> verifies environment/app (starter, expected to fail-closed)
       python tests/test_browser.py --oracle   -> verifies app/ (reference build, expected 1.0)

Loads index.html in a real headless Chromium (file://, no network) and drives the game ONLY through
window.__step(dt, inputs) + window.__game_state(). The simulation is fixed-step (1/240 s) and every action
(press / release / offset / set.time) runs before the ticks of that call, so each check is one deterministic
script. Every expected number (window half-widths, scores, combo multiplier, HP deltas, note times from the
BPM) is recomputed from the verifier's OWN tables, never read from the engine under test.
42 checkpoints, partial credit (reward = passed / 42). Fails closed (reward 0) when the page cannot load, a
file references an external URL, a hook is missing, the initial state is wrong, or an exact-time press is not
judged 'perfect' with score V_SCORE.perfect — so the starter stubs score exactly 0.
"""
import json, os, pathlib, re, sys, time
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = ROOT / "environment" / "app"
if "--oracle" in sys.argv: APP = ROOT / "app"
OUT = pathlib.Path(os.environ.get("LOGS", ROOT / "tests" / "_out"))

# ---- verifier's own truth (never read from the engine) ----
V_W, V_H, V_STEP = 480, 640, 1 / 240
V_LANES, V_HIT_Y = 4, 560
V_JUDGE = {"perfect": 0.025, "great": 0.060, "good": 0.110}       # half-windows (s)
V_SCORE = {"perfect": 300, "great": 200, "good": 100}
V_MULT_START, V_MULT_STEP, V_MULT_PER, V_MULT_MAX = 1.0, 10, 0.1, 2.0
V_HP_START, V_HP_MISS, V_HP_BREAK, V_HP_PERFECT = 100, -8, -5, 1
V_OFFSET_MIN, V_OFFSET_MAX, V_OFFSET_STEP = -0.150, 0.150, 0.005
V_LEAD_IN, V_TAIL_OUT = 2.0, 2.0
V_BPM = {"easy": 100, "normal": 128, "hard": 150}
V_NORMAL_LANES = {"d": 0, "f": 1, "j": 2, "k": 3}
# normal chart, lane 0: taps at beats 0, 2, 2.5, 6, 7, 9, 10, 12, 12.5, 14, 15; hold at 16 (len 4). First hold overall: lane 1 beat 4 len 1.5
def spb(chart): return 60.0 / V_BPM[chart]
def bt(chart, beat): return beat * spb(chart)
V_EASY_LEN_BEATS = 16 + 4      # easy: last hold at beat 16, len 4 (0 lane) -> ends at beat 20

results = []
def check(name, ok, detail=None):
    results.append({"name": name, "ok": bool(ok), "detail": detail})
    print(("PASS " if ok else "FAIL ") + name + ("  " + json.dumps(detail, default=str)[:300] if detail is not None and not ok else ""))
    return bool(ok)

def fresh(page, chart="normal"):
    page.goto((APP / "index.html").as_uri() + ("?chart=" + chart if chart != "normal" else ""))
    page.wait_for_function("() => typeof window.__step === 'function' && typeof window.__game_state === 'function' && typeof window.__ENGINE === 'object'", timeout=10000)
    page.evaluate("() => window.__AUTOPILOT(false)")
def step(page, dt, **inputs): return page.evaluate("([dt, inp]) => window.__step(dt, inp)", [dt, inputs])
def state(page): return page.evaluate("() => window.__game_state()")
def run_until(page, t):       # jump to t, then one tick so every note whose window passed is judged (misses settle)
    step(page, 0, set={"time": t}); step(page, V_STEP)
def at(page, t):              # jump to exactly t without any tick: nothing is judged, press/release see time == t
    step(page, 0, set={"time": t})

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
            init_ok = (s["status"] == "ready" and s["chart"] == "normal" and s["bpm"] == V_BPM["normal"] and abs(s["time"] + V_LEAD_IN) < 1e-9
                       and s["hp"] == V_HP_START and s["offset"] == 0 and s["total"] == 38 and s["score"] == 0 and s["combo"] == 0)
            check("01 initial: ready, normal 128 BPM, t=-2, hp 100, offset 0, 38 notes, score 0", init_ok, s)
            step(page, 0, start=True); run_until(page, 0.0)
            r = step(page, 0, press=0); s = state(page)
            gate_hit = (isinstance(r, dict) and r.get("judge") == "perfect" and s["score"] == V_SCORE["perfect"] and s["combo"] == 1)
            if not gate_hit: return fail_closed("an exact-time press is not judged perfect with score %d (press/judgeWindow/applyJudge not implemented)" % V_SCORE["perfect"])
            check("02 gate: exact-time press -> perfect, score 300, combo 1", gate_hit, {"r": r, "score": s["score"]})

            # ---------- windows ----------
            def judge_at(chart, lane, beat, dt, offset=0.0, release=True):
                fresh(page, chart); step(page, 0, offset=offset) if offset else None; step(page, 0, start=True)
                at(page, bt(chart, beat) + dt); r = step(page, 0, press=lane)
                if release: step(page, 0, release=lane)
                return r, state(page)
            r, _ = judge_at("normal", 0, 0, 0.0); check("03 +0 ms -> perfect", r.get("judge") == "perfect", r)
            r, _ = judge_at("normal", 0, 0, 0.040); check("04 +40 ms -> great (inside 60)", r.get("judge") == "great", r)
            r, _ = judge_at("normal", 0, 0, -0.100); check("05 -100 ms -> good (inside 110)", r.get("judge") == "good", r)
            fresh(page); step(page, 0, start=True); run_until(page, 0.120); r = step(page, 0, press=0); s = state(page)
            check("06 +120 ms: the note is already a miss (hp -8) and the late press is a ghost", r.get("judge") == "ghost" and s["hp"] == V_HP_START + V_HP_MISS and s["counts"]["ghost"] == 1 and s["counts"]["miss"] == 1, {"r": r, "hp": s["hp"], "c": s["counts"]})
            r, s = judge_at("normal", 0, 0, 0.115); check("06b +115 ms with no tick in between -> ghost, hp untouched", r.get("judge") == "ghost" and s["hp"] == V_HP_START, {"r": r, "hp": s["hp"]})
            r, _ = judge_at("normal", 0, 0, 0.025); r2, _ = judge_at("normal", 0, 0, 0.0305); check("07 boundary: 25 ms perfect, 30.5 ms great", r.get("judge") == "perfect" and r2.get("judge") == "great", {"25": r.get("judge"), "30.5": r2.get("judge")})
            r, _ = judge_at("normal", 0, 0, -0.040); check("08 -40 ms -> great", r.get("judge") == "great", r)
            r, s = judge_at("normal", 0, 0, 0.0); check("09 score: perfect 300 (great 200 / good 100 by table)", s["score"] == V_SCORE["perfect"], s["score"])
            r, s = judge_at("normal", 0, 0, 0.04); check("09b score: great 200", s["score"] == V_SCORE["great"], s["score"])

            # ---------- offset ----------
            r, s = judge_at("normal", 0, 0, 0.050, offset=0.050); check("10 offset +50 ms: pressing at +50 is perfect, delta 0", r.get("judge") == "perfect" and abs(r.get("delta", 9)) < 1e-9, r)
            r, s = judge_at("normal", 0, 0, -0.030, offset=-0.030); check("11 offset -30 ms: pressing at -30 is perfect", r.get("judge") == "perfect", r)
            fresh(page); step(page, 0, offset=0.0123); s = state(page); o1 = s["offset"]; step(page, 0, offset=0.2); o2 = state(page)["offset"]; step(page, 0, offset=-0.2); o3 = state(page)["offset"]
            check("12 offset snaps to 5 ms (12.3 -> 10) and clamps to ±150 ms", abs(o1 - 0.010) < 1e-9 and abs(o2 - 0.150) < 1e-9 and abs(o3 + 0.150) < 1e-9, [o1, o2, o3])
            r, s = judge_at("normal", 0, 0, 0.0, offset=0.150); check("13 offset +150 ms: pressing at 0 is now outside (ghost)", r.get("judge") == "ghost", r)

            # ---------- nearest note / lanes ----------
            # lane 0 taps at beats 2 (0.9375 s) and 2.5 (1.171875 s); press at 1.1 -> 0.1625 / 0.0719 -> the later one, good
            fresh(page); step(page, 0, start=True); run_until(page, 1.1); r = step(page, 0, press=0); s = state(page)
            check("14 nearest unjudged note in the lane wins (not the earlier passed one)", r.get("judge") == "good" and r.get("nid") == 5, r)
            fresh(page); step(page, 0, start=True); run_until(page, 0.0); r = step(page, 0, press=0); r2 = step(page, 0, press=0)
            check("15 lane already down -> rejected (already-down), release then press works", (r2.get("ok") is False and r2.get("why") == "already-down"), {"second": r2})
            fresh(page); step(page, 0, start=True); run_until(page, 0.0); r = step(page, 0, release=0)
            check("16 release without press -> rejected (not-down); bad lane -> bad-lane", r.get("ok") is False and r.get("why") == "not-down" and step(page, 0, press=4).get("why") == "bad-lane", r)
            # two notes at the same beat in different lanes (beat 6: lanes 0 and 2) are independent
            fresh(page); step(page, 0, start=True); run_until(page, bt("normal", 6)); r1 = step(page, 0, press=0); r2 = step(page, 0, press=2)
            check("17 simultaneous notes in two lanes are both judged", r1.get("judge") == "perfect" and r2.get("judge") == "perfect", [r1, r2])

            # ---------- combo / multiplier ----------
            fresh(page); step(page, 0, start=True); step(page, 0, set={"hp": 50}); score = 0
            taps = [(0, 0), (1, 0.5), (2, 1), (3, 1.5), (0, 2), (0, 2.5), (2, 3), (2, 3.5)]   # 8 taps before the first hold
            for lane, beat in taps: run_until(page, bt("normal", beat)); step(page, 0, press=lane); step(page, 0, release=lane)
            s = state(page); exp8 = 8 * V_SCORE["perfect"]
            check("18 8 perfect taps: combo 8, score 2400, mult still 1.0", s["combo"] == 8 and s["score"] == exp8 and abs(s["mult"] - V_MULT_START) < 1e-9, {"combo": s["combo"], "score": s["score"], "mult": s["mult"]})
            # multiplier is read AFTER the combo increment: the 10th hit itself scores 1.1x
            # the two holds at beat 4 (lanes 1, 3, len 1.5): press both, hold, release at end -> 4 more judges → combo 12
            run_until(page, bt("normal", 4)); step(page, 0, press=1); step(page, 0, press=3); run_until(page, bt("normal", 5.5)); step(page, 0, release=1); step(page, 0, release=3)
            s = state(page); exp12 = exp8 + V_SCORE["perfect"] + round(V_SCORE["perfect"] * 1.1) * 3   # judges 9 (x1.0), 10, 11, 12 (x1.1)
            check("19 combo 12 after both holds: mult 1.1, score 2400 + 300 + 3x330", s["combo"] == 12 and abs(s["mult"] - (V_MULT_START + V_MULT_PER)) < 1e-9 and s["score"] == exp12, {"combo": s["combo"], "mult": s["mult"], "score": s["score"], "exp": exp12})
            # next taps now score 1.1x: beats 6 (lanes 0,2), 6.5 (lanes 1,3)
            run_until(page, bt("normal", 6)); step(page, 0, press=0); step(page, 0, release=0); s = state(page)
            check("20 13th note scores 330 (300 x 1.1)", s["score"] - exp12 == round(V_SCORE["perfect"] * 1.1), s["score"] - exp12)
            # a miss resets combo and mult
            run_until(page, bt("normal", 7) + 0.2); s = state(page); nmiss = s["counts"]["miss"]
            check("21 unpressed notes past the window -> miss, combo 0, mult 1.0, hp = 50 + 13 heals - 8 x 7 misses = 7", s["combo"] == 0 and s["mult"] == V_MULT_START and nmiss == 7 and s["hp"] == 50 + 13 * V_HP_PERFECT + 7 * V_HP_MISS, {"miss": nmiss, "hp": s["hp"], "combo": s["combo"], "perfect": s["counts"]["perfect"]})

            # ---------- holds ----------
            def hold_scene(chart="normal", lane=1, beat=4, length=1.5):
                fresh(page, chart); step(page, 0, start=True); run_until(page, bt(chart, beat)); return bt(chart, beat), bt(chart, beat + length)
            # release exactly at the tail target (at(): no tick in between) — when an unreleased hold auto-tails is not specified by the brief,
            # so the fixture must not depend on the hold still being down one tick past the end
            t0, t1 = hold_scene(); s0 = state(page); r = step(page, 0, press=1); s1 = state(page); at(page, t1); r2 = step(page, 0, release=1); s = state(page)
            check("22 hold: head perfect (+300, combo +1), held to the end, release at end -> tail perfect (+300, combo +1)", r.get("judge") == "perfect" and r2.get("judge") == "perfect" and s1["score"] - s0["score"] == 300 and s1["combo"] == s0["combo"] + 1 and s["score"] - s1["score"] >= 300 and s["combo"] == s1["combo"] + 1, [r, r2, s0["score"], s1["score"], s["score"], s1["combo"], s["combo"]])
            t0, t1 = hold_scene(); step(page, 0, press=1); run_until(page, t0 + (t1 - t0) * 0.5); h1 = state(page)["hp"]; sc1 = state(page)["score"]; r2 = step(page, 0, release=1); s = state(page)
            check("23 hold: release halfway -> break, combo 0, hp -5 relative to the instant before, no tail score", r2.get("judge") == "break" and s["combo"] == 0 and s["hp"] == h1 + V_HP_BREAK and s["counts"]["break"] == 1 and s["score"] == sc1, [r2, s["hp"], h1, s["score"], sc1])
            t0, t1 = hold_scene(); step(page, 0, press=1); run_until(page, t1 + 0.2); s = state(page)
            check("24 hold: held past the end without release -> auto-tail perfect, lane freed", s["score"] == 600 and s["holding"][1] is None and s["lanes"][1] is False, [s["score"], s["holding"]])
            # b4 is a double hold (nid 8 lane 1 + nid 9 lane 3): both untouched -> +2 miss, -16 hp (one penalty EACH). Checked after both tail
            # windows have passed, because WHEN the single penalty lands (at the head or deferred to the tail) is not specified by the brief.
            # Counts and HP only — the §3 event field name (result) is a contract detail, not a rule, and is not graded here.
            t0, t1 = hold_scene(); m0 = state(page)["counts"]["miss"]; h0 = state(page)["hp"]; run_until(page, t1 + V_JUDGE["good"] + 0.05); s = state(page)
            check("25 hold never pressed -> head miss AND tail miss, counts.miss +1 per hold (double hold at b4: +2), hp -8 per hold", s["counts"]["miss"] == m0 + 2 and s["hp"] == h0 + 2 * V_HP_MISS, {"m0": m0, "m1": s["counts"]["miss"], "h0": h0, "h1": s["hp"]})
            t0, t1 = hold_scene(); step(page, 0, press=1); run_until(page, t1 - 0.1); r2 = step(page, 0, release=1); s = state(page)
            check("26 hold: release 100 ms before the end -> tail good (not break)", r2.get("judge") == "good" and s["score"] == V_SCORE["perfect"] + V_SCORE["good"], [r2, s["score"]])
            t0, t1 = hold_scene(); step(page, 0, press=1); step(page, 0, set={"hp": 3}); run_until(page, t0 + 0.3); step(page, 0, release=1); s = state(page)
            check("27 hold: break at hp 3 -> hp 0 -> status over", s["status"] == "over" and s["hp"] == 0, [s["status"], s["hp"]])
            # offset applies to the hold tail too
            t0, t1 = hold_scene(); step(page, 0, offset=0.05); step(page, 0, press=1); at(page, t1 + 0.05); r2 = step(page, 0, release=1)
            check("28 hold: offset +50 ms shifts the tail too (release at end+50 -> perfect)", r2.get("judge") == "perfect", r2)

            # ---------- hp / end ----------
            fresh(page, "hard"); step(page, 0, start=True); run_until(page, 20.0); s = state(page)
            check("29 13 misses at 8 each -> hp 0 -> over; nothing after is judged", s["status"] == "over" and s["hp"] == 0 and s["counts"]["miss"] == 13 and s["counts"]["perfect"] + s["counts"]["great"] + s["counts"]["good"] == 0, s["counts"])
            fresh(page); step(page, 0, start=True); step(page, 0, set={"hp": 97}); run_until(page, 0.0); step(page, 0, press=0); step(page, 0, release=0); s = state(page)
            check("30 perfect heals +1 (97 -> 98); capped at 100", s["hp"] == 98, s["hp"])
            # clear: hit every note in easy perfectly (simultaneous holds pressed together)
            fresh(page, "easy"); step(page, 0, start=True)
            s = state(page); pending = []; notes = page.evaluate("() => window.__ENGINE.buildNotes('easy').map(n => ({id: n.id, lane: n.lane, t: n.t, end: n.end, type: n.type}))")
            for n in notes:
                run_until(page, n["t"])
                while pending and pending[0]["end"] <= state(page)["time"] + 1e-9: step(page, 0, release=pending.pop(0)["lane"])
                step(page, 0, press=n["lane"])
                if n["type"] == "hold": pending.append(n)
                else: step(page, 0, release=n["lane"])
            while pending: step(page, 0, release=pending.pop(0)["lane"])
            s = state(page); sc = s["score"]; run_until(page, V_EASY_LEN_BEATS * spb("easy") + V_TAIL_OUT + 0.5); s2 = state(page)
            check("31 every note hit: after the last tail + 2 s -> clear, score kept, 0 miss", s2["status"] == "clear" and s2["score"] == sc and s2["counts"]["miss"] == 0 and sc > 0, [s2["status"], sc, s2["counts"], s["time"]])
            # pause / restart / chart
            fresh(page); step(page, 0, start=True); run_until(page, 1.0); step(page, 0, pause=True); t1 = state(page)["time"]; step(page, 1.0); s = state(page)
            check("32 pause freezes time; resume continues", s["paused"] is True and s["time"] == t1 and (step(page, 0, pause=False) or True) and (step(page, 0.5), state(page)["time"] > t1)[1], [t1, s["time"]])
            fresh(page); step(page, 0, start=True); run_until(page, 1.0); step(page, 0, restart=True); s = state(page)
            check("33 restart -> ready, same chart, score 0, t -2", s["status"] == "ready" and s["chart"] == "normal" and s["score"] == 0 and abs(s["time"] + V_LEAD_IN) < 1e-9, s)
            fresh(page); step(page, 0, restart=True, chart="hard"); s = state(page); step(page, 0, start=True); run_until(page, 0.0); r = step(page, 0, press=0); s = state(page)
            check("34 chart select: hard 150 BPM, first note at t=0 still perfect", s["chart"] == "hard" and s["bpm"] == V_BPM["hard"] and r.get("judge") == "perfect", [s["chart"], s["bpm"], r])

            # ---------- determinism / real input / pixels ----------
            def script():
                fresh(page); step(page, 0, start=True); run_until(page, 0.0); step(page, 0, press=0); step(page, 0, release=0); run_until(page, bt("normal", 0.5)); step(page, 0, press=1); step(page, 0, release=1); run_until(page, 2.0); return json.dumps(state(page), sort_keys=True)
            a1, a2 = script(), script()
            check("35 determinism: same script -> identical state", a1 == a2)
            fresh(page); page.keyboard.press("Enter"); page.wait_for_timeout(30); s = state(page); page.evaluate("() => window.__AUTOPILOT(false)")
            run_until(page, 0.0); page.keyboard.down("d"); page.wait_for_timeout(20); page.keyboard.up("d"); s = state(page)
            check("36 real input: Enter starts; D at t=0 -> perfect", s["status"] == "playing" and s["counts"]["perfect"] == 1 and s["combo"] == 1, [s["status"], s["counts"]])
            fresh(page); page.keyboard.press("["); page.wait_for_timeout(20); o = state(page)["offset"]; page.keyboard.press("]"); page.wait_for_timeout(20); o2 = state(page)["offset"]
            check("37 real keys [ / ] change offset by -5 / +5 ms", abs(o + V_OFFSET_STEP) < 1e-9 and abs(o2) < 1e-9, [o, o2])
            fresh(page); page.screenshot(path=str(out_dir / "shot_ready.png")); im = Image.open(out_dir / "shot_ready.png").convert("RGB")
            cb = page.evaluate("() => { const c = document.getElementById('game').getBoundingClientRect(); return [c.left, c.top, c.width, c.height]; }")
            def px(fx, fy): return im.getpixel((int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)))
            def px_max(fx, fy, r=2):   # brightest pixel in a (2r+1) square: survives the int() rounding of the scaled bounding box
                x0, y0 = int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)
                return max((im.getpixel((x0 + dx, y0 + dy)) for dx in range(-r, r + 1) for dy in range(-r, r + 1)), key=lambda p: sum(p))
            # the hit line (4 px, y 558..562, x 40..440) is sampled between the lane-1 and lane-2 receptors (x 230..250 has no receptor fill on top)
            bg, centre, line, r0, r1, r2, r3 = px(5 / V_W, 100 / V_H), px(0.5, 0.5), px_max(245 / V_W, V_HIT_Y / V_H), px((40 + 50) / V_W, (V_HIT_Y - 20) / V_H), px((140 + 50) / V_W, (V_HIT_Y - 20) / V_H), px((240 + 50) / V_W, (V_HIT_Y - 20) / V_H), px((340 + 50) / V_W, (V_HIT_Y - 20) / V_H)
            receptors = [r0, r1, r2, r3]
            check("38 pixels: judgement line is light, 4 receptors tinted red / amber / green / blue, title overlay present", line[0] > 180 and receptors[0][0] - receptors[0][2] > 12 and receptors[1][0] - receptors[1][2] > 12 and receptors[2][1] - receptors[2][0] > 12 and receptors[3][2] - receptors[3][0] > 12 and centre != bg, {"line": line, "receptors": receptors, "centre": centre, "bg": bg})
            fresh(page); page.keyboard.press("Enter"); page.keyboard.down("d"); page.wait_for_timeout(150); page.keyboard.up("d"); page.wait_for_timeout(50); page.screenshot(path=str(out_dir / "shot_play.png")); im = Image.open(out_dir / "shot_play.png").convert("RGB")
            hp = im.getpixel((int(cb[0] + cb[2] * 20 / V_W), int(cb[1] + cb[3] * 78 / V_H))); score_px = im.getpixel((int(cb[0] + cb[2] * 20 / V_W), int(cb[1] + cb[3] * 24 / V_H)))
            check("39 pixels: HP bar green at launch, score text drawn", hp[1] > hp[0] and hp[1] > 100 and score_px != bg, {"hp": hp, "score": score_px})
            if errors: check("40 no page errors during the run", False, errors[:3])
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
