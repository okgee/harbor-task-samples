#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Generate every asset of lantern-maze with code (Pillow only; no third-party art, fonts or audio).

    python tools/gen_assets.py            # writes assets/** and assets/preview.png (needs Playwright + Chromium for the preview)
    python tools/gen_assets.py --check    # exit 1 if any file on disk differs from what would be generated (preview excluded)

Palette and geometry mirror app/main.js: CELL 32, wall #3a4654 over #2a3340, floor #151b22 with a #1d2530 edge,
exit #4fc3f7, crack stroke #8d6e63 on #3a4654, keys a #ffd54f / b #4fc3f7 / c #81c784 / d #f48fb1, hammer head #78909c
on a #b0bec5 shaft, player #ffd54f with a #fff8e1 highlight, start outline #90a4ae. All tiles are 32x32 RGBA with
the 4 corner pixels transparent (rounded read); keys and the hammer sit on a floor tile.
"""
import os, sys, hashlib, json, pathlib, subprocess
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
ASSETS = os.path.join(ROOT, "assets")
CELL = 32
PAL = dict(wall="#3a4654", wall_in="#2a3340", floor="#151b22", edge="#1d2530", exit="#4fc3f7", crack="#8d6e63",
           key={"a": "#ffd54f", "b": "#4fc3f7", "c": "#81c784", "d": "#f48fb1"}, hammer_shaft="#b0bec5", hammer_head="#78909c",
           player="#ffd54f", player_hi="#fff8e1", start="#90a4ae", bg="#0b0e12", text="#eceff1", sub="#78909c", bar="#263238", green="#66bb6a")

def hexrgb(h): h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

def tile(draw_fn):
    im = Image.new("RGBA", (CELL, CELL), (0, 0, 0, 0)); d = ImageDraw.Draw(im); draw_fn(d)
    for (x, y) in ((0, 0), (CELL - 1, 0), (0, CELL - 1), (CELL - 1, CELL - 1)): im.putpixel((x, y), (0, 0, 0, 0))
    return im

def wall(d): d.rectangle([0, 0, CELL - 1, CELL - 1], fill=hexrgb(PAL["wall"]) + (255,)); d.rectangle([2, 2, CELL - 3, CELL - 3], fill=hexrgb(PAL["wall_in"]) + (255,))
def floor(d): d.rectangle([0, 0, CELL - 1, CELL - 1], fill=hexrgb(PAL["floor"]) + (255,)); d.line([0, 0, CELL - 1, 0], fill=hexrgb(PAL["edge"]) + (255,)); d.line([0, 0, 0, CELL - 1], fill=hexrgb(PAL["edge"]) + (255,))
def exit(d): floor(d); d.rectangle([6, 6, CELL - 7, CELL - 7], fill=hexrgb(PAL["exit"]) + (255,)); d.text((13, 8), "E", fill=hexrgb(PAL["bg"]) + (255,))
def crack(d): wall(d); d.rectangle([4, 4, CELL - 5, CELL - 5], fill=hexrgb(PAL["wall"]) + (255,)); d.line([(8, 6), (20, 16), (12, 26)], fill=hexrgb(PAL["crack"]) + (255,), width=2)
def key(k):
    def draw(d):
        floor(d); c = hexrgb(PAL["key"][k]) + (255,); cx, cy = CELL // 2 - 4, CELL // 2
        d.ellipse([cx - 5, cy - 5, cx + 5, cy + 5], fill=c); d.rectangle([cx - 1, cy - 1, cx + 10, cy + 2], fill=c); d.rectangle([cx + 6, cy - 1, cx + 9, cy + 5], fill=c)
    return draw
def door(k):
    def draw(d):
        floor(d); c = hexrgb(PAL["key"][k.lower()]) + (255,); d.rectangle([6, 4, CELL - 7, CELL - 9], fill=c); d.rectangle([8, 6, CELL - 9, CELL - 11], outline=hexrgb(PAL["floor"]) + (255,))
    return draw
def hammer(d):
    floor(d); d.rectangle([CELL // 2 - 2, 8, CELL // 2 + 1, 24], fill=hexrgb(PAL["hammer_shaft"]) + (255,)); d.rectangle([CELL // 2 - 7, 6, CELL // 2 + 6, 12], fill=hexrgb(PAL["hammer_head"]) + (255,))
def player(d):
    d.ellipse([6, 6, CELL - 7, CELL - 7], fill=hexrgb(PAL["player"]) + (255,)); d.ellipse([9, 9, 15, 15], fill=hexrgb(PAL["player_hi"]) + (255,))
def start(d): d.rectangle([6, 6, CELL - 7, CELL - 7], outline=hexrgb(PAL["start"]) + (255,), width=2)
def lantern_ring(d): d.ellipse([0, 0, CELL - 1, CELL - 1], outline=hexrgb(PAL["player"]) + (90,), width=2)
def hud_energy(d): d.rectangle([0, 0, CELL - 1, CELL - 1], fill=hexrgb(PAL["bar"]) + (255,)); d.rectangle([0, 0, 19, CELL - 1], fill=hexrgb(PAL["green"]) + (255,))

FILES = {
    "tiles/wall.png": wall, "tiles/floor.png": floor, "tiles/exit.png": exit, "tiles/crack.png": crack, "tiles/start.png": start, "tiles/lantern-ring.png": lantern_ring,
    "keys/a.png": key("a"), "keys/b.png": key("b"), "keys/c.png": key("c"), "keys/d.png": key("d"),
    "doors/A.png": door("A"), "doors/B.png": door("B"), "doors/C.png": door("C"), "doors/D.png": door("D"),
    "items/hammer.png": hammer, "player/disc.png": player, "hud/energy-cell.png": hud_energy,
}

def build():
    out = {}
    for rel, fn in FILES.items():
        im = tile(fn); p = os.path.join(ASSETS, rel); os.makedirs(os.path.dirname(p), exist_ok=True); im.save(p); out[rel] = im
    # contact sheet (reference only, not used by the game): 6 columns
    cols = 6; names = list(FILES); rows = (len(names) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * (CELL + 8) + 8, rows * (CELL + 8) + 8), hexrgb(PAL["bg"]) + (255,))
    for i, rel in enumerate(names): sheet.paste(out[rel], (8 + (i % cols) * (CELL + 8), 8 + (i // cols) * (CELL + 8)), out[rel])
    sheet.save(os.path.join(ASSETS, "tiles", "contact-sheet.png"))
    # manifest with real SHA-256
    man = {}
    for rel in list(FILES) + ["tiles/contact-sheet.png"]:
        p = os.path.join(ASSETS, rel); man[rel] = hashlib.sha256(open(p, "rb").read()).hexdigest()
    json.dump(man, open(os.path.join(ASSETS, "manifest.json"), "w", encoding="utf-8"), indent=1, sort_keys=True)
    return man

def preview():
    """Real screenshot of the oracle build: title screen + 6 moves into 'normal' with the hammer picked up."""
    script = os.path.join(HERE, "_preview_shot.py")
    open(script, "w", encoding="utf-8").write(r'''
import pathlib, sys
from playwright.sync_api import sync_playwright
APP = pathlib.Path(sys.argv[1]); OUT = pathlib.Path(sys.argv[2])
with sync_playwright() as p:
    b = p.chromium.launch(); page = b.new_page(viewport={"width": 480, "height": 640})
    page.goto((APP / "index.html").as_uri()); page.wait_for_function("() => typeof window.__step === 'function'", timeout=10000)
    # the page CSS scales the canvas (max-height 82vh); for the asset we want the canvas at its internal 480x640, 1:1
    page.add_style_tag(content="#wrap{justify-content:flex-start} canvas{max-width:none;max-height:none;border:0;border-radius:0} #help{display:none}")
    page.wait_for_function("() => { const r = document.getElementById('game').getBoundingClientRect(); return Math.abs(r.width - 480) < 1 && Math.abs(r.top) < 1; }", timeout=5000)
    cv = page.locator("#game")
    page.evaluate("() => window.__AUTOPILOT(false)"); cv.screenshot(path=str(OUT / "title.png"))
    page.evaluate("() => window.__step(0, {start: true})")
    for _ in range(6):
        h = page.evaluate("() => window.__step(0, {hint: true})")
        if not h or not h.get("hint"): break
        page.evaluate("([d]) => window.__step(8/60, {move: d})", [h["hint"]["dir"]])
    cv.screenshot(path=str(OUT / "preview.png")); b.close()
''')
    try: subprocess.run([sys.executable, script, os.path.join(ROOT, "app"), ASSETS], check=True)
    finally: os.remove(script)

def main():
    check = "--check" in sys.argv
    if check:
        man = build(); cur = json.load(open(os.path.join(ASSETS, "manifest.json"), encoding="utf-8")) if os.path.exists(os.path.join(ASSETS, "manifest.json")) else {}
        bad = [k for k in man if cur.get(k) != man[k]]
        print("STALE assets: " + ", ".join(bad) if bad else "OK        assets match the generator (%d files)" % len(man)); sys.exit(1 if bad else 0)
    man = build(); print("written %d tiles + contact sheet + manifest" % len(FILES))
    if "--no-preview" not in sys.argv: preview(); print("written preview.png / title.png (oracle build, 6 moves into normal)")

if __name__ == "__main__": main()
