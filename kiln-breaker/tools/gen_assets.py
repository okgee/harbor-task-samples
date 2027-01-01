#!/usr/bin/env python3
"""Generate every PNG in assets/ for Kiln Breaker from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  bricks/normal.png two.png two-chip.png three.png armour.png bomb.png drop.png     brick sprites, 44x20 (the in-game size)
  powerups/wide.png multi.png slow.png laser.png fire.png life.png                   capsules, 24x20
  paddle/paddle.png paddle-wide.png                                                      80x12 and 130x12
  ball/ball.png ball-fire.png                                                            16x16
  ui/laser.png ui/hud-bar.png                                                            bolt 6x16, HUD strip 640x48
  preview.png                                                                             Kiln 1 as the build draws it (640x480)

Colours are the ones app/engine.js tables and app/main.js draw with, so a reader can match sketch to sprite.
Sprites are drawn at game scale (no upscaling) so the preview and the build line up pixel for pixel.
"""
import hashlib, math, os, struct, sys, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "assets"))

# ---- minimal PNG encoder (no Pillow needed; same bytes on every platform) ----
def _chunk(tag, data):
    return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

def encode_png(w, h, rgba_rows):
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
    def rect(self, x0, y0, w, h, rgb, a=1.0):
        x0, y0, w, h = int(x0), int(y0), int(w), int(h)
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)): self.blend(x, y, rgb, a)
    def round_rect(self, x0, y0, w, h, r, rgb, a=1.0):
        for y in range(max(0, int(y0)), min(self.h, int(y0 + h))):
            for x in range(max(0, int(x0)), min(self.w, int(x0 + w))):
                dx = max(x0 + r - x - 0.5, x + 0.5 - (x0 + w - r), 0); dy = max(y0 + r - y - 0.5, y + 0.5 - (y0 + h - r), 0)
                if math.hypot(dx, dy) <= r: self.blend(x, y, rgb, a)
    def diamond(self, cx, cy, rx, ry, rgb, a=1.0):
        for y in range(max(0, int(cy - ry)), min(self.h, int(cy + ry + 1))):
            for x in range(max(0, int(cx - rx)), min(self.h, int(cx + rx + 1))):
                if abs(x + 0.5 - cx) / rx + abs(y + 0.5 - cy) / ry <= 1: self.blend(x, y, rgb, a)
    def png(self):
        rows = [bytes(min(255, v) for p in row for v in p) for row in self.px]
        return encode_png(self.w, self.h, rows)

def hex_rgb(s): return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))

# ---- palette (identical to engine tables and main.js) ----
COLS, ROWS, CELL_W, CELL_H, W, H, PAD, TOP = 13, 8, 48, 24, 640, 480, 20, 60
BRICK_W, BRICK_H = 44, 20
BG, WALL, WHITE, DARK = hex_rgb("#1b2430"), hex_rgb("#3b4a5c"), (255, 255, 255), (20, 24, 32)
BRICK = {  # color, extra pips for hp-1, badge
    "normal": hex_rgb("#f5c542"), "two": hex_rgb("#f2915a"), "three": hex_rgb("#e5484d"),
    "armour": hex_rgb("#6b7a8f"), "bomb": hex_rgb("#9a5bd6"), "drop": hex_rgb("#7cc243")}
POWER = {
    "wide": hex_rgb("#4f7bde"), "multi": hex_rgb("#e5484d"), "slow": hex_rgb("#7cc243"),
    "laser": hex_rgb("#9a5bd6"), "fire": hex_rgb("#ff7043"), "life": hex_rgb("#f5c542")}
POWER_LETTER = {"wide": "W", "multi": "M", "slow": "S", "laser": "L", "fire": "F", "life": "+"}
LEVELS = [
    ['.............', '.............', '.............', '.............', 'ttttttttttttt', 'nnnnnnnnnnnnn', 'nnnnnnnnnnnnn', 'nnnndddddnnnn'],
    ['.............', '.............', '.aaaaaaaaaaa.', 'TTTTTTTTTTTTT', 'ttttttttttttt', 'ttnnntnnntnnt', 'nnnnnnnnnnnnn', 'nnnndbnnbnnnn'],
    ['.............', 'aa.........aa', 'TTbbbbbbbbbTT', 'TtttttttttttT', 'ttnnnnnnnnntt', 'nnnndddddnnnn', 'nnnnnnnnnnnnn', 'nnnnnnnnnnnnn'],
    ['a...........a', 'TT.nn.nn.nn.T', 'TT.nnnnnnn.TT', 'aa.nnnnnnn.aa', 'tttnndddnnttt', 'ttt.nnnnn.ttt', 'bbb.nnnnn.bbb', '.............'],
    ['aaaaaaaaaaaaa', 'TbbbbTbbbTbbb', 'TtttttttttttT', 'TtnnnnnnnnntT', 'atnnndddnnnta', 'atnnnnnnnnnta', '.tnnnnnnnnnt.', '.............']]

# 5x7 pixel font for the two-letter capsule badge (W M S L F +) — no system font dependency
FONT = {
    "W": ["10001", "10001", "10001", "10101", "10101", "11011", "10001"], "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"], "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
    "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"], "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
    "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"]}
def text(c, s, x0, y0, rgb, scale=1):
    for k, ch in enumerate(s):
        rows = FONT.get(ch)
        for j, line in enumerate(rows or []):
            for i, b in enumerate(line):
                if b == "1": c.rect(x0 + (k * 6 + i) * scale, y0 + j * scale, scale, scale, rgb)

def brick(kind, hp=None):
    c = Canvas(BRICK_W, BRICK_H)
    c.round_rect(0, 0, BRICK_W, BRICK_H, 4, BRICK[kind])
    c.round_rect(3, 3, BRICK_W - 6, 5, 2, WHITE, 0.3)
    full = {"normal": 1, "two": 2, "three": 3, "armour": 0, "bomb": 1, "drop": 1}[kind]
    hp = full if hp is None else hp
    for i in range((0 if hp == 0 else hp - 1)): c.disc(8 + i * 8, BRICK_H - 6, 2.5, DARK, 0.45)
    if kind == "bomb": c.disc(BRICK_W / 2, BRICK_H / 2 - 1, 4, WHITE)
    if kind == "drop": text(c, "?", BRICK_W / 2 - 2, BRICK_H / 2 - 6, WHITE)
    if kind == "armour":  # rivets on the steel plate
        for (x, y) in [(5, 5), (BRICK_W - 6, 5), (5, BRICK_H - 6), (BRICK_W - 6, BRICK_H - 6)]: c.disc(x, y, 1.5, DARK, 0.5)
    return c.png()

def capsule(kind):
    c = Canvas(24, 20)
    c.round_rect(2, 3, 22, 18, 5, DARK, 0.3)
    c.round_rect(0, 0, 24, 18, 5, POWER[kind])
    text(c, POWER_LETTER[kind], (24 - 5) / 2, 3, WHITE)
    return c.png()

def paddle(w):
    c = Canvas(w, 12)
    c.round_rect(2, 3, w, 12, 6, DARK, 0.3)
    c.round_rect(0, 0, w, 12, 6, hex_rgb("#e9ecef"))
    c.round_rect(w / 2 - 10, 3, 20, 6, 3, hex_rgb("#9aa5b1"))
    return c.png()

def ball(fire=False):
    c = Canvas(16, 16); col = hex_rgb("#ff7043") if fire else WHITE
    c.disc(8, 8, 10, col, 0.25 if not fire else 0.45)
    c.disc(8, 8, 6, col); c.disc(6.5, 6.5, 1.5, DARK, 0.25)
    return c.png()

def laser(): c = Canvas(6, 16); c.rect(1, 0, 4, 16, hex_rgb("#c77dff")); c.rect(2, 1, 2, 14, WHITE, 0.6); return c.png()
def hud_bar():
    c = Canvas(640, 48, BG); c.round_rect(0, 0, 640, 48, 6, hex_rgb("#0f1620")); c.rect(20, 34, 600, 3, WALL); return c.png()

def preview():
    c = Canvas(W, H, BG)
    c.rect(PAD - 2, TOP - 22, W - PAD * 2 + 4, 4, WALL); c.rect(PAD - 2, H - 4, W - PAD * 2 + 4, 4, WALL)
    c.rect(PAD - 2, TOP - 22, 4, H - TOP + 22 - 4, WALL); c.rect(W - PAD - 2, TOP - 22, 4, H - TOP + 22 - 4, WALL)
    for r in range(ROWS):
        for cc in range(COLS):
            ch = LEVELS[0][r][cc]
            if ch == ".": continue
            kind = {"n": "normal", "t": "two", "T": "three", "a": "armour", "b": "bomb", "d": "drop"}[ch]
            x, y = PAD + cc * CELL_W + 2, TOP + r * CELL_H + 2
            c.round_rect(x + 2, y + 3, BRICK_W, BRICK_H, 4, DARK, 0.25); c.round_rect(x, y, BRICK_W, BRICK_H, 4, BRICK[kind])
            c.round_rect(x + 3, y + 3, BRICK_W - 6, 5, 2, WHITE, 0.3)
            if kind == "two": c.disc(x + 8, y + BRICK_H - 6, 2.5, DARK, 0.45)
            if kind == "drop": text(c, "?", x + BRICK_W / 2 - 2, y + BRICK_H / 2 - 6, WHITE)
    # paddle, stuck ball, and one falling capsule for scale
    px, py = W / 2 - 40, H - 36
    c.round_rect(px + 2, py + 3, 80, 12, 6, DARK, 0.3); c.round_rect(px, py, 80, 12, 6, hex_rgb("#e9ecef")); c.round_rect(px + 30, py + 3, 20, 6, 3, hex_rgb("#9aa5b1"))
    c.disc(W / 2, py - 7, 10, WHITE, 0.25); c.disc(W / 2, py - 7, 6, WHITE)
    cx, cy = PAD + 6 * CELL_W + 2 + 22, TOP + 6 * CELL_H + 70
    c.round_rect(cx - 12 + 2, cy - 9 + 3, 24, 18, 5, DARK, 0.3); c.round_rect(cx - 12, cy - 9, 24, 18, 5, POWER["wide"]); text(c, "W", cx - 2, cy - 6, WHITE)
    return c.png()

FILES = {}
for k in BRICK: FILES[f"bricks/{k}.png"] = (lambda k=k: brick(k))
FILES["bricks/two-chip.png"] = lambda: brick("two", 1)
for k in POWER: FILES[f"powerups/{k}.png"] = (lambda k=k: capsule(k))
FILES["paddle/paddle.png"] = lambda: paddle(80); FILES["paddle/paddle-wide.png"] = lambda: paddle(130)
FILES["ball/ball.png"] = lambda: ball(False); FILES["ball/ball-fire.png"] = lambda: ball(True)
FILES["ui/laser.png"] = laser; FILES["ui/hud-bar.png"] = hud_bar
FILES["preview.png"] = preview

def main():
    check = "--check" in sys.argv
    rows = []
    for rel, fn in sorted(FILES.items()):
        data = fn(); digest = hashlib.sha256(data).hexdigest()
        path = os.path.join(OUT, rel)
        if check:
            ok = os.path.exists(path) and hashlib.sha256(open(path, "rb").read()).hexdigest() == digest
            rows.append((rel, len(data), digest, "OK" if ok else "MISMATCH"))
            if not ok: print("MISMATCH", rel)
        else:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f: f.write(data)
            rows.append((rel, len(data), digest, "written"))
    for (rel, n, d, st) in rows: print(f"{rel:28s} {n:6d} B  {d[:16]}  {st}")
    bad = sum(1 for r in rows if r[3] == "MISMATCH")
    print(f"\n{len(rows)} files, {'all match' if not bad else str(bad) + ' mismatch'}")
    sys.exit(1 if bad else 0)

if __name__ == "__main__": main()
