/* Kiln Breaker — breakout / arkanoid core.
 * Pure logic: no DOM, no canvas, no timers. The same seed + the same input script must always produce the
 * same state, because the ball is integrated at a fixed STEP with sub-steps and every random draw (launch
 * angle, power-up drop) comes from the seeded generator. */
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

  // ---- 5 level layouts ----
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
  var ENGLISH_MAX = 60 * Math.PI / 180;
  var LASER_RATE = 4, LASER_SPEED = 500, LASER_DMG = 1;
  var START_LIVES = 3;
  var TOP_WALL = TOP - 20;                                  // upper wall at y = 40
  var POWERUP_FALL = 90, SUBSTEP_MAX = 4, MULTI_SPREAD = 25 * Math.PI / 180;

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
      level: levelIdx + 1, lives: START_LIVES, score: 0, status: 'serve',
      bricks: [], balls: [], powerups: [], lasers: [], effects: [], particles: [],
      paddle: { x: W / 2 - PADDLE_W / 2, w: PADDLE_W, y: PADDLE_Y, h: PADDLE_H, vx: 0 },
      effectsOn: { wide: 0, slow: 0, laser: 0, fire: 0 },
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

  // ---- ball ----
  function spawnBall(g, stuck) {
    var b = { x: g.paddle.x + g.paddle.w / 2, y: g.paddle.y - BALL_R - 1, vx: 0, vy: 0, r: BALL_R, stuck: !!stuck, fire: false, trail: [] };
    g.balls.push(b); g.logEvent('ball', { stuck: !!stuck, n: g.balls.length });
    return b;
  }
  function ballSpeed(g) {
    var s = BALL_SPEED + g.speedRamps * SPEED_RAMP;
    if (g.time < g.effectsOn.slow) s *= 0.6;
    return Math.min(BALL_MAX_SPEED, s);
  }

  // R3: launch every stuck ball upward at ballSpeed(g), angle in [-70°, -30°] from +x.
  function launch(g) {
    var n = 0;
    g.balls.forEach(function (b) {
      if (!b.stuck) return;
      var angDeg = -70 + 40 * g.rng();              // -70 … -30 degrees
      var ang = angDeg * Math.PI / 180;
      var sp = ballSpeed(g);
      b.vx = sp * Math.cos(ang);
      b.vy = sp * Math.sin(ang);                    // negative → upward
      b.stuck = false;
      n++;
    });
    if (n > 0 && g.status === 'serve') g.status = 'playing';
    g.logEvent('launch', { n: n });
    return n;
  }
  function setPaddleInput(g, left, right) { g.input.left = !!left; g.input.right = !!right; }
  function movePaddleTo(g, x) { g.paddle.x = Math.max(PAD, Math.min(W - PAD - g.paddle.w, x)); }

  // ---- power-ups ----
  function activate(g, kind) {
    var def = POWERUPS[kind];
    if (!def) return;
    g.caught.push(kind);
    if (kind === 'wide') {
      g.paddle.w = PADDLE_WIDE;
      g.effectsOn.wide = g.time + def.dur;
      clampPaddle(g);
    } else if (kind === 'slow') {
      g.effectsOn.slow = g.time + def.dur;
      // renormalise flying balls to the new (slower) speed
      g.balls.forEach(function (b) { if (!b.stuck) renormBall(g, b); });
    } else if (kind === 'laser') {
      g.effectsOn.laser = g.time + def.dur;
      g.laserCd = 0;
    } else if (kind === 'fire') {
      g.effectsOn.fire = g.time + def.dur;
      g.balls.forEach(function (b) { b.fire = true; });
    } else if (kind === 'multi') {
      var flying = g.balls.filter(function (b) { return !b.stuck; });
      flying.forEach(function (b) {
        var sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy) || ballSpeed(g);
        var base = Math.atan2(b.vy, b.vx);
        [-MULTI_SPREAD, MULTI_SPREAD].forEach(function (d) {
          g.balls.push({ x: b.x, y: b.y, vx: sp * Math.cos(base + d), vy: sp * Math.sin(base + d), r: BALL_R, stuck: false, fire: b.fire, trail: [] });
        });
      });
    } else if (kind === 'life') {
      g.lives += 1;
    }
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
    var overX = (b.r + rc.w / 2) - Math.abs(b.x - (rc.x + rc.w / 2));
    var overY = (b.r + rc.h / 2) - Math.abs(b.y - (rc.y + rc.h / 2));
    return overX < overY ? 'x' : 'y';
  }

  function renormBall(g, b) {
    var sp = ballSpeed(g);
    var m = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (m > 0) { b.vx = b.vx / m * sp; b.vy = b.vy / m * sp; }
    else { b.vx = 0; b.vy = -sp; }
  }

  // R8/R9: damage one brick. byLaser is informational (lasers deal 1 hp).
  function damageBrick(g, brick, byLaser) {
    if (!brick || !brick.alive) return;
    if (brick.type === 'armour') { g.logEvent('clank', { id: brick.id }); return; }
    brick.hp -= 1;
    if (brick.hp > 0) { g.logEvent('chip', { id: brick.id, hp: brick.hp }); return; }

    // brick destroyed: process it (and any bomb chain) exactly once each
    var queue = [brick];
    var brokenNow = [];
    while (queue.length) {
      var b = queue.shift();
      if (!b.alive || b.type === 'armour') continue;
      b.alive = false;
      g.bricksBroken += 1;
      g.score += BRICKS[b.type].pts;
      brokenNow.push(b);
      if (b.type === 'bomb') {
        // blast: destroy every non-armour brick in the 3x3 neighbourhood (chained bombs queue too)
        for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          var nb = brickAt(g, b.r + dr, b.c + dc);
          if (nb && nb.alive && nb.type !== 'armour') queue.push(nb);
        }
      }
    }
    // ramps: every 8 breakable bricks broken
    while (g.bricksBroken >= (g.speedRamps + 1) * SPEED_RAMP_EVERY && g.speedRamps < 16) g.speedRamps += 1;
    // drops from any destroyed 'drop' bricks
    brokenNow.forEach(function (b) {
      if (b.type === 'drop') {
        var kind = rollDrop(g, 'drop');
        if (kind) {
          var rc = brickRect(b);
          g.powerups.push({ kind: kind, x: rc.x + rc.w / 2, y: rc.y + rc.h / 2 });
        }
      }
    });
    g.logEvent('break', { ids: brokenNow.map(function (b) { return b.id; }), byLaser: !!byLaser });
  }
  function brickAt(g, r, c) {
    if (r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
    for (var i = 0; i < g.bricks.length; i++) {
      var b = g.bricks[i];
      if (b.r === r && b.c === c) return b;
    }
    return null;
  }

  // R4–R7, R10, R14–R16
  function stepBalls(g, dt) {
    g.balls.forEach(function (b) {
      if (b.stuck) { b.x = g.paddle.x + g.paddle.w / 2; b.y = g.paddle.y - b.r - 1; }
    });
    var dead = [];
    g.balls.forEach(function (b) {
      if (b.stuck) return;
      // renormalise to current target speed (ramps / slow)
      renormBall(g, b);
      var speed = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      var nSub = Math.max(1, Math.ceil(speed * dt / SUBSTEP_MAX));
      var h = dt / nSub;
      for (var s = 0; s < nSub; s++) {
        if (b.stuck) break;
        b.x += b.vx * h; b.y += b.vy * h;
        // walls (left / right / top)
        if (b.x - b.r < PAD) { b.x = PAD + b.r; b.vx = Math.abs(b.vx); }
        if (b.x + b.r > W - PAD) { b.x = W - PAD - b.r; b.vx = -Math.abs(b.vx); }
        if (b.y - b.r < TOP_WALL) { b.y = TOP_WALL + b.r; b.vy = Math.abs(b.vy); }
        // paddle: only when descending
        if (b.vy > 0) {
          var pr = { x: g.paddle.x, y: g.paddle.y, w: g.paddle.w, h: g.paddle.h };
          if (circleRect(b, pr)) {
            var half = g.paddle.w / 2;
            var hit = (b.x - (g.paddle.x + half)) / half;
            if (hit < -1) hit = -1; else if (hit > 1) hit = 1;
            var ang = (-90 + hit * 60) * Math.PI / 180;   // -90° ± 60°
            var sp = ballSpeed(g);
            b.vx = sp * Math.cos(ang);
            b.vy = sp * Math.sin(ang);                    // upward
            b.y = g.paddle.y - b.r - 1;
          }
        }
        // bricks
        for (var i = 0; i < g.bricks.length; i++) {
          var br = g.bricks[i];
          if (!br.alive) continue;
          var rc = brickRect(br);
          if (!circleRect(b, rc)) continue;
          if (!b.fire) {
            var side = reflectSide(b, rc);
            if (side === 'x') {
              b.vx = -b.vx;
              if (b.x < rc.x + rc.w / 2) b.x = rc.x - b.r - 0.1;
              else b.x = rc.x + rc.w + b.r + 0.1;
            } else {
              b.vy = -b.vy;
              if (b.y < rc.y + rc.h / 2) b.y = rc.y - b.r - 0.1;
              else b.y = rc.y + rc.h + b.r + 0.1;
            }
            damageBrick(g, br, false);
            break;                                        // one brick per sub-step
          } else {
            damageBrick(g, br, false);                    // fireball pierces: no bounce
          }
        }
        // bottom: ball fully out of the canvas
        if (b.y - b.r > H) { dead.push(b); break; }
      }
    });
    if (dead.length) {
      g.balls = g.balls.filter(function (b) { return dead.indexOf(b) === -1; });
      g.ballsLost += dead.length;
      g.logEvent('lost', { n: dead.length });
    }
    if (g.balls.length === 0 && g.status === 'playing') {
      g.lives -= 1;
      if (g.lives <= 0) {
        g.status = 'over';
        g.logEvent('over', {});
      } else {
        g.status = 'serve';
        g.effectsOn = { wide: 0, slow: 0, laser: 0, fire: 0 };
        g.paddle.w = PADDLE_W;
        g.paddle.x = W / 2 - PADDLE_W / 2;
        g.balls.forEach(function (b) { b.fire = false; });
        g.powerups = []; g.lasers = []; g.laserCd = 0;
        spawnBall(g, true);
        g.logEvent('serve', { lives: g.lives });
      }
    }
    if (g.status === 'playing' && g.bricksBroken >= g.bricksTotal && g.bricksTotal > 0) {
      g.status = 'clear';
      g.logEvent('clear', { level: g.level });
    }
  }

  function stepPaddle(g, dt) {
    if (g.autopilot) {
      // R17: track the lowest descending ball, offset by 45% of paddle width for angled bounces
      var target = null, bestY = -Infinity;
      g.balls.forEach(function (b) {
        if (!b.stuck && b.vy > 0 && b.y > bestY) { bestY = b.y; target = b; }
      });
      var want;
      if (target) want = target.x - 0.45 * g.paddle.w;
      else want = W / 2 - g.paddle.w / 2;
      var dx = want - g.paddle.x;
      var maxDx = PADDLE_SPEED * dt;
      if (dx > maxDx) dx = maxDx; else if (dx < -maxDx) dx = -maxDx;
      g.paddle.vx = dx / dt;
      g.paddle.x += dx;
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
  // R13
  function stepLasers(g, dt) {
    var keep = [];
    g.lasers.forEach(function (l) {
      l.y -= LASER_SPEED * dt;
      if (l.y < TOP_WALL) return;                        // left the top
      var rc;
      for (var i = 0; i < g.bricks.length; i++) {
        var br = g.bricks[i];
        if (!br.alive) continue;
        rc = brickRect(br);
        if (l.x >= rc.x && l.x <= rc.x + rc.w && l.y >= rc.y && l.y <= rc.y + rc.h) {
          damageBrick(g, br, true);
          return;                                        // laser consumed
        }
      }
      keep.push(l);
    });
    g.lasers = keep;
  }

  function stepPowerups(g, dt) {
    var keep = [];
    g.powerups.forEach(function (p) {
      p.y += POWERUP_FALL * dt;
      // caught by the paddle?
      var pr = { x: g.paddle.x, y: g.paddle.y, w: g.paddle.w, h: g.paddle.h };
      if (p.y + 8 >= pr.y && p.y - 8 <= pr.y + pr.h && p.x >= pr.x - 8 && p.x <= pr.x + pr.w + 8) {
        activate(g, p.kind);
        return;
      }
      if (p.y > H + 20) return;                          // missed
      keep.push(p);
    });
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
