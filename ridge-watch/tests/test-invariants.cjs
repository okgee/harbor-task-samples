// Invariant tests for the ridge-watch engine (no browser). Run against the ORACLE by default:
//   node tests/test-invariants.cjs                       -> environment/app/engine.js after solve.sh, or app/engine.js
//   ENGINE=path/to/engine.js node tests/test-invariants.cjs
// Against the untouched starter these must FAIL (the stubs do nothing) — that is the intended signal.
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function pick() {
  if (process.env.ENGINE) return path.resolve(process.env.ENGINE);
  for (const p of ['environment/app/engine.js', 'solution/engine.oracle.js', 'app/engine.js']) if (fs.existsSync(path.join(ROOT, p))) {
    const src = fs.readFileSync(path.join(ROOT, p), 'utf8');
    if (/module\.exports/.test(src)) return path.join(ROOT, p);         // UMD build: loadable here
  }
  throw new Error('no loadable engine.js found (expected a UMD build with module.exports)');
}
const target = pick();
const E = require(target);
console.log('engine under test:', path.relative(ROOT, target));

let pass = 0, fail = 0;
function ok(name, cond, detail) { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } }

// ---- static tables ----
ok('lane has 84 unique cells, serpentine 5 bands x 16 + 4 drops', E.PATH_CELLS.length === 84 && new Set(E.PATH_CELLS.map(p => p.join(','))).size === 84);
ok('lane enters at (0,0) and exits at (8,15)', E.PATH_CELLS[0].join() === '0,0' && E.PATH_CELLS[83].join() === '8,15');
ok('lane is contiguous (every step is a 4-neighbour)', E.PATH_CELLS.every((p, i) => i === 0 || Math.abs(p[0] - E.PATH_CELLS[i - 1][0]) + Math.abs(p[1] - E.PATH_CELLS[i - 1][1]) === 1));
ok('12 waves in the table', E.WAVES.length === 12);
ok('every wave references known enemy kinds', E.WAVES.every(w => w.groups.every(g => g[0] in E.ENEMIES)));
ok('four tower types with distinct specials', Object.keys(E.TOWERS).length === 4 && new Set(Object.values(E.TOWERS).map(t => t.special)).size === 4);

// ---- placement legality ----
{
  const g = E.createGame({});
  const a = E.canPlace(g, 0, 3, 'gun'), b = E.canPlace(g, 1, 1, 'gun');
  E.placeTower(g, 1, 1, 'gun');
  const c = E.canPlace(g, 1, 1, 'gun'), d = E.canPlace(g, 10, 0, 'gun'), e = E.canPlace(g, 1, 2, 'nope');
  ok('placement: on-path / grass / occupied / out-of-grid / unknown', !a.ok && a.reason === 'on-path' && b.ok && !c.ok && c.reason === 'occupied' && !d.ok && d.reason === 'out-of-grid' && !e.ok && e.reason === 'unknown-tower', { a, b, c, d, e });
}
{
  const g = E.createGame({}); g.gold = 10;
  ok('placement refused when gold < cost', (() => { const r = E.canPlace(g, 1, 1, 'tesla'); return !r.ok && r.reason === 'no-gold'; })());
}

// ---- economy: upgrade curve and sell refund ----
{
  const g = E.createGame({}); E.placeTower(g, 1, 1, 'gun');          // 220-50 = 170
  const r1 = E.upgradeTower(g, 1, 1), r2 = E.upgradeTower(g, 1, 1), r3 = E.upgradeTower(g, 1, 1);
  ok('upgrade costs 35 then 70, L3 max', r1.ok && r1.cost === 35 && r2.ok && r2.cost === 70 && !r3.ok && r3.reason === 'max-level' && g.gold === 65, { r1, r2, r3, gold: g.gold });
  const t = g.towers[0], s1 = E.towerStats({ type: 'gun', lvl: 1 }), s2 = E.towerStats({ type: 'gun', lvl: 2 }), s3 = E.towerStats(t);
  ok('upgrade multiplies dmg x1.6 / x2.56 and adds +0.2 range per level', Math.abs(s1.dmg - 6) < 1e-9 && Math.abs(s2.dmg - 9.6) < 1e-9 && Math.abs(s3.dmg - 15.36) < 1e-9 && Math.abs(s3.range - 3.0) < 1e-9, { s1, s2, s3 });
  const r = E.sellTower(g, 1, 1);                                     // invested 155 -> 93
  ok('sell refunds 60 % of everything invested (floor)', r.ok && r.refund === 93 && g.gold === 158 && g.towers.length === 0, { r, gold: g.gold });
}

// ---- combat: armour never lets damage drop below 1; bounty credited ----
{
  const g = E.createGame({});
  // brute: 120 hp, armour 2 -> gun L1 (6 dmg) deals 4 per hit -> 30 hits
  E.placeTower(g, 1, 1, 'gun'); E.startWave(g);
  // run wave 1 only; confirm total gold matches bounties
  let t = 0; while (g.wavePhase === 'spawning' && t < 200) { E.step(g, E.STEP); t += E.STEP; }
  const killed = g.towers[0].kills, leaked = 20 - g.lives;
  ok('wave 1: kills + leaks == 6 and every kill paid its bounty', killed + leaked === 6 && g.gold === 170 + killed * 6 + (g.wavePhase === 'build' ? 20 : 0) - 0, { killed, leaked, gold: g.gold, phase: g.wavePhase });
  ok('a single L1 gun is marginal on wave 1 (>=4 kills, >=18 lives) — difficulty is real, not free', killed >= 4 && g.lives >= 18, { killed, lives: g.lives });
}

// ---- leaks and lose ----
{
  const g = E.createGame({ wave: 12 });                            // 6 tanks + 12 brutes + 12 swifts = 30 > 20 lives
  E.startWave(g); let t = 0; while (g.wavePhase === 'spawning' && t < 400) { E.step(g, E.STEP); t += E.STEP; }
  ok('wave 12 with no towers ends in lost at 0 lives', g.wavePhase === 'lost' && g.lives === 0, { phase: g.wavePhase, lives: g.lives });
}

// ---- determinism: same script, same state, 200 different seeds x 40 s ----
{
  let same = 0, total = 200;
  for (let seed = 1; seed <= total; seed++) {
    const run = () => { const g = E.createGame({ seed }); E.placeTower(g, 1, 1, 'gun'); E.placeTower(g, 3, 2, 'cannon'); E.startWave(g); for (let i = 0; i < 1200; i++) E.step(g, E.STEP); return JSON.stringify(E.state(g)); };
    if (run() === run()) same++;
  }
  ok(`seeded determinism over ${total} seeds x 40 s`, same === total, { same, total });
}

// ---- soft-lock: phase never stuck in spawning with nothing left to spawn and nothing alive ----
{
  let stuck = 0;
  for (let seed = 1; seed <= 50; seed++) {
    const g = E.createGame({ seed }); E.placeTower(g, 1, 1, 'tesla'); E.placeTower(g, 3, 14, 'tesla');
    for (let w = 0; w < 12; w++) {
      if (!E.startWave(g).ok) break;
      let t = 0; while (g.wavePhase === 'spawning' && t < 600) { E.step(g, E.STEP); t += E.STEP; }
      if (g.wavePhase === 'spawning' && g.enemies.length === 0 && g.spawnQueue.length === 0 && g.pendingGroups.length === 0) stuck++;
      if (g.wavePhase !== 'build') break;
    }
  }
  ok('no soft-lock: 50 seeds x up to 12 waves never stuck in an empty spawning phase', stuck === 0, { stuck });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
