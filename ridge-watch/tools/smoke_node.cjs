// Node smoke test for RidgeEngine (no browser). usage: node tools/smoke_node.js
globalThis.window = undefined;
require('../app/engine.js');
const E = globalThis.RidgeEngine;
const assert = require('assert');

console.log('path cells', E.PATH_CELLS.length, 'pathLength', E.pathLength());
// serpentine: 5 bands x 16 = 80 + 4 drops = 84
assert.strictEqual(E.PATH_CELLS.length, 84);
// all path cells unique
const set = new Set(E.PATH_CELLS.map(p => p.join(',')));
assert.strictEqual(set.size, 84);
// distToCell at integer distances equals the cell
const p0 = E.distToCell(0), p84 = E.distToCell(83.999);
console.log('d=0 ->', p0, ' d=83.999 ->', p84);
assert.deepStrictEqual(p0, { x: 0, y: 0 });

// ---- scenario: place gun at (1,1) (not path: row 1 is a drop row only at col 15), start wave 1, step 30 s
let g = E.createGame({ seed: 1 });
console.log('gold', g.gold, 'lives', g.lives, 'phase', g.wavePhase);
assert.strictEqual(g.gold, 220);
// (1,1) is not on path (row 1 only has (1,15))
assert.strictEqual(E.isPath(1, 1), false);
assert.strictEqual(E.isPath(1, 15), true);
let r = E.placeTower(g, 1, 1, 'gun');
console.log('place', r);
assert.strictEqual(r.ok, true); assert.strictEqual(g.gold, 170);
// placement on path rejected
r = E.placeTower(g, 0, 3, 'gun'); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, 'on-path');
// upgrade
r = E.upgradeTower(g, 1, 1); console.log('upgrade', r); assert.strictEqual(r.ok, true); assert.strictEqual(r.lvl, 2);
assert.strictEqual(g.gold, 170 - 35);
// start wave
r = E.startWave(g); assert.strictEqual(r.ok, true); assert.strictEqual(g.wave, 1); assert.strictEqual(g.wavePhase, 'spawning');
// step 1s: 6 runners at 0.8 gap -> after 1s 2 spawned
for (let i = 0; i < 30; i++) E.step(g, E.STEP);
console.log('t=1 enemies', g.enemies.length, 'first dist', g.enemies[0] && g.enemies[0].dist);
assert.ok(g.enemies.length >= 1);
// step until wave clear or lost (max 120 s)
let t = 0; while (g.wavePhase === 'spawning' && t < 120) { E.step(g, E.STEP); t += E.STEP; }
console.log('after wave: phase', g.wavePhase, 'time', g.time.toFixed(2), 'gold', g.gold, 'lives', g.lives, 'kills', g.towers[0].kills, 'score', g.score); if (g.towers[0].kills < 5 || g.lives < 19) { console.error('engine regressed'); process.exit(1); }
const s = E.state(g);
console.log('state keys', Object.keys(s).join(','));
console.log('tower', s.towers[0]);

// ---- determinism: same inputs -> same state
function runScript() {
  const g = E.createGame({ seed: 7 });
  E.placeTower(g, 1, 1, 'gun'); E.placeTower(g, 3, 2, 'cannon'); E.startWave(g);
  for (let i = 0; i < 600; i++) E.step(g, E.STEP);
  return JSON.stringify(E.state(g));
}
assert.strictEqual(runScript(), runScript());
console.log('determinism OK');

// ---- sell
g = E.createGame({}); E.placeTower(g, 1, 1, 'gun'); E.placeTower(g, 1, 2, 'tesla');
r = E.sellTower(g, 1, 1); console.log('sell', r, 'gold', g.gold); assert.strictEqual(r.ok, true); assert.strictEqual(g.gold, 220 - 50 - 120 + 30);
// leak: no towers, wave 1 -> all leak, lives 20-6=14
g = E.createGame({}); E.startWave(g); t = 0; while (g.wavePhase === 'spawning' && t < 200) { E.step(g, E.STEP); t += E.STEP; }
console.log('no-tower wave: lives', g.lives, 'phase', g.wavePhase, 't', g.time.toFixed(1));
assert.strictEqual(g.lives, 14); assert.strictEqual(g.wavePhase, 'build');
console.log('ALL SMOKE OK');
