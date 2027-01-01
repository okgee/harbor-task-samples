# -*- coding: utf-8 -*-
"""Playwright verifier for Orchard Lines.

Loads app/index.html in headless Chromium from file:// (no network) and drives the SAME game a
person plays: real mouse clicks for the input check, window.__step(dt, inputs) for deterministic
board / score / state-machine checks. 18 checkpoints with partial credit.

Fails closed (reward 0) when the page cannot load, a state hook is missing, any shipped file
references an external URL, or the initial board is not a playable match-3 deal (8x8 integer
kinds, no match, at least one legal swap). The last gate is computed by this verifier's OWN
match-3 rules in Python, so a starter stub that returns an empty board or an empty match list
cannot collect partial credit.

Run (from the task root):      python tests/test_browser.py          (checks environment/app by default)
Inside the verifier image:    tests/test.sh                         (reads $WS/app, writes $LOGS/reward.txt)
"""
import json, os, pathlib, re, sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
APP = pathlib.Path(os.environ.get("WS", ROOT / "environment")) / "app"
LOGS = pathlib.Path(os.environ.get("LOGS", ROOT / "tests" / "_logs")); LOGS.mkdir(parents=True, exist_ok=True)
REWARD = LOGS / "reward.txt"
SIZE, KINDS, PAD, TILE = 8, 6, 16, 64


def fail_closed(msg):
    print("FAIL-CLOSED:", msg)
    REWARD.write_text("0")
    sys.exit(0)


# ---- independent match-3 rules (verifier-side, never uses the solver's code) ----
def v_find_matches(board):
    hit = [[False] * SIZE for _ in range(SIZE)]
    for r in range(SIZE):
        c = 0
        while c < SIZE:
            k = board[r][c]; run = 1
            while c + run < SIZE and board[r][c + run] == k: run += 1
            if k is not None and run >= 3:
                for i in range(run): hit[r][c + i] = True
            c += run
    for c in range(SIZE):
        r = 0
        while r < SIZE:
            k = board[r][c]; run = 1
            while r + run < SIZE and board[r + run][c] == k: run += 1
            if k is not None and run >= 3:
                for i in range(run): hit[r + i][c] = True
            r += run
    return [(r, c) for r in range(SIZE) for c in range(SIZE) if hit[r][c]]

def v_first_legal(board):
    for r in range(SIZE):
        for c in range(SIZE):
            for (r2, c2) in ((r, c + 1), (r + 1, c)):
                if r2 < SIZE and c2 < SIZE and board[r][c] != board[r2][c2]:
                    b = [row[:] for row in board]; b[r][c], b[r2][c2] = b[r2][c2], b[r][c]
                    if v_find_matches(b): return [r, c, r2, c2]
    return None

def v_first_illegal(board):
    for r in range(SIZE):
        for c in range(SIZE):
            for (r2, c2) in ((r, c + 1), (r + 1, c)):
                if r2 < SIZE and c2 < SIZE and board[r][c] != board[r2][c2]:
                    b = [row[:] for row in board]; b[r][c], b[r2][c2] = b[r2][c2], b[r][c]
                    if not v_find_matches(b): return [r, c, r2, c2]
    return None


if not (APP / "index.html").exists():
    fail_closed(f"missing {APP / 'index.html'}")
for name in ("index.html", "engine.js", "main.js"):
    t = (APP / name).read_text(encoding="utf-8", errors="ignore")
    if re.search(r"https?://(?!www\.w3\.org)", t):
        fail_closed(f"{name} references an external URL")

try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    fail_closed(f"playwright unavailable: {e}")
try:
    from PIL import Image
    import io
except Exception as e:
    fail_closed(f"Pillow unavailable: {e}")

checks = []
def ck(name, ok, detail=""):
    checks.append((name, bool(ok), detail))
    print(f"{'PASS' if ok else 'FAIL'}  {name}{('  [' + str(detail) + ']') if detail else ''}")

with sync_playwright() as p:
    try:
        browser = p.chromium.launch(args=["--no-sandbox"])
    except Exception as e:
        fail_closed(f"chromium launch failed: {e}")
    page = browser.new_page(viewport={"width": 1280, "height": 900})
    page_errors = []
    page.on("pageerror", lambda e: page_errors.append(str(e)))
    try:
        page.goto("file://" + str(APP / "index.html") + "?seed=20260101&level=1", wait_until="load", timeout=15000)
    except Exception as e:
        fail_closed(f"page load error: {e}")
    try:
        page.wait_for_function('typeof window.__game_state === "function"', timeout=5000)
    except Exception:
        fail_closed("window.__game_state is not a function within 5s")
    if not page.evaluate('typeof window.__step === "function"'):
        fail_closed("window.__step is not a function")
    page.wait_for_timeout(200)

    S = lambda: page.evaluate("window.__game_state()")
    def step(dt, inputs=None): return page.evaluate("([dt, inputs]) => window.__step(dt, inputs)", [dt, inputs])
    # Pixel reads come from a screenshot (software compositing path). canvas.getImageData on the game's own context
    # is unreliable in headless chromium with GPU rasterisation (zeros for freshly drawn frames), so the verifier
    # never touches the page's 2d context for colour checks.
    def shot():
        return Image.open(io.BytesIO(page.screenshot())).convert("RGB")
    def pixel(img, x, y):
        return list(img.getpixel((int(x), int(y))))
    def canvas_xy(r, c):
        box = page.evaluate("(() => { const c=document.getElementById('board'); const r=c.getBoundingClientRect(); return {l:r.left, t:r.top, w:r.width, h:r.height}; })()")
        scale = box["w"] / page.evaluate("document.getElementById('board').width")
        return box["l"] + (PAD + c * TILE + TILE / 2) * scale, box["t"] + (PAD + r * TILE + TILE / 2) * scale

    # ---- gate: the initial board must be a playable deal, judged by the verifier's own rules ----
    s0 = S()
    board0 = s0.get("board") if isinstance(s0, dict) else None
    ok_shape = isinstance(board0, list) and len(board0) == SIZE and all(isinstance(row, list) and len(row) == SIZE for row in board0)
    ok_kinds = ok_shape and all(isinstance(k, int) and not isinstance(k, bool) and 0 <= k < KINDS for row in board0 for k in row)
    if not ok_kinds:
        fail_closed("initial board is not an 8x8 grid of integer kinds in [0,6) (dealBoard not implemented)")
    if v_find_matches(board0):
        fail_closed("initial board already contains a match (R2)")
    if v_first_legal(board0) is None:
        fail_closed("initial board has no legal swap (R11)")

    # ---- 1. interface contract ----
    ck("1 interface contract: status playing, level 1, score 0, 12 moves, board 8x8, no page errors",
       s0.get("status") == "playing" and s0.get("level") == 1 and s0.get("score") == 0 and s0.get("movesLeft") == 12
       and len(s0.get("board", [])) == 8 and all(len(r) == 8 for r in s0["board"]) and not page_errors,
       f"status={s0.get('status')} moves={s0.get('movesLeft')}")
    # ---- 2. no initial matches + at least one legal move (R2, R11) — the solver's own findMatches/legalMoves must agree ----
    ck("2 initial board has no matches and at least one legal move (R2, R11)", s0.get("legalMoves", 0) >= 1
       and page.evaluate("(b) => window.OrchardEngine.findMatches(b).length", board0) == 0, f"legalMoves={s0.get('legalMoves')}")
    # ---- 3. seeded determinism across reloads ----
    page.reload(wait_until="load"); page.wait_for_function('typeof window.__game_state === "function"'); page.wait_for_timeout(150)
    s0b = S()
    ck("3 same seed => same board after reload (determinism)", s0["board"] == s0b["board"] and s0["seed"] == s0b["seed"])
    # ---- 4. real mouse: select + swap a legal pair via clicks (no __step) ----
    lm = v_first_legal(s0b["board"])
    if lm is None:
        ck("4 real mouse: click-select + click-swap resolves a legal pair", False, "no legal move")
    else:
        x1, y1 = canvas_xy(lm[0], lm[1]); x2, y2 = canvas_xy(lm[2], lm[3])
        page.mouse.click(x1, y1); page.wait_for_timeout(60); page.mouse.click(x2, y2); page.wait_for_timeout(120)
        s2 = S()
        ck("4 real mouse: click-select + click-swap resolves a legal pair", s2["movesLeft"] == 11 and s2["score"] > 0, f"moves={s2['movesLeft']} score={s2['score']}")
    # From here on the verifier drives the clock deterministically through __step: __AUTOPILOT tells the page's
    # real-time loop to stop advancing the simulation (rendering continues), so idle time cannot leak between checks.
    page.evaluate("window.__AUTOPILOT = true")
    # ---- 5. a no-match swap is reverted and costs no move (R4) ----
    s3 = S(); before_moves = s3["movesLeft"]; before_board = json.dumps(s3["board"])
    nm = v_first_illegal(s3["board"])
    if nm is None:
        ck("5 a no-match swap is reverted and costs no move (R4)", False, "no no-match pair")
    else:
        res = step(0, {"swap": nm}); s4 = S()
        ck("5 a no-match swap is reverted and costs no move (R4)",
           res is not None and res.get("ok") is False and res.get("reverted") is True and s4["movesLeft"] == before_moves and json.dumps(s4["board"]) == before_board)
    # ---- 6. scoring: a 3-match gains 180; gained is a multiple of 60 (R6) ----
    # the board changed in check 4, so recompute a legal pair before the scoring swap
    lm2 = v_first_legal(s4["board"])
    res6 = step(0, {"swap": lm2}) if lm2 else None; s5 = S()
    ck("6 a matching swap gains >= 180 and a multiple of 60 (R6)", res6 and res6.get("ok") and res6["gained"] >= 180 and res6["gained"] % 60 == 0, f"gained={res6 and res6.get('gained')}")
    # ---- 7. moves counter decrements exactly once per matching swap (R12) ----
    ck("7 matching swap consumes exactly one move (R12)", s5["movesLeft"] == s4["movesLeft"] - 1, f"{s4['movesLeft']} -> {s5['movesLeft']}")
    # ---- 8. chain multiplier table (R7) ----
    tbl = page.evaluate("[1,2,3,4,5,6].map(n => window.OrchardEngine.createGame({seed:1}).chainMultiplier(n))")
    ck("8 chain multiplier table 1,2,3,4,4,4 (R7)", tbl == [1, 2, 3, 4, 4, 4], str(tbl))
    # ---- 9. cascade: play until a chain >= 2 occurs; gained for that swap must be > single-match gain ----
    saw_chain = None
    for _ in range(40):
        lmx = v_first_legal(S()["board"])
        if lmx is None or S()["status"] != "playing": break
        rr = step(0, {"swap": lmx})
        if rr and rr.get("ok") and rr.get("chain", 0) >= 2: saw_chain = rr; break
    ck("9 cascades resolve with chain >= 2 and the chain multiplier applied (R8)", saw_chain is not None and saw_chain["gained"] >= 180 * 2,
       f"chain={saw_chain and saw_chain.get('chain')} gained={saw_chain and saw_chain.get('gained')}")
    # ---- 10. board is always 8x8 full of valid kinds after every swap (R5) ----
    ok_board = all(isinstance(k, int) and 0 <= k < 6 for row in S()["board"] for k in row)
    ck("10 after swaps the board is still full with valid kinds (gravity + refill, R5)", ok_board)
    # ---- 11. hint after 5 s idle, naming a legal pair (R14) ----
    step(4.0); h0 = S()["hint"]
    step(1.5); h1 = S()["hint"]
    ck("11 no hint at 4 s, hint present at 5.5 s idle (R14)", h0 is None and h1 is not None, f"h0={h0} h1={h1}")
    # ---- 12. hint names a legal move (judged by the verifier's own rules) ----
    def hint_is_legal(h):
        if not h: return False
        b = [row[:] for row in S()["board"]]; r1, c1, r2, c2 = h["r1"], h["c1"], h["r2"], h["c2"]
        b[r1][c1], b[r2][c2] = b[r2][c2], b[r1][c1]
        return bool(v_find_matches(b))
    ck("12 hint points at a swap that produces a match", hint_is_legal(h1))
    # ---- 13. swap clears hint + resets idle ----
    if h1:
        step(0, {"swap": [h1["r1"], h1["c1"], h1["r2"], h1["c2"]]}); s6 = S()
        ck("13 a swap clears the hint and resets idle", s6["hint"] is None and s6["idle"] < 0.1, f"idle={s6['idle']}")
    else:
        ck("13 a swap clears the hint and resets idle", False, "no hint")
    # ---- 14. level end state machine: play to the end; status becomes clear or fail and swaps are refused (R15/R16) ----
    guard = 0
    while S()["status"] == "playing" and guard < 60:
        guard += 1
        lmx = v_first_legal(S()["board"])
        if lmx is None: break
        step(0, {"swap": lmx})
    s7 = S()
    ended = s7["status"] in ("clear", "fail")
    ck("14 level ends in clear or fail and the rule holds (clear iff score >= target) (R15/R16)",
       ended and ((s7["status"] == "clear") == (s7["score"] >= s7["target"])) and s7["movesLeft"] >= 0, f"status={s7['status']} score={s7['score']} target={s7['target']}")
    # ---- 15. swap refused after the level ended ----
    refused = step(0, {"swap": [0, 0, 0, 1]})
    ck("15 swap after the level ended is refused", refused is not None and refused.get("ok") is False and refused.get("reason") == "not-playing")
    # ---- 16. end overlay is painted (the board centre is darkened under the overlay) ----
    page.wait_for_timeout(100)
    cx, cy = canvas_xy(4, 4)
    px = pixel(shot(), cx, cy)
    overlay = sum(px[:3]) < 300  # dark overlay over the board centre
    ck("16 end-of-level overlay is painted over the board (V4)", overlay, f"rgb={px}")
    # ---- 17. restart restores a fresh level with the same seed (R17 / determinism) ----
    step(0, {"restart": True}); s8 = S()
    ck("17 restart restores level start (score 0, full moves, same board as the first deal)", s8["status"] == "playing" and s8["score"] == 0 and s8["movesLeft"] == 12 and s8["board"] == s0b["board"])
    # ---- 18. visual: six fruit kinds render as six distinguishable colours ----
    # the fruit is a filled disc of radius 0.34*TILE; sample one pixel 0.18*TILE right-and-below the tile centre,
    # which is inside the disc and away from the highlight (upper-left) and the leaf (top-right).
    page.wait_for_timeout(100)
    img = shot()
    kinds = {}
    for r in range(8):
        for c in range(8):
            k = s8["board"][r][c]
            if k not in kinds:
                x, y = canvas_xy(r, c)
                kinds[k] = tuple(pixel(img, x + 0.18 * TILE, y + 0.18 * TILE))
    cols = list(kinds.values())
    distinct = len(set(cols)) == 6
    ck("18 six fruit kinds render as six distinct fill colours (V1)", distinct and len(kinds) == 6, f"{len(set(cols))} distinct: {cols}")
    browser.close()

passed = sum(1 for _, ok, _ in checks if ok)
reward = round(passed / len(checks), 3)
print(f"\n{passed}/{len(checks)} checkpoints passed  reward={reward}")
(LOGS / "checks.json").write_text(json.dumps([{"name": n, "ok": ok, "detail": d} for n, ok, d in checks], indent=1))
REWARD.write_text(str(reward))
sys.exit(0)
