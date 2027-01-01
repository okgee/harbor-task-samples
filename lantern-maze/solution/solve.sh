#!/bin/bash
# Oracle for lantern-maze: complete engine.js (seeded recursive-backtracker generator, layered key / door / hammer /
# crack placement, fixed-tick moves with rejection at press time, energy drain, lantern line-of-sight, BFS hint,
# state()) written into $WS/app/. Everything else (main.js, index.html) is the starter's own renderer and is left
# untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_MAZE_ORACLE'
/* Lantern Maze — deterministic grid-maze game core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: a level is a (2w+1) x (2h+1) cell grid carved by a seeded recursive backtracker. The generator is
 * part of the spec (same seed -> same maze on every platform), so the PRNG is a 32-bit LCG and every draw is
 * integer arithmetic. Walls are '#', floor '.', start 'S', exit 'E', cracked walls '%'. Keys 'a'..'d', doors
 * 'A'..'D' and hammers 'h' sit on floor cells placed by the same generator. A key opens the matching door and is
 * consumed; a hammer breaks one adjacent cracked wall and is consumed. You cannot pick up a second key of a kind
 * you already hold (it stays on the floor).
 *
 * Movement is NOT a teleport: pressing a direction starts a move of MOVE_TICKS fixed ticks (1/60 s each) to the
 * adjacent cell; direction cannot change until the move lands. Walking into a wall, a locked door or a cracked
 * wall without a hammer is rejected when the key is pressed (the move never starts, no tick passes). Energy
 * drains by 1 every DRAIN_EVERY walking ticks; reaching the exit wins, energy 0 anywhere else loses. The lantern
 * radius shrinks by LANTERN_PER_BREAK per cracked wall broken (shortcuts cost information).
 *
 * Exposed as window.MazeEngine (UMD: node tests can require the same file). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MazeEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var W = 480, H = 640, STEP = 1 / 60;
  var CELL = 32, OX = 40, OY = 120;               // px per grid cell, maze origin on the canvas
  var MOVE_TICKS = 8;                             // ticks per cell-to-cell move
  var DRAIN_EVERY = 24;                           // energy -1 every 24 walking ticks (= 3 cells)
  var ENERGY_START = 60, LANTERN_START = 4, LANTERN_MIN = 2, LANTERN_PER_BREAK = 1;
  var WALL = '#', FLOOR = '.', START = 'S', EXIT = 'E', CRACK = '%';
  var DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];  // N E S W (dx, dy)
  var DIR_NAMES = ['up', 'right', 'down', 'left'];

  // ---- levels: maze size in cells (w x h), seed, item list (placement is spec'd in placeItems) ----
  var LEVELS = {
    easy:   { name: 'Cellar',    w: 4, h: 4, seed: 11, items: [{ t: 'key', k: 'a' }, { t: 'door', k: 'A' }] },
    normal: { name: 'Vaults',    w: 6, h: 6, seed: 23, items: [{ t: 'key', k: 'a' }, { t: 'door', k: 'A' }, { t: 'key', k: 'b' }, { t: 'door', k: 'B' }, { t: 'hammer' }] },
    hard:   { name: 'Catacombs', w: 8, h: 8, seed: 37, items: [{ t: 'key', k: 'a' }, { t: 'door', k: 'A' }, { t: 'key', k: 'b' }, { t: 'door', k: 'B' }, { t: 'key', k: 'c' }, { t: 'door', k: 'C' }, { t: 'hammer' }, { t: 'hammer' }] }
  };
  var LEVEL_ORDER = ['easy', 'normal', 'hard'];

  // ---- PRNG: 32-bit LCG; draws take bits 15.. so the weak low bits never reach a decision ----
  function lcg(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s; };
  }

  // ---- recursive backtracker over w x h cells -> (2w+1) x (2h+1) grid of '#' / '.' ----
  function carve(w, h, seed) {
    var gw = 2 * w + 1, gh = 2 * h + 1, grid = [], x, y, i;
    for (y = 0; y < gh; y++) { grid.push(new Array(gw).fill(WALL)); }
    var rng = lcg(seed), rnd = function (n) { return (rng() >>> 15) % n; };
    var visited = new Array(w * h).fill(false), stack = [[0, 0]];
    grid[1][1] = FLOOR; visited[0] = true;
    while (stack.length) {
      var top = stack[stack.length - 1], cx = top[0], cy = top[1], options = [];
      for (i = 0; i < 4; i++) {
        var nx = cx + DIRS[i][0], ny = cy + DIRS[i][1];
        if (nx >= 0 && nx < w && ny >= 0 && ny < h && !visited[ny * w + nx]) options.push(i);
      }
      if (!options.length) { stack.pop(); continue; }
      var pick = options[rnd(options.length)];
      grid[2 * cy + 1 + DIRS[pick][1]][2 * cx + 1 + DIRS[pick][0]] = FLOOR;
      cx += DIRS[pick][0]; cy += DIRS[pick][1];
      grid[2 * cy + 1][2 * cx + 1] = FLOOR; visited[cy * w + cx] = true; stack.push([cx, cy]);
    }
    return grid;
  }

  // ---- item placement (all deterministic, no RNG after the carve) ----
  // Start is always (1,1). Every placement decision below is a BFS distance from the start; ties are broken by
  // larger y, then larger x (farthest) or smaller y, then smaller x (nearest) so nothing depends on iteration order.
  var floorOnly = function (c) { return c !== WALL && c !== CRACK; };

  // Reachable set from (sx, sy) through floor cells; doors and cracked walls block (treated as walls).
  function reach(grid, sx, sy) {
    return reachFrom(grid, sx, sy);
  }
  function reachFrom(grid, sx, sy) {
    var gw = grid[0].length, gh = grid.length, d = {}, q = [[sx, sy]];
    d[sy * gw + sx] = 0;
    while (q.length) {
      var c = q.shift(), cx = c[0], cy = c[1], base = d[cy * gw + cx];
      for (var i = 0; i < 4; i++) {
        var nx = cx + DIRS[i][0], ny = cy + DIRS[i][1];
        if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
        var cc = grid[ny][nx];
        if (cc === WALL || cc === CRACK || isDoor(cc) || d[ny * gw + nx] !== undefined) continue;   // doors and cracks block
        d[ny * gw + nx] = base + 1; q.push([nx, ny]);
      }
    }
    return d;
  }
  var keyOf = function (c) { return isDoor(c) ? c.toLowerCase() : c; };

  // Build one level. The exit is fixed first, then the door chain is laid along the start->exit route so the
  // level is solvable by construction and every key is reachable before its door:
  //   1. carve: recursive backtracker -> a PERFECT maze (a tree: every passage is a bridge); the start is (1,1)
  //   2. R0 = BFS distances from the start over floor; the EXIT is the farthest odd,odd cell (ties: larger y,
  //      then larger x). P = the BFS shortest path start->exit (unique in a tree)
  //   3. doors, in LEVELS order: the passage cells of P (exactly one of x,y odd) numbered 0 (start side) ..
  //      n-1 (exit side); door k (0-based among doors) goes on passage number floor((k+1) * n / (doors+1)),
  //      i.e. evenly spaced from the start towards the exit. A door is closed for every later distance map.
  //   4. key k goes on the odd,odd cell that is reachable from the start with doors 1..k-1 open and k..n closed,
  //      is FARTHEST from the start (ties as above), is not start / exit / an earlier item and is not adjacent to
  //      its own door. Hammers (list order) go on the NEAREST such cell with ALL doors closed (ties: smaller y,
  //      then smaller x).
  //   5. cracked walls: wall cells between two floor cells; breaking w between a and b shortens the route to
  //      min(R0[a] + 2 + Rf[b], R0[b] + 2 + Rf[a]) with Rf = BFS from the exit on the carved grid. gain = R0[exit]
  //      - that; keep gain >= CRACK_GAIN, largest gain first (ties: farther side, larger y, larger x); never next
  //      to the exit or next to an already chosen crack. Exactly one crack per hammer.
  // Every step is integer arithmetic and deterministic; the verifier re-derives the same maze from the same tables.
  var CRACK_GAIN = 4;

  function buildLevel(levelKey) {
    var L = LEVELS[levelKey]; if (!L) return null;
    var grid = carve(L.w, L.h, L.seed), carved = grid.map(function (r) { return r.slice(); }), gw = 2 * L.w + 1, gh = 2 * L.h + 1, x, y, i;
    var start = [1, 1], placed = [], used = {}; used['1,1'] = true;
    function oddCell(c) { return c[0] % 2 === 1 && c[1] % 2 === 1; }
    function pick(cands, R, far) {          // farthest / nearest by R distance; ties by (y, x) in the same direction
      var best = null, bd = far ? -1 : Infinity;
      for (var j = 0; j < cands.length; j++) {
        var c = cands[j], d = R[c[1] * gw + c[0]];
        if (d === undefined || used[c[0] + ',' + c[1]]) continue;
        var better = far ? (d > bd || (d === bd && (c[1] > best[1] || (c[1] === best[1] && c[0] > best[0]))))
                         : (d < bd || (d === bd && (c[1] < best[1] || (c[1] === best[1] && c[0] < best[0]))));
        if (better) { bd = d; best = c; }
      }
      return best;
    }
    var allOdd = [];
    for (y = 1; y < gh; y += 2) for (x = 1; x < gw; x += 2) if (grid[y][x] === FLOOR) allOdd.push([x, y]);
    // 2. exit + path
    var R0 = reach(grid, 1, 1);
    var exit = pick(allOdd, R0, true); used[exit[0] + ',' + exit[1]] = true; grid[exit[1]][exit[0]] = EXIT;
    var prev = {}, q = [[1, 1]], seen = {}; seen[1 * gw + 1] = true;
    while (q.length) {
      var c = q.shift();
      for (i = 0; i < 4; i++) {
        var tx = c[0] + DIRS[i][0], ty = c[1] + DIRS[i][1], k = ty * gw + tx;
        if (tx < 0 || ty < 0 || tx >= gw || ty >= gh || seen[k] || !floorOnly(grid[ty][tx])) continue;
        seen[k] = true; prev[k] = c[1] * gw + c[0]; q.push([tx, ty]);
      }
    }
    var P = [], cur = exit[1] * gw + exit[0];
    while (cur !== undefined) { P.push([cur % gw, Math.floor(cur / gw)]); cur = prev[cur]; }
    P.reverse();                                        // start .. exit
    var passages = P.filter(function (c) { return !oddCell(c); });
    var doors = L.items.filter(function (z) { return z.t === 'door'; }), nDoors = doors.length;
    // 3. all doors first: door k (0-based) on passage floor((k+1) * n / (nDoors+1)) of P, counted from the start
    var doorPos = {};
    for (i = 0; i < nDoors; i++) {
      var dp = passages[Math.floor((i + 1) * passages.length / (nDoors + 1))];
      used[dp[0] + ',' + dp[1]] = true; doorPos[doors[i].k] = dp;
    }
    // 4. every door is written closed into the grid; then items in list order. Key k uses the distance map with the
    //    doors ordered BEFORE k open (temporarily removed) and k and later closed, so key k is always reachable
    //    before door k and (for k > 1) never before door k-1. A hammer uses the map with every door closed.
    for (i = 0; i < nDoors; i++) { var dq = doorPos[doors[i].k]; grid[dq[1]][dq[0]] = doors[i].k; }
    function doorOrder(k) { for (var j = 0; j < nDoors; j++) if (doors[j].k === k) return j; return -1; }
    for (i = 0; i < L.items.length; i++) {
      var it = L.items[i], Rk;
      if (it.t === 'door') { placed.push({ t: 'door', k: it.k, x: doorPos[it.k][0], y: doorPos[it.k][1] }); continue; }
      if (it.t === 'key') {
        var ord = doorOrder(it.k.toUpperCase()), tmp = [];
        for (var j2 = 0; j2 < ord; j2++) { var q2 = doorPos[doors[j2].k]; tmp.push([q2, grid[q2[1]][q2[0]]]); grid[q2[1]][q2[0]] = FLOOR; }
        Rk = reach(grid, 1, 1);
        for (j2 = 0; j2 < tmp.length; j2++) grid[tmp[j2][0][1]][tmp[j2][0][0]] = tmp[j2][1];
        var dk = doorPos[it.k.toUpperCase()], adj = {};                // a key never sits next to its own door
        for (var aj = 0; aj < 4; aj++) adj[(dk[0] + DIRS[aj][0]) + ',' + (dk[1] + DIRS[aj][1])] = true;
        var kp = pick(allOdd.filter(function (c) { return !adj[c[0] + ',' + c[1]]; }), Rk, true); used[kp[0] + ',' + kp[1]] = true; grid[kp[1]][kp[0]] = it.k;
        placed.push({ t: 'key', k: it.k, x: kp[0], y: kp[1] });
      } else if (it.t === 'hammer') {
        var hp = pick(allOdd, reach(grid, 1, 1), false); used[hp[0] + ',' + hp[1]] = true; grid[hp[1]][hp[0]] = 'h';
        placed.push({ t: 'hammer', k: 'h', x: hp[0], y: hp[1] });
      }
    }
    // 5. cracked walls. Rf = BFS distances from the EXIT over floor (doors / items are not placed yet on the
    //    distance map: R0 and Rf are computed on the carved grid before any item, so they never depend on doors).
    //    Breaking wall w between a and b shortens the start->exit route to min(R0[a] + 2 + Rf[b], R0[b] + 2 + Rf[a]);
    //    gain = R0[exit] - that. Keep walls with gain >= CRACK_GAIN, largest gain first (ties: farther side, larger
    //    y, larger x); never next to the exit or next to an already chosen crack. Exactly one crack per hammer.
    var Rf = reachFrom(carved, exit[0], exit[1]);
    var cracks = [];
    for (y = 1; y < gh - 1; y++) for (x = 1; x < gw - 1; x++) {
      if (grid[y][x] !== WALL || oddCell([x, y])) continue;
      var a, b;
      if (x % 2 === 0) { a = [x - 1, y]; b = [x + 1, y]; } else { a = [x, y - 1]; b = [x, y + 1]; }
      var da = R0[a[1] * gw + a[0]], db = R0[b[1] * gw + b[0]], fa = Rf[a[1] * gw + a[0]], fb = Rf[b[1] * gw + b[0]];
      if (da === undefined || db === undefined || fa === undefined || fb === undefined) continue;
      if (grid[a[1]][a[0]] === EXIT || grid[b[1]][b[0]] === EXIT) continue;
      var via = Math.min(da + 2 + fb, db + 2 + fa), gain = R0[exit[1] * gw + exit[0]] - via;
      if (gain < CRACK_GAIN) continue;
      cracks.push([x, y, gain, Math.max(da, db)]);
    }
    cracks.sort(function (p, q) { return (q[2] - p[2]) || (q[3] - p[3]) || (q[1] - p[1]) || (q[0] - p[0]); });
    var nCracks = L.items.filter(function (z) { return z.t === 'hammer'; }).length, chosen = [];
    for (i = 0; i < cracks.length && chosen.length < nCracks; i++) {
      var cr = cracks[i], clash = false;
      for (var j = 0; j < chosen.length; j++) if (Math.abs(chosen[j][0] - cr[0]) + Math.abs(chosen[j][1] - cr[1]) <= 1) clash = true;
      if (!clash) chosen.push(cr);
    }
    for (i = 0; i < chosen.length; i++) grid[chosen[i][1]][chosen[i][0]] = CRACK;
    return { key: levelKey, name: L.name, w: L.w, h: L.h, seed: L.seed, grid: grid, start: start, exit: exit, items: placed,
      path: P, cracks: chosen.map(function (c) { return [c[0], c[1]]; }) };
  }

  // ---- game ----
  function createGame(opts) {
    opts = opts || {};
    var level = opts.level && LEVELS[opts.level] ? opts.level : 'normal';
    var lv = buildLevel(level);
    var g = {
      level: level, name: lv.name, seed: lv.seed, grid: lv.grid, start: lv.start.slice(), exit: lv.exit.slice(), items: lv.items.map(function (it) { return Object.assign({}, it); }),
      x: lv.start[0], y: lv.start[1], fromX: lv.start[0], fromY: lv.start[1],
      tick: 0, status: 'ready', paused: false,
      energy: ENERGY_START, lantern: LANTERN_START, broken: 0,
      keys: { a: false, b: false, c: false, d: false }, hammers: 0,
      move: null, walkTicks: 0, steps: 0, rejected: 0, picks: 0, opened: 0,
      events: [], _eid: 0, last: null, _drainAcc: 0
    };
    return g;
  }
  function logEvent(g, kind, data) {
    var row = Object.assign({}, data || {}); row.tick = g.tick; row.kind = kind; row.id = g._eid++;
    g.events.push(row); if (g.events.length > 300) g.events.splice(0, g.events.length - 300);
  }
  function start(g) {
    if (g.status !== 'ready') return false;
    g.status = 'playing'; logEvent(g, 'start', { level: g.level }); return true;
  }
  function setPaused(g, on) { if (g.status === 'playing') { g.paused = !!on; return true; } return false; }
  function restart(g, opts) {
    var ng = createGame(Object.assign({ level: g.level }, opts || {}));
    for (var k in ng) g[k] = ng[k]; return true;
  }
  function cellAt(g, x, y) { if (y < 0 || y >= g.grid.length || x < 0 || x >= g.grid[0].length) return WALL; return g.grid[y][x]; }
  function isDoor(c) { return c >= 'A' && c <= 'D'; }
  function isKey(c) { return c >= 'a' && c <= 'd'; }

  // What happens when the player tries to step into (x, y)? Pure: no state change.
  function probe(g, x, y) {
    var c = cellAt(g, x, y);
    if (c === WALL) return { ok: false, why: 'wall' };
    if (c === CRACK) return g.hammers > 0 ? { ok: true, breaks: true } : { ok: false, why: 'cracked' };
    if (isDoor(c)) return g.keys[c.toLowerCase()] ? { ok: true, opens: c } : { ok: false, why: 'locked' };
    return { ok: true };
  }

  function dirIndex(dir) {
    if (typeof dir === 'number') return dir >= 0 && dir < 4 ? dir : -1;
    var i = DIR_NAMES.indexOf(String(dir).toLowerCase()); return i;
  }

  // Press a direction. Starts a MOVE_TICKS move when the target cell is enterable; rejected moves cost nothing.
  function move(g, dir) {
    if (g.status !== 'playing' || g.paused) return { ok: false, why: 'not-playing' };
    if (g.move) return { ok: false, why: 'moving' };
    var d = dirIndex(dir); if (d < 0) return { ok: false, why: 'bad-dir' };
    var tx = g.x + DIRS[d][0], ty = g.y + DIRS[d][1];
    var p = probe(g, tx, ty);
    if (!p.ok) { g.rejected += 1; logEvent(g, 'reject', { dir: d, x: tx, y: ty, why: p.why }); return { ok: false, why: p.why }; }
    // the key / hammer is consumed the moment the move is committed, so a rejected next move cannot un-spend it
    if (p.breaks) { g.hammers -= 1; g.broken += 1; g.grid[ty][tx] = FLOOR; g.lantern = Math.max(LANTERN_MIN, g.lantern - LANTERN_PER_BREAK); logEvent(g, 'break', { x: tx, y: ty, lantern: g.lantern }); }
    if (p.opens) { g.keys[p.opens.toLowerCase()] = false; g.grid[ty][tx] = FLOOR; g.opened += 1; logEvent(g, 'open', { x: tx, y: ty, door: p.opens }); }
    g.move = { dx: DIRS[d][0], dy: DIRS[d][1], tx: tx, ty: ty, t: 0 };
    return { ok: true, breaks: !!p.breaks, opens: p.opens || null };
  }

  function land(g) {
    var m = g.move; g.move = null; g.fromX = g.x; g.fromY = g.y; g.x = m.tx; g.y = m.ty; g.steps += 1;
    var c = g.grid[g.y][g.x];
    if (isKey(c)) {
      if (g.keys[c]) { logEvent(g, 'skip-key', { k: c, x: g.x, y: g.y }); }            // already held: stays on the floor
      else { g.keys[c] = true; g.grid[g.y][g.x] = FLOOR; g.picks += 1; logEvent(g, 'pick', { t: 'key', k: c, x: g.x, y: g.y }); }
    } else if (c === 'h') {
      g.hammers += 1; g.grid[g.y][g.x] = FLOOR; g.picks += 1; logEvent(g, 'pick', { t: 'hammer', k: 'h', x: g.x, y: g.y });
    } else if (c === EXIT) {
      g.status = 'won'; logEvent(g, 'win', { tick: g.tick, steps: g.steps, energy: g.energy });
    }
  }

  function step(g, dt) {
    if (g.status !== 'playing' || g.paused) return false;
    var ticks = Math.max(1, Math.round(dt / STEP));
    for (var i = 0; i < ticks; i++) {
      g.tick += 1;
      if (g.move) {
        g.move.t += 1; g.walkTicks += 1; g._drainAcc += 1;
        if (g._drainAcc >= DRAIN_EVERY) { g._drainAcc -= DRAIN_EVERY; g.energy -= 1; }
        if (g.energy <= 0) { g.energy = 0; g.status = 'lost'; g.move = null; logEvent(g, 'lose', { tick: g.tick, x: g.x, y: g.y }); break; }
        if (g.move.t >= MOVE_TICKS) land(g);
        if (g.status !== 'playing') break;
      }
    }
    return true;
  }

  // Visible cells: every floor-ish cell within Chebyshev distance < lantern of the player (interpolated position
  // while moving) that is reachable by line-of-sight (Bresenham through non-wall cells only).
  function visible(g) {
    var fx = g.move ? g.x + g.move.dx * (g.move.t / MOVE_TICKS) : g.x, fy = g.move ? g.y + g.move.dy * (g.move.t / MOVE_TICKS) : g.y;
    var r = g.lantern, out = [], x, y;
    for (y = Math.floor(fy) - r; y <= Math.ceil(fy) + r; y++) for (x = Math.floor(fx) - r; x <= Math.ceil(fx) + r; x++) {
      if (x < 0 || y < 0 || y >= g.grid.length || x >= g.grid[0].length) continue;
      if (Math.max(Math.abs(x + 0.5 - (fx + 0.5)), Math.abs(y + 0.5 - (fy + 0.5))) > r + 0.5) continue;
      var c = g.grid[y][x];
      if (c === WALL && !losWall(g, fx, fy, x, y)) continue;
      if (c !== WALL && !los(g, fx, fy, x, y)) continue;
      out.push([x, y]);
    }
    return out;
  }
  function los(g, fx, fy, x, y) {   // from the player's cell to (x, y): every intermediate cell must be non-wall
    var cx = Math.round(fx), cy = Math.round(fy), dx = Math.abs(x - cx), dy = Math.abs(y - cy), sx = cx < x ? 1 : -1, sy = cy < y ? 1 : -1, err = dx - dy, nx = cx, ny = cy;
    while (!(nx === x && ny === y)) {
      var e2 = 2 * err;
      if (e2 > -dy) { err -= dy; nx += sx; }
      if (e2 < dx) { err += dx; ny += sy; }
      if (nx === x && ny === y) break;
      if (g.grid[ny][nx] === WALL) return false;
    }
    return true;
  }
  function losWall(g, fx, fy, x, y) {   // a wall is visible if the cell just before it on the line is not a wall
    var cx = Math.round(fx), cy = Math.round(fy), dx = Math.abs(x - cx), dy = Math.abs(y - cy), sx = cx < x ? 1 : -1, sy = cy < y ? 1 : -1, err = dx - dy, nx = cx, ny = cy, px = cx, py = cy;
    while (!(nx === x && ny === y)) {
      var e2 = 2 * err; px = nx; py = ny;
      if (e2 > -dy) { err -= dy; nx += sx; }
      if (e2 < dx) { err += dx; ny += sy; }
      if (nx === x && ny === y) return g.grid[py][px] !== WALL;
      if (g.grid[ny][nx] === WALL) return false;
    }
    return true;
  }

  function state(g) {
    var fx = g.move ? g.x + g.move.dx * (g.move.t / MOVE_TICKS) : g.x, fy = g.move ? g.y + g.move.dy * (g.move.t / MOVE_TICKS) : g.y;
    var r = function (x) { return Math.round(x * 1000) / 1000; };
    var vis = visible(g).map(function (c) { return c[0] + ',' + c[1]; });
    var row = [];
    for (var i = 0; i < g.grid.length; i++) row.push(g.grid[i].join(''));
    return { level: g.level, name: g.name, seed: g.seed, w: g.grid[0].length, h: g.grid.length, grid: row,
      start: g.start.slice(), exit: g.exit.slice(), x: g.x, y: g.y, fx: r(fx), fy: r(fy),
      moving: g.move ? { tx: g.move.tx, ty: g.move.ty, t: g.move.t } : null,
      tick: g.tick, status: g.status, paused: g.paused, energy: g.energy, lantern: g.lantern, broken: g.broken,
      keys: Object.assign({}, g.keys), hammers: g.hammers, steps: g.steps, walkTicks: g.walkTicks, rejected: g.rejected, picks: g.picks, opened: g.opened,
      visible: vis, events: g.events.slice(-60), last: g.last };
  }

  // Hint (R11): the first step of the shortest route (BFS, probe = what the player can enter NOW) to the EXIT as
  // soon as the exit is reachable (BFS stops there); otherwise to the NEAREST useful target still on the floor — a key the player does not
  // hold or a hammer — by BFS distance, ties broken in the order a, b, c, d, h. Returns {dir, len, target} where
  // dir is 0..3 (N E S W), len is the BFS distance in cells and target is 'exit' | 'a'..'d' | 'h'; null when no
  // target is reachable.
  function hint(g) {
    var gw = g.grid[0].length, gh = g.grid.length, order = ['a', 'b', 'c', 'd', 'h'];
    // one BFS over what the player can enter now; first pass looks for the exit, second for the nearest target
    function bfs(wantExit) {
      var prev = {}, q = [[g.x, g.y, 0]], seen = {}; seen[g.y * gw + g.x] = true; var best = null;
      while (q.length) {
        var c = q.shift(), cx = c[0], cy = c[1], dist = c[2], cc = g.grid[cy][cx];
        if (dist > 0) {
          if (wantExit && cc === EXIT) { best = { dist: dist, t: 'exit', k: cy * gw + cx }; break; }
          if (!wantExit && (isKey(cc) || cc === 'h')) {
            var rank = order.indexOf(cc);
            if (!best || dist < best.dist || (dist === best.dist && rank < best.rank)) best = { dist: dist, rank: rank, t: cc, k: cy * gw + cx };
          }
        }
        if (best && dist >= best.dist) continue;                           // nothing closer can appear beyond the found layer
        for (var i = 0; i < 4; i++) {
          var tx = cx + DIRS[i][0], ty = cy + DIRS[i][1], k = ty * gw + tx;
          if (tx < 0 || ty < 0 || tx >= gw || ty >= gh || seen[k]) continue;
          if (!probe(g, tx, ty).ok) continue;
          seen[k] = true; prev[k] = cy * gw + cx; q.push([tx, ty, dist + 1]);
        }
      }
      return best ? { best: best, prev: prev } : null;
    }
    var r = bfs(true) || bfs(false);
    if (!r) return null;
    var cur = r.best.k, path = [];
    while (r.prev[cur] !== undefined) { path.push(cur); cur = r.prev[cur]; }
    if (!path.length) return null;
    var nxt = path[path.length - 1], nx = nxt % gw, ny = Math.floor(nxt / gw);
    for (var d = 0; d < 4; d++) if (g.x + DIRS[d][0] === nx && g.y + DIRS[d][1] === ny) return { dir: d, len: path.length, target: r.best.t };
    return null;
  }

  return { W: W, H: H, STEP: STEP, CELL: CELL, OX: OX, OY: OY, MOVE_TICKS: MOVE_TICKS, DRAIN_EVERY: DRAIN_EVERY, ENERGY_START: ENERGY_START,
    LANTERN_START: LANTERN_START, LANTERN_MIN: LANTERN_MIN, LANTERN_PER_BREAK: LANTERN_PER_BREAK,
    WALL: WALL, FLOOR: FLOOR, START: START, EXIT: EXIT, CRACK: CRACK, DIRS: DIRS, DIR_NAMES: DIR_NAMES, LEVELS: LEVELS, LEVEL_ORDER: LEVEL_ORDER,
    lcg: lcg, carve: carve, reach: reach, reachFrom: reachFrom, buildLevel: buildLevel, createGame: createGame, start: start, setPaused: setPaused, restart: restart,
    probe: probe, move: move, step: step, visible: visible, hint: hint, state: state, cellAt: cellAt };
});
JS_MAZE_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
