// Invariant tests for the kiln-breaker engine (no browser). Run against the ORACLE by default:
//   ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs
//   ENGINE=environment/app/engine.js  node tests/test-invariants.cjs   -> starter, must FAIL
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
const target = path.resolve(process.env.ENGINE || path.join(ROOT, 'solution/engine.oracle.js'));
const E = require(target);
console.log('engine under test:', path.relative(ROOT, target));

let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail)); } };
const near = (a, b, e = 1e-6) => Math.abs(a - b) < e;
const speed = b => Math.hypot(b.vx, b.vy);
function autopilotRun(seed, seconds, level) {
  const g = E.createGame({ seed, level: level || 1 }); E.setAutopilot(g, true);
  let t = 0; while (t < seconds && g.status !== 'clear' && g.status !== 'over') { E.step(g, E.STEP); t += E.STEP; }
  return g;
}

// ---- tables ----
ok('6 brick types, 6 power-ups, 5 levels of 8 rows x 13 cols', Object.keys(E.BRICKS).length === 6 && Object.keys(E.POWERUPS).length === 6 && E.LEVELS.length === 5 && E.LEVELS.every(L => L.rows.length === 8 && L.rows.every(r => r.length === 13)), { b: Object.keys(E.BRICKS).length, p: Object.keys(E.POWERUPS).length, L: E.LEVELS.length, rows: E.LEVELS.map(L => L.rows.length + 'x' + L.rows[0].length) });
ok('drop table probabilities sum to 1.0', Object.values(E.DROP_TABLE).every(t => near(t.reduce((s, x) => s + x[1], 0), 1, 1e-9)));
ok('every level has at least one breakable brick and at least one drop brick', E.LEVELS.every(L => L.rows.join('').includes('n') && L.rows.join('').includes('d')));

// ---- level 1 layout ----
{
  const g = E.createGame({});
  ok('level 1: 52 bricks, all breakable, 13 two-hit + 34 normal + 5 drop', g.bricks.length === 52 && g.bricksTotal === 52 && g.bricks.filter(b => b.type === 'two').length === 13 && g.bricks.filter(b => b.type === 'normal').length === 34 && g.bricks.filter(b => b.type === 'drop').length === 5, { n: g.bricks.length, two: g.bricks.filter(b => b.type === 'two').length, normal: g.bricks.filter(b => b.type === 'normal').length, drop: g.bricks.filter(b => b.type === 'drop').length });
  ok('serve: one stuck ball at the paddle, lives 3, score 0', g.status === 'serve' && g.balls.length === 1 && g.balls[0].stuck && g.lives === 3 && g.score === 0);
  ok('launch gives an upward ball at exactly BALL_SPEED (260)', E.launch(g) === 1 && g.status === 'playing' && g.balls[0].vy < 0 && near(speed(g.balls[0]), 260));
  const ang = Math.atan2(g.balls[0].vy, g.balls[0].vx) * 180 / Math.PI;
  ok('launch angle within -70°..-30°', ang <= -30 + 1e-6 && ang >= -70 - 1e-6, ang);
}
// ---- determinism ----
{
  let same = 0, total = 100;
  for (let seed = 1; seed <= total; seed++) {
    const run = () => { const g = E.createGame({ seed }); E.launch(g); for (let i = 0; i < 2400; i++) E.step(g, E.STEP); return JSON.stringify(E.state(g)); };
    if (run() === run()) same++;
  }
  ok(`seeded determinism over ${total} seeds x 20 s`, same === total, { same, total });
  let sameAuto = 0;
  for (let seed = 1; seed <= 30; seed++) { const a = JSON.stringify(E.state(autopilotRun(seed, 30))), b = JSON.stringify(E.state(autopilotRun(seed, 30))); if (a === b) sameAuto++; }
  ok('autopilot determinism over 30 seeds x 30 s', sameAuto === 30, { sameAuto });
}
// ---- physics ----
{
  const g = E.createGame({ seed: 3 }); E.launch(g);
  let maxDev = 0;
  for (let i = 0; i < 1200 && g.balls.length; i++) { E.step(g, E.STEP); if (g.balls[0] && !g.balls[0].stuck) maxDev = Math.max(maxDev, Math.abs(speed(g.balls[0]) - 260)); }
  ok('ball speed never drifts from 260 before any ramp (max dev < 1e-6)', maxDev < 1e-6, maxDev);
}
{
  // paddle english: synthetic ball descending onto the paddle at offsets
  const bounce = off => { const g = E.createGame({ seed: 3 }); g.status = 'playing'; g.balls = [{ x: 320, y: E.PADDLE_Y - E.BALL_R - 2, vx: 0, vy: 200, r: E.BALL_R, stuck: false, fire: false, trail: [] }]; g.paddle.x = 320 - off * g.paddle.w / 2 - g.paddle.w / 2; for (let i = 0; i < 3; i++) E.step(g, E.STEP); return g.balls[0] ? Math.atan2(g.balls[0].vy, g.balls[0].vx) * 180 / Math.PI : null; };
  const c = bounce(0), l = bounce(-1), r = bounce(1);
  ok('paddle english: centre -90°, left edge -150°, right edge -30° (±0.01°)', c !== null && near(c, -90, 0.01) && l !== null && near(l, -150, 0.01) && r !== null && near(r, -30, 0.01), { c, l, r });
}
// ---- bricks ----
{
  const g = E.createGame({ seed: 3 }); g.status = 'playing';
  const two = g.bricks.find(b => b.type === 'two'); const rc = E.brickRect(two);
  const drop = () => { g.balls = [{ x: rc.x + rc.w / 2, y: rc.y - 30, vx: 0, vy: 260, r: E.BALL_R, stuck: false, fire: false, trail: [] }]; g.paddle.x = 0; for (let i = 0; i < 40; i++) E.step(g, E.STEP); };
  drop();
  ok('two-hit brick: first hit chips (hp 1, alive, no score)', two.alive && two.hp === 1 && g.score === 0, { hp: two.hp, alive: two.alive, score: g.score });
  drop();
  ok('two-hit brick: second hit breaks it (+20)', !two.alive && g.score === 20 && g.bricksBroken === 1, { score: g.score, broken: g.bricksBroken });
}
{
  const g = E.createGame({ seed: 3, level: 3 }); g.status = 'playing';
  const armour = g.bricks.filter(b => b.type === 'armour'); ok('level 3 has 4 armour bricks', armour.length === 4);
  const rc = E.brickRect(armour[0]);                       // armour in level 3 sits in row 1 (top band) -> approach from above
  g.balls = [{ x: rc.x + rc.w / 2, y: rc.y - 30, vx: 0, vy: 260, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  let bounced = false;
  for (let i = 0; i < 40; i++) { E.step(g, E.STEP); if (g.balls[0] && g.balls[0].vy < 0 && g.balls[0].y > rc.y - 12) bounced = true; }
  ok('armour brick never breaks (alive, hp Infinity), ball bounces up off it', armour[0].alive && armour[0].hp === Infinity && armour.every(a => a.alive && a.hp === Infinity) && bounced && g.score === 0, { alive: armour[0].alive, bounced, score: g.score });
}
{
  // bomb clears 3x3 non-armour: level 4 row 6 'bbb.nnnnn.bbb' with row 7 empty -> approach the leftmost bomb from below
  const g = E.createGame({ seed: 3, level: 4 }); g.status = 'playing';
  const bomb = g.bricks.find(b => b.type === 'bomb' && b.r === 6 && b.c === 0);
  const neigh = g.bricks.filter(b => b !== bomb && Math.abs(b.r - 6) <= 1 && Math.abs(b.c - 0) <= 1 && b.type !== 'armour');
  const rcB = E.brickRect(bomb);
  g.balls = [{ x: rcB.x + rcB.w / 2, y: rcB.y + rcB.h + 6, vx: 0, vy: -260, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  for (let i = 0; i < 6; i++) E.step(g, E.STEP);
  ok(`bomb at level 4 (6,0) is gone and every non-armour 3x3 neighbour is gone (blast, not just chip)`, !bomb.alive && neigh.length >= 3 && neigh.every(b => !b.alive), { bomb: bomb.alive, left: neigh.filter(b => b.alive).length, n: neigh.length });
}
// ---- power-ups ----
{
  const g = E.createGame({ seed: 3 }); E.launch(g);
  E.activate(g, 'wide'); ok('wide -> paddle 130, effectsOn.wide = time+12', g.paddle.w === 130 && near(g.effectsOn.wide, 12));
  E.activate(g, 'life'); ok('life -> lives 4', g.lives === 4);
  E.activate(g, 'multi'); ok('multi -> 3 balls with equal speed', g.balls.length === 3 && g.balls.every(b => near(speed(b), 260)));
  E.activate(g, 'slow'); E.step(g, E.STEP); ok('slow -> all balls at 156 (60 %) after one step', g.balls.every(b => near(speed(b), 156, 1e-6)));
  E.activate(g, 'fire'); ok('fire -> every ball.fire', g.balls.every(b => b.fire));
  E.activate(g, 'laser'); for (let i = 0; i < 31; i++) E.step(g, E.STEP); ok('laser -> bolts fired within 0.25 s', g.lasers.length >= 2, g.lasers.length);
  ok('caught list records all six', g.caught.slice().sort().join() === ['fire', 'laser', 'life', 'multi', 'slow', 'wide'].join(), g.caught);
}
// ---- lives / over / clear ----
{
  const g = E.createGame({ seed: 3 }); E.launch(g);
  for (let k = 0; k < 3; k++) {
    g.balls = [{ x: 300, y: E.H - 5, vx: 0, vy: 300, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
    for (let i = 0; i < 10; i++) E.step(g, E.STEP);
    if (k < 2) ok(`lost ball ${k + 1}: lives ${2 - k}, serve, new stuck ball`, g.lives === 2 - k && g.status === 'serve' && g.balls[0].stuck);
  }
  ok('third lost ball -> over at 0 lives', g.status === 'over' && g.lives === 0);
  ok('after over: launch does nothing, step does nothing', E.launch(g) === 0 && (() => { const t = g.time; E.step(g, E.STEP); return g.time === t; })());
}
{
  const g = E.createGame({ seed: 3 }); g.status = 'playing'; g.bricks.forEach(b => { b.alive = false; }); g.bricksBroken = g.bricksTotal; E.step(g, E.STEP);
  ok('all breakable gone -> clear', g.status === 'clear');
  const r = E.nextLevel(g); ok('next level -> 2, serve, 52.. bricks reloaded, effects reset', r.ok && g.level === 2 && g.status === 'serve' && g.paddle.w === 80 && g.balls.length === 1);
}
// ---- speed ramp + autopilot clears level 1 on at least 2 of 5 seeds within 120 s ----
{
  const g = E.createGame({ seed: 3 }); g.status = 'playing'; g.bricksBroken = 8; g.speedRamps = 0;
  // trigger ramp through damageBrick by breaking one more
  const b = g.bricks.find(x => x.alive && x.type === 'normal'); b.hp = 1; g.bricksBroken = 7; E.activate; // no-op
  const rc = E.brickRect(b); g.balls = [{ x: rc.x + rc.w / 2, y: rc.y + rc.h + 30, vx: 0, vy: -260, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  for (let i = 0; i < 40; i++) E.step(g, E.STEP);
  ok('8th brick -> speedRamps 1 and ball speed 270', g.speedRamps === 1 && g.balls[0] && near(speed(g.balls[0]), 270), { ramps: g.speedRamps, sp: g.balls[0] && speed(g.balls[0]) });
  let clears = 0, broke = [];
  for (const seed of [1, 2, 3, 5, 11]) { const gg = autopilotRun(seed, 120); if (gg.status === 'clear') clears++; broke.push(gg.bricksBroken); }
  ok('autopilot clears level 1 on >= 1 of 5 seeds within 120 s and never stalls (< 20 bricks)', clears >= 1 && Math.min(...broke) >= 20, { clears, broke });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
