#!/usr/bin/env python3
"""Audit assets/ two ways.

    python tools/audit_assets.py            # pixel probes against the palette in gen_assets.py + contact sheet JPEG

1. Pixel probes (Pillow): every PNG must be RGBA, opaque interior pixels must equal the lane / judge colour they
   were generated with, alpha where transparency is expected, sizes as documented.
2. Contact sheet: preview.png plus every tile pasted on a neutral grey background, saved as preview-sheet.jpg
   for a vision model to read back (the build itself loads no images; this is a design-sketch audit).
"""
import os, sys
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, ".."))
A = os.path.join(ROOT, "assets")

def hex_rgb(s): return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))
LANE = [hex_rgb("#ef5350"), hex_rgb("#ffb74d"), hex_rgb("#66bb6a"), hex_rgb("#42a5f5")]
JUDGE = {"perfect": hex_rgb("#ffd54f"), "great": hex_rgb("#4fc3f7"), "good": hex_rgb("#81c784"), "miss": hex_rgb("#ef5350")}
BG = hex_rgb("#101418")
SIZES = {**{f"notes/tap-{l}.png": (80, 32) for l in range(4)}, **{f"notes/hold-bar-{l}.png": (36, 160) for l in range(4)},
         **{f"notes/hold-cap-{l}.png": (36, 12) for l in range(4)}, **{f"receptors/receptor-{l}.png": (80, 60) for l in range(4)},
         **{f"judges/{k}.png": (96, 32) for k in JUDGE}, "tiles/beats.png": (400, 32), "preview.png": (480, 640)}

fails = []
def chk(name, ok, detail=""):
    print(f"  {'ok  ' if ok else 'FAIL'} {name} {detail}")
    if not ok: fails.append(name)

def px(im, x, y):
    p = im.getpixel((x, y)); return p[:3], p[3]

def over(rgb, a, bg=BG):
    return tuple(int(round(rgb[i] * a + bg[i] * (1 - a))) for i in range(3))

def near(c, ref, tol=3): return all(abs(c[i] - ref[i]) <= tol for i in range(3))

def main():
    for rel, (w, h) in SIZES.items():
        path = os.path.join(A, rel); print(rel)
        if not os.path.exists(path): chk("exists", False); continue
        im = Image.open(path); chk("mode RGBA", im.mode == "RGBA", im.mode); chk("size", im.size == (w, h), str(im.size))
        if im.mode != "RGBA": im = im.convert("RGBA")
        if rel.startswith("notes/tap-"):
            l = int(rel[10]); c, a = px(im, 40, 24); chk("body = lane colour", near(c, LANE[l]) and a == 255, f"{c} a={a}")
            c, a = px(im, 0, 0); chk("corner transparent (rounded)", a == 0, f"a={a}")
            c, a = px(im, 30, 10); chk("highlight = white 25% over lane", near(c, over(LANE[l], 0.75) if False else tuple(int(round(255 * 0.25 + LANE[l][i] * 0.75)) for i in range(3))), f"{c}")
        elif rel.startswith("notes/hold-bar-"):
            l = int(rel[15]); c, a = px(im, 18, 80); chk("body = lane colour, alpha 140", near(c, LANE[l]) and abs(a - 140) <= 1, f"{c} a={a}")
        elif rel.startswith("notes/hold-cap-"):
            l = int(rel[15]); c, a = px(im, 18, 6); chk("cap = lane colour opaque", near(c, LANE[l]) and a == 255, f"{c} a={a}")
        elif rel.startswith("receptors/receptor-"):
            l = int(rel[19]); c, a = px(im, 40, 30); chk("fill = lane colour, alpha 56 (22%)", near(c, LANE[l]) and abs(a - 56) <= 1, f"{c} a={a}")
            c, a = px(im, 1, 30); chk("outline composite alpha 175 (60% over 22% fill)", abs(a - 175) <= 2, f"a={a}")
            c, a = px(im, 0, 0); chk("corner transparent", a == 0, f"a={a}")
        elif rel.startswith("judges/"):
            k = rel[7:-4]; c, a = px(im, 60, 16); exp_a = 234 if k == "perfect" else 192   # 0.18 base + 0.9 / 0.7 bar composited
            chk("bar = judge colour", near(c, JUDGE[k]) and abs(a - exp_a) <= 2, f"{c} a={a} (expect {exp_a})")
            c, a = px(im, 0, 0); chk("corner transparent", a == 0, f"a={a}")
            gx, gy = {"perfect": (16, 16), "great": (26, 16), "good": (16, 26), "miss": (16, 16)}[k]   # glyph strokes: diamond centre, ring right, triangle base, X centre
            c, a = px(im, gx, gy); chk("glyph stroke opaque", a == 255, f"({gx},{gy}) a={a}")
        elif rel == "tiles/beats.png":
            c, a = px(im, 200, 0); chk("strong line alpha 36", a in (35, 36, 37), f"a={a}")
            c, a = px(im, 200, 10); chk("gap transparent", a == 0, f"a={a}")
            c, a = px(im, 200, 17); chk("weak line alpha 13", a in (12, 13, 14), f"a={a}")
        elif rel == "preview.png":
            c, a = px(im, 5, 300); chk("background opaque #101418", near(c, BG) and a == 255, f"{c}")
            c, a = px(im, 40 + 0 * 100 + 50, 300); chk("lane 0 tint ~ white 2%", near(c, (20, 24, 28), 2), f"{c}")
            c, a = px(im, 40 + 1 * 100 + 50, 200); chk("lane 1 pressed tint ~ white 8%", near(c, (35, 39, 43), 3), f"{c}")
            for l in range(4):  # receptor fill: lane 1 sampled to the right of the 36 px hold body (x 172..208) and above the 32 px head
                sx, sy = (40 + l * 100 + 80, 560 - 28) if l == 1 else (40 + l * 100 + 50, 560 - 20)
                c, a = px(im, sx, sy); chk(f"receptor {l} fill", near(c, over(LANE[l], 0.35 if l == 1 else 0.22, (35, 39, 43) if l == 1 else (20, 24, 28)), 3), f"{c} ({sx},{sy})")
            c, a = px(im, 290, 560); chk("hit line under receptor 0.22 fill (draw order = main.js: line, then receptors)", near(c, over(LANE[2], 0.22, over((255, 255, 255), 0.85, BG)), 5), f"{c}")
            c, a = px(im, 90, 560); chk("hit line under lane-0 receptor (no note there)", near(c, over(LANE[0], 0.22, over((255, 255, 255), 0.85, BG)), 5), f"{c}")
            T = 4 * 60 / 128   # preview time = beat 4 exactly
            c, a = px(im, 40 + 2 * 100 + 50, 560 - int((6 * 60 / 128 - T) * 420)); chk("tap lane 2 beat 6 = green", near(c, LANE[2]), f"{c}")
            c, a = px(im, 40 + 3 * 100 + 50, 545); chk("tap lane 3 beat 4 = blue on the hit line (jump; sampled above highlight and line overlay)", near(c, LANE[3], 2), f"{c}")
            c, a = px(im, 40 + 1 * 100 + 50, 570); chk("hold head (lane 1) covers the line, extends 16 px below", near(c, LANE[1]), f"{c}")
            c, a = px(im, 190, 400); chk("hold body = lane colour 55% over pressed-lane tint", near(c, over(LANE[1], 0.55, (35, 38, 42)), 3), f"{c}")
            c, a = px(im, 190, 560 - int((5.5 * 60 / 128 - T) * 420) - 3); chk("hold end cap = lane colour opaque", near(c, LANE[1]), f"{c}")
            c, a = px(im, 14, 77); chk("HP bar green", near(c, hex_rgb("#66bb6a")), f"{c}")
            c, a = px(im, 121, 77); chk("HP bar right end = hp bg", near(c, hex_rgb("#263238")), f"{c}")
            c, a = px(im, 430, 20); chk("combo block gold", near(c, (255, 213, 79)), f"{c}")

    # contact sheet for the vision model: preview left; 80 px tiles in two columns right; 160 px hold bars along the bottom
    sheet = Image.new("RGB", (1000, 840), (128, 128, 128))
    pv = Image.open(os.path.join(A, "preview.png")).convert("RGBA"); sheet.paste(pv, (10, 10), pv)
    cols = [[f"notes/tap-{l}.png" for l in range(4)] + [f"receptors/receptor-{l}.png" for l in range(4)],
            [f"judges/{k}.png" for k in JUDGE] + [f"notes/hold-cap-{l}.png" for l in range(4)]]
    for ci, col in enumerate(cols):
        x, y = 510 + ci * 110, 10
        for rel in col:
            im = Image.open(os.path.join(A, rel)).convert("RGBA"); sheet.paste(im, (x, y), im); y += im.size[1] + 6
    x = 510
    for l in range(4):
        im = Image.open(os.path.join(A, f"notes/hold-bar-{l}.png")).convert("RGBA"); sheet.paste(im, (x, 670), im); x += 48
    im = Image.open(os.path.join(A, "tiles/beats.png")).convert("RGBA"); sheet.paste(im, (510, 640), im)
    os.makedirs(os.path.join(ROOT, "tests", "_out"), exist_ok=True)
    sheet_path = os.path.join(ROOT, "tests", "_out", "preview-sheet.jpg"); sheet.save(sheet_path, quality=88)   # not shipped: tests/_out is git-ignored
    print(f"\n{len(fails)} fail" + ("" if not fails else ": " + ", ".join(fails)))
    print("sheet: tests/_out/preview-sheet.jpg")
    sys.exit(1 if fails else 0)

if __name__ == "__main__": main()
