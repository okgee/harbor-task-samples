#!/bin/bash
# Verifier for threejs-block-stacker.
# Loads /workspace/app/index.html in a real headless Chromium (file://, no network),
# calls window.__scene_state(), and scores 9 checkpoints with partial credit.
# Fails closed: if the page cannot be loaded or the state hook is missing -> reward 0.
set -e
LOGS_DIR="${LOGS:-/logs/verifier}"
mkdir -p "$LOGS_DIR"
APP="${WS:-/workspace}/app/index.html"
[ -f "$APP" ] || { echo 0 > "$LOGS_DIR/reward.txt"; echo "missing app/index.html"; exit 0; }

python3 - <<'PY'
import json, sys, pathlib, re, os

WS = os.environ.get('WS', '/workspace')
reward_path = os.path.join(os.environ.get('LOGS', '/logs/verifier'), 'reward.txt')
def fail(msg):
    print('FAIL-CLOSED:', msg); open(reward_path, 'w').write('0'); sys.exit(0)

# Guard: three.min.js and index.html must be untouched (agent may only edit stacker.js).
app = pathlib.Path(WS) / 'app'
idx = (app / 'index.html').read_text(encoding='utf-8', errors='ignore')
if 'cdn.' in idx or 'unpkg' in idx or 'jsdelivr' in idx or 'https://' in idx.replace('http://www.w3.org', ''):
    fail('index.html references an external URL')
stacker = (app / 'stacker.js').read_text(encoding='utf-8', errors='ignore')
if re.search(r'https?://(?!www\.w3\.org)', stacker):
    fail('stacker.js references an external URL')

try:
    from playwright.sync_api import sync_playwright
except Exception as e:
    fail(f'playwright unavailable: {e}')

state = None
err = None
with sync_playwright() as p:
    try:
        browser = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-sandbox', '--no-sandbox'])
    except Exception as e:
        fail(f'chromium launch failed: {e}')
    page = browser.new_page(viewport={'width': 1280, 'height': 800})
    console_errors = []
    page.on('pageerror', lambda e: console_errors.append(str(e)))
    page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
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

if err:
    fail(err)
if not isinstance(state, dict):
    fail('__scene_state() did not return an object')

checks = []
def ck(name, ok): checks.append((name, bool(ok)))

objs = state.get('objects')
by_id = {}
if isinstance(objs, list):
    for o in objs:
        if isinstance(o, dict) and isinstance(o.get('id'), str):
            by_id[o['id']] = o
ids = {'red', 'green', 'blue', 'yellow', 'purple'}
# Checkpoint 1 is the interface contract; everything else scores the layout, so a
# do-nothing attempt earns at most 1/13.
ck('1 interface contract: ok:true, exactly 5 objects, all five ids', state.get('ok') is True and isinstance(objs, list) and len(objs) == 5 and set(by_id) == ids)

TOL = 0.01
complete = set(by_id) == ids
def pos(o, k):
    try: return float(o['position'][k])
    except Exception: return None
def rot(o, k):
    try: return float(o['rotation'][k])
    except Exception: return None
def near(v, t): return v is not None and abs(v - t) <= TOL

order = [('red', 0.5), ('green', 1.5), ('blue', 2.5), ('yellow', 3.5), ('purple', 4.5)]
for i, (cid, y) in enumerate(order):
    o = by_id.get(cid, {})
    # Each cube must be: on the origin axis, upright, at its exact height, with color == id.
    ck(f'{2+i} {cid} at (0, {y}, 0), rotation 0, color matches',
       complete and near(pos(o, 'x'), 0) and near(pos(o, 'y'), y) and near(pos(o, 'z'), 0)
       and near(rot(o, 'x'), 0) and near(rot(o, 'y'), 0) and near(rot(o, 'z'), 0)
       and o.get('color') == cid)

# Tower-level checks: all five heights distinct and form the exact 0.5..4.5 ladder; no cube below ground.
ys = [pos(by_id[i], 'y') for i in ids if i in by_id]
ck('7 five heights form the 0.5/1.5/2.5/3.5/4.5 ladder', complete and all(v is not None for v in ys) and sorted(round(v, 2) for v in ys) == [0.5, 1.5, 2.5, 3.5, 4.5])
ck('8 every cube at x=0 and z=0 (tower centred on origin)', complete and all(near(pos(by_id[i], 'x'), 0) and near(pos(by_id[i], 'z'), 0) for i in ids))
ck('9 tower footprint: base on ground (red y=0.5) and top at y=4.5 (purple)', complete and near(pos(by_id['red'], 'y'), 0.5) and near(pos(by_id['purple'], 'y'), 4.5))

passed = sum(1 for _, ok in checks if ok)
for n, ok in checks: print(f"  {'PASS' if ok else 'FAIL'} {n}")
if console_errors: print('  page errors:', console_errors[:3])
open(reward_path, 'w').write(str(round(passed / len(checks), 3)))
PY
