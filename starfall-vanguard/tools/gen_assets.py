#!/usr/bin/env python3
"""Generate every PNG in assets/ for Starfall Vanguard from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  weapons/<id>.png       4 weapon icons, 48x48 (pulse / spread / lance / nova) — shapes mirror the bullets in app/main.js
  enemies/<kind>.png     6 enemy silhouettes, 48x48 — the same shapes and colours app/main.js drawEnemy() draws
  ship.png               the player ship, 48x48 (same polygon as ship() in app/main.js)
  items/<kind>.png       4 item tokens, 24x24 (weapon / shield / bomb / score)
  tiles/stars.png        starfield tile, 32x32
  preview.png            a typical wave-3 screen as app/main.js lays it out (480x640): HUD dots, enemies, bullets, heat bar

The build (app/main.js) draws everything with Canvas 2D and loads no images; these files are the design sketch
behind it. Colours are the ones app/main.js draws with so a reader can match sketch to screen.
Text is not rendered (no font dependency): the HUD shows its dots / bars only.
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
            pa = p[3] / 255.0; oa = a + pa * (1 - a)
            if oa <= 0: return
            p[0] = int((rgb[0] * a + p[0] * pa * (1 - a)) / oa); p[1] = int((rgb[1] * a + p[1] * pa * (1 - a)) / oa)
            p[2] = int((rgb[2] * a + p[2] * pa * (1 - a)) / oa); p[3] = int(255 * oa)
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
    def ellipse(self, cx, cy, rx, ry, rot, rgb, a=1.0):
        cr, sr = math.cos(-rot), math.sin(-rot)
        for y in range(max(0, int(cy - ry - rx)), min(self.h, int(cy + ry + rx + 1))):
            for x in range(max(0, int(cx - rx - ry)), min(self.w, int(cx + rx + ry + 1))):
                dx, dy = x + 0.5 - cx, y + 0.5 - cy
                u, v = dx * cr - dy * sr, dx * sr + dy * cr
                if (u / rx) ** 2 + (v / ry) ** 2 <= 1: self.blend(x, y, rgb, a)
    def ring(self, cx, cy, r, width, rgb, a=1.0):
        for y in range(max(0, int(cy - r - 1)), min(self.h, int(cy + r + 2))):
            for x in range(max(0, int(cx - r - 1)), min(self.w, int(cx + r + 2))):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if r - width <= d <= r: self.blend(x, y, rgb, a)
    def line(self, x0, y0, x1, y1, rgb, a=1.0, w=1.0):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
        for i in range(n + 1):
            t = i / n; self.disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2, rgb, a, 0.5)
    def paste(self, other, x0, y0):
        for y in range(other.h):
            for x in range(other.w):
                p = other.px[y][x]
                if p[3] > 0: self.blend(x0 + x, y0 + y, p[:3], p[3] / 255)
    def png(self):
        rows = [bytes(min(255, v) for p in row for v in p) for row in self.px]
        return encode_png(self.w, self.h, rows)

def hex_rgb(s): return tuple(int(s[i:i + 2], 16) for i in (1, 3, 5))

# ---- palette (identical to app/engine.js tables + app/main.js) ----
BG = hex_rgb("#0b1020"); STAR = [hex_rgb("#455a64"), hex_rgb("#90a4ae"), hex_rgb("#eceff1")]
SHIP = hex_rgb("#4fc3f7"); SHIP_GLASS = hex_rgb("#e3f2fd"); EBULLET = hex_rgb("#ff5252"); EBULLET_CORE = hex_rgb("#ffcdd2")
LIFE = hex_rgb("#ff8a80"); SHIELD = hex_rgb("#80deea"); BOMB = hex_rgb("#ff8a65"); HEAT_BG = hex_rgb("#263238"); HEAT_AMBER = hex_rgb("#ffb74d"); HEAT_RED = hex_rgb("#ff5252")
WHITE, DARK = (255, 255, 255), (11, 16, 32)

# ---- tables (copied from app/engine.js; tools/sync_oracle.py keeps engine and starter in step) ----
WEAPONS = [
    ("pulse",  hex_rgb("#4fc3f7")), ("spread", hex_rgb("#aed581")), ("lance", hex_rgb("#ce93d8")), ("nova", hex_rgb("#ffb74d")),
]
ENEMIES = [
    ("scout",    hex_rgb("#ef5350")), ("weaver",   hex_rgb("#ab47bc")), ("diver",    hex_rgb("#ff7043")),
    ("tank",     hex_rgb("#8d6e63")), ("splitter", hex_rgb("#26c6da")), ("boss",     hex_rgb("#e53935")),
]
ITEMS = [("weapon", hex_rgb("#ce93d8")), ("shield", hex_rgb("#80deea")), ("bomb", hex_rgb("#ff8a65")), ("score", hex_rgb("#ffd54f"))]

def poly(c, pts, rgb, a=1.0, outline=None):
    # scanline fill of a polygon given as [(x, y), ...] (floats ok)
    ys = [p[1] for p in pts]; y0, y1 = max(0, int(math.floor(min(ys)))), min(c.h - 1, int(math.ceil(max(ys))))
    for y in range(y0, y1 + 1):
        yc = y + 0.5; xs = []
        n = len(pts)
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
            if (ay <= yc < by) or (by <= yc < ay): xs.append(ax + (yc - ay) * (bx - ax) / (by - ay))
        xs.sort()
        for k in range(0, len(xs) - 1, 2):
            xa, xb = int(math.ceil(xs[k] - 0.5)), int(math.floor(xs[k + 1] - 0.5))
            for x in range(max(0, xa), min(c.w, xb + 1)): c.blend(x, y, rgb, a)
    if outline:
        for i in range(n):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]; c.line(ax, ay, bx, by, outline, 0.9, 1.0)

def ship_shape(c, cx, cy, s, rgb=SHIP):
    pts = [(0, -14), (9, 8), (4, 5), (0, 10), (-4, 5), (-9, 8)]
    poly(c, [(cx + x * s, cy + y * s) for x, y in pts], rgb)
    poly(c, [(cx, cy - 6 * s), (cx + 3 * s, cy + 2 * s), (cx - 3 * s, cy + 2 * s)], SHIP_GLASS)

def weapon_icon(wid, rgb):
    c = Canvas(48, 48)
    if wid == "pulse":       # one slim bolt
        c.ellipse(24, 24, 3, 11, 0, rgb); c.disc(24, 24, 3, WHITE, 0.7)
    elif wid == "spread":    # three diverging bolts
        for dx in (-10, 0, 10): c.ellipse(24 + dx, 25 + abs(dx) * 0.3, 3, 9, dx * 0.08, rgb); c.disc(24 + dx, 21 + abs(dx) * 0.3, 1.6, WHITE, 0.7)
    elif wid == "lance":     # long bolt with two chevrons (pierce)
        c.ellipse(24, 24, 3, 18, 0, rgb)
        for yy in (12, 32): poly(c, [(14, yy + 5), (24, yy - 2), (34, yy + 5), (24, yy + 2)], WHITE, 0.85)
    else:                    # nova: ring + core (lock-on, splash)
        c.ring(24, 24, 15, 3, rgb); c.disc(24, 24, 7, rgb); c.disc(24, 24, 3.5, WHITE)
    return c.png()

def enemy_shape(c, kind, rgb, cx, cy, s=1.0):
    o = (255, 255, 255)
    if kind == "boss":
        poly(c, [(cx - 34 * s, cy - 10 * s), (cx + 34 * s, cy - 10 * s), (cx + 26 * s, cy + 14 * s), (cx, cy + 30 * s), (cx - 26 * s, cy + 14 * s)], rgb, outline=o)
        c.disc(cx - 14 * s, cy + 2 * s, 5 * s, hex_rgb("#ffcdd2")); c.disc(cx + 14 * s, cy + 2 * s, 5 * s, hex_rgb("#ffcdd2"))
    elif kind == "tank":
        c.rect(cx - 16 * s, cy - 12 * s, 32 * s, 24 * s, rgb); c.rect(cx - 16 * s, cy - 12 * s, 32 * s, 1, o, 0.6); c.rect(cx - 16 * s, cy + 11 * s, 32 * s, 1, o, 0.6)
        c.rect(cx - 16 * s, cy - 12 * s, 1, 24 * s, o, 0.6); c.rect(cx + 15 * s, cy - 12 * s, 1, 24 * s, o, 0.6); c.rect(cx - 10 * s, cy - 6 * s, 20 * s, 12 * s, hex_rgb("#d7ccc8"))
    elif kind == "splitter":
        poly(c, [(cx, cy - 14 * s), (cx + 14 * s, cy), (cx, cy + 14 * s), (cx - 14 * s, cy)], rgb, outline=o); c.line(cx, cy - 14 * s, cx, cy + 14 * s, o, 0.9, 2)
    elif kind == "diver":
        poly(c, [(cx, cy + 12 * s), (cx + 12 * s, cy - 10 * s), (cx, cy - 4 * s), (cx - 12 * s, cy - 10 * s)], rgb, outline=o)
    elif kind == "weaver":
        c.ellipse(cx, cy, 13 * s, 8 * s, 0, rgb)
        for k in range(int(-12 * s), int(13 * s), 3):
            yy = cy - 8 * s * math.sqrt(max(0.0, 1 - (k / s) ** 2 / 169)); c.blend(int(cx + k), int(yy), o, 0.5)
    else:  # scout
        poly(c, [(cx, cy - 10 * s), (cx + 10 * s, cy), (cx, cy + 10 * s), (cx - 10 * s, cy)], rgb, outline=o)
    return c

def enemy_icon(kind, rgb):
    c = Canvas(48, 48); s = 0.55 if kind == "boss" else 1.0
    enemy_shape(c, kind, rgb, 24, 24, s); return c.png()

def ship_png():
    c = Canvas(48, 48); ship_shape(c, 24, 24, 1.4); return c.png()

def item_token(kind, rgb):
    c = Canvas(24, 24); c.disc(12, 12, 9, rgb); c.disc(12, 12, 6, rgb, 0.6); c.rect(11, 8, 2, 8, DARK, 0.9); c.rect(8, 11, 8, 2, DARK, 0.9); return c.png()

def stars():
    c = Canvas(32, 32, BG)
    for (x, y, i) in ((3, 5, 0), (17, 2, 1), (27, 11, 2), (9, 19, 1), (22, 24, 0), (30, 29, 1)): c.rect(x, y, i + 1, i + 1, STAR[i])
    return c.png()

def preview():
    # wave-3 moment: player at (240, 560) with shields, two divers + scouts inbound, pulse bullets in the air, HUD + heat bar
    c = Canvas(480, 640, BG)
    t = _canvas(stars())
    for y in range(0, 640, 32):
        for x in range(0, 480, 32): c.paste(t, x, y)
    # items
    for (x, k) in ((150, "shield"), (330, "score")):
        rgb = dict(ITEMS)[k]; c.disc(x, 420, 9, rgb)
    # enemies
    for (k, x, y) in (("diver", 120, 180), ("diver", 360, 200), ("scout", 200, 120), ("scout", 280, 95), ("tank", 240, 250)):
        rgb = dict(ENEMIES)[k]; enemy_shape(c, k, rgb, x, y, 1.0)
        if k == "tank":
            c.rect(x - 12, y - 16 - 8, 24, 3, (0, 0, 0), 0.5); c.rect(x - 12, y - 16 - 8, 14, 3, hex_rgb("#ef5350"))
    # player bullets (pulse: slim, light blue) and enemy bullets
    for (x, y) in ((240, 500), (240, 440), (240, 380)): c.ellipse(x, y, 2.5, 6, 0, SHIP)
    for (x, y) in ((200, 300), (280, 260), (240, 340)): c.disc(x, y, 4, EBULLET); c.disc(x, y, 2, EBULLET_CORE)
    # player + shield ring
    ship_shape(c, 240, 560, 1.0); c.ring(240, 560, 18, 2, SHIELD, 0.8)
    # HUD: lives (3), shields (1), bombs (2); combo block; heat bar 46 %
    for i in range(3): c.disc(16 + i * 16, 36, 5, LIFE)
    c.disc(90, 36, 5, SHIELD)
    for i in range(2): c.disc(160 + i * 16, 36, 5, BOMB)
    c.rect(W := 240 - 10, 8, 20, 10, hex_rgb("#ffd54f"))
    c.rect(10, 622, 460, 8, HEAT_BG); c.rect(10, 622, int(460 * 0.46), 8, SHIP)
    return c.png()

FILES = {}
for wid, rgb in WEAPONS: FILES[f"weapons/{wid}.png"] = (lambda w=wid, r=rgb: weapon_icon(w, r))
for kind, rgb in ENEMIES: FILES[f"enemies/{kind}.png"] = (lambda k=kind, r=rgb: enemy_icon(k, r))
FILES["ship.png"] = ship_png
for kind, rgb in ITEMS: FILES[f"items/{kind}.png"] = (lambda k=kind, r=rgb: item_token(k, r))
FILES["tiles/stars.png"] = stars
FILES["preview.png"] = preview

def _canvas(data):
    # decode our own PNG (no Pillow): filter 0 rows only, which is what encode_png writes
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, w, h, idat = 8, 0, 0, b""
    while pos < len(data):
        ln = struct.unpack(">I", data[pos:pos + 4])[0]; tag = data[pos + 4:pos + 8]; body = data[pos + 8:pos + 8 + ln]
        if tag == b"IHDR": w, h = struct.unpack(">II", body[:8])
        elif tag == b"IDAT": idat += body
        pos += 12 + ln
    raw = zlib.decompress(idat); stride = w * 4 + 1
    c = Canvas(w, h)
    for y in range(h):
        row = raw[y * stride + 1:(y + 1) * stride]
        for x in range(w): c.px[y][x] = list(row[x * 4:x * 4 + 4])
    return c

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
