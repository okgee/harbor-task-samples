// Invariant tests for the garden-snake engine (no browser). Run against the ORACLE by default:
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
const run = (g, sec) => { for (let i = 0; i < Math.round(sec / E.STEP); i++) E.step(g, E.STEP); };
const feed = (g, kind) => { g.food = { r: g.snake[0].r, c: (g.snake[0].c + 1) % E.COLS, kind, born: g.time, expires: Infinity }; };

// ---- tables ----
ok('3 layouts of 18 rows x 24 cols; layout 1 has no walls', E.LAYOUTS.length === 3 && E.LAYOUTS.every(L => L.rows.length === 18 && L.rows.every(r => r.length === 24)) && E.LAYOUTS[0].rows.every(r => !r.includes('#')), E.LAYOUTS.map(L => L.rows.map(r => r.length).join(',')));
ok('6 food kinds with weights summing to 100', Object.keys(E.FOODS).length === 6 && Object.values(E.FOODS).reduce((s, f) => s + f.weight, 0) === 100, Object.values(E.FOODS).map(f => f.weight));
ok('every layout has a spawn row whose centre strip is wall-free', [1, 2, 3].every(l => { const g = E.createGame({ seed: 1, layout: l }); const r = g.snake[0].r; return [8, 9, 10, 11, 12, 13, 14, 15].every(c => !g.walls[r * E.COLS + c]); }));

// ---- spawn / tick cadence ----
{
  const g = E.createGame({ seed: 1 });
  ok('spawn: ready, head (9,11), length 4, lives 3, tickRate 8', g.status === 'ready' && g.snake[0].r === 9 && g.snake[0].c === 11 && g.snake.length === 4 && g.lives === 3 && E.tickRate(g) === 8);
  E.start(g); run(g, 1.0);
  ok('exactly 8 ticks in 1 s (epsilon on the accumulator)', g.snakeTick === 8, g.snakeTick);
  run(g, 2.0);
  ok('24 cells right from c=11 wraps to c=11 after 3 s', g.snake[0].c === 11 && g.lives === 3, g.snake[0]);
}
{
  // direction queue semantics
  const g = E.createGame({ seed: 1 }); E.start(g);
  const a = E.turn(g, 'up'), b = E.turn(g, 'left'), c = E.turn(g, 'down'), d = E.turn(g, 'right');
  ok('queue: up + left accepted, third rejected (full), 180°-of-queued (right vs left) rejected', a && b && !c && !d, { a, b, c, d });
  run(g, 0.25);   // 2 ticks: up then left
  ok('after 2 ticks head is up 1 / left 0 ... (9-1, 11) then (8, 10)', g.snake[0].r === 8 && g.snake[0].c === 10, g.snake[0]);
  const h = E.createGame({ seed: 1 }); E.start(h);
  ok('same direction rejected', E.turn(h, 'right') === false);
}

// ---- determinism ----
{
  let same = 0;
  const script = seed => { const g = E.createGame({ seed }); E.start(g); const seq = ['up', 'right', 'down', 'right', 'up', 'left', 'down', 'right']; for (let i = 0; i < 3600; i++) { if (i % 30 === 0) E.turn(g, seq[(i / 30) % seq.length]); E.step(g, E.STEP); if (g.status === 'over') break; } return JSON.stringify(E.state(g)); };
  for (let seed = 1; seed <= 100; seed++) if (script(seed) === script(seed)) same++;
  ok('seeded determinism over 100 seeds x 30 s scripted input', same === 100, { same });
  let sameFood = 0;
  for (let seed = 1; seed <= 50; seed++) { const g1 = E.createGame({ seed }), g2 = E.createGame({ seed }); if (JSON.stringify(E.state(g1).food) === JSON.stringify(E.state(g2).food) && JSON.stringify(E.state(g1).special) === JSON.stringify(E.state(g2).special)) sameFood++; }
  ok('same seed -> same initial food / special placement over 50 seeds', sameFood === 50, { sameFood });
}

// ---- eating, combo, growth ----
{
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'apple'); run(g, 0.25);
  ok('apple: +10, combo 1, length 5, apples 1, new apple not on the snake / a wall', g.score === 10 && g.combo === 1 && g.snake.length === 5 && g.apples === 1 && g.food && !g.snake.some(p => p.r === g.food.r && p.c === g.food.c) && !g.walls[g.food.r * E.COLS + g.food.c], { score: g.score, len: g.snake.length, food: g.food });
  feed(g, 'apple'); run(g, 0.25);
  ok('combo: second apple within 4 s -> x2 (score 30)', g.score === 30 && g.combo === 2, { score: g.score, combo: g.combo });
  run(g, 4.5);
  feed(g, 'golden'); run(g, 0.25);
  ok('combo resets after 4 s: golden scores 50 (x1) and grows +3', g.score === 80 && g.combo === 1, { score: g.score, combo: g.combo });
  run(g, 0.5);
  const lenAfter = g.snake.length;
  ok('golden growth of 3 applied over the next ticks', lenAfter === 9, lenAfter);
}
{
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25);
  ok('combo caps at x4: 50 + 100 + 150 = 300', g.score === 300 && g.combo === 3, { score: g.score, combo: g.combo });
  feed(g, 'apple'); run(g, 0.25);
  ok('fourth food in a row -> combo x4 (10 x 4 = 40)', g.score === 340 && g.combo === 4, { score: g.score, combo: g.combo });
}
{
  // slow halves the tick rate for exactly 5 s
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'slow'); run(g, 0.25);
  const r1 = E.tickRate(g); const t0 = g.snakeTick; run(g, 2.0); const ticksIn2s = g.snakeTick - t0;
  run(g, 3.2);
  ok('slow: tickRate 4 while active (8 ticks per 2 s), back to 8 after 5 s', r1 === 4 && ticksIn2s === 8 && E.tickRate(g) === 8, { r1, ticksIn2s, now: E.tickRate(g) });
}
{
  // shrink never below 3 and clears pending growth
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'shrink'); run(g, 0.25);
  ok('shrink at length 4 -> 3 (never below RESPAWN_LEN)', g.snake.length === 3, g.snake.length);
  const h = E.createGame({ seed: 1 }); E.start(h);
  feed(h, 'golden'); run(h, 0.25); feed(h, 'golden'); run(h, 0.25);   // pending growth > 0
  run(h, 0.5); const before = h.snake.length; feed(h, 'shrink'); run(h, 0.25);
  ok('shrink cuts 3 from a fully grown snake (10 -> 7) and discards pending growth', before === 10 && h.snake.length === 7 && h.grow === 0, { before, after: h.snake.length, grow: h.grow });
}
{
  // life
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'life'); run(g, 0.25);
  ok('life: lives 4, +30', g.lives === 4 && g.score === 30, { lives: g.lives, score: g.score });
}

// ---- speed ramp ----
{
  const g = E.createGame({ seed: 1 }); E.start(g);
  const rates = [];
  for (let k = 0; k < 12; k++) { feed(g, 'apple'); run(g, 0.2); rates.push(E.tickRate(g)); }
  ok('speed ramp: 8 for 4 apples, 9 at the 5th, 10 at the 10th, still 10 at the 12th', rates[3] === 8 && rates[4] === 9 && rates[9] === 10 && rates[11] === 10 && g.speedUps === 2, rates);
  const h = E.createGame({ seed: 1 }); E.start(h); h.apples = 80;   // 80 / 5 = 16 -> capped at +8
  feed(h, 'apple'); run(h, 0.2);
  ok('speed ramp capped at tickRate 16', E.tickRate(h) === 16, E.tickRate(h));
}

// ---- ghost / self collision / respawn ----
{
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25); run(g, 0.5);
  const len = g.snake.length;
  g.effectsOn.ghost = g.time + 5;
  E.turn(g, 'up'); run(g, 0.125); E.turn(g, 'left'); run(g, 0.25); E.turn(g, 'down'); run(g, 0.125);
  ok('ghost: crossing the body logs ghost-pass and keeps lives 3 / length', g.lives === 3 && g.events.some(e => e.kind === 'ghost-pass') && g.snake.length >= len, { lives: g.lives, len: g.snake.length, len0: len });
}
{
  const g = E.createGame({ seed: 1 }); E.start(g);
  feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25); feed(g, 'golden'); run(g, 0.25); run(g, 0.5);
  const len = g.snake.length, expect = Math.max(3, Math.ceil(len / 2));
  E.turn(g, 'up'); run(g, 0.125); E.turn(g, 'left'); run(g, 0.25); E.turn(g, 'down'); run(g, 0.125);
  ok('self collision: death(self), lives 2, status respawn, length max(3, ceil(len/2))', g.lives === 2 && g.status === 'respawn' && g.snake.length === expect && g.events.some(e => e.kind === 'death' && e.cause === 'self'), { lives: g.lives, status: g.status, len: g.snake.length, expect });
  const t1 = g.time; run(g, 1.1);
  ok('respawn lasts 1 s then returns to playing (time advanced)', g.status === 'playing' && g.time > t1 + 1, { status: g.status, t1, t2: g.time });
}
{
  // wall death on layout 2 and a wall-free respawn row
  const g = E.createGame({ seed: 1, layout: 2 }); E.start(g);
  const hr0 = g.snake[0].r, hc0 = g.snake[0].c;
  const wallC = E.LAYOUTS[1].rows[hr0].indexOf('#', hc0);
  run(g, (wallC - hc0 + 0.5) / 8);
  const died = g.events.some(e => e.kind === 'death' && e.cause === 'wall');
  run(g, 1.1);
  const hr = g.snake[0].r, hc = g.snake[0].c;
  ok('hedges: wall death before the first hedge column; respawn row is wall-free with a free cell ahead', died && g.lives === 2 && !g.walls[hr * E.COLS + hc] && !g.walls[hr * E.COLS + hc + 1], { died, lives: g.lives, head: g.snake[0], wallC });
}
{
  // three deaths -> over; over freezes; step on ready does nothing
  const g = E.createGame({ seed: 1, layout: 2 }); E.start(g);
  let guard = 0; while (g.status !== 'over' && guard++ < 40) { run(g, 1.0); run(g, 1.1); }
  ok('running straight into hedges three times -> over at 0 lives', g.status === 'over' && g.lives === 0, { status: g.status, lives: g.lives, guard });
  const t = g.time; run(g, 1.0);
  ok('over: step does not advance time', g.time === t, { t, now: g.time });
  const h = E.createGame({ seed: 1 }); const t0 = h.time; run(h, 1.0);
  ok('ready: step does not advance until start', h.time === t0 && h.status === 'ready', { t0, now: h.time, status: h.status });
  const p = E.createGame({ seed: 1 }); E.start(p); E.setPaused(p, true); const tp = p.time; run(p, 2.0);
  ok('paused: time frozen', p.time === tp);
}

// ---- food placement invariants over many steps ----
{
  let bad = 0, specials = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const g = E.createGame({ seed }); E.start(g);
    for (let i = 0; i < 120 * 20 && g.status !== 'over'; i++) {
      E.step(g, E.STEP);
      if (g.status === 'playing') {
        if (g.food && (g.snake.some(p => p.r === g.food.r && p.c === g.food.c) || g.walls[g.food.r * E.COLS + g.food.c])) bad++;
        if (g.special && (g.special.r === g.food.r && g.special.c === g.food.c)) bad++;
        if (g.special) specials++;
      }
      if (g.status === 'respawn') { /* autopilot-free straight run dies in hedges; keep going */ }
    }
  }
  ok('over 20 seeds x 20 s: apple slot never on the snake / a wall, never on the special slot', bad === 0, { bad });
  ok('special slot does appear in normal play (seeded 35 %)', specials > 0, { specials });
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
