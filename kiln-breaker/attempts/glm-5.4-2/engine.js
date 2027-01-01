/* Kiln Breaker — breakout / arkanoid core (COMPLETE).
 * Pure logic: no DOM, no canvas, no timers. The same seed + the same input script must always produce the
 * same state, because the ball is integrated at a fixed STEP with sub-steps and every random draw (launch
 * angle, power-up drop) comes from the seeded generator.
 *
 * Coordinates: pixels; (0,0) is the top-left of the 640x480 canvas. Bricks are addressed by row r (0..7)
 * and column c (0..12); brickRect(b) gives the pixel rect.
 *
 * Exposed as window.KilnEngine so main.js can drive it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KilnEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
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
  // R3: every stuck ball leaves with |v| = ballSpeed(g) at a seeded angle in [-70°, -30°] (upward).
  function launch(g) {
    var n = 0;
    g.balls.forEach(function (b) {
      if (!b.stuck) return;
      var ang = (-70 + 40 * g.rng()) * Math.PI / 180;   // -70° .. -30°
      var s = ballSpeed(g);
      b.vx = Math.cos(ang) * s; b.vy = Math.sin(ang) * s;
      b.stuck = false; n++;
    });
    if (n > 0 && g.status === 'serve') g.status = 'playing';
    if (n > 0) g.logEvent('launch', { n: n });
    return n;
  }
  function setPaddleInput(g, left, right) { g.input.left = !!left; g.input.right = !!right; }
  function movePaddleTo(g, x) { g.paddle.x = Math.max(PAD, Math.min(W - PAD - g.paddle.w, x)); }

  // ---- power-ups ----
  function activate(g, kind) {
    if (!POWERUPS[kind]) return;
    var P = POWERUPS[kind];
    if (kind === 'wide') { g.paddle.w = PADDLE_WIDE; g.effectsOn.wide = g.time + P.dur; clampPaddle(g); }
    else if (kind === 'slow') { g.effectsOn.slow = g.time + P.dur; }
    else if (kind === 'laser') { g.effectsOn.laser = g.time + P.dur; }
    else if (kind === 'fire') { g.effectsOn.fire = g.time + P.dur; g.balls.forEach(function (b) { b.fire = true; }); }
    else if (kind === 'multi') {
      var flying = g.balls.filter(function (b) { return !b.stuck; });
      flying.forEach(function (b) {
        var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || ballSpeed(g);
        var a0 = Math.atan2(b.vy, b.vx);
        [-25 * Math.PI / 180, 25 * Math.PI / 180].forEach(function (da) {
          g.balls.push({ x: b.x, y: b.y, vx: Math.cos(a0 + da) * sp, vy: Math.sin(a0 + da) * sp, r: b.r, stuck: false, fire: b.fire, trail: [] });
        });
      });
    }
    else if (kind === 'life') { g.lives += 1; }
    g.caught.push(kind);
    g.logEvent('powerup', { kind: kind });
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
  function countBreak(g, brick) {
    g.bricksBroken += 1;
    g.score += BRICKS[brick.type].pts;
    if (g.bricksBroken % SPEED_RAMP_EVERY === 0 && g.speedRamps < 16) g.speedRamps += 1;
  }
  function damageBrick(g, b, byLaser) {
    if (!b.alive) return;
    var def = BRICKS[b.type];
    if (b.hp === Infinity) { g.logEvent('clank', { id: b.id }); return; }
    b.hp -= 1;
    if (b.hp > 0) { g.logEvent('chip', { id: b.id, hp: b.hp }); return; }
    b.alive = false;
    countBreak(g, b);
    g.logEvent('break', { id: b.id, type: b.type, by: byLaser ? 'laser' : 'ball' });
    if (def.special === 'blast') {
      g.bricks.forEach(function (o) {
        if (!o.alive || o === b) return;
        if (Math.abs(o.r - b.r) <= 1 && Math.abs(o.c - b.c) <= 1 && o.type !== 'armour') {
          o.hp = 0; o.alive = false;
          countBreak(g, o);
          g.logEvent('blast', { id: o.id, type: o.type });
          if (o.type === 'bomb') dropPowerupFrom(g, o);
          if (o.type === 'drop') dropPowerupFrom(g, o);
        }
      });
      dropPowerupFrom(g, b);
    } else if (def.special === 'drops') {
      dropPowerupFrom(g, b);
    }
    if (g.bricksBroken >= g.bricksTotal) g.status = 'clear';
  }
  function dropPowerupFrom(g, brick) {
    var kind = rollDrop(g, brick.type);
    if (!kind) return;
    var rc = brickRect(brick);
    g.powerups.push({ kind: kind, x: rc.x + rc.w / 2, y: rc.y + rc.h / 2 });
    g.logEvent('drop', { kind: kind });
  }
  function stepBalls(g, dt) {
    var alive = [];
    for (var i = 0; i < g.balls.length; i++) {
      var b = g.balls[i];
      if (b.stuck) {
        b.x = g.paddle.x + g.paddle.w / 2; b.y = g.paddle.y - b.r - 1;
        alive.push(b); continue;
      }
      // normalise speed
      var target = ballSpeed(g);
      var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (sp > 0) { b.vx = b.vx / sp * target; b.vy = b.vy / sp * target; }
      else { b.vx = 0; b.vy = -target; }
      var remaining = target * dt;
      var dead = false;
      while (remaining > 0 && !dead) {
        var stepLen = Math.min(4, remaining);
        remaining -= stepLen;
        var f = stepLen / target;
        b.x += b.vx * f; b.y += b.vy * f;
        // walls
        if (b.x - b.r < PAD) { b.x = PAD + b.r; b.vx = Math.abs(b.vx); }
        if (b.x + b.r > W - PAD) { b.x = W - PAD - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y - b.r < TOP - 20) { b.y = TOP - 20 + b.r; b.vy = Math.abs(b.vy); }
        // paddle (only when descending)
        if (b.vy > 0 && circleRect(b, g.paddle) && b.y < g.paddle.y + g.paddle.h) {
          var hit = (b.x - (g.paddle.x + g.paddle.w / 2)) / (g.paddle.w / 2);
          hit = Math.max(-1, Math.min(1, hit));
          var ang = -Math.PI / 2 + hit * ENGLISH_MAX;
          var s2 = ballSpeed(g);
          b.vx = Math.cos(ang) * s2; b.vy = Math.sin(ang) * s2;
          b.y = g.paddle.y - b.r - 0.01;
        }
        // bricks
        for (var j = 0; j < g.bricks.length; j++) {
          var br = g.bricks[j];
          if (!br.alive) continue;
          var rc = brickRect(br);
          if (!circleRect(b, rc)) continue;
          if (!b.fire) {
            var side = reflectSide(b, rc);
            if (side === 'x') { b.vx = -b.vx; b.x += b.vx > 0 ? 0.01 : -0.01; }
            else { b.vy = -b.vy; b.y += b.vy > 0 ? 0.01 : -0.01; }
          }
          damageBrick(g, br, false);
          break;
        }
        if (g.status === 'clear') break;
        // lost below bottom
        if (b.y - b.r > H) { dead = true; }
      }
      if (!dead) alive.push(b);
      else { g.ballsLost += 1; g.logEvent('lost', {}); }
    }
    g.balls = alive;
    if (g.status === 'clear') return;
    if (g.balls.length === 0) {
      g.lives -= 1;
      if (g.lives <= 0) { g.lives = 0; g.status = 'over'; g.logEvent('over', {}); }
      else {
        g.status = 'serve';
        g.paddle.w = PADDLE_W; g.paddle.x = W / 2 - PADDLE_W / 2;
        g.effectsOn = { wide: 0, slow: 0, laser: 0, fire: 0 };
        g.powerups = []; g.lasers = [];
        spawnBall(g, true);
      }
    }
  }

  function stepPaddle(g, dt) {
    // autopilot: chase the lowest descending ball, offset by 45% of paddle width for angled bounces
    if (g.autopilot) {
      var target = null, bestY = -1;
      g.balls.forEach(function (b) {
        if (!b.stuck && b.vy > 0 && b.y > bestY) { bestY = b.y; target = b; }
      });
      var want;
      if (target) want = target.x - g.paddle.w / 2 - g.paddle.w * 0.45;
      else want = W / 2 - g.paddle.w / 2;
      var dx = want - g.paddle.x;
      var mv = PADDLE_SPEED * dt;
      if (Math.abs(dx) <= mv) g.paddle.x = want;
      else g.paddle.x += Math.sign(dx) * mv;
      g.paddle.vx = 0;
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
    var keep = [];
    for (var i = 0; i < g.lasers.length; i++) {
      var l = g.lasers[i];
      l.y -= LASER_SPEED * dt;
      if (l.y < 0) continue;                      // left the top
      var hit = false;
      for (var j = 0; j < g.bricks.length; j++) {
        var br = g.bricks[j];
        if (!br.alive) continue;
        var rc = brickRect(br);
        if (l.x >= rc.x && l.x <= rc.x + rc.w && l.y >= rc.y && l.y <= rc.y + rc.h) {
          damageBrick(g, br, true);
          hit = true; break;
        }
      }
      if (!hit) keep.push(l);
    }
    g.lasers = keep;
  }

  function stepPowerups(g, dt) {
    var keep = [];
    for (var i = 0; i < g.powerups.length; i++) {
      var p = g.powerups[i];
      p.y += 90 * dt;
      var pd = g.paddle;
      if (p.y >= pd.y && p.y <= pd.y + pd.h && p.x >= pd.x - 4 && p.x <= pd.x + pd.w + 4) {
        activate(g, p.kind);
        continue;
      }
      if (p.y > H + 20) continue;
      keep.push(p);
    }
    g.powerups = keep;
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
