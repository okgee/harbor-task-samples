#!/usr/bin/env python3
"""Generate every PNG in assets/ for Orchard Lines from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  tiles/apple.png lemon.png lime.png blueberry.png plum.png peach.png   6 reference tile sketches, 128x128
  ui/selection-ring.png  ui/hint-glow.png  ui/board-frame.png  ui/hud-bar.png                    UI sketches
  preview.png                                                                             8x8 board rendered with the palette

The colours are the same six fill / rim pairs main.js uses, so a reader can match sketch to sprite.
"""
import hashlib, io, math, os, struct, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "assets"))

# ---- minimal PNG encoder (no Pillow needed; same bytes on every platform) ----
def _chunk(tag, data):
    c = struct.pack(">I", len(data)) + tag + data
    return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

def encode_png(w, h, rgba_rows):
    # each row is bytes of length 4*w (RGBA)
    raw = b"".join(b"\x00" + row for row in rgba_rows)
    return (b"\x89PNG\r\n\x1a\n" + _chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0))
            + _chunk(b"IDAT", zlib.compress(raw, 9)) + _chunk(b"IEND", b""))

class Canvas:
    def __init__(self, w, h, bg=(0, 0, 0, 0)):
        self.w, self.h = w, h
        bg = tuple(bg) if len(bg) == 4 else (bg[0], bg[1], bg[2], 255)
        self.px = [[list(bg) for _ in range(w)] for _ in range(h)]
    def blend(self, x, y, rgb, a):
        if 0 <= x < self.w and 0 <= y < self.h and a > 0:
            p = self.px[y][x]
            p[0] = int(p[0] * (1 - a) + rgb[0] * a); p[1] = int(p[1] * (1 - a) + rgb[1] * a)
            p[2] = int(p[2] * (1 - a) + rgb[2] * a); p[3] = max(p[3], int(255 * a))
    def disc(self, cx, cy, r, rgb, a=1.0, soft=1.0):
        for y in range(max(0, int(cy - r - 1)), min(self.h, int(cy + r + 2))):
            for x in range(max(0, int(cx - r - 1)), min(self.w, int(cx + r + 2))):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if d <= r: self.blend(x, y, rgb, a)
                elif d <= r + soft: self.blend(x, y, rgb, a * (1 - (d - r) / soft))
    def ellipse(self, cx, cy, rx, ry, rot, rgb, a=1.0):
        cr, sr = math.cos(-rot), math.sin(-rot)
        for y in range(max(0, int(cy - ry - rx)), min(self.h, int(cy + ry + rx + 1))):
            for x in range(max(0, int(cx - rx - ry)), min(self.w, int(cx + rx + ry + 1))):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u, v = dx * cr - dy * sr, dx * sr + dy * cr
                if (u / rx) ** 2 + (v / ry) ** 2 <= 1: self.blend(x, y, rgb, a)
    def rect(self, x0, y0, w, h, rgb, a=1.0):
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)): self.blend(x, y, rgb, a)
    def round_rect(self, x0, y0, w, h, r, rgb, a=1.0, fill=True, stroke=0):
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)):
                dx = max(x0 + r - x - 0.5, x + 0.5 - (x0 + w - r), 0); dy = max(y0 + r - y - 0.5, y + 0.5 - (y0 + h - r), 0)
                inside = math.hypot(dx, dy) <= r
                if inside:
                    if fill: self.blend(x, y, rgb, a)
                    elif stroke: 
                        dx2 = max(x0 + r - (x + stroke) - 0.5, (x + stroke) + 0.5 - (x0 + w - r), 0)
                        dy2 = max(y0 + r - (y + stroke) - 0.5, (y + stroke) + 0.5 - (y0 + h - r), 0)
                        if math.hypot(dx2, dy2) > r - stroke: self.blend(x, y, rgb, a)
    def png(self):
        rows = [bytes(min(255, v) for p in row for v in p) for row in self.px]
        return encode_png(self.w, self.h, rows)

def hex_rgb(s): return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))

# ---- palette (identical to app/main.js FRUIT) + per-fruit silhouette (sketch-only; the build renders discs) ----
# shape: "round" | "oval" | "cluster" | "heart" | "oblong"
FRUIT = [
    ("apple",      "#e5484d", "#a52a2a", "#3e9b4f", "round"),
    ("lemon",      "#f5c542", "#b88a0b", "#3e9b4f", "oval"),
    ("lime",       "#7cc243", "#4b8421", "#2d6a1a", "round"),
    ("blueberry",  "#4f7bde", "#2b4ea6", "#3e9b4f", "cluster"),
    ("plum",       "#9a5bd6", "#5e2f92", "#3e9b4f", "oval"),
    ("peach",      "#f2915a", "#b85a23", "#3e9b4f", "heart"),
]
WOOD, PAPER, CELL_A, CELL_B = "#6b4423", "#fff7e6", "#faf0d8", "#f3e2bf"

def tile(name, fill, rim, leaf, shape="round"):
    c = Canvas(128, 128)
    c.rect(0, 0, 128, 128, hex_rgb(PAPER))                      # paper background
    c.round_rect(6, 6, 116, 116, 14, hex_rgb(WOOD), a=0.18)       # faint cell frame
    cx, cy, R = 64, 68, 38
    body, edge = hex_rgb(fill), hex_rgb(rim)
    def silhouette(dx=0, dy=0, scale=1.0, rgb=None, a=1.0):
        rgb = rgb or body
        if shape == "oval":      c.ellipse(cx + dx, cy + dy, R * 0.82 * scale, R * 1.05 * scale, 0.35, rgb, a)
        elif shape == "cluster":
            for ox, oy, rr in ((-13, 6, 23), (13, 8, 23), (0, -12, 24)): c.disc(cx + dx + ox, cy + dy + oy, rr * scale, rgb, a)
        elif shape == "heart":
            c.disc(cx + dx - 15 * scale, cy + dy - 10 * scale, 26 * scale, rgb, a); c.disc(cx + dx + 15 * scale, cy + dy - 10 * scale, 26 * scale, rgb, a)
            c.disc(cx + dx, cy + dy + 8 * scale, 30 * scale, rgb, a)
        else:                    c.disc(cx + dx, cy + dy, R * scale, rgb, a)
    silhouette(3, 4, 1.08, edge, 0.35)                            # drop shadow (rim colour)
    silhouette(0, 0, 1.08, edge)                                  # rim (slightly larger silhouette)
    silhouette(0, 0, 1.0)                                         # body
    c.disc(cx - R * 0.35, cy - R * 0.4, R * 0.3, (255, 255, 255), a=0.35)   # highlight
    c.ellipse(cx + R * 0.45, cy - R * 0.95, R * 0.42, R * 0.2, -0.6, hex_rgb(leaf))   # leaf
    c.disc(cx + R * 0.1, cy - R * 0.95, 3, hex_rgb(WOOD))        # stem nub
    return c.png()

def selection_ring():
    c = Canvas(128, 128)
    c.round_rect(8, 8, 112, 112, 14, (255, 212, 0), a=1.0, fill=False, stroke=6)
    return c.png()

def hint_glow():
    c = Canvas(128, 128)
    for i in range(10, 0, -1):
        c.round_rect(64 - 54 - i, 64 - 54 - i, 108 + 2 * i, 108 + 2 * i, 14 + i, (255, 196, 0), a=0.06)
    c.round_rect(10, 10, 108, 108, 14, (255, 196, 0), a=0.9, fill=False, stroke=4)
    return c.png()

def board_frame():
    c = Canvas(544, 544)
    c.rect(0, 0, 544, 544, hex_rgb(PAPER))
    c.round_rect(8, 8, 528, 528, 12, hex_rgb(WOOD))
    for r in range(8):
        for col in range(8):
            c.rect(16 + col * 64, 16 + r * 64, 64, 64, hex_rgb(CELL_A if (r + col) % 2 == 0 else CELL_B))
    return c.png()

def hud_bar():
    c = Canvas(544, 44)
    c.round_rect(0, 0, 544, 44, 10, hex_rgb(PAPER))
    c.round_rect(0, 0, 544, 44, 10, hex_rgb(WOOD), fill=False, stroke=2)
    for i, x in enumerate((18, 150, 310, 430)):
        c.rect(x, 16, (100, 120, 90, 90)[i], 12, hex_rgb(WOOD), a=0.55)   # label placeholders
    return c.png()

def preview():
    c = Canvas(1280, 900, (233, 220, 195))
    c.rect(0, 0, 1280, 60, hex_rgb(PAPER)); c.rect(0, 58, 1280, 2, hex_rgb(WOOD))
    for i, x in enumerate((368, 520, 700, 880)):
        c.rect(x, 18, 120, 24, hex_rgb(WOOD), a=0.6)
    c.rect(368, 114, 544, 544, hex_rgb(WOOD))
    board = [(1, 3, 4, 5, 0, 2, 1, 3), (2, 0, 1, 4, 3, 5, 0, 2), (5, 4, 0, 2, 1, 3, 4, 0), (3, 1, 5, 0, 2, 4, 2, 5),
             (0, 2, 3, 1, 5, 0, 3, 4), (4, 5, 2, 3, 0, 1, 5, 1), (1, 0, 4, 5, 3, 2, 0, 3), (2, 3, 1, 0, 4, 5, 1, 2)]
    for r in range(8):
        for col in range(8):
            x0, y0 = 368 + 16 + col * 64, 114 + 16 + r * 64
            c.rect(x0, y0, 64, 64, hex_rgb(CELL_A if (r + col) % 2 == 0 else CELL_B))
            _, fill, rim, leaf, _shape = FRUIT[board[r][col]]
            cx, cy, R = x0 + 32, y0 + 34, 21
            c.disc(cx + 2, cy + 2, R + 2, hex_rgb(rim), a=0.35, soft=1.5); c.disc(cx, cy, R + 2, hex_rgb(rim)); c.disc(cx, cy, R, hex_rgb(fill))
            c.disc(cx - R * 0.35, cy - R * 0.4, R * 0.3, (255, 255, 255), a=0.35)
            c.ellipse(cx + R * 0.45, cy - R * 0.95, R * 0.42, R * 0.2, -0.6, hex_rgb(leaf))
    c.round_rect(368 + 16 + 2 * 64 + 2, 114 + 16 + 2 * 64 + 2, 60, 60, 10, (255, 212, 0), fill=False, stroke=4)   # selection
    c.round_rect(368 + 16 + 5 * 64 + 3, 114 + 16 + 3 * 64 + 3, 58, 58, 10, (255, 196, 0), a=0.8, fill=False, stroke=4)   # hint
    return c.png()

FILES = {
    "tiles/apple.png": lambda: tile(*FRUIT[0]), "tiles/lemon.png": lambda: tile(*FRUIT[1]), "tiles/lime.png": lambda: tile(*FRUIT[2]),
    "tiles/blueberry.png": lambda: tile(*FRUIT[3]), "tiles/plum.png": lambda: tile(*FRUIT[4]), "tiles/peach.png": lambda: tile(*FRUIT[5]),
    "ui/selection-ring.png": selection_ring, "ui/hint-glow.png": hint_glow, "ui/board-frame.png": board_frame, "ui/hud-bar.png": hud_bar,
    "preview.png": preview,
}

def main():
    check = "--check" in sys.argv
    rows = []
    for rel, fn in sorted(FILES.items()):
        data = fn(); digest = hashlib.sha256(data).hexdigest()
        path = os.path.join(OUT, rel)
        if check:
            ok = os.path.exists(path) and hashlib.sha256(open(path, "rb").read()).hexdigest() == digest
            rows.append((rel, len(data), digest, "OK" if ok else "MISMATCH")); 
            if not ok: print("MISMATCH", rel)
        else:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f: f.write(data)
            rows.append((rel, len(data), digest, "written"))
    w = max(len(r[0]) for r in rows)
    for rel, n, d, st in rows: print(f"{rel:<{w}}  {n:>7} B  {d}  {st}")
    if check and any(r[3] == "MISMATCH" for r in rows): sys.exit(1)

if __name__ == "__main__":
    main()
