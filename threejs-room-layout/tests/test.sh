#!/bin/bash
# Verifier for threejs-room-layout.
# Loads /workspace/app/index.html in a real headless Chromium (file://, no network),
# calls window.__scene_state(), and scores 12 checkpoints with partial credit.
# Fails closed: if the page cannot be loaded or the state hook is missing -> reward 0.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
APP="${WS:-/workspace}/app/index.html"
[ -f "$APP" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing app/index.html"; exit 0; }

python3 - <<'PY'
import json, sys, pathlib, re, os, math

WS = os.environ.get('WS', '/workspace')
reward_path = os.path.join(os.environ.get('LOGS', '/logs/verifier'), 'reward.txt')
def fail(msg):
    print('FAIL-CLOSED:', msg); open(reward_path, 'w').write('0'); sys.exit(0)

app = pathlib.Path(WS) / 'app'
for name in ('index.html', 'layout.js', 'layout_request.js'):
    t = (app / name).read_text(encoding='utf-8', errors='ignore')
    if re.search(r'https?://(?!www\.w3\.org)', t):
        fail(f'{name} references an external URL')

# Expected layout derived from the instruction rules (see instruction.md).
W = D = 10.0
EXP = {
    'desk':  dict(x=-1.0, z=-4.2,  rot=0.0,           w=1.6, h=0.75, d=0.8),
    'chair': dict(x=-1.0, z=-3.0,  rot=math.pi,       w=0.6, h=0.9,  d=0.6),
    'shelf': dict(x=-3.6, z=-2.0,  rot=math.pi / 2,   w=2.4, h=2.0,  d=0.4),
    'sofa':  dict(x=-2.0, z=4.25,  rot=math.pi,       w=2.2, h=0.8,  d=0.9),
}
FIXED = {
    'pillar':   dict(x=-2.0, z=-2.0,  w=0.6, h=3.0, d=0.6),
    'radiator': dict(x=3.0,  z=-4.85, w=1.8, h=0.8, d=0.3),
    'door':     dict(x=4.9,  z=1.0,   w=1.0, h=2.1, d=0.2),
}
EXPECTED_IDS = set(FIXED) | set(EXP)

try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    fail(f'playwright unavailable: {e}')

state = None; err = None
with sync_playwright() as p:
    try:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox'])
    except Exception as e:
        fail(f'chromium launch failed: {e}')
    page = browser.new_page(viewport={'width': 1280, 'height': 800})
    page_errors = []
    page.on('pageerror', lambda e: page_errors.append(str(e)))
    try:
        page.goto('file://' + str(app / 'index.html'), wait_until='load', timeout=15000)
    except Exception as e:
        err = f'page load error: {e}'
    if not err:
        try:
            page.wait_for_function('typeof window.__scene_state === "function"', timeout=5000)
        except Exception:
            err = 'window.__scene_state is not a function within 5s'
    if not err:
        try:
            state = page.evaluate('window.__scene_state()')
        except Exception as e:
            err = f'__scene_state() threw: {e}'
    browser.close()

if err: fail(err)
if not isinstance(state, dict): fail('__scene_state() did not return an object')

checks = []
def ck(name, ok): checks.append((name, bool(ok)))

objs = state.get('objects')
by_id = {}
if isinstance(objs, list):
    for o in objs:
        if isinstance(o, dict) and isinstance(o.get('id'), str):
            by_id[o['id']] = o

def g(o, *path):
    try:
        v = o
        for k in path: v = v[k]
        return float(v)
    except Exception:
        return None
def near(v, t, tol=1e-3): return v is not None and abs(v - t) <= tol
def rotnear(v, t): return near(v, t, 1e-4)
def size_ok(o, e): return near(g(o,'size','w'), e['w']) and near(g(o,'size','h'), e['h']) and near(g(o,'size','d'), e['d'])

ck('1 interface contract: ok:true, objects is a list, skipped is a list',
   state.get('ok') is True and isinstance(objs, list) and isinstance(state.get('skipped'), list))

# fixed furniture: untouched position/size/rotation, y = h/2, and no page errors (data contract)
fixed_ok = not page_errors
for fid, e in FIXED.items():
    o = by_id.get(fid)
    if o is None or o.get('kind') != 'fixed': fixed_ok = False; break
    if not (near(g(o,'position','x'), e['x']) and near(g(o,'position','z'), e['z']) and near(g(o,'position','y'), e['h']/2)
            and size_ok(o, e) and rotnear(g(o,'rotation','y'), 0)): fixed_ok = False; break
ck('2 fixed furniture contract: 3 present, untouched, rotation 0, no page errors', fixed_ok)

# each placed object: position, rotation, size, kind
for i, (oid, e) in enumerate(EXP.items()):
    o = by_id.get(oid)
    ck(f'{3+i} {oid} at ({e["x"]}, {e["z"]}) rot.y={round(e["rot"],4)} size {e["w"]}x{e["h"]}x{e["d"]}',
       o is not None and o.get('kind') == 'placed' and near(g(o,'position','x'), e['x']) and near(g(o,'position','z'), e['z'])
       and rotnear(g(o,'rotation','y'), e['rot']) and size_ok(o, e))

sk = state.get('skipped')
ck('7 skipped == ["i4"]', sk == ['i4'])
ck('8 no extra objects (ids exactly fixed+placed)', set(by_id) == EXPECTED_IDS)

# pairwise non-overlap + in-room for every object
def fp(o):
    w, d = g(o,'size','w'), g(o,'size','d'); x, z = g(o,'position','x'), g(o,'position','z')
    if None in (w, d, x, z): return None
    return (x - w/2, x + w/2, z - d/2, z + d/2)
fps = [fp(by_id[i]) for i in by_id]
no_overlap = all(f is not None for f in fps)
if no_overlap:
    for a in range(len(fps)):
        for b in range(a+1, len(fps)):
            A, B = fps[a], fps[b]
            if min(A[1], B[1]) - max(A[0], B[0]) > 1e-6 and min(A[3], B[3]) - max(A[2], B[2]) > 1e-6:
                no_overlap = False
placed_ids = [i for i in by_id if by_id[i].get('kind') == 'placed']
placed_fps = [fp(by_id[i]) for i in placed_ids]
in_room = len(placed_ids) == len(EXP) and all(f is not None and f[0] >= -W/2 - 1e-6 and f[1] <= W/2 + 1e-6 and f[2] >= -D/2 - 1e-6 and f[3] <= D/2 + 1e-6 for f in placed_fps)
ck('9 all placed objects pairwise non-overlapping', no_overlap and set(by_id) == EXPECTED_IDS)
ck('10 all placed objects inside the room (exactly 4 placed)', in_room)
ck('11 every object y == h/2 (resting on floor)', all(near(g(by_id[i],'position','y'), g(by_id[i],'size','h')/2) for i in by_id) and set(by_id) == EXPECTED_IDS)
ck('12 all rotations are x=0,z=0 (upright)', all(rotnear(g(by_id[i],'rotation','x'), 0) and rotnear(g(by_id[i],'rotation','z'), 0) for i in by_id) and set(by_id) == EXPECTED_IDS)

passed = sum(1 for _, ok in checks if ok)
for n, ok in checks: print(f"  {'PASS' if ok else 'FAIL'} {n}")
if page_errors: print('  page errors:', page_errors[:3])
open(reward_path, 'w').write(str(round(passed / len(checks), 3)))
PY
