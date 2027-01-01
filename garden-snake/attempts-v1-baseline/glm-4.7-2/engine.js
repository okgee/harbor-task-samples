/* Garden Snake — grid snake core on a 24x18 board.
 * (All seven TODOs implemented per brief.md R1–R20.)
 *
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
      combo: 1, lastEat: -99, events: [], rng: mulberry32(opts.seed || 20260102), paused: false, autopilot: false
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
    // R2: apple slot on a random free cell; maybe a special slot (35%) that expires after FOOD_LIFE.
    var cells = freeCells(g);
    if (cells.length) {
      var i = Math.floor(g.rng() * cells.length);
      g.food = { r: cells[i].r, c: cells[i].c, kind: 'apple' };
    } else {
      g.food = null;
    }
    if (!g.special && g.rng() < 0.35) {
      var kind = rollFood(g, true);
      if (kind === 'apple') kind = 'golden';
      var cells2 = freeCells(g);
      if (cells2.length) {
        var j = Math.floor(g.rng() * cells2.length);
        g.special = { r: cells2[j].r, c: cells2[j].c, kind: kind, expires: g.time + FOOD_LIFE };
      }
    }
  }
  function tickRate(g) { var r = Math.min(TICK_RATE_MAX, TICK_RATE + g.speedUps); if (g.time < g.effectsOn.slow) r *= 0.5; return r; }

  // ---- input ----
  var DIRS = { up: { r: -1, c: 0 }, down: { r: 1, c: 0 }, left: { r: 0, c: -1 }, right: { r: 0, c: 1 } };
  function turn(g, name) {
    // R3: queue a direction change (max 2). Reject unknown names, the effective direction (current or the
    // last queued one), its exact reverse, and anything beyond the queue limit.
    var d = DIRS[name]; if (!d) return false;
    if (g.queue.length >= 2) return false;
    var eff = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (d.r === eff.r && d.c === eff.c) return false;          // same direction
    if (d.r === -eff.r && d.c === -eff.c) return false;        // 180° reversal
    g.queue.push({ r: d.r, c: d.c });
    return true;
  }
  function start(g) { if (g.status === 'ready') { g.status = 'playing'; g.logEvent('start-run'); return true; } return false; }
  function setPaused(g, on) { if (g.status === 'playing' || g.status === 'ready') { g.paused = !!on; return true; } return false; }

  // ---- one snake tick: move head, eat, collide ----
  function advance(g) {
    // R4–R7: apply the next queued direction; compute the new head with wrap; collide / eat; count the tick.
    if (g.status !== 'playing') return;
    if (g.queue.length) g.dir = g.queue.shift();
    var head = g.snake[0];
    var nr = (head.r + g.dir.r + ROWS) % ROWS;
    var nc = (head.c + g.dir.c + COLS) % COLS;
    if (g.walls[key(nr, nc)]) { die(g, 'wall'); return; }
    var ghost = g.time < g.effectsOn.ghost;
    var growing = g.grow > 0;
    for (var i = 0; i < g.snake.length; i++) {
      var seg = g.snake[i];
      if (seg.r === nr && seg.c === nc) {
        var isTail = (i === g.snake.length - 1);
        if (isTail && !growing) break;                          // the tail cell is vacated this tick
        if (ghost) { g.logEvent('ghost-pass', { r: nr, c: nc }); break; }
        die(g, 'self'); return;
      }
    }
    g.snake.unshift({ r: nr, c: nc });
    if (g.grow > 0) g.grow -= 1; else g.snake.pop();
    var eaten = null, slot = null;
    if (g.food && g.food.r === nr && g.food.c === nc) { eaten = g.food; slot = 'food'; }
    else if (g.special && g.special.r === nr && g.special.c === nc) { eaten = g.special; slot = 'special'; }
    if (eaten) {
      if (slot === 'food') g.food = null; else g.special = null;
      eat(g, eaten);
    }
    if (g.special && g.time >= g.special.expires) { g.special = null; g.logEvent('special-expire'); }
    g.snakeTick += 1;
    g.tick += 1;
  }
  function eat(g, f) {
    // R8–R12: combo, score, growth, effects, speed ramp, respawn the apple slot.
    var kind = f.kind;
    var info = FOODS[kind];
    g.combo = (g.time - g.lastEat <= COMBO_WINDOW + EPS) ? Math.min(COMBO_MAX, g.combo + 1) : 1;
    g.lastEat = g.time;
    var gained = info.pts * g.combo;
    g.score += gained;
    g.grow += info.grow;
    if (kind === 'apple' || kind === 'golden') g.apples += 1;
    if (info.effect === 'slow' || info.effect === 'ghost') g.effectsOn[info.effect] = g.time + info.dur;
    if (info.effect === 'shrink') {
      var remove = Math.min(3, g.snake.length - RESPAWN_LEN);
      for (var i = 0; i < remove; i++) g.snake.pop();
      g.grow = 0;
    }
    if (info.effect === 'life') g.lives += 1;
    var target = Math.floor(g.apples / SPEED_EVERY);
    if (target > g.speedUps) { g.speedUps = Math.min(target, TICK_RATE_MAX - TICK_RATE); g.logEvent('speed-up', { speedUps: g.speedUps }); }
    g.logEvent('eat', { kind: kind, pts: info.pts, combo: g.combo, gained: gained });
    if (kind === 'apple') placeFood(g);
  }
  function die(g, cause) {
    // R13: lose a life; at 0 lives the run is over, otherwise respawn at half length for 1 s.
    g.lives -= 1;
    g.logEvent('death', { cause: cause, lives: g.lives, len: g.snake.length });
    if (g.lives <= 0) { g.status = 'over'; g.logEvent('over'); return; }
    spawnAt(g, Math.max(RESPAWN_LEN, Math.ceil(g.snake.length / 2)));
    g.combo = 1; g.acc = 0;
    g.status = 'respawn';
    g.respawnAt = g.time + 1.0;
  }
  function step(g, dt) {
    // R14/R16/R17: fixed-step clock; respawn only advances time; playing runs the accumulator.
    if (g.status === 'over' || g.paused) return;
    if (g.status === 'respawn') {
      g.time += dt;
      if (g.time >= g.respawnAt) { g.status = 'playing'; g.logEvent('respawn'); }
      return;
    }
    if (g.status !== 'playing') return;
    g.time += dt;
    if (g.special && g.time >= g.special.expires) { g.special = null; g.logEvent('special-expire'); }
    g.acc += dt;
    var interval = 1 / tickRate(g), n = 0;
    while (g.acc >= interval - EPS && n < 4) {
      g.acc -= interval;
      n += 1;
      advance(g);
      if (g.status !== 'playing') { g.acc = 0; break; }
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
