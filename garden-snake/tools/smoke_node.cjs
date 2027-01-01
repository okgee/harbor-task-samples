// Node smoke for the garden-snake engine (no browser). Loads the UMD oracle or the app engine.
'use strict';
const path = require('path'), fs = require('fs');
function pick() {
  for (const p of [process.env.ENGINE, path.resolve(__dirname, '..', 'solution', 'engine.oracle.js'), path.resolve(__dirname, '..', 'app', 'engine.js')]) {
    if (p && fs.existsSync(p)) return p;
  }
}
const file = pick(); const E = require(file);
console.log('engine:', path.relative(path.resolve(__dirname, '..'), file));
const ok = (n, c, d) => { console.log((c ? 'PASS ' : 'FAIL ') + n, c ? '' : JSON.stringify(d)); if (!c) process.exitCode = 1; };

// 1. start -> moves right at 8 ticks/s (1 cell per 0.125 s)
let g = E.createGame({ seed: 1 }); E.start(g);
for (let i = 0; i < 120; i++) E.step(g, E.STEP);
let s = E.state(g);
ok('after 1 s: snakeTick 8, head at c=19 (start 11 + 8)', s.snakeTick === 8 && s.snake[0].c === 19 && s.snake[0].r === 9, { tick: s.snakeTick, head: s.snake[0] });

// 2. turn queue: two quick turns inside one tick are honoured; 180° ignored
g = E.createGame({ seed: 1 }); E.start(g);
const r1 = E.turn(g, 'up'), r2 = E.turn(g, 'left'), r3 = E.turn(g, 'down');   // 'down' is reverse of 'up' (queued) -> must be rejected
ok('turn accepts up + left, rejects 180° (down while up queued)', r1 && r2 && !r3, { r1, r2, r3 });

// 3. determinism over 30 s autopilot-free scripted input
const run = () => { const g = E.createGame({ seed: 7 }); E.start(g); const seq = ['up', 'right', 'down', 'right', 'up', 'left', 'down', 'right']; for (let i = 0; i < 3600; i++) { if (i % 30 === 0) E.turn(g, seq[(i / 30) % seq.length]); E.step(g, E.STEP); } return JSON.stringify(E.state(g)); };
ok('determinism (seed 7, 30 s scripted)', run() === run());

// 4. wrap-around on the right edge (layout 1 = Meadow, no walls)
g = E.createGame({ seed: 1, layout: 1 }); E.start(g);
for (let i = 0; i < 120 * 3; i++) E.step(g, E.STEP);
s = E.state(g);
ok('wrap: head on the left half after 3 s straight right, lives 3, no death event', s.lives === 3 && s.snake[0].c < 12 && !s.events.some(e => e.kind === 'death'), { head: s.snake[0], lives: s.lives });

// 5. wall death in layout 2 (Hedges) and respawn with half length
g = E.createGame({ seed: 1, layout: 2 }); E.start(g);
for (let i = 0; i < 120 * 2 && !g.events.some(e => e.kind === 'respawn'); i++) E.step(g, E.STEP);
for (let i = 0; i < 30; i++) E.step(g, E.STEP);
s = E.state(g);
ok('Hedges: straight right dies on a wall once, lives 2, respawned on a wall-free row facing right, length 3', s.lives === 2 && s.events.some(e => e.kind === 'death' && e.cause === 'wall') && s.status === 'playing' && s.snake.length === 3 && s.snake[0].r !== 9, { lives: s.lives, status: s.status, len: s.snake.length, head: s.snake[0], ev: s.events.map(e => e.kind) });

// 6. eating: force an apple directly in front
g = E.createGame({ seed: 1 }); E.start(g);
const head = g.snake[0]; g.food = { r: head.r, c: head.c + 1, kind: 'apple', born: 0, expires: Infinity }; g.special = null;
const len0 = g.snake.length;
for (let i = 0; i < 30; i++) E.step(g, E.STEP);
s = E.state(g);
ok('eat apple: +10 pts, combo 1, len +1, apples 1, new apple placed', s.score === 10 && s.snake.length === len0 + 1 && s.apples === 1 && s.food, { score: s.score, len: s.snake.length, apples: s.apples });

// 7. combo: second food within 4 s -> combo 2 -> 20 pts for an apple
head.r = g.snake[0].r; g.food = { r: g.snake[0].r, c: g.snake[0].c + 1, kind: 'apple', born: g.time, expires: Infinity };
for (let i = 0; i < 15; i++) E.step(g, E.STEP);
s = E.state(g);
ok('combo: second apple within 4 s scores 20 (10 x 2)', s.score === 30 && s.combo === 2, { score: s.score, combo: s.combo });

// 8. speed ramp every 5 apples
g = E.createGame({ seed: 1 }); E.start(g);
for (let k = 0; k < 5; k++) { g.food = { r: g.snake[0].r, c: g.snake[0].c + 1, kind: 'apple', born: g.time, expires: Infinity }; g.special = null; for (let i = 0; i < 15; i++) E.step(g, E.STEP); }
s = E.state(g);
ok('5 apples -> tickRate 9', s.apples === 5 && s.speedUps === 1 && s.tickRate === 9, { apples: s.apples, ups: s.speedUps, rate: s.tickRate });

// 9. self collision -> death; ghost prevents it
g = E.createGame({ seed: 1 }); E.start(g);
// make a long snake so a self-hit is possible: grow by 6, then loop up-left-down
for (let k = 0; k < 6; k++) { g.food = { r: g.snake[0].r, c: g.snake[0].c + 1, kind: 'golden', born: g.time, expires: Infinity }; g.special = null; for (let i = 0; i < 15; i++) E.step(g, E.STEP); }
const lenA = g.snake.length;
E.turn(g, 'up'); for (let i = 0; i < 15; i++) E.step(g, E.STEP); E.turn(g, 'left'); for (let i = 0; i < 15 * 3; i++) E.step(g, E.STEP); E.turn(g, 'down'); for (let i = 0; i < 15 * 2; i++) E.step(g, E.STEP);
s = E.state(g);
ok('self collision -> death (lives 2), respawn half length', s.lives === 2 && s.events.some(e => e.kind === 'death' && e.cause === 'self'), { lives: s.lives, lenA, ev: s.events.map(e => e.kind) });

// 10. paused freezes; over at 0 lives
g = E.createGame({ seed: 1 }); E.start(g); E.setPaused(g, true); const t0 = g.time; for (let i = 0; i < 120; i++) E.step(g, E.STEP);
ok('paused: time frozen', g.time === t0);
g = E.createGame({ seed: 1, layout: 2 }); E.start(g); for (let i = 0; i < 120 * 30 && g.status !== 'over'; i++) E.step(g, E.STEP);
ok('three wall deaths -> over', g.status === 'over' && g.lives === 0, { status: g.status, lives: g.lives });
console.log('smoke done');
