#!/bin/bash
# Oracle for kiln-breaker: complete engine.js (launch, ball integration with sub-steps, wall / paddle / brick
# collisions with side resolution, paddle english, brick damage + blast, power-up drop / fall / activate,
# lasers, speed ramp, lives, level clear / over, autopilot) written into $WS/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_KILN_ORACLE'
/* Kiln Breaker — breakout / arkanoid core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: bricks occupy a grid (13 cols x 8 rows, cell 48x24 px). The ball is a circle with a
 * velocity in px/s; the paddle is a rect moved by keyboard. Everything is stepped at a fixed STEP so the
 * same input script always produces the same state. Collisions resolve by axis: the ball's centre is
 * tested against brick / paddle rects expanded by its radius, and the side is picked from penetration
 * depth (smaller penetration wins), which is what makes paddle "english" possible.
 *
 * Exposed as window.KilnEngine so main.js can drive it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KilnEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  var COLS = 13, ROWS = 8, CELL_W = 48, CELL_H = 24, W = 640, H = 480, STEP = 1 / 120, PAD = 20, TOP = 60;
  var BRICK_W = 44, BRICK_H = 20;                           // brick rect inside its cell (2 px gap each side)

  // ---- brick types: hp, points, colour, special ----
  var BRICKS = {
    normal:  { name: 'Normal',  hp: 1, pts: 10, color: '#f5c542', special: null },
    two:     { name: 'Two-hit', hp: 2, pts: 20, color: '#f2915a', special: null },
    three:   { name: 'Three-hit', hp: 3, pts: 30, color: '#e5484d', special: null },
    armour:  { name: 'Armour',  hp: Infinity, pts: 0, color: '#6b7a8f', special: 'unbreakable' },
    bomb:    { name: 'Bomb',    hp: 1, pts: 50, color: '#9a5bd6', special: 'blast' },
    drop:    { name: 'Drop',    hp: 1, pts: 15, color: '#7cc243', special: 'drops' }
  };
  var BRICK_ORDER = ['normal', 'two', 'three', 'armour', 'bomb', 'drop'];

  // ---- power-ups: fall at 90 px/s, caught by the paddle ----
  var POWERUPS = {
    wide:    { name: 'Wide',    color: '#4f7bde', dur: 12 },
    multi:   { name: 'Multiball', color: '#e5484d', dur: 0 },
    slow:    { name: 'Slow',    color: '#7cc243', dur: 8 },
    laser:   { name: 'Laser',   color: '#9a5bd6', dur: 10 },
    fire:    { name: 'Fireball', color: '#ff7043', dur: 8 },
    life:    { name: 'Life',    color: '#f5c542', dur: 0 }
  };
  var POWERUP_ORDER = ['wide', 'multi', 'slow', 'laser', 'fire', 'life'];
  var DROP_TABLE = { drop: [['wide', 0.30], ['multi', 0.20], ['slow', 0.15], ['laser', 0.15], ['fire', 0.10], ['life', 0.10]], bomb: [['fire', 0.5], ['multi', 0.5]] };

  // ---- 5 level layouts: strings of 13 chars x 8 rows; '.' = empty; letters per BRICK_ORDER index ----
  //   n normal, t two, T three, a armour, b bomb, d drop
  var LEVELS = [
    { name: 'Kiln 1', rows: [
      '.............', '.............', '.............', '.............',
      'ttttttttttttt', 'nnnnnnnnnnnnn', 'nnnnnnnnnnnnn', 'nnnndddddnnnn'] },
    { name: 'Kiln 2', rows: [
      '.............', '.............', '.aaaaaaaaaaa.', 'TTTTTTTTTTTTT',
      'ttttttttttttt', 'ttnnntnnntnnt', 'nnnnnnnnnnnnn', 'nnnndbnnbnnnn'] },
    { name: 'Kiln 3', rows: [
      '.............', 'aa.........aa', 'TTbbbbbbbbbTT', 'TtttttttttttT',
      'ttnnnnnnnnntt', 'nnnndddddnnnn', 'nnnnnnnnnnnnn', 'nnnnnnnnnnnnn'] },
    { name: 'Kiln 4', rows: [
      'a...........a', 'TT.nn.nn.nn.T', 'TT.nnnnnnn.TT', 'aa.nnnnnnn.aa',
      'tttnndddnnttt', 'ttt.nnnnn.ttt', 'bbb.nnnnn.bbb', '.............'] },
    { name: 'Kiln 5', rows: [
      'aaaaaaaaaaaaa', 'TbbbbTbbbTbbb', 'TtttttttttttT', 'TtnnnnnnnnntT',
      'atnnndddnnnta', 'atnnnnnnnnnta', '.tnnnnnnnnnt.', '.............'] }
  ];

  // ---- physics constants ----
  var BALL_R = 6, BALL_SPEED = 260, BALL_MAX_SPEED = 420, SPEED_RAMP_EVERY = 8, SPEED_RAMP = 10;
  var PADDLE_W = 80, PADDLE_WIDE = 130, PADDLE_H = 12, PADDLE_Y = H - 36, PADDLE_SPEED = 420;
  var ENGLISH_MAX = 60 * Math.PI / 180;                   // bounce angle from vertical, max 60°
  var LASER_RATE = 4, LASER_SPEED = 500, LASER_DMG = 1;
  var START_LIVES = 3;

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function createGame(opts) {
    opts = opts || {};
    var seed = opts.seed === undefined ? 20260102 : opts.seed;
    var levelIdx = Math.min(LEVELS.length - 1, Math.max(0, (opts.level || 1) - 1));
    var g = {
      seed: seed, rng: mulberry32(seed), time: 0, tick: 0,
      level: levelIdx + 1, lives: START_LIVES, score: 0, status: 'serve',     // serve | playing | clear | over
      bricks: [], balls: [], powerups: [], lasers: [], effects: [], particles: [],
      paddle: { x: W / 2 - PADDLE_W / 2, w: PADDLE_W, y: PADDLE_Y, h: PADDLE_H, vx: 0 },
      effectsOn: { wide: 0, slow: 0, laser: 0, fire: 0 },                       // until-time per power-up
      bricksBroken: 0, bricksTotal: 0, ballsLost: 0, caught: [], speedRamps: 0, input: { left: false, right: false }, autopilot: false,
      log: []
    };
    function logEvent(kind, data) { var row = Object.assign({ t: Math.round(g.time * 1000) / 1000 }, data || {}); row.kind = kind; g.log.push(row); if (g.log.length > 400) g.log.shift(); }
    g.logEvent = logEvent;
    loadLevel(g, levelIdx);
    spawnBall(g, true);
    return g;
  }

  function loadLevel(g, idx) {
    g.bricks = [];
    var L = LEVELS[idx];
    for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
      var ch = L.rows[r][c]; if (ch === '.') continue;
      var type = { n: 'normal', t: 'two', T: 'three', a: 'armour', b: 'bomb', d: 'drop' }[ch];
      g.bricks.push({ id: g.bricks.length + 1, r: r, c: c, type: type, hp: BRICKS[type].hp, alive: true });
    }
    g.bricksTotal = g.bricks.filter(function (b) { return b.type !== 'armour'; }).length;
    g.bricksBroken = 0; g.speedRamps = 0;
    g.logEvent('level', { level: idx + 1, bricks: g.bricks.length, breakable: g.bricksTotal });
  }

  function brickRect(b) { return { x: PAD + b.c * CELL_W + 2, y: TOP + b.r * CELL_H + 2, w: BRICK_W, h: BRICK_H }; }

  // ---- ball: spawns attached to the paddle in 'serve'; launch() gives it a fixed angle so scripts are reproducible ----
  function spawnBall(g, stuck) {
    var speed = ballSpeed(g);
    var b = { x: g.paddle.x + g.paddle.w / 2, y: g.paddle.y - BALL_R - 1, vx: 0, vy: 0, r: BALL_R, stuck: !!stuck, fire: false, trail: [] };
    g.balls.push(b); g.logEvent('ball', { stuck: !!stuck, n: g.balls.length });
    return b;
  }
  function ballSpeed(g) {
    var s = BALL_SPEED + g.speedRamps * SPEED_RAMP;
    if (g.time < g.effectsOn.slow) s *= 0.6;
    return Math.min(BALL_MAX_SPEED, s);
  }
  function launch(g) {
    var launched = 0;
    g.balls.forEach(function (b) {
      if (!b.stuck) return;
      var ang = (-70 + 40 * g.rng()) * Math.PI / 180;       // -70°..-30° from +x (upward), seeded
      var s = ballSpeed(g); b.vx = Math.cos(ang) * s; b.vy = Math.sin(ang) * s; b.stuck = false; launched++;
    });
    if (launched && g.status === 'serve') { g.status = 'playing'; g.logEvent('launch', { balls: launched }); }
    return launched;
  }
  function setPaddleInput(g, left, right) { g.input.left = !!left; g.input.right = !!right; }
  function movePaddleTo(g, x) { g.paddle.x = Math.max(PAD, Math.min(W - PAD - g.paddle.w, x)); }

  // ---- power-ups ----
  function activate(g, kind) {
    var p = POWERUPS[kind]; g.caught.push(kind); g.logEvent('powerup', { kind: kind });
    if (kind === 'wide') { g.effectsOn.wide = g.time + p.dur; g.paddle.w = PADDLE_WIDE; clampPaddle(g); }
    else if (kind === 'slow') { g.effectsOn.slow = g.time + p.dur; }
    else if (kind === 'laser') { g.effectsOn.laser = g.time + p.dur; }
    else if (kind === 'fire') { g.effectsOn.fire = g.time + p.dur; g.balls.forEach(function (b) { b.fire = true; }); }
    else if (kind === 'multi') {
      // split every ball into three: keep original, add two at ±25° with the same speed
      var existing = g.balls.slice();
      existing.forEach(function (b) {
        if (b.stuck) return;
        var sp = Math.hypot(b.vx, b.vy), a0 = Math.atan2(b.vy, b.vx);
        [-25 * Math.PI / 180, 25 * Math.PI / 180].forEach(function (da) {
          var nb = { x: b.x, y: b.y, vx: Math.cos(a0 + da) * sp, vy: Math.sin(a0 + da) * sp, r: BALL_R, stuck: false, fire: b.fire, trail: [] };
          g.balls.push(nb);
        });
      });
      g.logEvent('multiball', { n: g.balls.length });
    } else if (kind === 'life') { g.lives += 1; }
  }
  function clampPaddle(g) { g.paddle.x = Math.max(PAD, Math.min(W - PAD - g.paddle.w, g.paddle.x)); }
  function rollDrop(g, brickType) {
    var table = DROP_TABLE[brickType]; if (!table) return null;
    var x = g.rng(), acc = 0;
    for (var i = 0; i < table.length; i++) { acc += table[i][1]; if (x < acc) return table[i][0]; }
    return table[table.length - 1][0];
  }

  // ---- collisions ----
  function circleRect(b, rc) {
    var cx = Math.max(rc.x, Math.min(b.x, rc.x + rc.w)), cy = Math.max(rc.y, Math.min(b.y, rc.y + rc.h));
    var dx = b.x - cx, dy = b.y - cy;
    return dx * dx + dy * dy <= b.r * b.r;
  }
  function reflectSide(b, rc) {
    // choose the axis with the smaller penetration relative to the rect; return 'x' or 'y'
    var overX = (b.r + rc.w / 2) - Math.abs(b.x - (rc.x + rc.w / 2));
    var overY = (b.r + rc.h / 2) - Math.abs(b.y - (rc.y + rc.h / 2));
    return overX < overY ? 'x' : 'y';
  }
  function damageBrick(g, b, byLaser) {
    if (!b.alive) return;
    var def = BRICKS[b.type];
    if (def.special === 'unbreakable') { g.logEvent('clank', { brick: b.id }); return; }
    b.hp -= 1;
    if (b.hp > 0) { g.logEvent('chip', { brick: b.id, hp: b.hp }); return; }
    b.alive = false;
    if (b.type !== 'armour') g.bricksBroken += 1;
    g.score += def.pts;
    g.logEvent('break', { brick: b.id, type: b.type });
    // speed ramp
    if (g.bricksBroken % SPEED_RAMP_EVERY === 0 && g.speedRamps < 16) { g.speedRamps += 1; g.logEvent('ramp', { n: g.speedRamps }); }
    if (def.special === 'blast') {
      // 3x3 around the brick; armour survives
      for (var i = 0; i < g.bricks.length; i++) {
        var o = g.bricks[i]; if (!o.alive || o === b) continue;
        if (Math.abs(o.r - b.r) <= 1 && Math.abs(o.c - b.c) <= 1) {
          if (BRICKS[o.type].special !== 'unbreakable') { o.alive = false; if (o.type !== 'armour') { g.bricksBroken += 1; } g.score += BRICKS[o.type].pts; g.logEvent('break', { brick: o.id, type: o.type, by: 'blast' }); }
        }
      }
      g.effects.push({ kind: 'boom', x: brickRect(b).x + BRICK_W / 2, y: brickRect(b).y + BRICK_H / 2, t: 0 });
    }
    if (def.special === 'drops' || (def.special === 'blast' && false)) {
      var kind = rollDrop(g, b.type);
      if (kind) g.powerups.push({ kind: kind, x: brickRect(b).x + BRICK_W / 2, y: brickRect(b).y + BRICK_H / 2, vy: 90, t: 0 });
    }
  }

  function stepBalls(g, dt) {
    var alive = [];
    g.balls.forEach(function (b) {
      if (b.stuck) { b.x = g.paddle.x + g.paddle.w / 2; b.y = g.paddle.y - b.r - 1; alive.push(b); return; }
      var sp = ballSpeed(g), cur = Math.hypot(b.vx, b.vy);
      if (cur > 0) { b.vx *= sp / cur; b.vy *= sp / cur; }          // keep magnitude at the current speed (ramps / slow)
      // sub-step so the ball never tunnels through a 20 px brick at 420 px/s: max move per sub-step = 4 px
      var moves = Math.max(1, Math.ceil(sp * dt / 4));
      var sdt = dt / moves;
      for (var s = 0; s < moves && alive.indexOf(b) < 0; s++) {
        b.x += b.vx * sdt; b.y += b.vy * sdt;
        // walls
        if (b.x - b.r < PAD) { b.x = PAD + b.r; b.vx = Math.abs(b.vx); }
        if (b.x + b.r > W - PAD) { b.x = W - PAD - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y - b.r < TOP - 20) { b.y = TOP - 20 + b.r; b.vy = Math.abs(b.vy); }
        // paddle: only when moving down
        if (b.vy > 0 && circleRect(b, g.paddle)) {
          var hit = (b.x - (g.paddle.x + g.paddle.w / 2)) / (g.paddle.w / 2);     // -1..1
          var ang = -Math.PI / 2 + hit * ENGLISH_MAX;
          var spd = ballSpeed(g); b.vx = Math.cos(ang) * spd; b.vy = Math.sin(ang) * spd;
          b.y = g.paddle.y - b.r - 0.5;
          g.logEvent('paddle', { hit: Math.round(hit * 100) / 100 });
        }
        // bricks
        for (var i = 0; i < g.bricks.length; i++) {
          var br = g.bricks[i]; if (!br.alive) continue;
          var rc = brickRect(br);
          if (!circleRect(b, rc)) continue;
          var fire = g.time < g.effectsOn.fire || b.fire;
          if (!fire) { var side = reflectSide(b, rc); if (side === 'x') b.vx = -b.vx; else b.vy = -b.vy; }
          damageBrick(g, br, false);
          if (!fire) break;                                      // one brick per sub-step unless fireball
        }
        // lost
        if (b.y - b.r > H) { g.ballsLost += 1; g.logEvent('lost', { x: Math.round(b.x) }); return; }
      }
      if (alive.indexOf(b) < 0 && b.y - b.r <= H) alive.push(b);
    });
    g.balls = alive;
    if (g.balls.length === 0 && (g.status === 'playing' || g.status === 'serve')) {
      g.lives -= 1;
      if (g.lives <= 0) { g.status = 'over'; g.logEvent('over', { score: g.score }); }
      else { g.status = 'serve'; g.effectsOn = { wide: 0, slow: 0, laser: 0, fire: 0 }; g.paddle.w = PADDLE_W; clampPaddle(g); spawnBall(g, true); g.logEvent('life', { lives: g.lives }); }
    }
    // level clear: every breakable brick gone
    if ((g.status === 'playing' || g.status === 'serve') && g.bricksBroken >= g.bricksTotal) {
      g.status = 'clear'; g.logEvent('clear', { level: g.level, score: g.score });
    }
  }
  function stepPaddle(g, dt) {
    if (g.autopilot) {
      // demo / verifier mode: follow the lowest descending ball, offset by half the paddle so the bounce
      // is angled (a centred paddle would bounce the ball straight up forever). Uses only engine state.
      var tgt = null;
      g.balls.forEach(function (b) { if (!b.stuck && b.vy > 0 && (!tgt || b.y > tgt.y)) tgt = b; });
      if (tgt) { var want = tgt.x - g.paddle.w / 2 + g.paddle.w * 0.45 * (tgt.x > W / 2 ? -1 : 1); g.paddle.x += Math.max(-PADDLE_SPEED * dt, Math.min(PADDLE_SPEED * dt, want - g.paddle.x)); }
      else if (g.balls.length && g.balls[0].stuck) { g.paddle.x += Math.max(-PADDLE_SPEED * dt, Math.min(PADDLE_SPEED * dt, (W / 2 - g.paddle.w / 2) - g.paddle.x)); }
      clampPaddle(g);
    } else {
      var dir = (g.input.right ? 1 : 0) - (g.input.left ? 1 : 0);
      g.paddle.vx = dir * PADDLE_SPEED; g.paddle.x += g.paddle.vx * dt; clampPaddle(g);
    }
    // power-up timers
    if (g.time >= g.effectsOn.wide && g.paddle.w !== PADDLE_W) { g.paddle.w = PADDLE_W; clampPaddle(g); }
    if (g.time >= g.effectsOn.fire) g.balls.forEach(function (b) { b.fire = false; });
    // laser
    if (g.time < g.effectsOn.laser) {
      g.laserCd = (g.laserCd || 0) - dt;
      if (g.laserCd <= 0) { g.laserCd = 1 / LASER_RATE; g.lasers.push({ x: g.paddle.x + 8, y: g.paddle.y }, { x: g.paddle.x + g.paddle.w - 8, y: g.paddle.y }); }
    }
  }
  function stepLasers(g, dt) {
    var alive = [];
    g.lasers.forEach(function (l) {
      l.y -= LASER_SPEED * dt;
      if (l.y < TOP - 20) return;
      for (var i = 0; i < g.bricks.length; i++) {
        var br = g.bricks[i]; if (!br.alive) continue; var rc = brickRect(br);
        if (l.x >= rc.x && l.x <= rc.x + rc.w && l.y >= rc.y && l.y <= rc.y + rc.h) { damageBrick(g, br, true); return; }
      }
      alive.push(l);
    });
    g.lasers = alive;
  }
  function stepPowerups(g, dt) {
    var alive = [];
    g.powerups.forEach(function (p) {
      p.y += p.vy * dt; p.t += dt;
      if (p.y > H + 20) return;
      if (p.y + 8 >= g.paddle.y && p.y - 8 <= g.paddle.y + g.paddle.h && p.x >= g.paddle.x - 8 && p.x <= g.paddle.x + g.paddle.w + 8) { activate(g, p.kind); return; }
      alive.push(p);
    });
    g.powerups = alive;
  }

  function step(g, dt) {
    if (g.status === 'clear' || g.status === 'over') return;
    dt = dt * (g.speed || 1);
    if (dt <= 0) return;
    g.time += dt; g.tick += 1;
    if (g.autopilot && g.status === 'serve') { g.serveT = (g.serveT || 0) + dt; if (g.serveT > 0.5) { g.serveT = 0; launch(g); } }
    stepPaddle(g, dt); stepBalls(g, dt); stepLasers(g, dt); stepPowerups(g, dt);
    g.effects.forEach(function (fx) { fx.t += dt; }); g.effects = g.effects.filter(function (fx) { return fx.t < 0.4; });
  }

  function nextLevel(g) {
    if (g.status !== 'clear') return { ok: false, reason: g.status };
    if (g.level >= LEVELS.length) return { ok: false, reason: 'last-level' };
    g.level += 1; loadLevel(g, g.level - 1); g.effectsOn = { wide: 0, slow: 0, laser: 0, fire: 0 }; g.paddle.w = PADDLE_W; g.powerups = []; g.lasers = []; g.balls = []; g.status = 'serve'; spawnBall(g, true);
    return { ok: true, level: g.level };
  }

  // ---- read-only snapshot ----
  function state(g) {
    return {
      time: Math.round(g.time * 1000) / 1000, tick: g.tick, level: g.level, lives: g.lives, score: g.score, status: g.status,
      paddle: { x: Math.round(g.paddle.x * 100) / 100, w: g.paddle.w, y: g.paddle.y },
      balls: g.balls.map(function (b) { return { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, vx: Math.round(b.vx * 100) / 100, vy: Math.round(b.vy * 100) / 100, stuck: b.stuck, fire: b.fire }; }),
      bricks: g.bricks.map(function (b) { return { id: b.id, r: b.r, c: b.c, type: b.type, hp: b.hp === Infinity ? -1 : b.hp, alive: b.alive }; }),
      powerups: g.powerups.map(function (p) { return { kind: p.kind, x: Math.round(p.x), y: Math.round(p.y) }; }),
      lasers: g.lasers.length,
      effectsOn: { wide: Math.max(0, Math.round((g.effectsOn.wide - g.time) * 10) / 10), slow: Math.max(0, Math.round((g.effectsOn.slow - g.time) * 10) / 10), laser: Math.max(0, Math.round((g.effectsOn.laser - g.time) * 10) / 10), fire: Math.max(0, Math.round((g.effectsOn.fire - g.time) * 10) / 10) },
      bricksBroken: g.bricksBroken, bricksTotal: g.bricksTotal, ballsLost: g.ballsLost, caught: g.caught.slice(), speedRamps: g.speedRamps
    };
  }

  return {
    COLS: COLS, ROWS: ROWS, CELL_W: CELL_W, CELL_H: CELL_H, W: W, H: H, STEP: STEP, PAD: PAD, TOP: TOP, BRICK_W: BRICK_W, BRICK_H: BRICK_H,
    BRICKS: BRICKS, BRICK_ORDER: BRICK_ORDER, POWERUPS: POWERUPS, POWERUP_ORDER: POWERUP_ORDER, DROP_TABLE: DROP_TABLE, LEVELS: LEVELS,
    BALL_R: BALL_R, BALL_SPEED: BALL_SPEED, BALL_MAX_SPEED: BALL_MAX_SPEED, SPEED_RAMP_EVERY: SPEED_RAMP_EVERY, SPEED_RAMP: SPEED_RAMP,
    PADDLE_W: PADDLE_W, PADDLE_WIDE: PADDLE_WIDE, PADDLE_H: PADDLE_H, PADDLE_Y: PADDLE_Y, PADDLE_SPEED: PADDLE_SPEED, ENGLISH_MAX: ENGLISH_MAX,
    LASER_RATE: LASER_RATE, LASER_SPEED: LASER_SPEED, START_LIVES: START_LIVES,
    createGame: createGame, launch: launch, setPaddleInput: setPaddleInput, setAutopilot: function (g, on) { g.autopilot = !!on; }, movePaddleTo: movePaddleTo, activate: activate, step: step, nextLevel: nextLevel, state: state, brickRect: brickRect, ballSpeed: ballSpeed
  };
});
JS_KILN_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
