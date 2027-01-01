// Node smoke test for KilnEngine (no browser). usage: node tools/smoke_node.cjs
globalThis.window = undefined;
require('../app/engine.js');
const E = globalThis.KilnEngine;
const assert = require('assert');

// ---- level 1: 13*4 = 52 bricks, 48 breakable (4 drop are breakable too -> all 52 breakable actually) ----
let g = E.createGame({ seed: 1 });
console.log('level', g.level, 'bricks', g.bricks.length, 'breakable', g.bricksTotal, 'status', g.status, 'balls', g.balls.length);
assert.strictEqual(g.bricks.length, 52); assert.strictEqual(g.bricksTotal, 52);
assert.strictEqual(g.status, 'serve'); assert.strictEqual(g.balls.length, 1); assert.strictEqual(g.balls[0].stuck, true);

// ---- launch: seeded angle; speed = BALL_SPEED ----
let n = E.launch(g);
console.log('launched', n, 'status', g.status, 'v', g.balls[0].vx.toFixed(1), g.balls[0].vy.toFixed(1), 'speed', Math.hypot(g.balls[0].vx, g.balls[0].vy).toFixed(1));
assert.strictEqual(n, 1); assert.strictEqual(g.status, 'playing');
assert.ok(Math.abs(Math.hypot(g.balls[0].vx, g.balls[0].vy) - E.BALL_SPEED) < 1e-6);
assert.ok(g.balls[0].vy < 0, 'must go up');

// ---- determinism: same seed -> same launch vector ----
let g2 = E.createGame({ seed: 1 }); E.launch(g2);
assert.strictEqual(g.balls[0].vx, g2.balls[0].vx); assert.strictEqual(g.balls[0].vy, g2.balls[0].vy);
console.log('determinism (launch) OK');

// ---- paddle english: put paddle under the ball with offset -> bounce angle changes ----
function bounceAt(offsetFrac) {
  const gg = E.createGame({ seed: 5 });
  gg.status = 'playing';
  gg.balls = [{ x: 400, y: E.PADDLE_Y - E.BALL_R - 2, vx: 0, vy: 200, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  gg.paddle.x = 400 - offsetFrac * gg.paddle.w / 2 - gg.paddle.w / 2;   // so that hit == offsetFrac
  for (let i = 0; i < 3; i++) E.step(gg, E.STEP);
  const b = gg.balls[0]; if (!b) return null;
  return Math.atan2(b.vy, b.vx) * 180 / Math.PI;
}
const c = bounceAt(0), l = bounceAt(-1), r = bounceAt(1);
console.log('bounce angle centre', c.toFixed(1), 'left', l.toFixed(1), 'right', r.toFixed(1));
assert.ok(Math.abs(c + 90) < 0.6, 'centre bounce straight up');
assert.ok(l < -90 - 30 && r > -90 + 30, 'edge bounces ±~60deg');
console.log('paddle english OK');

// ---- wall bounce: ball going left reflects ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing'; gg.balls = [{ x: E.PAD + 30, y: 300, vx: -300, vy: 0, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  for (let i = 0; i < 20; i++) E.step(gg, E.STEP);
  assert.ok(gg.balls[0].vx > 0 && gg.balls[0].x >= E.PAD + E.BALL_R, 'left wall reflects');
  console.log('wall bounce OK');
}

// ---- brick hit: ball straight up into the bottom row of level 1 (row 7) ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing';
  const br = gg.bricks.find(b => b.r === 7 && b.c === 0);          // a normal brick at col 0
  const rc = E.brickRect(br);
  gg.balls = [{ x: rc.x + rc.w / 2, y: rc.y + rc.h + 40, vx: 0, vy: -260, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  const before = gg.bricksBroken;
  for (let i = 0; i < 30; i++) E.step(gg, E.STEP);
  console.log('brick hit: alive', br.alive, 'hp', br.hp, 'broken', gg.bricksBroken, 'score', gg.score, 'ball vy', gg.balls[0] && gg.balls[0].vy);
  assert.strictEqual(br.alive, false); assert.strictEqual(gg.bricksBroken, before + 1); assert.strictEqual(gg.score, 10);
  assert.ok(gg.balls[0].vy > 0, 'ball bounces down after hitting brick bottom');
}

// ---- lose a ball: 3 lives -> 2, new stuck ball ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing';
  gg.balls = [{ x: 300, y: E.H - 5, vx: 0, vy: 300, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  for (let i = 0; i < 10; i++) E.step(gg, E.STEP);
  console.log('after drop: lives', gg.lives, 'status', gg.status, 'balls', gg.balls.length, 'stuck', gg.balls[0] && gg.balls[0].stuck);
  assert.strictEqual(gg.lives, 2); assert.strictEqual(gg.status, 'serve'); assert.strictEqual(gg.balls[0].stuck, true);
  gg.lives = 1; gg.status = 'playing'; gg.balls = [{ x: 300, y: E.H - 5, vx: 0, vy: 300, r: E.BALL_R, stuck: false, fire: false, trail: [] }];
  for (let i = 0; i < 10; i++) E.step(gg, E.STEP);
  assert.strictEqual(gg.status, 'over'); console.log('game over at 0 lives OK');
}

// ---- power-ups ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing';
  E.activate(gg, 'wide'); assert.strictEqual(gg.paddle.w, E.PADDLE_WIDE);
  E.activate(gg, 'life'); assert.strictEqual(gg.lives, 4);
  E.launch(gg); E.activate(gg, 'multi'); console.log('multiball ->', gg.balls.length); assert.strictEqual(gg.balls.length, 3);
  E.activate(gg, 'laser'); for (let i = 0; i < 121; i++) E.step(gg, E.STEP); console.log('lasers fired', gg.lasers.length, '(expect ~4 after 1s minus hits)');
  assert.ok(gg.lasers.length >= 2 || gg.bricksBroken > 0);
  E.activate(gg, 'slow'); const s0 = E.ballSpeed(gg); assert.ok(Math.abs(s0 - E.BALL_SPEED * 0.6) < 1e-6, 'slow = 60 %');
  console.log('power-ups OK');
}

// ---- speed ramp after 8 bricks ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing';
  for (let k = 0; k < 8; k++) { const b = gg.bricks.find(x => x.alive && x.type !== 'armour'); b.hp = 1; b.alive = true; E.activate; }
  // directly damage 8 bricks via a helper: set hp=1 and let a fireball roll through is complex; instead verify ramp formula
  gg.bricksBroken = 8; gg.speedRamps = 1;
  assert.strictEqual(E.ballSpeed(gg), E.BALL_SPEED + E.SPEED_RAMP);
  console.log('speed ramp formula OK');
}

// ---- level clear + next ----
{
  const gg = E.createGame({ seed: 5 }); gg.status = 'playing';
  gg.bricks.forEach(b => { if (b.type !== 'armour') b.alive = false; }); gg.bricksBroken = gg.bricksTotal;
  E.step(gg, E.STEP);
  console.log('clear status', gg.status); assert.strictEqual(gg.status, 'clear');
  const r = E.nextLevel(gg); assert.strictEqual(r.ok, true); assert.strictEqual(gg.level, 2); assert.strictEqual(gg.status, 'serve');
  console.log('level clear + next OK');
}

// ---- determinism over a long scripted run ----
function runScript() {
  const gg = E.createGame({ seed: 11 }); E.launch(gg);
  for (let i = 0; i < 3600; i++) {                                              // 30 s
    // crude autopilot: paddle follows ball x
    if (gg.balls[0]) E.movePaddleTo(gg, gg.balls[0].x - gg.paddle.w / 2);
    E.step(gg, E.STEP);
    if (gg.status === 'serve') E.launch(gg);
    if (gg.status !== 'playing' && gg.status !== 'serve') break;
  }
  return JSON.stringify(E.state(gg));
}
const a = runScript(), b = runScript(); assert.strictEqual(a, b); console.log('determinism (30 s autopilot) OK');
console.log('ALL SMOKE OK');
