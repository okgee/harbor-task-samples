#!/usr/bin/env python3
"""Generate every PNG in assets/ for Garden Snake from code. No downloaded or traced art.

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
    def ellipse(self, cx, cy, rx, ry, rot, rgb, a=1.0):
        cr, sr = math.cos(-rot), math.sin(-rot)
        for y in range(max(0, int(cy - ry - rx)), min(self.h, int(cy + ry + rx + 1))):
            for x in range(max(0, int(cx - rx - ry)), min(self.h, int(cx + rx + ry + 1))):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u, v = dx * cr - dy * sr, dx * sr + dy * cr
                if (u / rx) ** 2 + (v / ry) ** 2 <= 1: self.blend(x, y, rgb, a)
    def diamond(self, cx, cy, rx, ry, rgb, a=1.0):
        for y in range(max(0, int(cy - ry)), min(self.h, int(cy + ry + 1))):
            for x in range(max(0, int(cx - rx)), min(self.h, int(cx + rx + 1))):
                if abs(x + 0.5 - cx) / rx + abs(y + 0.5 - cy) / ry <= 1: self.blend(x, y, rgb, a)
    def ring(self, cx, cy, r, width, rgb, a=1.0):
        for y in range(max(0, int(cy - r - 1)), min(self.h, int(cy + r + 2))):
            for x in range(max(0, int(cx - r - 1)), min(self.h, int(cx + r + 2))):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if r - width <= d <= r: self.blend(x, y, rgb, a)
    def png(self):
        rows = [bytes(min(255, v) for p in row for v in p) for row in self.px]
        return encode_png(self.w, self.h, rows)


def hex_rgb(s): return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))

# ---- palette (identical to engine FOODS table and main.js) ----
COLS, ROWS, CELL, W, H, PAD, TOP = 24, 18, 24, 640, 480, 32, 24
BG, WALL, FLOOR_A, FLOOR_B = hex_rgb("#1b2430"), hex_rgb("#6b7a8f"), hex_rgb("#dfe8d0"), (215, 226, 203)
HEAD, BODY_A, BODY_B, GHOST = hex_rgb("#2e7d32"), hex_rgb("#388e3c"), hex_rgb("#43a047"), hex_rgb("#4f7bde")
WHITE, DARK, STEM = (255, 255, 255), (20, 24, 32), (90, 60, 30)
FOOD = {"apple": hex_rgb("#e5484d"), "golden": hex_rgb("#f5c542"), "slow": hex_rgb("#7cc243"), "shrink": hex_rgb("#9a5bd6"), "ghost": hex_rgb("#4f7bde"), "life": hex_rgb("#ff7043")}
LAYOUTS = [
    ["........................"] * 18,
    ["........................", "........................", "........................", "...####..........####...", "...#................#...", "...#................#...",
     "...........##...........", "...........##...........", "...........##...........", "...........##...........", "...........##...........", "...#................#...",
     "...#................#...", "...####..........####...", "........................", "........................", "........................", "........................"],
    ["........................", "..##................##..", "..##................##..", "........................", "........................", "..........####..........",
     "..........####..........", "........................", "......##........##......", "......##........##......", "......##........##......", "........................",
     "..........####..........", "..........####..........", "........................", "........................", "..##................##..", "..##................##.."]]

def rr(c, x, y, w, h, r, rgb, a=1.0): c.round_rect(x, y, w, h, r, rgb, a)
def eyes(c, cx, cy, dx, dy):
    # two white dots with dark pupils, offset perpendicular to (dx, dy)
    px, py = -dy, dx
    for s in (-1, 1):
        ex, ey = cx + dx * 4 + px * 4 * s, cy + dy * 4 + py * 4 * s
        c.disc(ex, ey, 2.6, WHITE); c.disc(ex + dx * 0.8, ey + dy * 0.8, 1.3, DARK)

def head(dx, dy, ghost=False):
    c = Canvas(24, 24); col = GHOST if ghost else HEAD
    rr(c, 2, 2, 20, 20, 8, col); rr(c, 4, 4, 16, 5, 2, WHITE, 0.18)
    eyes(c, 12, 12, dx, dy)
    # tongue
    tx, ty = 12 + dx * 10, 12 + dy * 10
    c.rect(tx - 1 + (0 if dx else -1), ty - 1 + (0 if dy else -1), 2 if dx else 2, 2 if dy else 2, hex_rgb("#e5484d"))
    return c.png()
def body_h(ghost=False, a=True):
    c = Canvas(24, 24); col = GHOST if ghost else (BODY_A if a else BODY_B)
    rr(c, 0, 3, 24, 18, 5, col); rr(c, 0, 5, 24, 3, 1, WHITE, 0.12); return c.png()
def body_v(ghost=False, a=True):
    c = Canvas(24, 24); col = GHOST if ghost else (BODY_A if a else BODY_B)
    rr(c, 3, 0, 18, 24, 5, col); rr(c, 5, 0, 3, 24, 1, WHITE, 0.12); return c.png()
def corner(ghost=False):
    c = Canvas(24, 24); col = GHOST if ghost else BODY_A
    rr(c, 0, 3, 24, 18, 5, col); rr(c, 3, 0, 18, 24, 5, col); return c.png()
def tail(ghost=False):
    c = Canvas(24, 24); col = GHOST if ghost else BODY_B
    c.diamond(14, 12, 11, 6, col); rr(c, 10, 6, 14, 12, 5, col); return c.png()

def food(kind):
    c = Canvas(24, 24); col = FOOD[kind]
    if kind == "apple":
        c.disc(12, 14, 8, (0, 0, 0), 0.0); c.disc(12, 14, 8, col); c.disc(9.5, 11.5, 2.5, WHITE, 0.5)
        c.rect(11.5, 4, 1.5, 4, STEM); c.ellipse(15, 6, 4, 2, -0.5, hex_rgb("#7cc243"))
    elif kind == "golden":
        c.disc(12, 13, 8, col); c.disc(9.5, 10.5, 2.5, WHITE, 0.6); c.rect(11.5, 3, 1.5, 3, STEM)
        for a in range(0, 360, 45): c.rect(12 + 10.5 * math.cos(math.radians(a)) - 1, 13 + 10.5 * math.sin(math.radians(a)) - 1, 2, 2, WHITE)
    elif kind == "slow":
        c.disc(12, 12, 8, col); c.disc(12, 12, 5, (0, 0, 0), 0.15)      # a snail-shell ring: "slow"
        c.ring(12, 12, 5, 1.5, WHITE, 0.6); c.ring(12, 12, 2.5, 1.2, WHITE, 0.6)
    elif kind == "shrink":
        c.diamond(12, 12, 8, 8, col); c.diamond(12, 12, 4, 4, WHITE, 0.5)   # compressed: "shrink"
    elif kind == "ghost":
        c.disc(12, 11, 7, col); c.rect(5, 11, 14, 7, col)
        for x in (7, 12, 17): c.disc(x, 18, 2, col)
        c.disc(9.5, 10, 1.6, WHITE); c.disc(14.5, 10, 1.6, WHITE); c.disc(9.5, 10, 0.8, DARK); c.disc(14.5, 10, 0.8, DARK)
    elif kind == "life":
        # heart
        c.disc(9, 10, 4.5, col); c.disc(15, 10, 4.5, col); c.diamond(12, 14, 8, 6, col)
        c.disc(8.5, 9, 1.5, WHITE, 0.5)
    return c.png()

def tile(rgb, alt=False):
    c = Canvas(24, 24, rgb)
    if alt: c.rect(0, 0, 24, 24, (0, 0, 0), 0.04)
    return c.png()
def wall_tile():
    c = Canvas(24, 24, WALL); c.rect(2, 2, 20, 20, hex_rgb("#596779")); c.rect(3, 3, 18, 5, WALL); c.rect(3, 16, 18, 5, WALL)
    c.disc(6, 7, 1.3, DARK, 0.4); c.disc(18, 7, 1.3, DARK, 0.4); c.disc(6, 18, 1.3, DARK, 0.4); c.disc(18, 18, 1.3, DARK, 0.4)
    return c.png()
def hud_bar():
    c = Canvas(640, 24, hex_rgb("#1b2430")); c.round_rect(0, 0, 640, 24, 8, hex_rgb("#3b4a5c")); c.round_rect(2, 2, 636, 20, 6, hex_rgb("#1b2430")); return c.png()

def preview():
    L = LAYOUTS[1]
    c = Canvas(W, H, BG)
    for r in range(ROWS):
        for cc in range(COLS):
            c.rect(PAD + cc * CELL, TOP + r * CELL, CELL, CELL, FLOOR_A if (r + cc) % 2 == 0 else FLOOR_B)
            if L[r][cc] == "#": c.rect(PAD + cc * CELL + 1, TOP + r * CELL + 1, CELL - 2, CELL - 2, WALL); c.rect(PAD + cc * CELL + 3, TOP + r * CELL + 3, CELL - 6, 5, hex_rgb("#7f8fa5"))
    # a snake winding on row 11 heading right: head at (11,14), body back to (11,9), then up to (8,9)
    segs = [(11, 14), (11, 13), (11, 12), (11, 11), (11, 10), (11, 9), (10, 9), (9, 9), (8, 9)]
    for i, (r, cc) in enumerate(segs):
        x, y = PAD + cc * CELL, TOP + r * CELL
        if i == 0: rr(c, x + 2, y + 2, 20, 20, 8, HEAD); eyes(c, x + 12 + 3, y + 12, 1, 0)
        elif i == len(segs) - 1: c.diamond(x + 14, y + 12, 11, 6, BODY_B); rr(c, x + 10, y + 6, 14, 12, 5, BODY_B)
        else: rr(c, x + (3 if r != segs[i - 1][0] and r != segs[i + 1][0] else 0), y + (3 if cc != segs[i - 1][1] and cc != segs[i + 1][1] else 0), 24 if r == segs[i - 1][0] or r == segs[i + 1][0] else 18, 24 if cc == segs[i - 1][1] or cc == segs[i + 1][1] else 18, 5, BODY_A if i % 2 else BODY_B)
    for (r, cc, k) in [(11, 18, "apple"), (4, 14, "golden"), (16, 3, "slow"), (2, 20, "ghost")]:
        x, y = PAD + cc * CELL, TOP + r * CELL
        tmp = Canvas(24, 24); tmp_px = food(k)
        # paste via decoder-free path: rebuild with same routine on a sub-canvas by drawing directly
        paste(c, x, y, k)
    return c.png()

def paste(c, x0, y0, kind):
    # draw the food sprite into c at (x0, y0) by re-running the drawing on a temp canvas and copying pixels
    t = Canvas(24, 24); t_px = Canvas(24, 24)
    # simple approach: call food() and decode is overkill; instead re-implement by drawing onto t with the same code path
    # -> use a tiny helper that runs the same branch logic on t
    col = FOOD[kind]
    if kind == "apple":
        t.disc(12, 14, 8, col); t.disc(9.5, 11.5, 2.5, WHITE, 0.5); t.rect(11.5, 4, 1.5, 4, STEM); t.ellipse(15, 6, 4, 2, -0.5, hex_rgb("#7cc243"))
    elif kind == "golden":
        t.disc(12, 13, 8, col); t.disc(9.5, 10.5, 2.5, WHITE, 0.6); t.rect(11.5, 3, 1.5, 3, STEM)
        for a in range(0, 360, 45): t.rect(12 + 10.5 * math.cos(math.radians(a)) - 1, 13 + 10.5 * math.sin(math.radians(a)) - 1, 2, 2, WHITE)
    elif kind == "slow":
        t.disc(12, 12, 8, col); t.ring(12, 12, 5, 1.5, WHITE, 0.6); t.ring(12, 12, 2.5, 1.2, WHITE, 0.6)
    elif kind == "shrink":
        t.diamond(12, 12, 8, 8, col); t.diamond(12, 12, 4, 4, WHITE, 0.5)
    elif kind == "ghost":
        t.disc(12, 11, 7, col); t.rect(5, 11, 14, 7, col)
        for x in (7, 12, 17): t.disc(x, 18, 2, col)
        t.disc(9.5, 10, 1.6, WHITE); t.disc(14.5, 10, 1.6, WHITE)
    elif kind == "life":
        t.disc(9, 10, 4.5, col); t.disc(15, 10, 4.5, col); t.diamond(12, 14, 8, 6, col)
    for y in range(24):
        for x in range(24):
            p = t.px[y][x]
            if p[3] > 0: c.blend(x0 + x, y0 + y, p[:3], p[3] / 255)

FILES = {}
FILES["snake/head-right.png"] = lambda: head(1, 0); FILES["snake/head-up.png"] = lambda: head(0, -1)
FILES["snake/body-h.png"] = lambda: body_h(); FILES["snake/body-v.png"] = lambda: body_v(); FILES["snake/body-corner.png"] = corner; FILES["snake/tail.png"] = tail
FILES["snake/ghost-head-right.png"] = lambda: head(1, 0, True); FILES["snake/ghost-body-h.png"] = lambda: body_h(True)
for k in FOOD: FILES[f"food/{k}.png"] = (lambda k=k: food(k))
FILES["tiles/floor-a.png"] = lambda: tile(FLOOR_A); FILES["tiles/floor-b.png"] = lambda: tile(FLOOR_B, True); FILES["tiles/wall.png"] = wall_tile
FILES["ui/hud-bar.png"] = hud_bar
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
