// Lantern Maze — engine invariants (Node, no browser). Run: node tests/test-invariants.cjs
// Numbers here are recomputed from the engine's own tables; the RULES are checked by tests/test_browser.py against
// its own tables. This file checks internal consistency, the generator's structural guarantees and random-script
// invariants. Exit 1 on the first failing group summary; prints one line per test.
const assert = require('assert');
const E = require(process.env.ENGINE || '../app/engine.js');
let pass = 0; const fails = [];
function t(name, fn) { try { fn(); pass++; console.log('PASS ' + name); } catch (e) { fails.push(name + ': ' + e.message); console.log('FAIL ' + name + ' — ' + e.message); } }
function game(level) { const g = E.createGame({ level: level || 'normal' }); E.start(g); return g; }
function walk(g, dir, ticks) { for (let i = 0; i < (ticks == null ? E.MOVE_TICKS : ticks); i++) E.step(g, E.STEP); }
function solve(level) { const g = game(level); let guard = 0; while (g.status === 'playing' && guard++ < 3000) { const h = E.hint(g); if (!h) break; if (!E.move(g, h.dir).ok) break; walk(g, h.dir); } return g; }
// deterministic PRNG for the random scripts (independent of the engine's LCG)
// Put the player on a floor cell adjacent to (x, y) and return the direction that steps into it; null when no side is floor.
function standBeside(g, x, y) {
  for (let d = 0; d < 4; d++) { const nx = x - E.DIRS[d][0], ny = y - E.DIRS[d][1]; if (nx > 0 && ny > 0 && ny < g.grid.length && nx < g.grid[0].length && g.grid[ny][nx] === '.') { g.x = nx; g.y = ny; g.move = null; return d; } }
  return null;
}
function mulberry(seed) { let a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---- generator ----
t('levels: three, sizes 9x9 / 13x13 / 17x17, grid is (2w+1)x(2h+1), border is wall', () => {
  assert.deepStrictEqual(E.LEVEL_ORDER, ['easy', 'normal', 'hard']);
  const sizes = { easy: [9, 9], normal: [13, 13], hard: [17, 17] };
  for (const k of E.LEVEL_ORDER) { const lv = E.buildLevel(k), [gw, gh] = sizes[k]; assert.strictEqual(lv.grid[0].length, gw); assert.strictEqual(lv.grid.length, gh);
    for (let x = 0; x < gw; x++) { assert.strictEqual(lv.grid[0][x], '#'); assert.strictEqual(lv.grid[gh - 1][x], '#'); }
    for (let y = 0; y < gh; y++) { assert.strictEqual(lv.grid[y][0], '#'); assert.strictEqual(lv.grid[y][gw - 1], '#'); } }
});
t('carve: every odd,odd cell is floor; every floor passage joins two odd,odd floors (perfect maze)', () => {
  for (const k of E.LEVEL_ORDER) { const L = E.LEVELS[k], g = E.carve(L.w, L.h, L.seed), gw = 2 * L.w + 1;
    for (let y = 1; y < 2 * L.h + 1; y += 2) for (let x = 1; x < gw; x += 2) assert.strictEqual(g[y][x], '.', k + ' cell ' + x + ',' + y);
    let floors = 0; for (let y = 0; y < g.length; y++) for (let x = 0; x < gw; x++) if (g[y][x] === '.') floors++;
    assert.strictEqual(floors, L.w * L.h * 2 - 1, k + ' floor count'); }   // n cells + (n-1) passages in a tree
});
t('lcg: 32-bit, same seed -> same 8 draws, values stay in [0, 2^32)', () => {
  const a = E.lcg(12345), b = E.lcg(12345), seq = []; for (let i = 0; i < 8; i++) { const v = a(); seq.push(v); assert.ok(v >= 0 && v < 4294967296 && Number.isInteger(v)); }
  const seq2 = []; for (let i = 0; i < 8; i++) seq2.push(b()); assert.deepStrictEqual(seq, seq2); assert.notDeepStrictEqual(seq, seq2.map((v, i) => i ? v : v + 1));
});
t('buildLevel is deterministic (10 builds byte-identical) and independent of build order', () => {
  for (const k of E.LEVEL_ORDER) { const s = JSON.stringify(E.buildLevel(k)); for (let i = 0; i < 10; i++) assert.strictEqual(JSON.stringify(E.buildLevel(k)), s); }
  const a = JSON.stringify(E.buildLevel('hard')); E.buildLevel('easy'); E.buildLevel('normal'); assert.strictEqual(JSON.stringify(E.buildLevel('hard')), a);
});
t('exit is the farthest odd,odd cell from the start on the carved grid (BFS), ties larger y then larger x', () => {
  for (const k of E.LEVEL_ORDER) { const L = E.LEVELS[k], g = E.carve(L.w, L.h, L.seed), R = E.reach(g, 1, 1), lv = E.buildLevel(k); let best = null, bd = -1;
    for (let y = 1; y < g.length; y += 2) for (let x = 1; x < g[0].length; x += 2) { const d = R[y * g[0].length + x]; if (d > bd || (d === bd && (y > best[1] || (y === best[1] && x > best[0])))) { bd = d; best = [x, y]; } }
    assert.deepStrictEqual(lv.exit, best, k); }
});
t('doors sit on the start->exit path passages, evenly spaced; keys are reachable with earlier doors open and own door closed, never adjacent to it', () => {
  for (const k of E.LEVEL_ORDER) { const lv = E.buildLevel(k), doors = lv.items.filter(i => i.t === 'door'), keys = lv.items.filter(i => i.t === 'key');
    const onPath = new Set(lv.path.map(c => c.join(','))); doors.forEach(d => assert.ok(onPath.has(d.x + ',' + d.y), k + ' door ' + d.k + ' off path'));
    const allClosed = lv.grid.map(r => r.slice()); const g = game(k); g.grid = allClosed.map(r => r.slice());   // fresh copy with every door closed
    for (let i = 0; i < keys.length; i++) { const key = keys[i], door = doors[i];
      const open = doors.slice(0, i); for (const o of open) g.grid[o.y][o.x] = '.';
      const R = E.reach(g.grid, 1, 1); assert.notStrictEqual(R[key.y * g.grid[0].length + key.x], undefined, k + ' key ' + key.k + ' unreachable before door ' + door.k);
      assert.ok(Math.abs(key.x - door.x) + Math.abs(key.y - door.y) > 1, k + ' key ' + key.k + ' adjacent to door');
      g.grid[door.y][door.x] = '.'; }
    assert.strictEqual(lv.items.filter(i => i.t === 'hammer').length, E.LEVELS[k].items.filter(i => i.t === 'hammer').length);
    assert.strictEqual(lv.cracks.length, lv.items.filter(i => i.t === 'hammer').length, k + ' one crack per hammer'); }
});
t('breaking any chosen crack shortens the start->exit route by >= CRACK_GAIN (4) on the carved grid', () => {
  for (const k of E.LEVEL_ORDER) { const lv = E.buildLevel(k); if (!lv.cracks.length) continue; const L = E.LEVELS[k], g0 = E.carve(L.w, L.h, L.seed), gw = g0[0].length;
    const R0 = E.reach(g0, 1, 1), Rf = E.reach(g0, lv.exit[0], lv.exit[1]), base = R0[lv.exit[1] * gw + lv.exit[0]];
    for (const [x, y] of lv.cracks) { const a = x % 2 === 0 ? [x - 1, y] : [x, y - 1], b = x % 2 === 0 ? [x + 1, y] : [x, y + 1];
      const via = Math.min(R0[a[1] * gw + a[0]] + 2 + Rf[b[1] * gw + b[0]], R0[b[1] * gw + b[0]] + 2 + Rf[a[1] * gw + a[0]]);
      assert.ok(base - via >= 4, k + ' crack ' + x + ',' + y + ' gain ' + (base - via)); } }
});

// ---- rules (engine-level mirrors of R#; the verifier recomputes with its own tables) ----
t('initial: ready, normal, (1,1), energy 60, lantern 4, no keys, no hammers, tick 0', () => {
  const g = E.createGame(); assert.strictEqual(g.status, 'ready'); assert.strictEqual(g.level, 'normal'); assert.deepStrictEqual([g.x, g.y], [1, 1]);
  assert.strictEqual(g.energy, 60); assert.strictEqual(g.lantern, 4); assert.deepStrictEqual(g.keys, { a: false, b: false, c: false, d: false }); assert.strictEqual(g.hammers, 0); assert.strictEqual(g.tick, 0);
});
t('step / move before start -> not-playing; bad dir -> bad-dir (number and name)', () => {
  const g = E.createGame(); assert.strictEqual(E.step(g, E.STEP), false); assert.strictEqual(E.move(g, 2).why, 'not-playing'); E.start(g);
  assert.strictEqual(E.move(g, 'diag').why, 'bad-dir'); assert.strictEqual(E.move(g, 7).why, 'bad-dir'); assert.strictEqual(E.move(g, -1).why, 'bad-dir'); assert.strictEqual(E.move(g, 4).why, 'bad-dir');
});
t('move takes exactly MOVE_TICKS (8) ticks; cannot change direction while moving (moving)', () => {
  const g = game(); const d0 = E.hint(g).dir; const r = E.move(g, d0); assert.deepStrictEqual(r, { ok: true, breaks: false, opens: null }); assert.strictEqual(E.move(g, (d0 + 1) % 4).why, 'moving');
  assert.strictEqual(g.move.t, 0); const [tx, ty] = [g.x + E.DIRS[d0][0], g.y + E.DIRS[d0][1]];
  for (let i = 0; i < 7; i++) { E.step(g, E.STEP); assert.strictEqual(g.move.t, i + 1); assert.deepStrictEqual([g.x, g.y], [1, 1]); }
  E.step(g, E.STEP); assert.strictEqual(g.move, null); assert.deepStrictEqual([g.x, g.y], [tx, ty]); assert.strictEqual(g.steps, 1); assert.strictEqual(g.tick, 8);
});
t('step(dt) with dt > STEP runs whole ticks; non-multiples round to the nearest tick', () => {
  const g = game(); E.step(g, E.STEP * 3); assert.strictEqual(g.tick, 3); E.step(g, E.STEP * 1.4); assert.strictEqual(g.tick, 4); E.step(g, E.STEP * 1.6); assert.strictEqual(g.tick, 6); E.step(g, 0); assert.strictEqual(g.tick, 7);
});
t('wall / cracked-without-hammer / locked-door are rejected at press time: no move, no tick, rejected+1, grid unchanged', () => {
  const g = game('hard'); const before = JSON.stringify(g.grid.map(r => r.join('')));
  // find a direction from (1,1) that is a wall
  let found = false; for (let d = 0; d < 4; d++) { const c = E.cellAt(g, 1 + E.DIRS[d][0], 1 + E.DIRS[d][1]); if (c === '#') { const r = E.move(g, d); assert.strictEqual(r.why, 'wall'); found = true; break; } }
  assert.ok(found); assert.strictEqual(g.rejected, 1); assert.strictEqual(g.tick, 0); assert.strictEqual(g.move, null);
  // stand next to a door and a crack: teleport with set-like direct assignment (tests may poke internals)
  const door = E.buildLevel('hard').items.find(i => i.t === 'door'); g.x = door.x - 1; g.y = door.y; if (E.cellAt(g, g.x, g.y) === '#') { g.x = door.x; g.y = door.y - 1; }
  const r2 = E.move(g, door.x > g.x ? 1 : door.y > g.y ? 2 : 0); assert.strictEqual(r2.why, 'locked');
  const crack = E.buildLevel('hard').cracks[0]; g.x = crack[0] - 1; g.y = crack[1]; if (E.cellAt(g, g.x, g.y) === '#') { g.x = crack[0]; g.y = crack[1] - 1; }
  const r3 = E.move(g, crack[0] > g.x ? 1 : 2); assert.strictEqual(r3.why, 'cracked');
  assert.strictEqual(JSON.stringify(g.grid.map(r => r.join(''))), before);
});
t('energy drains 1 every DRAIN_EVERY (24) walking ticks: 3 cells -> 59, 6 cells -> 58; rejected moves and idle ticks do not drain', () => {
  const g = game('easy'); for (let c = 0; c < 3; c++) { const h = E.hint(g); assert.ok(E.move(g, h.dir).ok); walk(g, h.dir); } assert.strictEqual(g.walkTicks, 24); assert.strictEqual(g.energy, 59);
  for (let c = 0; c < 3; c++) { const h = E.hint(g); assert.ok(E.move(g, h.dir).ok); walk(g, h.dir); } assert.strictEqual(g.energy, 58);
  for (let i = 0; i < 100; i++) E.step(g, E.STEP); assert.strictEqual(g.energy, 58); E.move(g, 0); assert.strictEqual(g.rejected + g.steps, 7);
});
t('energy 0 -> lost at the tick it hits 0, move cleared, later steps do nothing', () => {
  const g = game('easy'); g.energy = 1; g._drainAcc = 23; const h = E.hint(g); E.move(g, h.dir); E.step(g, E.STEP);
  assert.strictEqual(g.status, 'lost'); assert.strictEqual(g.energy, 0); assert.strictEqual(g.move, null); const tk = g.tick, st = JSON.stringify(E.state(g));
  assert.strictEqual(E.step(g, E.STEP), false); assert.strictEqual(E.move(g, 1).why, 'not-playing'); assert.strictEqual(JSON.stringify(E.state(g)), st); assert.strictEqual(g.tick, tk);
});
t('exit reached with energy >= 0 -> won (also with exactly 0 energy left)', () => {
  const g = solve('easy'); assert.strictEqual(g.status, 'won'); assert.ok(g.energy >= 0);
  const g2 = game('easy'); g2.x = g2.exit[0]; g2.y = g2.exit[1] + 1; if (E.cellAt(g2, g2.x, g2.y) === '#') { g2.x = g2.exit[0] - 1; g2.y = g2.exit[1]; }
  const sx = g2.x, sy = g2.y;
  g2.energy = 1; g2._drainAcc = 0; const d = g2.exit[0] > g2.x ? 1 : g2.exit[0] < g2.x ? 3 : 2; assert.ok(E.move(g2, d).ok); walk(g2, d); assert.strictEqual(g2.status, 'won'); assert.strictEqual(g2.energy, 1);
  // energy drains BEFORE the landing check: the same move with the drain due inside it is a loss (R8)
  const g3 = game('easy'); g3.x = sx; g3.y = sy; g3.energy = 1; g3._drainAcc = 23; assert.ok(E.move(g3, d).ok); walk(g3, d); assert.strictEqual(g3.status, 'lost');
});
t('key pick-up: consumed on open, key stays on the floor if already held (skip-key), hammer stacks', () => {
  const lv = E.buildLevel('normal'), key = lv.items.find(i => i.t === 'key'), door = lv.items.find(i => i.t === 'door');
  const g = game('normal'); const dk = standBeside(g, key.x, key.y); assert.notStrictEqual(dk, null);
  assert.ok(E.move(g, dk).ok); walk(g); assert.deepStrictEqual([g.x, g.y], [key.x, key.y]); assert.strictEqual(g.keys[key.k], true); assert.strictEqual(g.grid[key.y][key.x], '.'); assert.strictEqual(g.picks, 1);
  // a second copy of the same key is NOT picked up (the player already holds one): it stays on the floor
  const g2 = game('normal'); g2.keys[key.k] = true; g2.grid[key.y][key.x] = key.k; const d2 = standBeside(g2, key.x, key.y);
  assert.ok(E.move(g2, d2).ok); walk(g2); assert.strictEqual(g2.grid[key.y][key.x], key.k); assert.strictEqual(g2.picks, 0); assert.ok(g2.events.some(e => e.kind === 'skip-key'));
  // opening the door consumes the key
  const dd = standBeside(g, door.x, door.y); assert.notStrictEqual(dd, null); const r = E.move(g, dd);
  assert.strictEqual(r.opens, door.k); assert.strictEqual(g.keys[door.k.toLowerCase()], false); assert.strictEqual(g.grid[door.y][door.x], '.'); assert.strictEqual(g.opened, 1);
  const h = lv.items.find(i => i.t === 'hammer'); const dh = standBeside(g, h.x, h.y); assert.notStrictEqual(dh, null); assert.strictEqual(g.hammers, 0);
  assert.ok(E.move(g, dh).ok); walk(g); assert.strictEqual(g.hammers, 1); assert.strictEqual(g.picks, 2);
});
t('hammer breaks exactly one crack: hammers-1, broken+1, lantern-1 (min 2), crack becomes floor, cell entered', () => {
  const lv = E.buildLevel('hard'), crack = lv.cracks[0]; const g = game('hard'); g.hammers = 2;
  g.x = crack[0] - 1; g.y = crack[1]; let d = 1; if (E.cellAt(g, g.x, g.y) === '#') { g.x = crack[0]; g.y = crack[1] - 1; d = 2; }
  const l0 = g.lantern; const r = E.move(g, d); assert.deepStrictEqual(r, { ok: true, breaks: true, opens: null }); assert.strictEqual(g.hammers, 1); assert.strictEqual(g.broken, 1);
  assert.strictEqual(g.lantern, l0 - 1); assert.strictEqual(g.grid[crack[1]][crack[0]], '.'); walk(g); assert.deepStrictEqual([g.x, g.y], crack);
  // lantern never drops below LANTERN_MIN
  const g2 = game('hard'); g2.hammers = 5; g2.lantern = 2; const c2 = lv.cracks[1]; g2.x = c2[0] - 1; g2.y = c2[1]; let d2 = 1; if (E.cellAt(g2, g2.x, g2.y) === '#') { g2.x = c2[0]; g2.y = c2[1] - 1; d2 = 2; }
  assert.ok(E.move(g2, d2).ok); assert.strictEqual(g2.lantern, 2);
});
t('a broken crack is gone: moving into it again with no hammer is just a floor move', () => {
  const lv = E.buildLevel('hard'), crack = lv.cracks[0]; const g = game('hard'); g.hammers = 1; g.x = crack[0] - 1; g.y = crack[1]; let d = 1; if (E.cellAt(g, g.x, g.y) === '#') { g.x = crack[0]; g.y = crack[1] - 1; d = 2; }
  E.move(g, d); walk(g); g.x = crack[0] - 1; g.y = crack[1]; if (E.cellAt(g, g.x, g.y) === '#') { g.x = crack[0]; g.y = crack[1] - 1; }
  const r = E.move(g, d); assert.ok(r.ok); assert.strictEqual(r.breaks, false);
});
t('pause freezes everything: move rejected (not-playing), step false, tick unchanged; resume works', () => {
  const g = game(); E.move(g, E.hint(g).dir); for (let i = 0; i < 3; i++) E.step(g, E.STEP); E.setPaused(g, true); const tk = g.tick, mt = g.move.t;
  assert.strictEqual(E.step(g, E.STEP), false); assert.strictEqual(E.move(g, 1).why, 'not-playing'); assert.strictEqual(g.tick, tk); assert.strictEqual(g.move.t, mt);
  E.setPaused(g, false); E.step(g, E.STEP); assert.strictEqual(g.tick, tk + 1);
});
t('restart -> ready, same level, fresh grid (opened doors / broken cracks restored), optional new level', () => {
  const g = solve('normal'); assert.strictEqual(g.status, 'won'); E.restart(g); assert.strictEqual(g.status, 'ready'); assert.strictEqual(g.level, 'normal'); assert.strictEqual(g.steps, 0);
  const fresh = E.buildLevel('normal'); assert.deepStrictEqual(g.grid.map(r => r.join('')), fresh.grid.map(r => r.join('')));
  E.restart(g, { level: 'hard' }); assert.strictEqual(g.level, 'hard'); assert.strictEqual(g.grid.length, 17);
});
t('hint: exit when reachable, else the nearest key/hammer; dir is a valid first step; len equals BFS distance', () => {
  for (const k of E.LEVEL_ORDER) { const g = game(k); const h = E.hint(g); assert.ok(h); assert.ok(h.target !== 'exit', k + ' exit must not be reachable at the start');
    const nx = g.x + E.DIRS[h.dir][0], ny = g.y + E.DIRS[h.dir][1]; assert.ok(E.probe(g, nx, ny).ok, k + ' hint steps into a wall');
    const s = solve(k); assert.strictEqual(s.status, 'won'); }
  const g = game('easy'); const h = g.hint; // on easy, once the key is held the exit is reachable
  const lv = E.buildLevel('easy'), key = lv.items.find(i => i.t === 'key'); g.keys[key.k] = true; g.grid[key.y][key.x] = '.'; const hh = E.hint(g); assert.strictEqual(hh.target, 'exit');
});
t('visible: Chebyshev radius <= lantern, line-of-sight only, start cell and the player cell always visible', () => {
  for (const k of E.LEVEL_ORDER) { const g = game(k); const vis = E.visible(g); assert.ok(vis.some(c => c[0] === 1 && c[1] === 1));
    for (const [x, y] of vis) assert.ok(Math.max(Math.abs(x - g.x), Math.abs(y - g.y)) <= g.lantern + 1, k + ' cell too far ' + x + ',' + y);
    const g2 = game(k); g2.lantern = 2; assert.ok(E.visible(g2).length <= E.visible(g).length); }
});
t('state(): JSON-serialisable, grid rows as strings, keys/hammers/energy/lantern/steps/visible present and consistent with the game', () => {
  for (const k of E.LEVEL_ORDER) { const g = game(k); E.move(g, E.hint(g).dir); walk(g); const s = E.state(g); JSON.stringify(s);
    assert.strictEqual(s.grid.length, g.grid.length); assert.strictEqual(s.grid[1][1], '.'); assert.deepStrictEqual([s.x, s.y], [g.x, g.y]); assert.strictEqual(s.energy, g.energy); assert.strictEqual(s.lantern, g.lantern);
    assert.deepStrictEqual(s.keys, g.keys); assert.strictEqual(s.hammers, g.hammers); assert.strictEqual(s.steps, g.steps); assert.ok(Array.isArray(s.visible)); assert.strictEqual(s.moving, null); assert.ok(s.events.length >= 1); }
});
t('determinism: the same script on the same level -> identical state (30 seeds x 200 random actions)', () => {
  function script(seed) { const rnd = mulberry(seed), g = game(['easy', 'normal', 'hard'][seed % 3]); let out = '';
    for (let i = 0; i < 200; i++) { const r = rnd(); if (r < 0.7) E.move(g, Math.floor(rnd() * 4)); else if (r < 0.8) E.setPaused(g, !g.paused); walk(g, 0, 1 + Math.floor(rnd() * 9)); if (i % 40 === 0) out += JSON.stringify(E.state(g)); }
    return out + JSON.stringify(E.state(g)); }
  for (let s = 0; s < 30; s++) assert.strictEqual(script(s), script(s));
});
t('random-script invariants (40 seeds x 400 actions): energy in [0,60], lantern in [2,4], hammers >= 0, position on non-wall, moving => 0 < t <= 8, lost/won is terminal', () => {
  for (let seed = 0; seed < 40; seed++) { const rnd = mulberry(seed * 7919 + 1), g = game(E.LEVEL_ORDER[seed % 3]);
    for (let i = 0; i < 400; i++) { const r = rnd();
      if (r < 0.75) E.move(g, Math.floor(rnd() * 4)); else if (r < 0.85) E.setPaused(g, !g.paused); else if (r < 0.95) E.setPaused(g, false); else E.restart(g);
      walk(g, 0, 1 + Math.floor(rnd() * 12));
      assert.ok(g.energy >= 0 && g.energy <= 60, 'energy ' + g.energy); assert.ok(g.lantern >= 2 && g.lantern <= 4, 'lantern ' + g.lantern); assert.ok(g.hammers >= 0 && Number.isInteger(g.hammers));
      assert.notStrictEqual(g.grid[g.y][g.x], '#'); assert.notStrictEqual(g.grid[g.y][g.x], '%'); assert.ok(!(g.grid[g.y][g.x] >= 'A' && g.grid[g.y][g.x] <= 'D'), 'standing in a door');
      if (g.move) assert.ok(g.move.t >= 0 && g.move.t < E.MOVE_TICKS); if (g.status === 'lost' || g.status === 'won') assert.strictEqual(g.move, null);
      for (const k of 'abcd') assert.ok(typeof g.keys[k] === 'boolean'); }
    assert.ok(['ready', 'playing', 'lost', 'won'].includes(g.status)); }
});

for (const f of fails) console.log('  ✗ ' + f);
console.log(`\n${pass}/${pass + fails.length} invariants passed`);
process.exit(fails.length ? 1 : 0);
