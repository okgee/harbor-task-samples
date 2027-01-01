/* Garden Snake — grid snake core on a 24x18 board.
 * Completed implementation of the seven TODOs (turn / advance / eat / die / placeFood / step).
 * Everything else — the food tables, the three layouts, the tick accumulator, the state() contract —
 * is unchanged. Rules R1–R20 implemented; all randomness flows through g.rng so the same seed +
 * the same input script always produces the same state. */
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
    // R2: apple slot on a random free cell; 35% chance of one extra special slot that expires after FOOD_LIFE.
    var cells = freeCells(g);
    if (!cells.length) { g.food = null; return; }
    var pick = cells[Math.floor(g.rng() * cells.length)];
    g.food = { r: pick.r, c: pick.c, kind: 'apple' };
    if (!g.special && g.rng() < 0.35) {
      var kind = rollFood(g, true);
      if (kind === 'apple') kind = 'golden';
      var cells2 = freeCells(g);
      if (cells2.length) {
        var pick2 = cells2[Math.floor(g.rng() * cells2.length)];
        g.special = { r: pick2.r, c: pick2.c, kind: kind, expires: g.time + FOOD_LIFE };
      }
    }
  }
  function tickRate(g) { var r = Math.min(TICK_RATE_MAX, TICK_RATE + g.speedUps); if (g.time < g.effectsOn.slow) r *= 0.5; return r; }

  // ---- input ----
  var DIRS = { up: { r: -1, c: 0 }, down: { r: 1, c: 0 }, left: { r: 0, c: -1 }, right: { r: 0, c: 1 } };
  function turn(g, name) {
    // R3: bounded direction queue. Reference direction is the last queued one (or the current one when
    // the queue is empty). Reject unknown names, duplicates, 180° reversals, and a third queued turn.
    var d = DIRS[name]; if (!d) return false;
    if (g.queue.length >= 2) return false;
    var ref = g.queue.length ? g.queue[g.queue.length - 1] : g.dir;
    if (d.r === ref.r && d.c === ref.c) return false;
    if (d.r === -ref.r && d.c === -ref.c) return false;
    g.queue.push({ r: d.r, c: d.c });
    return true;
  }
  function start(g) { if (g.status === 'ready') { g.status = 'playing'; g.logEvent('start-run'); return true; } return false; }
  function setPaused(g, on) { if (g.status === 'playing' || g.status === 'ready') { g.paused = !!on; return true; } return false; }

  // ---- one snake tick: move head, eat, collide ----
  function advance(g) {
    // R4–R7: one snake tick.
    if (g.queue.length) {
      var nd = g.queue.shift();
      if (!(nd.r === g.dir.r && nd.c === g.dir.c) && !(nd.r === -g.dir.r && nd.c === -g.dir.c)) g.dir = nd;
      else g.dir = nd;
    }
    var h = g.snake[0];
    var nr = (h.r + g.dir.r + ROWS) % ROWS;
    var nc = (h.c + g.dir.c + COLS) % COLS;

    // wall?
    if (g.walls[key(nr, nc)]) { die(g, 'wall'); return; }

    // body? tail cell is safe unless growing; ghost passes through and logs 'ghost-pass'.
    var hit = -1;
    for (var i = 0; i < g.snake.length; i++) { var s = g.snake[i]; if (s.r === nr && s.c === nc) { hit = i; break; } }
    if (hit >= 0) {
      var tailSafe = (hit === g.snake.length - 1) && g.grow <= 0;
      var ghost = g.time < g.effectsOn.ghost;
      if (ghost) { g.logEvent('ghost-pass', { r: nr, c: nc }); }
      else if (!tailSafe) { die(g, 'self'); return; }
    }

    g.snake.unshift({ r: nr, c: nc });
    if (g.grow > 0) g.grow -= 1; else g.snake.pop();

    // eat whatever sits on the head cell
    if (g.food && g.food.r === nr && g.food.c === nc) { var f = g.food; g.food = null; eat(g, f); }
    if (g.special && g.special.r === nr && g.special.c === nc) { var sf = g.special; g.special = null; eat(g, sf); }

    // special slot expiry
    if (g.special && g.special.expires <= g.time + EPS) { g.logEvent('special-expire', { kind: g.special.kind, r: g.special.r, c: g.special.c }); g.special = null; }

    g.snakeTick += 1;
  }
  function eat(g, f) {
    // R8–R12: apply one food.
    var def = FOODS[f.kind];
    if (g.time - g.lastEat <= COMBO_WINDOW + EPS) g.combo = Math.min(COMBO_MAX, g.combo + 1);
    else g.combo = 1;
    g.lastEat = g.time;
    var gained = def.pts * g.combo;
    g.score += gained;
    g.grow += def.grow;
    if (f.kind === 'apple' || f.kind === 'golden') g.apples += 1;
    if (def.effect === 'slow') g.effectsOn.slow = g.time + def.dur;
    if (def.effect === 'ghost') g.effectsOn.ghost = g.time + def.dur;
    if (def.effect === 'shrink') {
      var pops = Math.min(3, g.snake.length - RESPAWN_LEN);
      for (var i = 0; i < pops; i++) g.snake.pop();
      g.grow = 0;
    }
    if (def.effect === 'life') g.lives += 1;

    // speed ladder: derived from floor(apples / SPEED_EVERY), capped at TICK_RATE_MAX - TICK_RATE
    var ladder = Math.floor(g.apples / SPEED_EVERY);
    if (ladder > g.speedUps) {
      g.speedUps = Math.min(ladder, TICK_RATE_MAX - TICK_RATE);
      g.logEvent('speed-up', { speedUps: g.speedUps, tickRate: tickRate(g) });
    }

    g.logEvent('eat', { kind: f.kind, pts: gained, combo: g.combo, r: f.r, c: f.c });

    if (!g.food) placeFood(g);
  }
  function die(g, cause) {
    // R13: lose a life, log, and either end the game or respawn at half length after 1 s.
    var len = g.snake.length;
    g.lives -= 1;
    g.logEvent('death', { cause: cause, lives: g.lives, len: len });
    if (g.lives <= 0) {
      g.status = 'over';
      g.acc = 0;
      g.logEvent('over', { cause: cause });
      return;
    }
    spawnAt(g, Math.max(RESPAWN_LEN, Math.ceil(len / 2)));
    g.combo = 1;
    g.acc = 0;
    g.status = 'respawn';
    g.respawnAt = g.time + 1.0;
  }
  function step(g, dt) {
    // R14: fixed-step clock with a 1e-9 tolerance on the accumulator; at most 4 ticks per step.
    if (g.status === 'over' || g.paused) return;
    if (g.status === 'respawn') {
      g.time += dt; g.tick += dt / STEP;
      if (g.time + EPS >= g.respawnAt) { g.status = 'playing'; g.logEvent('respawn'); }
      return;
    }
    if (g.status !== 'playing') return;
    g.time += dt; g.tick += dt / STEP;
    if (g.special && g.special.expires <= g.time + EPS) { g.logEvent('special-expire', { kind: g.special.kind, r: g.special.r, c: g.special.c }); g.special = null; }
    g.acc += dt;
    var tr = tickRate(g);
    var n = 0;
    while (n < 4 && g.status === 'playing' && g.acc + EPS >= 1 / tr) {
      g.acc -= 1 / tr;
      n += 1;
      advance(g);
      tr = tickRate(g);
    }
    if (g.acc > 1 / tr) g.acc = 1 / tr;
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
