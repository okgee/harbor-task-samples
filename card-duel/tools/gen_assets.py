#!/usr/bin/env python3
"""Generate every PNG in assets/ for Garden Duel from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  cards/<id>.png        14 card sketches, 128x176 (cost gem, art window, type strip, stats) — one per CARDS entry
  heroes/you.png heroes/garden-ai.png   hero portraits, 96x96
  tiles/felt.png        board felt tile, 32x32 (checker)
  preview.png           a typical mid-game board as app/main.js lays it out (640x480)

The build (app/main.js) draws everything with Canvas 2D and loads no images; these files are the design sketch
behind it. Colours are the ones app/main.js draws with so a reader can match sketch to screen.
Text is not rendered (no font dependency): the stats window shows the same shapes / numbers only as blocks.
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

# ---- palette (identical to app/main.js) ----
BG = hex_rgb("#1b2430")
CARD_COLORS = {"unit": hex_rgb("#2e5d3a"), "spell": hex_rgb("#4a3a7a")}
CARD_BORDER = hex_rgb("#cfd8dc"); COST_GEM = hex_rgb("#90caf9"); COST_TEXT = hex_rgb("#0b1a2a")
ART_BG_UNIT = hex_rgb("#1f3d28"); ART_BG_SPELL = hex_rgb("#2d2450")
ATK = hex_rgb("#ffcc80"); HP = hex_rgb("#ef9a9a"); TAUNT_GOLD = hex_rgb("#ffd54f"); CHARGE_ORANGE = hex_rgb("#ff8a65")
SPELL_GLYPH = hex_rgb("#ce93d8")
WHITE, DARK, INK = (255, 255, 255), (20, 24, 32), (12, 18, 28)
FELT_PLAYER = hex_rgb("#1f4a2a"); FELT_AI = hex_rgb("#4a1f2a")
HERO_PLAYER = hex_rgb("#154a3a"); HERO_AI = hex_rgb("#4a1518")
LEAF = hex_rgb("#66bb6a"); LEAF_DARK = hex_rgb("#2e7d32"); STEM = hex_rgb("#8d6e63"); PETAL = hex_rgb("#ef5350"); PETAL_LIGHT = hex_rgb("#ffcdd2")
BEE_YELLOW = hex_rgb("#fdd835"); BEE_STRIPE = hex_rgb("#4e342e"); SPARK = hex_rgb("#fff176"); BOLT = hex_rgb("#b39ddb"); DEW = hex_rgb("#80deea")
SOIL = hex_rgb("#6d4c41"); GRAIN = hex_rgb("#d7a86e")

# ---- the card table (copied from app/engine.js; sync_oracle.py keeps engine and starter in step, this mirrors names) ----
CARDS = [
    ("sprout", "unit", 1, 1, 2, ""), ("thornling", "unit", 2, 2, 3, ""), ("bumblebee", "unit", 2, 3, 1, "charge"),
    ("hedge-guardian", "unit", 3, 2, 5, "taunt"), ("seed-pod", "unit", 2, 0, 3, "taunt"), ("wisp-mother", "unit", 3, 2, 2, ""),
    ("rose-knight", "unit", 4, 4, 4, ""), ("oak-elder", "unit", 5, 4, 6, ""),
    ("spark", "spell", 1, 0, 0, ""), ("lightning", "spell", 3, 0, 0, ""), ("dew", "spell", 2, 0, 0, ""), ("fertilizer", "spell", 2, 0, 0, ""),
    ("prune", "spell", 1, 0, 0, ""), ("harvest", "spell", 3, 0, 0, ""),
]

def rr(c, x, y, w, h, r, rgb, a=1.0): c.round_rect(x, y, w, h, r, rgb, a)

# ---- tiny 5x7 pixel digit font so the stat windows are legible without a system font ----
DIGITS = {"0": ["111", "101", "101", "101", "111"], "1": ["010", "110", "010", "010", "111"], "2": ["111", "001", "111", "100", "111"],
          "3": ["111", "001", "111", "001", "111"], "4": ["101", "101", "111", "001", "001"], "5": ["111", "100", "111", "001", "111"],
          "6": ["111", "100", "111", "101", "111"], "7": ["111", "001", "010", "010", "010"], "8": ["111", "101", "111", "101", "111"],
          "9": ["111", "101", "111", "001", "111"]}
def text(c, s, x, y, rgb, scale=2):
    for ch in s:
        g = DIGITS.get(ch)
        if g:
            for j, row in enumerate(g):
                for i, v in enumerate(row):
                    if v == "1": c.rect(x + i * scale, y + j * scale, scale, scale, rgb)
        x += 4 * scale

# ---- card art (one small pictogram per card id, drawn into a 112x80 window at (8, 30)) ----
def art(c, cid):
    cx, cy = 64, 70
    if cid == "sprout":
        c.rect(cx - 1, cy - 4, 3, 22, STEM); c.ellipse(cx - 10, cy - 6, 10, 5, -0.6, LEAF); c.ellipse(cx + 10, cy - 2, 10, 5, 0.6, LEAF_DARK); c.disc(cx, cy + 20, 14, SOIL, 0.9)
    elif cid == "thornling":
        c.disc(cx, cy + 4, 18, hex_rgb("#43a047")); c.disc(cx, cy + 4, 12, hex_rgb("#7cb342"))
        for a in range(0, 360, 60): c.line(cx, cy + 4, cx + 22 * math.cos(math.radians(a)), cy + 4 + 22 * math.sin(math.radians(a)), hex_rgb("#1b5e20"), 1, 3)
        c.disc(cx - 5, cy, 2.5, WHITE); c.disc(cx + 5, cy, 2.5, WHITE); c.disc(cx - 5, cy, 1.2, INK); c.disc(cx + 5, cy, 1.2, INK)
    elif cid == "bumblebee":
        c.ellipse(cx, cy + 4, 18, 12, 0, BEE_YELLOW)
        for dx in (-8, 0, 8): c.rect(cx + dx - 2, cy - 6, 4, 22, BEE_STRIPE)
        c.ellipse(cx - 10, cy - 10, 10, 5, -0.5, WHITE, 0.75); c.ellipse(cx + 10, cy - 10, 10, 5, 0.5, WHITE, 0.75)
        c.disc(cx - 15, cy + 2, 2.5, INK); c.disc(cx + 15, cy + 2, 2.5, INK)
    elif cid == "hedge-guardian":
        rr(c, cx - 26, cy - 18, 52, 44, 10, LEAF_DARK); rr(c, cx - 20, cy - 12, 40, 32, 8, LEAF)
        c.disc(cx - 8, cy - 2, 3, WHITE); c.disc(cx + 8, cy - 2, 3, WHITE); c.disc(cx - 8, cy - 2, 1.5, INK); c.disc(cx + 8, cy - 2, 1.5, INK)
        c.rect(cx - 6, cy + 8, 12, 3, INK)
    elif cid == "seed-pod":
        c.ellipse(cx, cy + 4, 20, 26, 0, LEAF_DARK); c.ellipse(cx, cy + 4, 14, 20, 0, hex_rgb("#558b2f"))
        for (dx, dy) in ((-5, -6), (5, -2), (-4, 8), (5, 10)): c.disc(cx + dx, cy + dy, 3, GRAIN)
        c.rect(cx - 1, cy - 28, 3, 8, STEM)
    elif cid == "wisp-mother":
        c.disc(cx, cy + 2, 16, hex_rgb("#b3e5fc"), 0.85); c.disc(cx - 6, cy - 4, 4, WHITE); c.disc(cx + 6, cy - 4, 4, WHITE)
        c.disc(cx - 6, cy - 4, 2, hex_rgb("#4fc3f7")); c.disc(cx + 6, cy - 4, 2, hex_rgb("#4fc3f7"))
        for (dx, dy, r) in ((-22, -14, 4), (20, -18, 3), (26, 6, 3.5), (-24, 10, 3)): c.disc(cx + dx, cy + dy, r, hex_rgb("#e1f5fe"), 0.9)
    elif cid == "rose-knight":
        # a rose bloom on a shield (petal = knight's crest) with a sword behind it
        c.line(cx + 14, cy - 30, cx - 6, cy + 6, hex_rgb("#bdbdbd"), 1, 4); c.rect(cx + 4, cy - 14, 14, 3, hex_rgb("#757575"))   # sword + cross-guard
        pts = [(cx - 24, cy - 14), (cx + 4, cy - 14), (cx + 4, cy + 10), (cx - 10, cy + 26), (cx - 24, cy + 10)]
        for i in range(len(pts) - 1): c.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], hex_rgb("#fafafa"), 1, 2)
        for dy in range(-14, 28):
            for dx in range(-26, 8):
                px, py = cx + dx, cy + dy
                if px > cx - 23 and px < cx + 3 and py < cy + 9 - max(0, px - (cx - 10)) and py > cy - 13: c.rect(px, py, 1, 1, hex_rgb("#37474f"))
        c.disc(cx - 10, cy - 2, 11, PETAL); c.disc(cx - 14, cy - 6, 6, PETAL_LIGHT); c.disc(cx - 6, cy + 2, 6, hex_rgb("#c62828")); c.disc(cx - 10, cy - 2, 3, hex_rgb("#b71c1c"))
    elif cid == "oak-elder":
        c.rect(cx - 6, cy, 12, 26, STEM); c.rect(cx - 20, cy + 6, 14, 4, STEM); c.rect(cx + 6, cy + 10, 14, 4, STEM)
        c.disc(cx, cy - 12, 24, LEAF_DARK); c.disc(cx - 14, cy - 2, 14, LEAF); c.disc(cx + 14, cy - 2, 14, LEAF); c.disc(cx, cy - 20, 14, LEAF)
        c.disc(cx - 6, cy + 6, 2, INK); c.disc(cx + 6, cy + 6, 2, INK)
    elif cid == "spark":
        for a in range(0, 360, 45): c.line(cx, cy, cx + 26 * math.cos(math.radians(a)), cy + 26 * math.sin(math.radians(a)), SPARK, 0.9, 3)
        c.disc(cx, cy, 10, SPARK); c.disc(cx, cy, 5, WHITE)
    elif cid == "lightning":
        pts = [(cx + 4, cy - 28), (cx - 12, cy + 2), (cx - 1, cy + 2), (cx - 8, cy + 30), (cx + 14, cy - 4), (cx + 2, cy - 4)]
        for i in range(len(pts)):
            x0, y0 = pts[i]; x1, y1 = pts[(i + 1) % len(pts)]; c.line(x0, y0, x1, y1, BOLT, 1, 2)
        for dy in range(-26, 28, 2):
            for dx in range(-16, 18):
                px, py = cx + dx, cy + dy
                inside = False; j = len(pts) - 1
                for i in range(len(pts)):
                    xi, yi = pts[i]; xj, yj = pts[j]
                    if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / (yj - yi + 1e-9) + xi): inside = not inside
                    j = i
                if inside: c.rect(px, py, 1, 1, BOLT)
    elif cid == "dew":
        c.disc(cx, cy + 8, 18, DEW, 0.9); c.disc(cx, cy - 8, 10, DEW, 0.9); c.ellipse(cx, cy - 4, 12, 16, 0, DEW, 0.6)
        c.disc(cx - 6, cy + 4, 4, WHITE, 0.8)
    elif cid == "fertilizer":
        rr(c, cx - 14, cy - 10, 28, 36, 5, hex_rgb("#8d6e63")); rr(c, cx - 10, cy - 22, 20, 14, 3, hex_rgb("#a1887f"))
        c.rect(cx - 8, cy + 2, 16, 10, WHITE, 0.85); c.rect(cx - 1, cy - 4, 3, 18, LEAF); c.ellipse(cx - 6, cy - 2, 6, 3, -0.6, LEAF); c.ellipse(cx + 6, cy + 0, 6, 3, 0.6, LEAF_DARK)
    elif cid == "prune":
        c.line(cx - 20, cy + 20, cx + 4, cy - 6, hex_rgb("#9e9e9e"), 1, 4); c.line(cx + 20, cy + 20, cx - 4, cy - 6, hex_rgb("#9e9e9e"), 1, 4)
        c.ring(cx - 22, cy + 24, 6, 2, hex_rgb("#ef6c00")); c.ring(cx + 22, cy + 24, 6, 2, hex_rgb("#ef6c00"))
        c.disc(cx, cy - 12, 3, hex_rgb("#e0e0e0")); c.ellipse(cx + 12, cy - 18, 8, 4, 0.5, LEAF)
    elif cid == "harvest":
        c.rect(cx - 28, cy + 6, 56, 16, hex_rgb("#bf8f30")); c.rect(cx - 28, cy + 6, 56, 4, hex_rgb("#8d6e63"))
        for dx in range(-20, 24, 8): c.line(cx + dx, cy + 6, cx + dx, cy - 16, GRAIN, 1, 2); c.disc(cx + dx, cy - 18, 3.5, GRAIN); c.disc(cx + dx, cy - 12, 3, GRAIN)

def card(cid, ctype, cost, atk, hp, flag):
    W, H = 128, 176
    c = Canvas(W, H)
    rr(c, 0, 0, W, H, 10, CARD_BORDER); rr(c, 4, 4, W - 8, H - 8, 8, CARD_COLORS[ctype])
    # art window
    rr(c, 8, 28, 112, 84, 6, ART_BG_UNIT if ctype == "unit" else ART_BG_SPELL)
    art(c, cid)
    # cost gem
    c.disc(20, 20, 15, COST_GEM); c.disc(20, 20, 15, WHITE, 0.0); text(c, str(cost), 14 if cost < 10 else 8, 14, COST_TEXT, 3)
    # type strip
    c.rect(8, 116, 112, 14, DARK, 0.55)
    c.rect(14, 121, 14, 4, WHITE, 0.85); c.rect(32, 121, 10, 4, WHITE, 0.6)   # "unit"/"spell" as two bars
    # flag tag
    if flag == "taunt": rr(c, 8, 134, 112, 14, 4, TAUNT_GOLD, 0.85); c.rect(16, 139, 20, 6, INK); c.rect(40, 139, 10, 6, INK)
    if flag == "charge": rr(c, 8, 134, 112, 14, 4, CHARGE_ORANGE, 0.85); c.rect(16, 139, 24, 6, INK); c.rect(44, 139, 12, 6, INK)
    if ctype == "unit":
        # attack (left) and health (right) badges with the numbers in the pixel font
        c.disc(24, 158, 14, DARK); c.disc(104, 158, 14, DARK)
        text(c, str(atk), 12 if atk < 10 else 4, 152, ATK, 3); text(c, str(hp), 92 if hp < 10 else 84, 152, HP, 3)
    else:
        c.disc(64, 158, 14, DARK); c.rect(56, 150, 16, 16, SPELL_GLYPH, 0.9); c.rect(60, 154, 8, 8, DARK)
    return c.png()

def hero(kind):
    c = Canvas(96, 96, HERO_PLAYER if kind == "you" else HERO_AI)
    rr(c, 0, 0, 96, 96, 14, HERO_PLAYER if kind == "you" else HERO_AI)
    cx, cy = 48, 44
    if kind == "you":
        c.disc(cx, cy, 24, hex_rgb("#ffcc80")); c.disc(cx, cy - 10, 22, hex_rgb("#5d4037"))   # face + hair
        c.rect(cx - 26, cy + 20, 52, 26, hex_rgb("#2e7d32")); c.disc(cx - 8, cy + 2, 3, INK); c.disc(cx + 8, cy + 2, 3, INK); c.rect(cx - 8, cy + 12, 16, 3, hex_rgb("#6d4c41"))
        c.ellipse(cx + 26, cy + 24, 10, 16, 0.4, LEAF)   # a leaf on the shoulder
    else:
        c.disc(cx, cy, 26, hex_rgb("#4a148c")); c.ring(cx, cy, 22, 3, hex_rgb("#ce93d8"), 0.9)
        c.disc(cx - 9, cy - 2, 5, hex_rgb("#e1bee7")); c.disc(cx + 9, cy - 2, 5, hex_rgb("#e1bee7")); c.disc(cx - 9, cy - 2, 2.5, WHITE); c.disc(cx + 9, cy - 2, 2.5, WHITE)
        for a in range(0, 360, 60): c.disc(cx + 30 * math.cos(math.radians(a)), cy + 30 * math.sin(math.radians(a)), 4, hex_rgb("#ce93d8"), 0.8)
    c.rect(12, 78, 72, 12, DARK, 0.6); c.rect(16, 82, 20, 4, WHITE, 0.9); c.rect(40, 82, 10, 4, WHITE, 0.6)
    return c.png()

def felt():
    c = Canvas(32, 32, hex_rgb("#2f6b3a"))
    for y in range(32):
        for x in range(32):
            v = ((x * 7 + y * 13) % 11) - 5
            c.rect(x, y, 1, 1, (47 + v, 107 + v, 58 + v))
    return c.png()

def unit_tile(side, atk, hp, sleeping):
    c = Canvas(56, 72, FELT_PLAYER if side == "player" else FELT_AI); rr(c, 0, 0, 56, 72, 6, FELT_PLAYER if side == "player" else FELT_AI)
    if sleeping: c.rect(0, 0, 56, 72, DARK, 0.35)
    c.disc(28, 30, 16, LEAF_DARK if side == "player" else hex_rgb("#7b1fa2")); c.disc(24, 26, 4, WHITE); c.disc(32, 26, 4, WHITE)
    text(c, str(atk), 4, 58, ATK, 2); text(c, str(hp), 44 - (0 if hp < 10 else 8), 58, HP, 2)
    return c.png()

def preview():
    # reproduces app/main.js layout: 640x480, ai hero (16,62), player hero (16,262), ai row y=62, player row y=262,
    # hand at the bottom (64x88 cards), end-turn button (554,206), deck labels at (32,180)/(32,226)
    W, H = 640, 480
    c = Canvas(W, H, BG)
    # felt
    tile = _canvas(felt())
    for y in range(56, 346, 32):
        for x in range(104, W - 8, 32): c.paste(tile, x, y)
    c.rect(104, 56, W - 112, 290, hex_rgb("#2f6b3a"), 0.35)
    # heroes
    c.paste(_canvas(hero("garden-ai")), 16, 62); c.paste(_canvas(hero("you")), 16, 262)
    # ai board: hedge-guardian (taunt) + wisp-mother; player board: sprout (sleeping) + thornling
    c.paste(_canvas(unit_tile("ai", 2, 5, False)), 230, 62); c.paste(_canvas(unit_tile("ai", 2, 2, False)), 294, 62)
    c.paste(_canvas(unit_tile("player", 1, 2, True)), 230, 262); c.paste(_canvas(unit_tile("player", 2, 3, False)), 294, 262)
    # hand: 5 cards, 64x88 (half-size sketches) — oak-elder, lightning, dew, bumblebee, sprout
    hand = ["oak-elder", "lightning", "dew", "bumblebee", "sprout"]
    for i, cid in enumerate(hand):
        spec = next(x for x in CARDS if x[0] == cid)
        full = _canvas(card(*spec)); small = Canvas(64, 88)
        for y in range(88):
            for x in range(64):
                p = full.px[y * 2][x * 2]; small.px[y][x] = list(p)
        c.paste(small, 120 + i * 84, 384)
    # end-turn button
    rr(c, W - 86, 206, 72, 32, 6, hex_rgb("#c62828")); c.rect(W - 70, 220, 40, 4, WHITE)
    # deck labels as bars
    c.rect(32, 176, 30, 6, WHITE, 0.9); c.rect(32, 222, 30, 6, WHITE, 0.9)
    return c.png()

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

FILES = {}
for spec in CARDS: FILES[f"cards/{spec[0]}.png"] = (lambda s=spec: card(*s))
FILES["heroes/you.png"] = lambda: hero("you"); FILES["heroes/garden-ai.png"] = lambda: hero("garden-ai")
FILES["tiles/felt.png"] = felt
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
