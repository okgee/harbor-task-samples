/* Garden Snake — grid snake core on a 24x18 board.
 * World model: the snake is an array of cells [{r, c}], head first. It moves one cell per *snake tick*; the
 * engine is stepped at a fixed STEP (1/120 s) and accumulates time until one tick (1 / tickRate) has passed.
 * Every random draw (food kind, food cell) comes from the seeded generator, so the same seed + the same
 * input script always produces the same state. Input is a bounded queue of directions (max 2) so two quick
 * turns inside one tick are honoured but a 180° reversal is never applied.
 *
 * Exposed as window.SnakeEngine so main.js can drive it (UMD: node tests can require the same file). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SnakeEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var COLS = 24, ROWS = 18, CELL = 24, W = 640, H = 480, PAD = 32, TOP = 24, STEP = 1 / 120;
  var TICK_RATE = 8, TICK_RATE_MAX = 16, SPEED_EVERY = 5;   // base ticks/s, cap, apples per speed-up
  var START_LEN = 4, START_LIVES = 3, RESPAWN_LEN = 3;
  var COMBO_WINDOW = 4, COMBO_MAX = 4;
  var FOOD_LIFE = 8;                                         // special food disappears after 8 s
  var EPS = 1e-9;

  // ---- food kinds: points, growth, effect, duration, colour ----
  var FOODS = {
    apple:  { name: 'Apple',  pts: 10, grow: 1, effect: null,    dur: 0, color: '#e5484d', weight: 50 },
    golden: { name: 'Golden', pts: 50, grow: 3, effect: null,    dur: 0, color: '#f5c542', weight: 15 },
    slow:   { name: 'Slow',   pts: 15, grow: 0, effect: 'slow',   dur: 5, color: '#7cc243', weight: 12 },
    shrink: { name: 'Shrink', pts: 20, grow: 0, effect: 'shrink', dur: 0, color: '#9a5bd6', weight: 10 },
    ghost:  { name: 'Ghost',  pts: 25, grow: 0, effect: 'ghost',  dur: 5, color: '#4f7bde', weight: 8 },
    life:   { name: 'Life',   pts: 30, grow: 0, effect: 'life',   dur: 0, color: '#ff7043', weight: 5 }
  };
  var FOOD_ORDER = ['apple', 'golden', 'slow', 'shrink', 'ghost', 'life'];

  // ---- 3 obstacle layouts: strings of 24 chars x 18 rows; '#' = wall, '.' = floor ----
  var LAYOUTS = [
    { name: 'Meadow',   rows: [
      '........................', '........................', '........................', '........................', '........................', '........................',
      '........................', '........................', '........................', '........................', '........................', '........................',
      '........................', '........................', '........................', '........................', '........................', '........................'] },
    { name: 'Hedges',   rows: [
      '........................', '........................', '........................', '...####..........####...', '...#................#...', '...#................#...',
      '...........##...........', '...........##...........', '...........##...........', '...........##...........', '...........##...........', '...#................#...',
      '...#................#...', '...####..........####...', '........................', '........................', '........................', '........................'] },
    { name: 'Crossing', rows: [
      '........................', '..##................##..', '..##................##..', '........................', '........................', '..........####..........',
      '..........####..........', '........................', '......##........##......', '......##........##......', '......##........##......', '........................',
      '..........####..........', '..........####..........', '........................', '........................', '..##................##..', '..##................##..'] }
  ];

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function key(r, c) { return r * COLS + c; }

  function createGame(opts) {
    opts = opts || {};
    var g = {
      seed: opts.seed || 20260102, layout: (opts.layout || 1) - 1, time: 0, tick: 0, snakeTick: 0, acc: 0,
      status: 'ready', lives: START_LIVES, score: 0, apples: 0, speedUps: 0,
      snake: [], dir: { r: 0, c: 1 }, queue: [], grow: 0,
      food: null, special: null, effectsOn: { slow: 0, ghost: 0 },
      combo: 1, lastEat: -99, events: [], rng: mulberry32(opts.seed || 20260102), paused: false, autopilot: false,
      respawnAt: 0
    };
    g.logEvent = function (kind, data) { var row = Object.assign({ t: Math.round(g.time * 1000) / 1000, kind: kind }, data || {}); row.kind = kind; g.events.push(row); if (g.events.length > 200) g.events.shift(); };
    loadLayout(g); respawn(g); placeFood(g);
    g.logEvent('start', { layout: LAYOUTS[g.layout].name, seed: g.seed });
    return g;
  }
  function loadLayout(g) { g.walls = {}; LAYOUTS[g.layout].rows.forEach(function (row, r) { for (var c = 0; c < COLS; c++) if (row[c] === '#') g.walls[key(r, c)] = { r: r, c: c }; }); }
  function freeSpawnRow(g) {
    // a row where cells c0-3 .. c0+4 are wall-free, nearest to the centre; -1 if none
    var c0 = Math.floor(COLS / 2) - 1, best = -1, bestD = 1e9;
    for (var r = 0; r < ROWS; r++) {
      var okRow = true;
      for (var c = c0 - 3; c <= c0 + 4; c++) if (g.walls[key(r, c)]) { okRow = false; break; }
      if (okRow) { var d = Math.abs(r - Math.floor(ROWS / 2)); if (d < bestD) { bestD = d; best = r; } }
    }
    return best;
  }
  function spawnAt(g, len) {
    var r = freeSpawnRow(g); if (r < 0) r = 0;
    var c0 = Math.floor(COLS / 2) - 1; g.snake = [];
    for (var i = 0; i < len; i++) g.snake.push({ r: r, c: c0 - i });
    g.dir = { r: 0, c: 1 }; g.queue = []; g.grow = 0; g.effectsOn = { slow: 0, ghost: 0 };
  }
  function respawn(g) { spawnAt(g, START_LEN); }
  function occupied(g) { var s = {}; g.snake.forEach(function (p) { s[key(p.r, p.c)] = 1; }); return s; }
  function freeCells(g, extra) {
    var occ = occupied(g), out = [];
    if (g.food) occ[key(g.food.r, g.food.c)] = 1;
    if (g.special) occ[key(g.special.r, g.special.c)] = 1;
    if (extra) extra(g, occ);
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) { var k = key(r, c); if (!occ[k] && !g.walls[k]) out.push({ r: r, c: c }); }
    return out;
  }
  function rollFood(g, allowSpecial) {
    if (!allowSpecial) return 'apple';
    var total = 0; FOOD_ORDER.forEach(function (k) { total += FOODS[k].weight; });
    var x = g.rng() * total;
    for (var i = 0; i < FOOD_ORDER.length; i++) { x -= FOODS[FOOD_ORDER[i]].weight; if (x < 0) return FOOD_ORDER[i]; }
    return 'apple';
  }
  function placeFood(g) {
    // R2: the apple slot always sits on a random free cell (drawn from g.rng for determinism).
    if (!g.food) {
      var cells = freeCells(g);
      if (cells.length) {
        var i = Math.floor(g.rng() * cells.length);
        if (i >= cells.length) i = cells.length - 1;
        var p = cells[i];
        g.food = { r: p.r, c: p.c, kind: 'apple' };
      }
    }
    // 35% chance of one special slot (apple roll becomes golden); expires after FOOD_LIFE seconds.
    if (!g.special && g.rng() < 0.35) {
      var kind = rollFood(g, true);
      if (kind === 'apple') kind = 'golden';
      var cells2 = freeCells(g);
      if (cells2.length) {
        var j = Math.floor(g.rng() * cells2.length);
        if (j >= cells2.length) j = cells2.length - 1;
        var q = cells2[j];
        g.special = { r: q.r, c: q.c, kind: kind, expires: g.time + FOOD_LIFE };
      }
    }
  }
  function tickRate(g) { var r = Math.min(TICK_RATE_MAX, TICK_RATE + g.speedUps); if (g.time < g.effectsOn.slow) r *= 0.5; return r; }

  // ---- input ----
  var DIRS = { up: { r: -1, c: 0 }, down: { r: 1, c: 0 }, left: { r: 0, c: -1 }, right: { r: 0, c: 1 } };
  function turn(g, name) {
    var d = DIRS[name];
    if (!d) return false;                                  // unknown direction
    if (g.queue.length >= 2) return false;                 // queue is full (max 2)
    // compare against the last queued direction, or the current one if the queue is empty
    var ref = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (d.r === ref.r && d.c === ref.c) return false;      // same direction
    if (d.r === -ref.r && d.c === -ref.c) return false;    // 180° reversal
    g.queue.push({ r: d.r, c: d.c });
    return true;
  }
  function start(g) { if (g.status === 'ready') { g.status = 'playing'; g.logEvent('start-run'); return true; } return false; }
  function setPaused(g, on) { if (g.status === 'playing' || g.status === 'ready') { g.paused = !!on; return true; } return false; }

  // ---- one snake tick: move head, eat, collide ----
  function advance(g) {
    if (g.queue.length) { var nd = g.queue.shift(); g.dir = { r: nd.r, c: nd.c }; }
    var h = g.snake[0];
    var nr = (h.r + g.dir.r + ROWS) % ROWS;                // wrap on all four edges (R5)
    var nc = (h.c + g.dir.c + COLS) % COLS;

    if (g.walls[key(nr, nc)]) { die(g, 'wall'); return; }  // R6 wall

    // body collision (R6): tail cell is safe unless growing; ghost passes through
    var hit = -1;
    for (var i = 0; i < g.snake.length; i++) {
      if (g.snake[i].r === nr && g.snake[i].c === nc) { hit = i; break; }
    }
    if (hit >= 0) {
      var tailSafe = hit === g.snake.length - 1 && g.grow <= 0;
      var ghost = g.time < g.effectsOn.ghost;
      if (ghost) {
        g.logEvent('ghost-pass');
      } else if (!tailSafe) {
        die(g, 'self');
        return;
      }
    }

    g.snake.unshift({ r: nr, c: nc });                     // R7 move
    if (g.grow > 0) g.grow -= 1; else g.snake.pop();

    if (g.food && g.food.r === nr && g.food.c === nc) { var f = g.food; g.food = null; eat(g, f); }
    if (g.special && g.special.r === nr && g.special.c === nc) { var s = g.special; g.special = null; eat(g, s); }
    if (g.special && g.time + EPS >= g.special.expires) { g.special = null; g.logEvent('special-expire'); }

    g.snakeTick += 1;
  }
  function eat(g, f) {
    var kind = f.kind, spec = FOODS[kind];
    // R8 combo: within COMBO_WINDOW of the last bite the multiplier rises (max COMBO_MAX), else resets to 1
    if (g.time - g.lastEat <= COMBO_WINDOW + EPS) g.combo = Math.min(COMBO_MAX, g.combo + 1);
    else g.combo = 1;
    g.lastEat = g.time;
    g.score += spec.pts * g.combo;

    g.grow += spec.grow;                                    // R9
    if (kind === 'apple' || kind === 'golden') g.apples += 1;

    if (kind === 'slow' || kind === 'ghost') {              // R10 timed effects
      g.effectsOn[kind] = g.time + spec.dur;
    } else if (kind === 'shrink') {
      for (var i = 0; i < 3 && g.snake.length > RESPAWN_LEN; i++) g.snake.pop();
      g.grow = 0;
    } else if (kind === 'life') {
      g.lives += 1;
    }

    // R11 speed ramp from floor(apples / SPEED_EVERY)
    var want = Math.floor(g.apples / SPEED_EVERY);
    if (want > g.speedUps) {
      g.speedUps = Math.min(want, TICK_RATE_MAX - TICK_RATE);
      g.logEvent('speed-up', { speedUps: g.speedUps, tickRate: TICK_RATE + g.speedUps });
    }

    g.logEvent('eat', { kind: kind, pts: spec.pts * g.combo, combo: g.combo });  // R12
    if (!g.food) placeFood(g);
  }
  function die(g, cause) {
    g.lives -= 1;
    g.logEvent('death', { cause: cause, lives: g.lives, len: g.snake.length });
    if (g.lives <= 0) { g.status = 'over'; g.logEvent('over', { lives: 0 }); return; }
    var len = Math.max(RESPAWN_LEN, Math.ceil(g.snake.length / 2));   // half of the length at death
    spawnAt(g, len);
    g.combo = 1; g.acc = 0;
    g.respawnAt = g.time + 1.0;
    g.status = 'respawn';
  }
  function step(g, dt) {
    if (g.status === 'over' || g.paused) return;            // R16: frozen clock when over / paused
    if (g.status === 'respawn') {                           // R13/R14: only time flows during respawn
      g.time += dt;
      g.tick = Math.round(g.time / STEP);
      if (g.time + EPS >= g.respawnAt) { g.status = 'playing'; g.logEvent('respawn'); }
      return;
    }
    if (g.status !== 'playing') return;

    g.time += dt;
    g.tick = Math.round(g.time / STEP);

    // expire a due special slot before moving
    if (g.special && g.time + EPS >= g.special.expires) { g.special = null; g.logEvent('special-expire'); }

    g.acc += dt;
    var n = 0;
    while (n < 4) {                                         // at most 4 snake ticks per step
      var rate = tickRate(g);
      var th = 1 / rate;
      if (g.acc < th - EPS) break;                          // 1e-9 tolerance on the comparison
      g.acc -= th;
      advance(g);
      n++;
      if (g.status !== 'playing') break;                    // died (or respawned) mid-step
    }
  }

  function state(g) {
    return {
      time: Math.round(g.time * 1000) / 1000, tick: g.tick, snakeTick: g.snakeTick, status: g.status, paused: g.paused, lives: g.lives, score: g.score,
      apples: g.apples, speedUps: g.speedUps, tickRate: tickRate(g), combo: g.combo, comboLeft: Math.max(0, Math.round((COMBO_WINDOW - (g.time - g.lastEat)) * 10) / 10),
      layout: g.layout + 1, layoutName: LAYOUTS[g.layout].name,
      snake: g.snake.map(function (p) { return { r: p.r, c: p.c }; }), dir: { r: g.dir.r, c: g.dir.c }, queue: g.queue.length, grow: g.grow,
      food: g.food ? { r: g.food.r, c: g.food.c, kind: g.food.kind } : null,
      special: g.special ? { r: g.special.r, c: g.special.c, kind: g.special.kind, left: Math.round((g.special.expires - g.time) * 10) / 10 } : null,
      effectsOn: { slow: Math.max(0, Math.round((g.effectsOn.slow - g.time) * 10) / 10), ghost: Math.max(0, Math.round((g.effectsOn.ghost - g.time) * 10) / 10) },
      events: g.events.slice(-20)
    };
  }

  return {
    COLS: COLS, ROWS: ROWS, CELL: CELL, W: W, H: H, PAD: PAD, TOP: TOP, STEP: STEP,
    TICK_RATE: TICK_RATE, TICK_RATE_MAX: TICK_RATE_MAX, SPEED_EVERY: SPEED_EVERY, START_LEN: START_LEN, START_LIVES: START_LIVES, RESPAWN_LEN: RESPAWN_LEN,
    COMBO_WINDOW: COMBO_WINDOW, COMBO_MAX: COMBO_MAX, FOOD_LIFE: FOOD_LIFE, FOODS: FOODS, FOOD_ORDER: FOOD_ORDER, LAYOUTS: LAYOUTS, DIRS: DIRS,
    createGame: createGame, turn: turn, start: start, setPaused: setPaused, step: step, state: state, tickRate: tickRate,
    setAutopilot: function (g, on) { g.autopilot = !!on; }, wallsOf: function (g) { return Object.keys(g.walls).map(Number); },
    cellCenter: function (r, c) { return { x: PAD + c * CELL + CELL / 2, y: TOP + r * CELL + CELL / 2 }; }
  };
});
