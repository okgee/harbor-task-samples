#!/bin/bash
# Verifier for threejs-dungeon-run.
# Loads /workspace/app/index.html in a real headless Chromium (file://, no network) and AUTO-PLAYS it:
#   - real keyboard events for the input-mapping checks,
#   - window.__step(dt, keys) for deterministic navigation / collision / timer checks.
# Scores 16 checkpoints with partial credit. Fails closed (reward 0) if the page cannot load,
# the state hook is missing, or any file references an external URL.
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
for name in ('index.html', 'game.js', 'levels.js'):
    t = (app / name).read_text(encoding='utf-8', errors='ignore')
    if re.search(r'https?://(?!www\.w3\.org)', t):
        fail(f'{name} references an external URL')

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
            page.wait_for_function('typeof window.__game_state === "function"', timeout=5000)
        except Exception:
            err = 'window.__game_state is not a function within 5s'
    if not err:
        has_step = page.evaluate('typeof window.__step === "function"')
        if not has_step:
            err = 'window.__step is not a function (required for deterministic auto-play)'

    def S(): return page.evaluate('window.__game_state()')
    def step(dt, keys): return page.evaluate('([dt, keys]) => window.__step(dt, keys)', [dt, keys])

    checks = []
    def ck(name, ok): checks.append((name, bool(ok)))

    if not err:
        try:
            s0 = S()
        except Exception as e:
            err = f'__game_state() threw: {e}'
    if err: fail(err)

    # ---- 1. interface contract ----
    ent_ok = isinstance(s0.get('entities'), list) and all(isinstance(e, dict) and 'id' in e and 'kind' in e and 'x' in e and 'z' in e and 'taken' in e for e in s0['entities'])
    ck('1 interface contract: ok keys/types, status playing, level 1, runs 0, no page errors',
       isinstance(s0, dict) and s0.get('status') == 'playing' and s0.get('level') == 1 and s0.get('runs') == 0
       and isinstance(s0.get('timeLeft'), (int, float)) and isinstance(s0.get('score'), (int, float))
       and isinstance(s0.get('player'), dict) and 'x' in s0['player'] and 'z' in s0['player'] and ent_ok and not page_errors)

    # level data mirror (from the page, not from disk, so the task data is the single source of truth)
    LV = page.evaluate('window.__LEVELS')
    T = LV['tileSize']; R = LV['playerRadius']
    g0 = LV['levels'][0]['grid']; rows = len(g0); cols = len(g0[0])
    P = next((r, c) for r, row in enumerate(g0) for c, ch in enumerate(row) if ch == 'P')
    start = ((P[1] + 0.5) * T, (P[0] + 0.5) * T)

    # ---- 2. start position + coinsTotal ----
    near = lambda v, t, tol=1e-6: v is not None and abs(v - t) <= tol
    ncoins = sum(row.count('C') for row in g0)
    ck('2 player starts at P tile centre and coinsTotal == coins on level 1',
       near(s0['player']['x'], start[0]) and near(s0['player']['z'], start[1]) and s0.get('coinsTotal') == ncoins)

    # ---- 3. real keyboard mapping (no __step): hold a real key for ~0.3s via rAF, expect movement ----
    # the key is chosen from the open side of the start tile (east preferred), so the check does not
    # depend on the generator placing a corridor at a fixed side
    open_dirs = [(0, 1, 'KeyD'), (1, 0, 'KeyS'), (0, -1, 'KeyA'), (-1, 0, 'KeyW')]
    kd = next((k for dr, dc, k in open_dirs if g0[P[0] + dr][P[1] + dc] != '#'), 'KeyD')
    exp_axis = 'x' if kd in ('KeyD', 'KeyA') else 'z'; exp_sign = 1 if kd in ('KeyD', 'KeyS') else -1
    try:
        page.keyboard.down(kd); page.wait_for_timeout(350); page.keyboard.up(kd); page.wait_for_timeout(50)
        sK = S(); moved = (sK['player'][exp_axis] - s0['player'][exp_axis]) * exp_sign
        ck(f'3 real {kd} event moves the player through the open side of the start tile (input mapping, rAF loop running)',
           moved > 0.3 and page.evaluate('window.__game_state().player.insideWall') is False)
    except Exception as e:
        ck(f'3 real {kd} event moves the player through the open side of the start tile (input mapping, rAF loop running)', False)

    # restart to a clean deterministic state via real KeyR as well (counts runs)
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    sR = S()
    ck('4 KeyR restarts the run: back to level 1 start, status playing, runs incremented by 1',
       sR['level'] == 1 and sR['status'] == 'playing' and near(sR['player']['x'], start[0]) and near(sR['player']['z'], start[1]) and sR['runs'] == s0['runs'] + 1)

    # From here on the verifier drives the simulation deterministically through __step.
    # __AUTOPILOT tells the page's real-time loop to stop advancing the simulation (rendering may continue).
    page.evaluate('window.__AUTOPILOT = true')
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    t_before = S()['timeLeft']; page.wait_for_timeout(400); t_after = S()['timeLeft']
    ck('5 autopilot: with window.__AUTOPILOT set the real-time loop no longer advances the timer',
       abs(t_after - t_before) < 1e-6 and S()['status'] == 'playing' and near(S()['player']['x'], start[0]))

    # ---- deterministic helper: BFS over the grid, then walk tile centres with __step ----
    # Spikes ('^') are treated as walls for every route unless the spike IS the target, so the
    # auto-player never steps on a hazard by accident (the spike check below does that on purpose).
    from collections import deque
    G = {'grid': g0, 'rows': rows, 'cols': cols, 'start': P}
    def bfs(blocked=(), allow=()):
        seen = {G['start']}; q = deque([G['start']]); prev = {}
        g, rr, cc = G['grid'], G['rows'], G['cols']
        blocked = set(blocked); allow = set(allow)
        while q:
            r, c = q.popleft()
            for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                n = (r + dr, c + dc)
                if not (0 <= n[0] < rr and 0 <= n[1] < cc) or n in seen or n in blocked: continue
                if g[n[0]][n[1]] == '#' or (g[n[0]][n[1]] == '^' and n not in allow): continue
                seen.add(n); prev[n] = (r, c); q.append(n)
        return seen, prev
    def path_to(target, blocked=(), allow=()):
        if target is None: return None
        # a spike target is entered on purpose: allow that single tile, every other spike stays a wall
        seen, prev = bfs(blocked, set(allow) | {target})
        if target not in seen: return None
        out = []; cur = target
        while cur != G['start']:
            out.append(cur); cur = prev[cur]
        return out[::-1]
    def find(ch): return next((r, c) for r, row in enumerate(G['grid']) for c, k in enumerate(row) if k == ch)
    def walk(path, keys_of, stop=None):
        """Move through tile centres using __step; returns False if stuck (no progress).
        stop: optional predicate on the state; when it turns true the walk ends successfully
        (used for the exit tile: reaching the level transition is the goal, not the tile centre)."""
        for (r, c) in path:
            tx, tz = (c + 0.5) * T, (r + 0.5) * T
            for _ in range(120):
                s = S()
                if stop is not None and stop(s): return True
                px, pz = s['player']['x'], s['player']['z']
                if abs(px - tx) < 0.12 and abs(pz - tz) < 0.12: break
                k = keys_of(px, pz, tx, tz)
                step(1 / 60, k)
            else:
                return False
        return True
    def keys_of(px, pz, tx, tz):
        dx, dz = tx - px, tz - pz; k = []
        if abs(dx) > 0.08: k.append('KeyD' if dx > 0 else 'KeyA')
        if abs(dz) > 0.08: k.append('KeyS' if dz > 0 else 'KeyW')
        return k if k else ['KeyW']

    K = find('K'); D = find('D'); E = find('E')
    spike = next(((r, c) for r, row in enumerate(g0) for c, k in enumerate(row) if k == '^'), None)
    coins = [(r, c) for r, row in enumerate(g0) for c, k in enumerate(row) if k == 'C']

    # ---- 6. diagonal input must be normalised: holding two keys covers the same distance as one ----
    # key (an un-normalised diagonal is sqrt(2) faster). SPEED is the solver's choice, so the verifier
    # first measures it with a single 1/60 s step (no wall contact possible), then runs both inputs for
    # as many sub-steps as move ~0.8 tile (short of the next wall). Done at a tile whose east and south
    # neighbours are both open floor, reached without crossing the door or a spike.
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    corner = None
    seen_floor, _ = bfs()
    for (r, c) in sorted(seen_floor, key=lambda t: abs(t[0] - P[0]) + abs(t[1] - P[1])):
        # east, south AND the diagonal tile must be open: a 0.8-tile diagonal move enters all three
        if (r + 1 < rows and c + 1 < cols and g0[r][c + 1] not in '#^D' and g0[r + 1][c] not in '#^D'
                and g0[r + 1][c + 1] not in '#^D'):
            corner = (r, c); break
    diag_ok = False
    if corner is not None and walk(path_to(corner), keys_of):
        sA = S(); step(1 / 60, ['KeyD']); sB = S()
        per_step = math.hypot(sB['player']['x'] - sA['player']['x'], sB['player']['z'] - sA['player']['z'])
        n_sub = max(1, int(0.8 / per_step)) if per_step > 0 else 0     # ~0.8 tile per leg
        if 0 < n_sub <= 48 and per_step * n_sub <= 0.9:
            page.keyboard.press('KeyR'); page.wait_for_timeout(60)
            if walk(path_to(corner), keys_of):
                sA = S(); step(n_sub / 60, ['KeyD']); sB = S()
                d1 = math.hypot(sB['player']['x'] - sA['player']['x'], sB['player']['z'] - sA['player']['z'])
                page.keyboard.press('KeyR'); page.wait_for_timeout(60)
                if walk(path_to(corner), keys_of):
                    sA = S(); step(n_sub / 60, ['KeyD', 'KeyS']); sB = S()
                    d2 = math.hypot(sB['player']['x'] - sA['player']['x'], sB['player']['z'] - sA['player']['z'])
                    diag_ok = (0.5 < d1 <= 0.9 and abs(d2 - d1) < 0.15 * d1
                               and sB['player'].get('insideWall') is False and sB['status'] == 'playing')
    ck('6 diagonal input (KeyD+KeyS) covers the same distance as a single key over the same time (normalised, not sqrt(2) faster)', diag_ok)

    # ---- 7. collision: cannot walk through a wall ----
    # pick a wall tile adjacent to a floor tile near start; try to push into it for 1.5s
    wall_target = None
    for (r, c) in [(P[0], P[1] + 1), (P[0] + 1, P[1])]:
        if 0 <= r < rows and 0 <= c < cols and g0[r][c] != '#':
            # find a wall neighbour of this floor tile
            for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0)):
                w = (r + dr, c + dc)
                if g0[w[0]][w[1]] == '#': wall_target = ((r, c), w, (dc, dr)); break
        if wall_target: break
    collide_ok = False
    if wall_target:
        (fr, fc), (wr, wc), (dx, dz) = wall_target
        if walk([(fr, fc)], keys_of):
            key = 'KeyD' if dx > 0 else 'KeyA' if dx < 0 else 'KeyS' if dz > 0 else 'KeyW'
            for _ in range(90): step(1 / 60, [key])
            sC = S()
            # the player must not be inside the wall tile
            pr, pc = math.floor(sC['player']['z'] / T), math.floor(sC['player']['x'] / T)
            collide_ok = (pr, pc) != (wr, wc) and sC['player'].get('insideWall') is False
    ck('7 collision: pushing into a wall for 1.5s never enters the wall tile (insideWall false)', collide_ok)

    # ---- 8. exit is gated by the door: without the key, following the (door-open) route to E gets stuck at D ----
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    p_exit = path_to(E)                              # route P -> E that treats the door as open
    route_exists = p_exit is not None and D in p_exit  # the only route passes through the door tile
    reached_exit = False; stuck_at_door = False
    if p_exit:
        idx_d = p_exit.index(D)
        if walk(p_exit[:idx_d], keys_of):             # walk up to the tile before the door
            # keep pushing along the remaining route for up to 3 s of simulated time
            for (r, c) in p_exit[idx_d:]:
                tx, tz = (c + 0.5) * T, (r + 0.5) * T
                for _ in range(60): step(1 / 60, keys_of(S()['player']['x'], S()['player']['z'], tx, tz))
            sD = S(); pr, pc = math.floor(sD['player']['z'] / T), math.floor(sD['player']['x'] / T)
            reached_exit = (pr, pc) == E or sD['level'] == 2 or sD['status'] == 'won'
            stuck_at_door = (pr, pc) != D and sD['doorsOpen'] == 0 and sD['keys'] == 0
    ck('8 locked door gates the exit: the only route to E passes through D, and without a key the player is stuck before it (doorsOpen 0, keys 0, not at E)',
       route_exists and stuck_at_door and not reached_exit)

    # ---- 9/10. key pickup -> keys 1; walking into door consumes key, doorsOpen 1 ----
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    key_ok = False; door_ok = False
    pk = path_to(K)
    if pk and walk(pk, keys_of):
        sK2 = S(); key_ok = sK2['keys'] == 1
        G['start'] = K
        pd = path_to(D)                               # from the key tile to the door
        G['start'] = P
        if pd:
            if walk(pd[:-1], keys_of):                # walk to the tile adjacent to the door
                tr, tc = D; tx, tz = (tc + 0.5) * T, (tr + 0.5) * T
                for _ in range(90): step(1 / 60, keys_of(S()['player']['x'], S()['player']['z'], tx, tz))
                sD2 = S(); door_ok = sD2['doorsOpen'] == 1 and sD2['keys'] == 0
    ck('9 key pickup sets keys=1', key_ok)
    ck('10 walking into the locked door with a key opens it: doorsOpen=1, keys back to 0', door_ok)

    # ---- 11. coin scoring: each coin +10 and coins++ ----
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    coin_ok = False
    pcn = path_to(coins[0])
    if pcn and walk(pcn, keys_of):
        sCn = S(); coin_ok = sCn['coins'] == 1 and sCn['score'] == 10
    ck('11 coin pickup: coins=1 and score=+10', coin_ok)

    # ---- 12. timer: timeLeft decreases; letting it run out -> lost/time_up ----
    t_a = S()['timeLeft']; step(1.0, []); t_b = S()['timeLeft']
    ticking = t_b < t_a - 0.5
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    for _ in range(int(LV['levels'][0]['timeLimit'] / 0.5) + 8): step(0.5, [])
    sT = S()
    ck('12 timer counts down and reaches 0 -> status lost, reason time_up', ticking and sT['status'] == 'lost' and sT['reason'] == 'time_up' and sT['timeLeft'] <= 0)

    # ---- 13. spike -> lost/spike ----
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    spike_ok = False
    def step_onto(target, n=60):
        tr, tc = target; tx, tz = (tc + 0.5) * T, (tr + 0.5) * T
        for _ in range(n): step(1 / 60, keys_of(S()['player']['x'], S()['player']['z'], tx, tz))
    if spike:
        # the level-1 spike may sit behind the locked door: if it cannot be reached with the door
        # solid, first fetch the key and open the door (never crossing another spike), then approach it
        ps = path_to(spike, {D})
        if ps is None:
            ps = path_to(spike)
            if ps and D in ps:
                pk_s = path_to(K, {D}); opened = False
                if pk_s and walk(pk_s, keys_of):
                    G['start'] = K; pd_s = path_to(D); G['start'] = P
                    opened = bool(pd_s) and walk(pd_s[:-1], keys_of) and (step_onto(D, 90) or True) and S()['doorsOpen'] == 1
                if not opened: ps = None
        if ps:
            # path_to never crosses another spike on the way; the last tile is the spike and kills us
            if walk(ps[:-1], keys_of):
                step_onto(spike)
                sS = S(); spike_ok = sS['status'] == 'lost' and sS['reason'] == 'spike'
    ck('13 stepping on a spike -> status lost, reason spike', spike_ok)

    # ---- 14. full clear of level 1 -> level 2 (key, door, exit) ----
    page.keyboard.press('KeyR'); page.wait_for_timeout(60)
    def clear_level(grid):
        g = grid
        G.update({'grid': g, 'rows': len(g), 'cols': len(g[0]),
                  'start': next((r, c) for r, row in enumerate(g) for c, ch in enumerate(row) if ch == 'P')})
        kk = find('K'); dd = find('D'); ee = find('E')
        lvl0 = S()['level']
        alive = lambda s: s['status'] == 'playing' and s['level'] == lvl0
        left = lambda s: s['status'] != 'playing' or s['level'] != lvl0
        # key path from P (door solid)
        p1 = path_to(kk, {dd})
        if not p1 or not walk(p1, keys_of, stop=lambda s: not alive(s)): return False
        if not alive(S()): return False
        # from key tile to door (door solid as a target -> go adjacent then push)
        G['start'] = kk
        p2 = path_to(dd)
        if not p2: return False
        p2 = p2[:-1]
        if p2 and not walk(p2, keys_of, stop=lambda s: not alive(s)): return False
        if not alive(S()): return False
        d_before = S()['doorsOpen']
        tr, tc = dd; tx, tz = (tc + 0.5) * T, (tr + 0.5) * T
        for _ in range(60):
            if not alive(S()): return False
            step(1 / 60, keys_of(S()['player']['x'], S()['player']['z'], tx, tz))
        if not alive(S()) or S()['doorsOpen'] != d_before + 1 or S()['keys'] != 0: return False
        # door -> exit: stepping on E ends the level, so stop as soon as the level/status changes
        G['start'] = dd
        p3 = path_to(ee)
        if not p3: return False
        return walk(p3, keys_of, stop=left)
    lvl2_ok = False; won = False
    if clear_level(g0):
        sL2 = S(); lvl2_ok = sL2['level'] == 2 and sL2['status'] == 'playing'
        if lvl2_ok:
            g1 = LV['levels'][1]['grid']
            if clear_level(g1):
                sW = S(); won = sW['status'] == 'won' and sW['reason'] == 'complete' and sW['score'] > 0
    ck('14 full clear of level 1 (key -> door -> exit) advances to level 2, status still playing', lvl2_ok)
    ck('15 clearing level 2 -> status won, reason complete, score > 0', won)

    # ---- 16. restart after win -> fresh run ----
    restart_ok = False
    if won:
        page.keyboard.press('KeyR'); page.wait_for_timeout(60)
        sZ = S(); restart_ok = sZ['status'] == 'playing' and sZ['level'] == 1 and sZ['coins'] == 0 and sZ['score'] == 0 and sZ['runs'] == sW['runs'] + 1
    ck('16 KeyR after winning starts a fresh run (level 1, score 0, runs+1)', restart_ok)

    browser.close()

passed = sum(1 for _, ok in checks if ok)
for n, ok in checks: print(f"  {'PASS' if ok else 'FAIL'} {n}")
if page_errors: print('  page errors:', page_errors[:3])
open(reward_path, 'w').write(str(round(passed / len(checks), 3)))
PY
