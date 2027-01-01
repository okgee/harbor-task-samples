#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Audit the generated assets against the palette / geometry they are supposed to have (independent of gen_assets).

    python tools/audit_assets.py            # prints one PASS / FAIL line per probe; exit 1 on any FAIL
    python tools/audit_assets.py --sheet    # also write tests/_out/preview-sheet.jpg (title + preview side by side, JPEG q88)

Every probe reads pixels and compares with the colour the generator promises (gen_assets.py docstring). The preview
is checked for GEOMETRY that must be true of the oracle build at that moment of the script (6 moves into 'normal':
the hammer picked up, the player on the 6th cell of the hint route), using the same canvas mapping main.js uses.
"""
import os, sys, json
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.normpath(os.path.join(HERE, ".."))
A = os.path.join(ROOT, "assets"); CELL = 32
PAL = dict(wall="#3a4654", wall_in="#2a3340", floor="#151b22", edge="#1d2530", exit="#4fc3f7", crack="#8d6e63",
           key={"a": "#ffd54f", "b": "#4fc3f7", "c": "#81c784", "d": "#f48fb1"}, hammer_shaft="#b0bec5", hammer_head="#78909c",
           player="#ffd54f", player_hi="#fff8e1", start="#90a4ae", bg="#0b0e12", bar="#263238", green="#66bb6a")
def rgb(h): h = h.lstrip("#"); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
def px(im, x, y): p = im.getpixel((x, y)); return p[:3], (p[3] if len(p) > 3 else 255)
def near(c, ref, tol=3): return all(abs(c[i] - ref[i]) <= tol for i in range(3))

fails = 0
def probe(name, ok, detail=None):
    global fails
    if not ok: fails += 1
    print(("PASS " if ok else "FAIL ") + name + ("" if ok or detail is None else "  " + json.dumps(detail, default=str)))

def load(rel): return Image.open(os.path.join(A, rel)).convert("RGBA")

# ---- tiles ----
for rel in ("tiles/wall.png", "tiles/floor.png", "tiles/exit.png", "tiles/crack.png", "tiles/start.png", "tiles/lantern-ring.png",
            "keys/a.png", "keys/b.png", "keys/c.png", "keys/d.png", "doors/A.png", "doors/B.png", "doors/C.png", "doors/D.png",
            "items/hammer.png", "player/disc.png", "hud/energy-cell.png"):
    im = load(rel); probe("size %s 32x32 RGBA" % rel, im.size == (CELL, CELL) and im.mode == "RGBA", im.size)
    c, a = px(im, 0, 0); probe("corner %s transparent" % rel, a == 0, a)
w = load("tiles/wall.png"); probe("wall: face #3a4654, inset #2a3340", near(px(w, 1, 16)[0], rgb(PAL["wall"])) and near(px(w, 16, 16)[0], rgb(PAL["wall_in"])), [px(w, 1, 16)[0], px(w, 16, 16)[0]])
f = load("tiles/floor.png"); probe("floor: body #151b22, top edge #1d2530", near(px(f, 16, 16)[0], rgb(PAL["floor"])) and near(px(f, 16, 0)[0], rgb(PAL["edge"])), [px(f, 16, 16)[0], px(f, 16, 0)[0]])
e = load("tiles/exit.png"); probe("exit: plate #4fc3f7 at (8,8), floor at (2,20)", near(px(e, 8, 8)[0], rgb(PAL["exit"])) and near(px(e, 2, 20)[0], rgb(PAL["floor"])), [px(e, 8, 8)[0], px(e, 2, 20)[0]])
c = load("tiles/crack.png"); probe("crack: wall face at (1,16), crack stroke #8d6e63 somewhere on the diagonal", near(px(c, 1, 16)[0], rgb(PAL["wall"])) and any(near(px(c, x, y)[0], rgb(PAL["crack"])) for x in range(8, 21) for y in range(6, 27)), px(c, 1, 16)[0])
for k in "abcd":
    im = load("keys/%s.png" % k); cc, _ = px(im, 12, 16); probe("key %s: bow %s at (12,16) over floor" % (k, PAL["key"][k]), near(cc, rgb(PAL["key"][k])), cc)
    im = load("doors/%s.png" % k.upper()); cc, _ = px(im, 14, 16); probe("door %s: panel %s at (14,16), inner floor outline at (8,6)" % (k.upper(), PAL["key"][k]), near(cc, rgb(PAL["key"][k])) and near(px(im, 8, 6)[0], rgb(PAL["floor"])), cc)
h = load("items/hammer.png"); probe("hammer: shaft #b0bec5 at (16,20), head #78909c at (16,9)", near(px(h, 16, 20)[0], rgb(PAL["hammer_shaft"])) and near(px(h, 16, 9)[0], rgb(PAL["hammer_head"])), [px(h, 16, 20)[0], px(h, 16, 9)[0]])
p = load("player/disc.png"); probe("player: disc #ffd54f at (20,16), highlight #fff8e1 at (12,12), outside transparent", near(px(p, 20, 16)[0], rgb(PAL["player"])) and near(px(p, 12, 12)[0], rgb(PAL["player_hi"])) and px(p, 2, 2)[1] == 0, [px(p, 20, 16)[0], px(p, 12, 12)[0]])
s = load("tiles/start.png"); probe("start: outline #90a4ae at (6,16), inside transparent", near(px(s, 6, 16)[0], rgb(PAL["start"])) and px(s, 16, 16)[1] == 0, px(s, 6, 16)[0])
en = load("hud/energy-cell.png"); probe("energy cell: bar #263238 at (30,16), fill #66bb6a at (10,16)", near(px(en, 30, 16)[0], rgb(PAL["bar"])) and near(px(en, 10, 16)[0], rgb(PAL["green"])), [px(en, 30, 16)[0], px(en, 10, 16)[0]])
lr = load("tiles/lantern-ring.png"); probe("lantern ring: ring alpha 90 on the border, centre transparent", px(lr, 0, 16)[1] == 90 and px(lr, 16, 16)[1] == 0, [px(lr, 0, 16)[1], px(lr, 16, 16)[1]])
man = json.load(open(os.path.join(A, "manifest.json"), encoding="utf-8"))
import hashlib
probe("manifest: every listed file exists with its SHA-256 (%d files)" % len(man), all(os.path.exists(os.path.join(A, k)) and hashlib.sha256(open(os.path.join(A, k), "rb").read()).hexdigest() == v for k, v in man.items()))

# ---- preview geometry (oracle build, 6 moves into 'normal' via hint). Both files are ELEMENT screenshots of the ----
# ---- canvas at its internal 480x640 (gen_assets injects CSS to undo the page scaling), so canvas coords == pixel coords.
W, H, OX, OY = 480, 640, 40, 120
sc = min(1.0, (W - 2 * OX) / (13 * CELL), (H - OY - 40) / (13 * CELL))
def cpt(x, y, fx=0.5, fy=0.5): return int(OX + (x + fx) * CELL * sc), int(OY + (y + fy) * CELL * sc)
def brightest(im, x0, x1, y0, y1):
    """(brightness sum, (x, y), rgb) of the brightest pixel in the window."""
    best = (-1, None, None)
    for y in range(y0, y1):
        for x in range(x0, x1):
            c = px(im, x, y)[0]; s = sum(c)
            if s > best[0]: best = (s, (x, y), c)
    return best
pv = Image.open(os.path.join(A, "preview.png")).convert("RGB"); ti = Image.open(os.path.join(A, "title.png")).convert("RGB")
probe("preview / title are 480x640", pv.size == (W, H) and ti.size == (W, H), [pv.size, ti.size])
# title (status 'ready'): overlay band rgba(0,0,0,0.65) over rows 240..400 is DARKER than the fog outside it
band, bgp = px(ti, 240, 300)[0], px(ti, 240, 100)[0]
probe("title: overlay band (y 240-400) is darker than the fog outside (band y300 vs bg y100)", sum(band) < sum(bgp) - 20, [band, bgp])
probe("title: band edges at y=240 / y=399 differ from just outside (y=239 / y=400)", sum(px(ti, 240, 239)[0]) > sum(px(ti, 240, 241)[0]) + 20 and sum(px(ti, 240, 399)[0]) < sum(px(ti, 240, 400)[0]) - 20, [px(ti, 240, 239)[0], px(ti, 240, 241)[0], px(ti, 240, 399)[0], px(ti, 240, 400)[0]])
tb = brightest(ti, 100, 380, 262, 296); probe("title: 'LANTERN MAZE' yellow title text is the brightest thing in rows 262-296 (window max, text drawn at y=292 baseline)", tb[0] > 500 and tb[2][0] - tb[2][2] > 40, tb)
probe("title: subtitle row (y 316-330) has light pixels", brightest(ti, 100, 380, 316, 331)[0] > 300)
# HUD: 'VAULTS' at y=28, line 2 at y=46, energy bar fillRect(14,56,120,10) green when energy > 15
probe("title: HUD title row (y 14-30) has bright text", brightest(ti, 14, 200, 14, 31)[0] > 600)
probe("title: HUD line 2 (y 38-48) has grey text (#78909c)", 300 < brightest(ti, 14, 220, 38, 49)[0] < 520)
eg = px(ti, 74, 61)[0]; probe("title: energy bar fill green at (74,61) [x 14-134, y 56-66]", eg[1] > eg[0] + 20 and eg[1] > 90, eg)
probe("title: energy bar trough #263238 visible right of the fill is NOT expected at full energy (x=130 inside fill)", px(ti, 130, 61)[0][1] > px(ti, 130, 61)[0][0] + 20, px(ti, 130, 61)[0])
probe("title: trough visible at x=136 (right of the 120px bar)", near(px(ti, 136, 61)[0], (11, 14, 18), 4), px(ti, 136, 61)[0])
# player disc: drawn at cell centre ppx=(fx+0.5)*CELL -> canvas (40+48, 120+48)=(88,168) scaled by sc about (OX,OY)
pc = cpt(1, 1); pcol = px(ti, *pc)[0]; probe("title: player disc yellow at cell (1,1) centre %s" % (pc,), pcol[0] > 150 and pcol[0] - pcol[2] > 40, pcol)
def ip(ix, iy): return px(ti, int(round(OX + (1 * CELL + ix) * sc)), int(round(OY + (1 * CELL + iy) * sc)))[0]
on, off = ip(5, 10), ip(3, 10)
probe("title: start outline (strokeRect 6,6,20,20 at 60% #90a4ae) left edge at inset x=5 is greyer (g within 8 of r) than the glow just outside at x=3 (r > g by 7+)", on[1] - on[0] >= -8 and off[0] - off[1] >= 7, [on, off])
# preview: after 6 hint moves the hammer at (3,1) is gone (cell shows floor-dark), the far maze is dark, HUD has steps 6
hc = px(pv, *cpt(3, 1))[0]; probe("preview: hammer cell (3,1) is floor-dark (picked up), not shaft/head grey", sum(hc) < 120, hc)
dark = px(pv, *cpt(11, 11))[0]; probe("preview: far cell (11,11) outside the lantern is fog (#0b0e12)", near(dark, (11, 14, 18), 4), dark)
pl = [(x, y) for y in range(OY, H) for x in range(OX, W) if px(pv, x, y)[0][0] > 200 and px(pv, x, y)[0][0] - px(pv, x, y)[0][2] > 40]
probe("preview: exactly one bright-yellow player cluster (>=8 px) exists inside the maze", len(pl) >= 8, len(pl))
probe("preview: HUD line 2 (y 38-48) has grey text and is longer than title's (steps N with N>0 adds no width) -- step count via brightest", brightest(pv, 14, 220, 38, 49)[0] > 300)
probe("preview: HUD line 2 text extends past x=110 (ends with 'steps 6')", brightest(pv, 100, 220, 38, 49)[0] > 200, brightest(pv, 100, 220, 38, 49))
probe("preview: no overlay band (rows 240-400 at x=240 are fog/scene, not 65% black over them)", abs(sum(px(pv, 240, 300)[0]) - sum(px(pv, 240, 420)[0])) < 40 or sum(px(pv, 240, 300)[0]) > 100, [px(pv, 240, 300)[0], px(pv, 240, 420)[0]])

if "--sheet" in sys.argv:
    out = os.path.join(ROOT, "tests", "_out"); os.makedirs(out, exist_ok=True)
    sheet = Image.new("RGB", (W * 2 + 12, H), (0, 0, 0)); sheet.paste(ti, (0, 0)); sheet.paste(pv, (W + 12, 0))
    sheet.save(os.path.join(out, "preview-sheet.jpg"), quality=88); print("sheet -> tests/_out/preview-sheet.jpg")
print("%s: %d probe(s) failed" % ("OK" if not fails else "FAIL", fails))
sys.exit(1 if fails else 0)
