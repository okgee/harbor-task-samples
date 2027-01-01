#!/usr/bin/env python3
"""Generate every PNG in assets/ for Rhythm Pulse from code. No downloaded or traced art.

    python tools/gen_assets.py            # writes assets/*.png and prints the SHA-256 table
    python tools/gen_assets.py --check     # re-generate in memory and compare hashes with the files on disk

Outputs (all deterministic, RGBA, no metadata):
  notes/tap-<lane>.png      4 tap tiles, 80x32 (rounded, lane colour, highlight bar) — what app/main.js draws for a tap
  notes/hold-bar-<lane>.png 4 hold bars, 36x160 (semi-transparent lane colour) — the hold body in app/main.js
  notes/hold-cap-<lane>.png 4 hold end caps, 36x12
  receptors/receptor-<lane>.png  4 receptors, 80x60 (rounded outline, 22% lane tint)
  judges/perfect|great|good|miss.png  4 judgement badges, 96x32 (colour-coded: amber / blue / green / red)
  tiles/beats.png           beat-line tile, 400x32 (strong line every 4 beats, weak line otherwise)
  preview.png               a typical screen as app/main.js lays it out (480x640): lanes, receptors, taps, a hold, HUD

The build (app/main.js) draws everything with Canvas 2D and loads no images; these files are the design sketch
behind it. Colours are the ones app/main.js draws with so a reader can match sketch to screen. Text is not
rendered (no font dependency): HUD numbers appear as bars / blocks only.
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
    def rect(self, x0, y0, w, h, rgb, a=1.0):
        x0, y0, w, h = int(x0), int(y0), int(w), int(h)
        for y in range(max(0, y0), min(self.h, y0 + h)):
            for x in range(max(0, x0), min(self.w, x0 + w)): self.blend(x, y, rgb, a)
    def round_rect(self, x0, y0, w, h, r, rgb, a=1.0, fill=True):
        for y in range(max(0, int(y0)), min(self.h, int(y0 + h))):
            for x in range(max(0, int(x0)), min(self.w, int(x0 + w))):
                dx = max(x0 + r - x - 0.5, x + 0.5 - (x0 + w - r), 0); dy = max(y0 + r - y - 0.5, y + 0.5 - (y0 + h - r), 0)
                d = math.hypot(dx, dy)
                if (d <= r) if fill else (r - 2 <= d <= r and (dx > 0 or dy > 0) or (r - 2 <= abs((x + 0.5) - (x0 + w / 2)) + 0 <= 0)):
                    self.blend(x, y, rgb, a)
    def outline(self, x0, y0, w, h, r, rgb, a=1.0, t=2):
        # rounded outline of thickness t: fill the outer rounded rect, then "carve" by drawing the inner one with a=0
        outer = Canvas(self.w, self.h); outer.round_rect(x0, y0, w, h, r, rgb, a)
        inner = Canvas(self.w, self.h); inner.round_rect(x0 + t, y0 + t, w - 2 * t, h - 2 * t, max(0, r - t), rgb, 1.0)
        for y in range(self.h):
            for x in range(self.w):
                if outer.px[y][x][3] > 0 and inner.px[y][x][3] == 0: self.blend(x, y, rgb, a)
    def disc(self, cx, cy, r, rgb, a=1.0, soft=1.0):
        for y in range(max(0, int(cy - r - 1)), min(self.h, int(cy + r + 2))):
            for x in range(max(0, int(cx - r - 1)), min(self.w, int(cx + r + 2))):
                d = math.hypot(x + 0.5 - cx, y + 0.5 - cy)
                if d <= r: self.blend(x, y, rgb, a)
                elif d <= r + soft: self.blend(x, y, rgb, a * (1 - (d - r) / soft))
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
BG = hex_rgb("#101418"); LANE = [hex_rgb("#ef5350"), hex_rgb("#ffb74d"), hex_rgb("#66bb6a"), hex_rgb("#42a5f5")]
LINE = (255, 255, 255); BEAT_STRONG = (255, 255, 255); BEAT_WEAK = (255, 255, 255)
JUDGE_COL = {"perfect": hex_rgb("#ffd54f"), "great": hex_rgb("#4fc3f7"), "good": hex_rgb("#81c784"), "miss": hex_rgb("#ef5350")}
HP_BG = hex_rgb("#263238"); HP_GREEN = hex_rgb("#66bb6a"); WHITE = (236, 239, 241); GREY = (144, 164, 174); DARK = (16, 20, 24)

# ---- chart timing for the preview (copied from app/engine.js CHARTS.normal) ----
BPM = 128; SPB = 60 / BPM; SCROLL = 420; HIT_Y = 560; LANE_W = 100; LANE_X0 = 40

def tap(lane):
    c = Canvas(80, 32); c.round_rect(0, 0, 80, 32, 8, LANE[lane]); c.round_rect(6, 6, 48, 8, 4, (255, 255, 255), 0.25); return c.png()
def hold_bar(lane):
    c = Canvas(36, 160); c.rect(0, 0, 36, 160, LANE[lane], 0.55); return c.png()
def hold_cap(lane):
    c = Canvas(36, 12); c.rect(0, 0, 36, 12, LANE[lane]); return c.png()
def receptor(lane):
    c = Canvas(80, 60); c.round_rect(0, 0, 80, 60, 10, LANE[lane], 0.22); c.outline(0, 0, 80, 60, 10, LANE[lane], 0.6, 2); return c.png()
def badge(kind):
    c = Canvas(96, 32); col = JUDGE_COL[kind]
    c.round_rect(0, 0, 96, 32, 8, col, 0.18)
    cx = 16
    if kind == "perfect":   # diamond
        pts = [(16, 4), (28, 16), (16, 28), (4, 16)]
        for i in range(4):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % 4]; c.line(ax, ay, bx, by, col, 1, 2)
        c.disc(16, 16, 4, col)
    elif kind == "great":   # circle
        for y in range(32):
            for x in range(32):
                d = math.hypot(x + 0.5 - 16, y + 0.5 - 16)
                if 9 <= d <= 11: c.blend(x, y, col, 1)
    elif kind == "good":    # triangle
        pts = [(16, 5), (27, 27), (5, 27)]
        for i in range(3):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % 3]; c.line(ax, ay, bx, by, col, 1, 2)
    else:                   # miss: X
        c.line(7, 7, 25, 25, col, 1, 3); c.line(25, 7, 7, 25, col, 1, 3)
    # colour-coded bar on the right (text is not rendered)
    c.rect(36, 12, 52, 8, col, 0.9 if kind == "perfect" else 0.7)
    return c.png()
def beats():
    c = Canvas(400, 32); c.rect(0, 0, 400, 2, BEAT_STRONG, 0.14); c.rect(0, 17, 400, 1, BEAT_WEAK, 0.05); return c.png()
def preview():
    c = Canvas(480, 640, (BG[0], BG[1], BG[2], 255)); t = 4 * SPB   # game time in the preview: exactly on beat 4 (1.875 s)
    for l in range(4):
        c.rect(LANE_X0 + l * LANE_W, 0, LANE_W, 640, (255, 255, 255), 0.02 if l != 1 else 0.08)   # lane 1 is pressed in the preview
        c.rect(LANE_X0 + l * LANE_W, 0, 1, 640, (255, 255, 255), 0.06)
    for b in range(0, 12):
        y = HIT_Y - (b * SPB - t) * SCROLL
        if 0 <= y < 640: c.rect(LANE_X0, y, 400, 2 if b % 4 == 0 else 1, (255, 255, 255), 0.14 if b % 4 == 0 else 0.05)
    # hold on lane 1 starting at beat 4 (len 1.5): head exactly on the hit line (just judged), body up to its end at beat 5.5
    head_y = HIT_Y - (4 * SPB - t) * SCROLL; end_y = HIT_Y - (5.5 * SPB - t) * SCROLL
    c.rect(LANE_X0 + 1 * LANE_W + 10 + 22, end_y - 6, LANE_W - 64, head_y - end_y + 6, LANE[1], 0.55); c.rect(LANE_X0 + 1 * LANE_W + 10 + 22, end_y - 6, LANE_W - 64, 12, LANE[1])
    # taps: beat 4 lane 3 (a jump with the hold head), beat 6 lanes 0 / 2, beat 6.5 lanes 1 / 3
    for lane, beat in ((3, 4), (0, 6), (2, 6), (1, 6.5), (3, 6.5)):
        y = HIT_Y - (beat * SPB - t) * SCROLL
        if -32 < y < 640:
            c.round_rect(LANE_X0 + lane * LANE_W + 10, y - 16, LANE_W - 20, 32, 8, LANE[lane]); c.round_rect(LANE_X0 + lane * LANE_W + 16, y - 10, LANE_W - 32, 8, 4, (255, 255, 255), 0.25)
    c.round_rect(LANE_X0 + 1 * LANE_W + 10, HIT_Y - 16, LANE_W - 20, 32, 8, LANE[1])   # the held head sits on the line
    c.rect(LANE_X0, HIT_Y - 2, 400, 4, (255, 255, 255), 0.85)
    for l in range(4):
        x = LANE_X0 + l * LANE_W + 10; c.round_rect(x, HIT_Y - 30, LANE_W - 20, 60, 10, LANE[l], 0.35 if l == 1 else 0.22); c.outline(x, HIT_Y - 30, LANE_W - 20, 60, 10, LANE[l], 1.0 if l == 1 else 0.6, 2)
    # popups: PERFECT over lane 1 (gold diamond — the hold head just judged), GOOD over lane 3 (green triangle — the jump partner a little late)
    c.disc(LANE_X0 + 1 * LANE_W + 50, HIT_Y - 70, 9, JUDGE_COL["perfect"]); c.disc(LANE_X0 + 1 * LANE_W + 50, HIT_Y - 70, 5, DARK)
    for i in range(3): (lambda a, b: c.line(a[0], a[1], b[0], b[1], JUDGE_COL["good"], 1, 2))(*[((LANE_X0 + 3 * LANE_W + 50, HIT_Y - 78), (LANE_X0 + 3 * LANE_W + 58, HIT_Y - 62)), ((LANE_X0 + 3 * LANE_W + 58, HIT_Y - 62), (LANE_X0 + 3 * LANE_W + 42, HIT_Y - 62)), ((LANE_X0 + 3 * LANE_W + 42, HIT_Y - 62), (LANE_X0 + 3 * LANE_W + 50, HIT_Y - 78))][i])
    # HUD: score blocks (7 digits), combo block, chart line, offset line, HP bar
    for i in range(7): c.rect(14 + i * 14, 14, 10, 16, WHITE if i >= 4 else (69, 90, 100))
    c.rect(400, 14, 66, 16, (255, 213, 79))        # combo (gold when >= 10)
    c.rect(14, 40, 150, 8, GREY); c.rect(14, 56, 110, 8, GREY)
    c.rect(14, 74, 120, 8, HP_BG); c.rect(14, 74, 96, 8, HP_GREEN)
    return c.png()

FILES = {
    **{f"notes/tap-{l}.png": (lambda l=l: tap(l)) for l in range(4)},
    **{f"notes/hold-bar-{l}.png": (lambda l=l: hold_bar(l)) for l in range(4)},
    **{f"notes/hold-cap-{l}.png": (lambda l=l: hold_cap(l)) for l in range(4)},
    **{f"receptors/receptor-{l}.png": (lambda l=l: receptor(l)) for l in range(4)},
    **{f"judges/{k}.png": (lambda k=k: badge(k)) for k in ("perfect", "great", "good", "miss")},
    "tiles/beats.png": beats,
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
