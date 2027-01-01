#!/usr/bin/env python3
"""Generate every PNG in assets/ for Ridge Watch from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  towers/gun-L1.png gun-L2.png gun-L3.png cannon-*.png frost-*.png tesla-*.png      4 tower types x 3 levels, 96x96
  enemies/runner.png brute.png swift.png tank.png swarm.png                          5 enemy sprites, 64x64
  tiles/grass.png road-a.png road-b.png entry.png exit.png                           field tiles, 48x48
  ui/projectile.png ui/hud-bar.png ui/range-ring.png                                 UI sketches
  preview.png                                                                        the 16x10 field rendered with the palette

Colours are the same ones app/main.js draws with, so a reader can match sketch to sprite.
A higher level adds one yellow pip at the bottom and a lighter barrel highlight — the same rule the build uses.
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
            for x in range(max(0, int(cx - r - 1)), min(self.h, int(cx + r + 2))):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if d <= r: self.blend(x, y, rgb, a)
                elif d <= r + soft: self.blend(x, y, rgb, a * (1 - (d - r) / soft))
    def ellipse(self, cx, cy, rx, ry, rot, rgb, a=1.0):
        cr, sr = math.cos(-rot), math.sin(-rot)
        for y in range(max(0, int(cy - ry - rx)), min(self.h, int(cy + ry + rx + 1))):
            for x in range(max(0, int(cx - rx - ry)), min(self.h, int(cx + rx + ry + 1))):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u, v = dx * cr - dy * sr, dx * sr + dy * cr
                if (u / rx) ** 2 + (v / ry) ** 2 <= 1: self.blend(x, y, rgb, a)
    def rect(self, x0, y0, w, h, rgb, a=1.0):
        x0, y0, w, h = int(x0), int(y0), int(w), int(h)
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)): self.blend(x, y, rgb, a)
    def round_rect(self, x0, y0, w, h, r, rgb, a=1.0):
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)):
                dx = max(x0 + r - x - 0.5, x + 0.5 - (x0 + w - r), 0); dy = max(y0 + r - y - 0.5, y + 0.5 - (y0 + h - r), 0)
                if math.hypot(dx, dy) <= r: self.blend(x, y, rgb, a)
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

# ---- palette (identical to app/main.js and engine tables) ----
TOWER = {  # color, barrel style
    "gun":    hex_rgb("#4f7bde"), "cannon": hex_rgb("#e5484d"), "frost": hex_rgb("#7cc243"), "tesla": hex_rgb("#9a5bd6")}
ENEMY = {  # color, radius as a fraction of a 64 px tile
    "runner": (hex_rgb("#f5c542"), 0.30), "brute": (hex_rgb("#b85a23"), 0.38), "swift": (hex_rgb("#f2915a"), 0.26),
    "tank": (hex_rgb("#6b7a8f"), 0.44), "swarm": (hex_rgb("#a52a2a"), 0.20)}
DARK, WHITE, PIP = hex_rgb("#1f2937"), (255, 255, 255), hex_rgb("#ffd400")
GRASS, ROAD_A, ROAD_B = hex_rgb("#dfe8d0"), hex_rgb("#c9a66b"), hex_rgb("#d4b37a")
ENTRY, EXIT = hex_rgb("#2e7d32"), hex_rgb("#c62828")

def tower(kind, lvl):
    c = Canvas(96, 96); col = TOWER[kind]; cx = cy = 48
    c.round_rect(12, 16, 72, 72, 12, (0, 0, 0), 0.18)            # drop shadow
    c.round_rect(10, 10, 76, 76, 12, col)                       # body
    c.round_rect(16, 16, 64, 12, 5, WHITE, 0.35 if lvl == 1 else 0.5)   # highlight grows with level
    if kind == "tesla": c.diamond(cx, cy + 2, 26, 26, DARK)
    elif kind == "frost": c.ring(cx, cy + 2, 20, 6, DARK)
    else: c.disc(cx, cy + 2, 22 if kind == "cannon" else 15, DARK)
    c.disc(cx, cy + 2, 5, WHITE)
    for i in range(lvl): c.disc(22 + i * 14, 78, 5, PIP)         # level pips
    return c.png()

def enemy(kind):
    c = Canvas(64, 64); col, r = ENEMY[kind]; R = r * 64
    c.ellipse(33, 37, R, R * 0.8, 0, (0, 0, 0), 0.2)
    c.disc(32, 32, R, col); c.disc(32 - R * 0.35, 32 - R * 0.4, R * 0.3, WHITE, 0.4)
    c.rect(32 - 24, 32 - R - 6, 48, 5, (0, 0, 0), 0.5); c.rect(32 - 24, 32 - R - 6, 32, 5, (76, 175, 80))   # hp bar 2/3
    return c.png()

def tile(rgb, stripe=None):
    c = Canvas(48, 48, rgb)
    for y in range(0, 48, 6):
        for x in range(0, 48, 6):
            if (x // 6 + y // 6) % 2 == 0: c.rect(x, y, 6, 6, (0, 0, 0), 0.035)
    if stripe: c.rect(0, 0, 48, 6, stripe, 0.35)
    return c.png()

def entry_tile(): c = Canvas(48, 48, ENTRY); c.diamond(24, 24, 12, 12, WHITE, 0.8); return c.png()
def exit_tile(): c = Canvas(48, 48, EXIT); c.rect(16, 16, 16, 16, WHITE, 0.8); return c.png()

def projectile():
    c = Canvas(24, 24); c.disc(12, 12, 8, (255, 255, 255), 0.35); c.disc(12, 12, 5, (255, 255, 255)); c.disc(12, 12, 3, hex_rgb("#ff7043")); return c.png()
def hud_bar(): c = Canvas(640, 36, (255, 253, 245)); c.round_rect(0, 0, 640, 36, 10, hex_rgb("#4b5d3a"), 1.0); c.round_rect(3, 3, 634, 30, 8, (255, 253, 245)); return c.png()
def range_ring():
    c = Canvas(160, 160)
    for a in range(0, 360, 12): c.disc(80 + 66 * math.cos(math.radians(a)), 80 + 66 * math.sin(math.radians(a)), 4, WHITE, 0.7)
    return c.png()

# ---- preview: the real 16x10 field with lane, markers, 4 towers and 5 enemies drawn with the same rules ----
PATH_CELLS = []
for band in range(5):
    row = band * 2
    for cc in (range(16) if band % 2 == 0 else range(15, -1, -1)): PATH_CELLS.append((row, cc))
    if band < 4: PATH_CELLS.append((row + 1, 15 if band % 2 == 0 else 0))
PATH_SET = set(PATH_CELLS)

def preview():
    T, PAD = 24, 6
    c = Canvas(PAD * 2 + 16 * T, PAD * 2 + 10 * T, (201, 214, 184))
    for r in range(10):
        for cc in range(16):
            if (r, cc) in PATH_SET: c.rect(PAD + cc * T, PAD + r * T, T, T, ROAD_A if PATH_CELLS.index((r, cc)) % 2 else ROAD_B)
            else: c.rect(PAD + cc * T, PAD + r * T, T, T, GRASS)
    c.rect(PAD, PAD, T, T, ENTRY); c.rect(PAD + 15 * T, PAD + 8 * T, T, T, EXIT)
    for (r, cc, k) in [(1, 1, "gun"), (3, 2, "cannon"), (5, 2, "frost"), (7, 2, "tesla")]:
        x, y = PAD + cc * T, PAD + r * T; c.round_rect(x + 3, y + 3, T - 6, T - 6, 4, TOWER[k])
        if k == "tesla": c.diamond(x + T / 2, y + T / 2, 5, 5, DARK)
        elif k == "frost": c.ring(x + T / 2, y + T / 2, 4, 2, DARK)
        else: c.disc(x + T / 2, y + T / 2, 4 if k == "cannon" else 3, DARK)
    for (i, k) in [(6, "runner"), (14, "brute"), (30, "swift"), (48, "tank"), (70, "swarm")]:
        r, cc = PATH_CELLS[i]; col, rad = ENEMY[k]
        c.disc(PAD + cc * T + T / 2, PAD + r * T + T / 2, rad * T * 1.3, col)
    return c.png()

FILES = {}
for k in TOWER:
    for lvl in (1, 2, 3): FILES[f"towers/{k}-L{lvl}.png"] = (lambda k=k, lvl=lvl: tower(k, lvl))
for k in ENEMY: FILES[f"enemies/{k}.png"] = (lambda k=k: enemy(k))
FILES["tiles/grass.png"] = lambda: tile(GRASS)
FILES["tiles/road-a.png"] = lambda: tile(ROAD_A); FILES["tiles/road-b.png"] = lambda: tile(ROAD_B)
FILES["tiles/entry.png"] = entry_tile; FILES["tiles/exit.png"] = exit_tile
FILES["ui/projectile.png"] = projectile; FILES["ui/hud-bar.png"] = hud_bar; FILES["ui/range-ring.png"] = range_ring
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
    w = max(len(r[0]) for r in rows)
    for rel, n, d, st in rows: print(f"{rel:<{w}}  {n:>7} B  {d[:16]}  {st}")
    if check and any(r[3] == "MISMATCH" for r in rows): sys.exit(1)
    print(f"{len(rows)} files {'checked' if check else 'written'}")

if __name__ == "__main__":
    main()
