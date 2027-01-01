#!/bin/bash
# Garden Duel verifier — Harbor entry. Verifies the app in $WS/app (default /workspace) with the same Playwright
# verifier as tests/test_browser.py (headless Chromium, file://, no network) and writes $LOGS/reward.txt.
#
# 35 checkpoints (partial credit, reward = passed / 35). Fails closed (reward 0) when the page cannot load, a
# file references an external URL, a hook is missing, the initial state is wrong, or a given 1-cost unit cannot
# be played to the board — so the starter stubs score exactly 0. Every expected number is recomputed by this
# verifier's OWN card table, never read from the engine under test.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
WS="${WS:-/workspace}"
[ -f "$WS/app/index.html" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing $WS/app/index.html"; exit 0; }

python3 - "$WS" "$LOGS_DIR" <<'PY_DUEL'
#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verifier for garden-duel (ClawHunt B1 Visual Coding — card battle, medium).

usage: python tests/test_browser.py            -> verifies environment/app (starter, expected to fail-closed)
       python tests/test_browser.py --oracle   -> verifies app/ (reference build, expected 1.0)

Loads index.html in a real headless Chromium (file://, no network) and drives the game ONLY through
window.__act(action) + window.__game_state(). The engine is synchronous, so every check is one deterministic
action sequence; the QA hooks inside __act ({give}, {summon}, {set}) let the verifier build exact boards
instead of waiting on the shuffled deck. One real mouse click (End turn) and one real keypress (R) cover input.
Every expected number (cost, attack, health, mana ramp, fatigue, on-death damage) is recomputed from the
verifier's OWN card table, never read from the engine under test. 35 checkpoints, partial credit, fail-closed.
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
V_HERO_HP, V_HAND_MAX, V_BOARD_MAX, V_MANA_MAX, V_START_HAND, V_DECK_SIZE = 30, 10, 5, 10, 4, 30
V_CARDS = {  # cost, atk, hp, flags, effect
    "sprout":         dict(cost=1, atk=1, hp=2),
    "thornling":      dict(cost=2, atk=2, hp=3),
    "bumblebee":      dict(cost=2, atk=3, hp=1, charge=True),
    "hedge-guardian": dict(cost=3, atk=2, hp=5, taunt=True),
    "seed-pod":       dict(cost=2, atk=0, hp=3, taunt=True, onDeath=("damage-enemy-units", 2)),
    "wisp-mother":    dict(cost=3, atk=2, hp=2, onDeath=("draw", 1)),
    "rose-knight":    dict(cost=4, atk=4, hp=4, onDeath=("damage-enemy-hero", 2)),
    "oak-elder":      dict(cost=5, atk=4, hp=6),
    "spark":          dict(cost=1, fx=("damage", 2, "any")),
    "lightning":      dict(cost=3, fx=("damage", 4, "any")),
    "dew":            dict(cost=2, fx=("heal", 4, "friendly")),
    "fertilizer":     dict(cost=2, fx=("buff", 2, 2, "friendly-unit")),
    "prune":          dict(cost=1, fx=("draw", 1, "none")),
    "harvest":        dict(cost=3, fx=("draw", 2, "none")),
}

checks = []
def check(name, ok, detail=""):
    checks.append({"name": name, "ok": bool(ok), "detail": str(detail)[:200]})
    print(("PASS " if ok else "FAIL ") + name + ("  " + str(detail)[:120] if detail else ""))

def act(page, a): return page.evaluate("(a) => window.__act(a)", a)
def state(page): return page.evaluate("() => window.__game_state()")
def unit(s, side, uid): return next((u for u in s[side]["board"] if u["uid"] == uid), None)
def by_id(s, side, cid): return next((u for u in s[side]["board"] if u["id"] == cid), None)
def hand_has(s, cid): return next((c for c in s["player"]["hand"] if c["id"] == cid), None)
def fresh(page, seed=20260102):
    page.goto((APP / "index.html").as_uri() + f"?seed={seed}")
    page.wait_for_function("() => typeof window.__act === 'function' && typeof window.__game_state === 'function'", timeout=10000)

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
        g1 = (s0.get("status") == "playing" and s0.get("active") == "player" and s0.get("turn") == 1
              and s0["player"]["hp"] == V_HERO_HP and s0["ai"]["hp"] == V_HERO_HP
              and len(s0["player"]["hand"]) == V_START_HAND + 1 and len(s0["ai"]["hand"]) == V_START_HAND
              and s0["player"]["mana"] == 1 and s0["player"]["maxMana"] == 1 and s0["ai"]["mana"] == 0 and s0["ai"]["maxMana"] == 0
              and s0["player"]["deck"] + len(s0["player"]["hand"]) == V_DECK_SIZE and s0["ai"]["deck"] + len(s0["ai"]["hand"]) == V_DECK_SIZE)
        if not g1: return fail_closed("initial state wrong " + json.dumps(s0)[:220])
        check("01 start: 30/30 hp, player 5 cards / ai 4, mana 1/1 vs 0/0, turn 1, two 30-card decks", True)
        # gate 2: a given 1-cost unit with mana must be playable and arrive sleeping (play / summon implemented)
        act(page, {"set": {"player": {"mana": 10}}}); act(page, {"give": {"to": "player", "id": "sprout"}}); s = state(page); c = hand_has(s, "sprout")
        r = act(page, {"play": {"uid": c["uid"] if c else -1, "target": None}}); s = state(page)
        if not (r and r.get("ok") and len(s["player"]["board"]) == 1 and s["player"]["board"][0]["id"] == "sprout" and s["player"]["board"][0]["sleeping"] is True and s["player"]["mana"] == 10 - V_CARDS["sprout"]["cost"]):
            return fail_closed("a given sprout is not played to the board sleeping at cost 1 (play / summon not implemented)")
        check("02 play: a 1-cost unit goes to the board sleeping and costs exactly 1 mana", True)
        r = act(page, {"attack": {"uid": s["player"]["board"][0]["uid"], "target": {"side": "ai", "kind": "hero"}}})
        check("03 summoning sickness: a freshly played unit cannot attack this turn", (not r.get("ok")) and r.get("error") == "sleeping", r)

        # 04 turn flow on a fresh page; the ai is given no cards so the player unit survives its turn
        fresh(page); act(page, {"set": {"ai": {"clearHand": True, "clearBoard": True}}}); act(page, {"give": {"to": "player", "id": "sprout"}}); s = state(page)
        act(page, {"play": {"uid": hand_has(s, "sprout")["uid"], "target": None}})
        r = act(page, {"end": True}); s = state(page)
        sp = s["player"]["board"][0] if s["player"]["board"] else None
        check("04 next turn: unit awake with 1 attack; mana 2/2; the ai took its turn (ai maxMana 1, ai drew 1 on its turn)", sp and sp["sleeping"] is False and sp["attacksLeft"] == 1 and s["player"]["mana"] == 2 and s["player"]["maxMana"] == 2 and s["ai"]["maxMana"] == 1 and s["turn"] == 2 and len(s["ai"]["hand"]) == 1, {"unit": sp, "mana": s["player"]["mana"], "aiMax": s["ai"]["maxMana"], "turn": s["turn"], "aiHand": len(s["ai"]["hand"])})
        r = act(page, {"attack": {"uid": sp["uid"], "target": {"side": "player", "kind": "hero"}}})
        check("07 a unit cannot attack its own side (bad-target)", (not r.get("ok")) and r.get("error") == "bad-target", r)
        hp0 = s["ai"]["hp"]
        r = act(page, {"attack": {"uid": sp["uid"], "target": {"side": "ai", "kind": "hero"}}}); s = state(page)
        check("05 attacking the enemy hero deals the attacker's attack (ai hp -1)", r.get("ok") and s["ai"]["hp"] == hp0 - V_CARDS["sprout"]["atk"], {"before": hp0, "after": s["ai"]["hp"], "r": r})
        r = act(page, {"attack": {"uid": sp["uid"], "target": {"side": "ai", "kind": "hero"}}})
        check("06 a unit attacks once per turn (no-attacks)", (not r.get("ok")) and r.get("error") == "no-attacks", r)

        # 08 charge; 09 simultaneous combat (fresh page, ai without cards)
        fresh(page); act(page, {"set": {"player": {"mana": 10}, "ai": {"clearHand": True, "clearBoard": True}}}); act(page, {"give": {"to": "player", "id": "bumblebee"}}); act(page, {"give": {"to": "player", "id": "sprout"}}); s = state(page)
        act(page, {"play": {"uid": hand_has(s, "bumblebee")["uid"], "target": None}}); s = state(page)
        bee = by_id(s, "player", "bumblebee"); hp0 = s["ai"]["hp"]
        r = act(page, {"attack": {"uid": bee["uid"], "target": {"side": "ai", "kind": "hero"}}}); s = state(page)
        check("08 charge: bumblebee attacks on the turn it is played (ai hp -3)", bee and bee["sleeping"] is False and r.get("ok") and s["ai"]["hp"] == hp0 - V_CARDS["bumblebee"]["atk"], {"unit": bee, "r": r, "hp": [hp0, s["ai"]["hp"]]})
        act(page, {"summon": {"to": "player", "id": "sprout"}}); act(page, {"summon": {"to": "ai", "id": "thornling", "sleeping": True}}); s = state(page); sp = by_id(s, "player", "sprout"); th = by_id(s, "ai", "thornling")
        hp0 = s["ai"]["hp"]; r = act(page, {"attack": {"uid": sp["uid"], "target": {"side": "ai", "kind": "unit", "uid": th["uid"]}}}); s = state(page)
        th2, sp2 = unit(s, "ai", th["uid"]), unit(s, "player", sp["uid"])
        check("09 simultaneous combat: thornling 3 -> 2, sprout 2 -> 0 dies, hero untouched", r.get("ok") and th2 and th2["hp"] == V_CARDS["thornling"]["hp"] - V_CARDS["sprout"]["atk"] and sp2 is None and s["ai"]["hp"] == hp0, {"th": th2, "sprout": sp2, "hp": [hp0, s["ai"]["hp"]]})

        # 10-12 taunt (bee is ready this turn: it woke up on turn 2)
        act(page, {"summon": {"to": "player", "id": "bumblebee"}}); act(page, {"summon": {"to": "ai", "id": "hedge-guardian", "sleeping": True}}); act(page, {"summon": {"to": "ai", "id": "oak-elder", "sleeping": True}}); s = state(page)
        bee = next(u for u in s["player"]["board"] if u["id"] == "bumblebee" and u["attacksLeft"] > 0); gd, oe = by_id(s, "ai", "hedge-guardian"), by_id(s, "ai", "oak-elder")
        r = act(page, {"attack": {"uid": bee["uid"], "target": {"side": "ai", "kind": "hero"}}})
        check("10 taunt: a hero attack is refused while a taunt unit is up", (not r.get("ok")) and r.get("error") == "taunt", r)
        r = act(page, {"attack": {"uid": bee["uid"], "target": {"side": "ai", "kind": "unit", "uid": oe["uid"]}}})
        check("11 taunt: a non-taunt unit cannot be attacked", (not r.get("ok")) and r.get("error") == "taunt", r)
        r = act(page, {"attack": {"uid": bee["uid"], "target": {"side": "ai", "kind": "unit", "uid": gd["uid"]}}}); s = state(page)
        gd2 = unit(s, "ai", gd["uid"])
        check("12 attacking the taunt itself is allowed: guardian 5 -> 2, the attacking bumblebee (1 hp) dies to its 2 attack", r.get("ok") and gd2 and gd2["hp"] == V_CARDS["hedge-guardian"]["hp"] - V_CARDS["bumblebee"]["atk"] and unit(s, "player", bee["uid"]) is None, {"gd": gd2, "r": r})

        # 13 board limit; 14 no mana; 15 not in hand
        fresh(page); act(page, {"set": {"player": {"mana": 10}, "ai": {"clearHand": True}}})
        act(page, {"set": {"player": {"clearHand": True}}})
        for _ in range(5): act(page, {"give": {"to": "player", "id": "sprout"}})
        s = state(page)
        for c in list(s["player"]["hand"]):
            if c["type"] == "unit": act(page, {"play": {"uid": c["uid"], "target": None}})
        act(page, {"give": {"to": "player", "id": "sprout"}}); s = state(page)
        r = act(page, {"play": {"uid": hand_has(s, "sprout")["uid"], "target": None}})
        check("13 board limit 5: with 5 units up a sixth unit is refused (board-full)", len(s["player"]["board"]) == V_BOARD_MAX and (not r.get("ok")) and r.get("error") == "board-full", {"board": len(s["player"]["board"]), "r": r})
        act(page, {"set": {"player": {"mana": 0}}}); act(page, {"give": {"to": "player", "id": "spark"}}); s = state(page)
        r = act(page, {"play": {"uid": hand_has(s, "spark")["uid"], "target": {"side": "ai", "kind": "hero"}}})
        check("14 a card that costs more than the mana left -> no-mana", (not r.get("ok")) and r.get("error") == "no-mana", r)
        r = act(page, {"play": {"uid": 424242, "target": None}})
        check("15 a uid that is not in hand -> not-in-hand", (not r.get("ok")) and r.get("error") == "not-in-hand", r)

        # 16-25 spells (fresh page)
        fresh(page); act(page, {"set": {"player": {"mana": 10, "clearHand": True}}}); act(page, {"summon": {"to": "ai", "id": "thornling", "sleeping": True}}); s = state(page)
        th = s["ai"]["board"][0]
        for cid in ("lightning", "spark", "dew", "fertilizer", "prune", "harvest"): act(page, {"give": {"to": "player", "id": cid}})
        s = state(page)
        r = act(page, {"play": {"uid": hand_has(s, "lightning")["uid"], "target": None}})
        check("16 a damage spell without a target -> need-target", (not r.get("ok")) and r.get("error") == "need-target", r)
        m0 = s["player"]["mana"]; r = act(page, {"play": {"uid": hand_has(s, "lightning")["uid"], "target": {"side": "ai", "kind": "unit", "uid": th["uid"]}}}); s = state(page)
        check("17 lightning (4) kills thornling (3 hp) and costs 3 mana", r.get("ok") and by_id(s, "ai", "thornling") is None and s["player"]["mana"] == m0 - V_CARDS["lightning"]["cost"], {"r": r, "mana": [m0, s["player"]["mana"]]})
        hp0 = s["ai"]["hp"]; r = act(page, {"play": {"uid": hand_has(s, "spark")["uid"], "target": {"side": "ai", "kind": "hero"}}}); s = state(page)
        check("18 spark (2) on the enemy hero", r.get("ok") and s["ai"]["hp"] == hp0 - 2, {"hp": [hp0, s["ai"]["hp"]]})
        r = act(page, {"play": {"uid": hand_has(s, "dew")["uid"], "target": {"side": "ai", "kind": "hero"}}})
        check("19 a heal spell cannot target the enemy (bad-target)", (not r.get("ok")) and r.get("error") == "bad-target", r)
        act(page, {"set": {"player": {"hp": 20}}}); r = act(page, {"play": {"uid": hand_has(s, "dew")["uid"], "target": {"side": "player", "kind": "hero"}}}); s = state(page)
        check("20 dew heals the hero 20 -> 24", r.get("ok") and s["player"]["hp"] == 24, {"hp": s["player"]["hp"]})
        act(page, {"summon": {"to": "player", "id": "sprout", "sleeping": True}}); s = state(page); sp = s["player"]["board"][0]
        r = act(page, {"play": {"uid": hand_has(s, "fertilizer")["uid"], "target": {"side": "player", "kind": "unit", "uid": sp["uid"]}}}); s = state(page); sp2 = unit(s, "player", sp["uid"])
        check("21 fertilizer +2/+2 on a friendly unit (1/2 -> 3/4)", r.get("ok") and sp2 and sp2["atk"] == V_CARDS["sprout"]["atk"] + 2 and sp2["hp"] == V_CARDS["sprout"]["hp"] + 2, sp2)
        act(page, {"set": {"player": {"mana": 10}}}); act(page, {"give": {"to": "player", "id": "fertilizer"}}); s = state(page)
        r = act(page, {"play": {"uid": hand_has(s, "fertilizer")["uid"], "target": {"side": "player", "kind": "hero"}}})
        check("22 fertilizer cannot target a hero (bad-target)", (not r.get("ok")) and r.get("error") == "bad-target", r)
        act(page, {"set": {"player": {"mana": 10}}}); hl, dl = len(s["player"]["hand"]), s["player"]["deck"]
        r = act(page, {"play": {"uid": hand_has(s, "prune")["uid"], "target": {"side": "player", "kind": "unit", "uid": sp["uid"]}}})
        check("23 a draw spell refuses a unit target (bad-target)", (not r.get("ok")) and r.get("error") == "bad-target", r)
        r = act(page, {"play": {"uid": hand_has(s, "prune")["uid"], "target": None}}); s = state(page)
        check("24 prune: play 1 draw 1 (hand unchanged, deck -1)", r.get("ok") and len(s["player"]["hand"]) == hl and s["player"]["deck"] == dl - 1, {"hand": [hl, len(s["player"]["hand"])], "deck": [dl, s["player"]["deck"]]})
        act(page, {"set": {"player": {"mana": 10}}}); hl, dl = len(s["player"]["hand"]), s["player"]["deck"]
        r = act(page, {"play": {"uid": hand_has(s, "harvest")["uid"], "target": None}}); s = state(page)
        check("25 harvest: play 1 draw 2 (hand +1, deck -2)", r.get("ok") and len(s["player"]["hand"]) == hl + 1 and s["player"]["deck"] == dl - 2, {"hand": [hl, len(s["player"]["hand"])], "deck": [dl, s["player"]["deck"]]})

        # 26-28 on-death
        fresh(page); act(page, {"set": {"player": {"mana": 10}, "ai": {"hp": 999}}})
        act(page, {"summon": {"to": "ai", "id": "seed-pod", "sleeping": True}}); act(page, {"summon": {"to": "ai", "id": "wisp-mother", "sleeping": True}})
        act(page, {"summon": {"to": "player", "id": "sprout", "sleeping": True}}); act(page, {"summon": {"to": "player", "id": "thornling", "sleeping": True}})
        act(page, {"give": {"to": "player", "id": "lightning"}}); s = state(page)
        pod = by_id(s, "ai", "seed-pod"); ai_hand = len(s["ai"]["hand"])
        r = act(page, {"play": {"uid": hand_has(s, "lightning")["uid"], "target": {"side": "ai", "kind": "unit", "uid": pod["uid"]}}}); s = state(page)
        types = [e["type"] for e in s["events"]]
        check("26 seed-pod dies -> onDeath: 2 damage to every player unit (sprout dies at 0, thornling 3 -> 1); ai wisp-mother untouched", r.get("ok") and "onDeath" in types and "death" in types and by_id(s, "player", "sprout") is None and (by_id(s, "player", "thornling") or {}).get("hp") == 1 and by_id(s, "ai", "wisp-mother") is not None, {"types": types[-6:], "pb": s["player"]["board"], "ab": s["ai"]["board"]})
        act(page, {"set": {"player": {"mana": 10}}}); act(page, {"give": {"to": "player", "id": "lightning"}}); s = state(page)
        wm = by_id(s, "ai", "wisp-mother")
        r = act(page, {"play": {"uid": hand_has(s, "lightning")["uid"], "target": {"side": "ai", "kind": "unit", "uid": wm["uid"]}}}); s = state(page)
        check("27 wisp-mother dies -> onDeath: the ai draws 1", r.get("ok") and len(s["ai"]["hand"]) == ai_hand + 1, {"aiHand": [ai_hand, len(s["ai"]["hand"])]})
        act(page, {"set": {"player": {"mana": 10}}}); act(page, {"summon": {"to": "ai", "id": "rose-knight", "sleeping": True}}); act(page, {"give": {"to": "player", "id": "spark"}}); act(page, {"give": {"to": "player", "id": "lightning"}}); s = state(page)
        rk = by_id(s, "ai", "rose-knight"); php = s["player"]["hp"]
        act(page, {"play": {"uid": hand_has(s, "spark")["uid"], "target": {"side": "ai", "kind": "unit", "uid": rk["uid"]}}}); s = state(page)
        survived = (by_id(s, "ai", "rose-knight") or {}).get("hp")
        act(page, {"play": {"uid": hand_has(s, "lightning")["uid"], "target": {"side": "ai", "kind": "unit", "uid": rk["uid"]}}}); s = state(page)
        check("28 rose-knight (4 hp) survives spark at 2, dies to lightning -> onDeath deals 2 to the player hero", survived == 2 and s["player"]["hp"] == php - 2 and by_id(s, "ai", "rose-knight") is None, {"survived": survived, "php": [php, s["player"]["hp"]]})

        # 29 game over; 30 hand limit; 31 fatigue; 32 determinism; 33 real input; 34 pixels; 35 errors
        fresh(page); act(page, {"set": {"player": {"mana": 10}, "ai": {"hp": 2}}}); act(page, {"give": {"to": "player", "id": "spark"}}); s = state(page)
        r = act(page, {"play": {"uid": hand_has(s, "spark")["uid"], "target": {"side": "ai", "kind": "hero"}}}); s = state(page)
        rr = act(page, {"end": True})
        check("29 lethal: status won; an end-turn after the game is refused (game-over)", r.get("ok") and s["status"] == "won" and (not rr.get("ok")) and rr.get("error") == "game-over", {"status": s["status"], "rr": rr})
        fresh(page); act(page, {"set": {"player": {"mana": 10}}})
        for _ in range(8): act(page, {"give": {"to": "player", "id": "sprout"}})
        s = state(page)
        check("30 hand limit 10: extra cards are burned (hand stays 10, burn events logged)", len(s["player"]["hand"]) == V_HAND_MAX and any(e["type"] == "burn" for e in s["events"]), {"hand": len(s["player"]["hand"]), "burns": sum(1 for e in s["events"] if e["type"] == "burn")})
        fresh(page); act(page, {"set": {"player": {"hp": 999, "fatigue": 0}, "ai": {"hp": 999}}})
        ends = 0
        while state(page)["player"]["deck"] > 0 and ends < 40: act(page, {"end": True}); ends += 1
        ok_deck = state(page)["player"]["deck"] == 0
        act(page, {"end": True}); s = state(page); f1 = [e["n"] for e in s["events"] if e["type"] == "fatigue" and e["side"] == "player"]
        act(page, {"end": True}); s = state(page); f2 = [e["n"] for e in s["events"] if e["type"] == "fatigue" and e["side"] == "player"]
        check("31 fatigue: once the deck is empty each draw costs 1, then 2, 3 ... (escalating)", ok_deck and s["player"]["fatigue"] == 2 and f1[:1] == [1] and f2[:2] == [1, 2], {"deck0": ok_deck, "fatigue": s["player"]["fatigue"], "events": f2[:4]})
        def script(seed=20260102):
            fresh(page, seed); act(page, {"set": {"player": {"hp": 999}, "ai": {"hp": 999}}}); act(page, {"give": {"to": "player", "id": "oak-elder"}}); act(page, {"end": True}); act(page, {"end": True}); act(page, {"give": {"to": "player", "id": "lightning"}})
            return json.dumps(state(page), sort_keys=True)
        a1, a2, a3 = script(), script(), script(7)
        check("32 determinism: same seed + same actions -> identical state; a different seed differs", a1 == a2 and a1 != a3)
        fresh(page); rects = page.evaluate("() => { const r = window.__RECTS().endTurn, c = document.getElementById('game').getBoundingClientRect(); return { x: c.left + c.width * (r.x + r.w / 2) / 640, y: c.top + c.height * (r.y + r.h / 2) / 480 }; }"); t0 = state(page)["turn"]
        page.mouse.click(rects["x"], rects["y"]); s = state(page)
        page.keyboard.press("r"); s2 = state(page)
        check("33 real input: a mouse click on End turn advances the turn; key R restarts to turn 1 with 5 cards", s["turn"] == t0 + 1 and s2["turn"] == 1 and len(s2["player"]["hand"]) == V_START_HAND + 1 and s2["status"] == "playing", {"turn": [t0, s["turn"], s2["turn"]]})
        fresh(page); page.screenshot(path=str(out_dir / "shot.png")); im = Image.open(out_dir / "shot.png").convert("RGB")
        cb = page.evaluate("() => { const c = document.getElementById('game').getBoundingClientRect(); return [c.left, c.top, c.width, c.height]; }")
        def px(fx, fy): return im.getpixel((int(cb[0] + cb[2] * fx), int(cb[1] + cb[3] * fy)))
        hero_px, felt_px, hand_px = px(54 / 640, 298 / 480), px(0.5, 150 / 480), px(0.5, 440 / 480)
        check("34 pixels: player hero panel green, board felt green, a hand card is drawn (not background)", hero_px[1] > hero_px[0] and hero_px[1] > hero_px[2] and felt_px[1] > felt_px[0] and felt_px[1] > felt_px[2] and (hand_px != (27, 36, 48)), {"hero": hero_px, "felt": felt_px, "hand": hand_px})
        check("35 no page errors during the whole run", not errors, errors[:2])

        total = len(checks); passed = sum(1 for c in checks if c["ok"])
        reward = round(passed / total, 3) if total else 0.0
        (out_dir / "checks.json").write_text(json.dumps(checks, ensure_ascii=False, indent=1), encoding="utf-8")
        (out_dir / "reward.txt").write_text(str(reward))
        print(f"\n{passed}/{total} checkpoints passed -> reward {reward}")
        browser.close()
        return 0

if __name__ == "__main__":
    sys.exit(main())

PY_DUEL
