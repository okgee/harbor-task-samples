```js
/* Starfall Vanguard — inertia-driven vertical space shooter core (ORACLE-quality reference, fixed-step).
 *
 * World model: the player ship has a velocity vector and drifts (thrust + damping) inside a 480x640 field.
 * Everything is stepped at a fixed STEP (1/120 s). All randomness comes from the seeded generator, so the
 * same seed + the same input script always produces the same state.
 *
 * Weapons build heat; at 100 the gun locks for LOCK seconds and heat must drain below 40 to unlock.
 * Enemies arrive from a seeded wave table (10 waves); bosses have 3 phases with different bullet patterns.
 * Combo (kills without being hit) multiplies score; bombs clear bullets and damage everything on screen.
 *
 * Exposed as window.StarEngine (UMD: node tests can require the same file). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StarEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var W = 480, H = 640, STEP = 1 / 120;
  var START_LIVES = 3, START_BOMBS = 2, MAX_SHIELD = 3, INVULN = 2.0, LOCK_TIME = 1.5, UNLOCK_HEAT = 40, BOMB_TIME = 1.0;
  var COMBO_WINDOW = 2.5, COMBO_MAX = 8, HITBOX_R = 4, HEAT_DRAIN = 8, LOCK_DRAIN_MULT = 4;

  // ---- weapons: rate (shots/s), dmg per shot, heat per shot, pellets, spread (rad), speed (px/s), lock-on range (0 = off) ----
  var WEAPONS = {
    pulse:  { name: 'Pulse',  rate: 6.0, dmg: 1, heat: 5,  pellets: 1, spread: 0,     speed: 520, lock: 0,   color: '#4fc3f7' },
    spread: { name: 'Spread', rate: 3.5, dmg: 1, heat: 9,  pellets: 3, spread: 0.28,  speed: 460, lock: 0,   color: '#aed581' },
    lance:  { name: 'Lance',  rate: 2.0, dmg: 3, heat: 14, pellets: 1, spread: 0,     speed: 900, lock: 0,   color: '#ce93d8', pierce: 2 },
    nova:   { name: 'Nova',   rate: 1.2, dmg: 3, heat: 14, pellets: 1, spread: 0,     speed: 380, lock: 260, color: '#ffb74d', splash: 40 }
  };
  var WEAPON_ORDER = ['pulse', 'spread', 'lance', 'nova'];

  // ---- enemies: hp, speed (px/s), radius, score, behaviour ----
  var ENEMIES = {
    scout:    { name: 'Scout',    hp: 2,  speed: 120, r: 10, score: 100, behaviour: 'straight',  color: '#ef5350' },
    weaver:   { name: 'Weaver',   hp: 3,  speed: 90,  r: 11, score: 150, behaviour: 'weave',     color: '#ab47bc', amp: 60, freq: 2.0 },
    diver:    { name: 'Diver',    hp: 4,  speed: 110, r: 12, score: 200, behaviour: 'dive',      color: '#ff7043', turnAt: 220 },
    tank:     { name: 'Tank',     hp: 9,  speed: 55,  r: 16, score: 350, behaviour: 'straight',  color: '#8d6e63', armour: 3 },
    splitter: { name: 'Splitter', hp: 5,  speed: 80,  r: 14, score: 250, behaviour: 'weave',     color: '#26c6da', amp: 40, freq: 1.3, splits: 2 },
    boss:     { name: 'Dreadnought', hp: 60, speed: 40, r: 34, score: 3000, behaviour: 'boss',   color: '#e53935', phases: 3 }
  };
  // ---- enemy bullets: speed, radius ----
  var EBULLET = { speed: 150, aimedSpeed: 210, ringSpeed: 120, r: 4 };
  var BOSSES = { hpPerPhase: 20 };   // 60 hp = 3 phases x 20

  // ---- wave table: entries spawn sequentially; every entry = [kind, count, interval(s), pattern] ----
  // pattern: 'line' (across the top), 'v' (vee), 'sides' (alternating x), 'boss'
  var WAVES = [
    [['scout', 5, 0.7, 'line']],
    [['scout', 6, 0.6, 'sides'], ['weaver', 3, 1.0, 'line']],
    [['diver', 4, 0.9, 'sides'], ['scout', 6, 0.5, 'line']],
    [['tank', 2, 2.0, 'line'], ['weaver', 5, 0.8, 'v']],
    [['splitter', 3, 1.4, 'line'], ['scout', 8, 0.4, 'sides']],
    [['diver', 6, 0.7, 'v'], ['tank', 2, 1.8, 'line'], ['weaver', 4, 0.8, 'line']],
    [['splitter', 4, 1.2, 'sides'], ['diver', 4, 0.8, 'line'], ['scout', 10, 0.35, 'v']],
    [['tank', 4, 1.4, 'line'], ['weaver', 6, 0.6, 'sides'], ['diver', 4, 0.9, 'v']],
    [['splitter', 5, 1.0, 'v'], ['tank', 3, 1.5, 'sides'], ['weaver', 6, 0.6, 'line'], ['scout', 12, 0.3, 'sides']],
    [['boss', 1, 0, 'boss'], ['scout', 6, 1.2, 'sides']]
  ];
  var WAVE_GAP = 2.0;   // seconds between waves
  var ITEMS = { weapon: { name: 'Weapon' }, shield: { name: 'Shield' }, bomb: { name: 'Bomb' }, score: { name: 'Score' } };
  var ITEM_WEIGHTS = { weapon: 30, shield: 30, bomb: 20, score: 20 };
  var ITEM_DROP = 0.18, ITEM_FALL = 70;

  var THRUST = 1400, DAMPING = 6.0, VMAX = 320;
  var BULLET_R = 3, HOMING_TURN = 7.0;
  var BOSS_Y = 90, BOSS_SWAY = 120, BOSS_SWAY_W = 0.6;

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function ok(extra) { var r = { ok: true }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }
  function err(code) { return { ok: false, error: code }; }
  function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
  function hypot(x, y) { return Math.sqrt(x * x + y * y); }

  function createGame(opts) {
    opts = opts || {};
    var seed = opts.seed || 20260102;
    var g = {
      seed: seed, rng: mulberry32(seed), time: 0, tick: 0, status: 'ready', paused: false,
      score: 0, lives: START_LIVES, bombs: START_BOMBS, shield: 0, combo: 1, kills: 0, lastKill: -99,
      player: { x: W / 2, y: H - 80, vx: 0, vy: 0, r: HITBOX_R, weapon: 'pulse', heat: 0, locked: false, lockUntil: 0, cooldown: 0, invulnUntil: 0, ammo: {} },
      bullets: [], ebullets: [], enemies: [], items: [], particles: [],
      wave: 0, waveState: 'idle', spawnQueue: [], spawnTimer: 0, waveTimer: 0, waveKills: 0,
      bombFlash: 0, events: [], _eid: 1, input: { left: false, right: false, up: false, down: false, fire: false }
    };
    g.logEvent = function (kind, data) { var row = Object.assign({}, data || {}); row.t = Math.round(g.time * 1000) / 1000; row.kind = kind; g.events.push(row); if (g.events.length > 200) g.events.shift(); };
    g.logEvent('start', { seed: seed });
    return g;
  }

  // ---- input ----
  function setInput(g, left, right, up, down, fire) {
    g.input = { left: !!left, right: !!right, up: !!up, down: !!down, fire: !!fire };
  }
  function start(g) { if (g.status === 'ready') { g.status = 'playing'; g.logEvent('start-run'); startWave(g, 1); return true; } return false; }
  function setPaused(g, on) { if (g.status === 'playing' || g.status === 'ready') { g.paused = !!on; return true; } return false; }
  function switchWeapon(g, name) {
    if (!WEAPONS[name]) return err('bad-weapon');
    if (g.player.weapon === name) return ok({ weapon: name, changed: false });
    g.player.weapon = name; g.player.cooldown = 0; g.logEvent('weapon', { weapon: name });
    return ok({ weapon: name, changed: true });
  }
  function useBomb(g) {
    if (g.status !== 'playing') return err('game-over');
    if (g.bombs <= 0) return err('no-bombs');
    g.bombs -= 1; g.bombFlash = BOMB_TIME; g.player.invulnUntil = g.time + BOMB_TIME;
    var n = g.ebullets.length, m = g.enemies.length; g.ebullets.length = 0;
    for (var i = 0; i < m; i++) damageEnemy(g, g.enemies[i], 50, 'bomb');
    g.enemies = g.enemies.filter(function (e) { return !e.dead; });
    g.logEvent('bomb', { cleared: n, damaged: m });
    return ok({ cleared: n, damaged: m });
  }

  // ---- waves ----
  function startWave(g, n) {
    g.wave = n; g.waveState = 'spawning'; g.spawnQueue = []; g.spawnTimer = 0; g.waveKills = 0;
    var table = WAVES[Math.min(n, WAVES.length) - 1];
    for (var i = 0; i < table.length; i++) {
      var kind = table[i][0], count = table[i][1], interval = table[i][2], pattern = table[i][3];
      for (var k = 0; k < count; k++) g.spawnQueue.push({ kind: kind, delay: k === 0 ? 0 : interval, pattern: pattern, idx: k, total: count });
    }
    g.logEvent('wave-start', { wave: n, total: g.spawnQueue.length });
  }
  function spawnFromQueue(g, e) {
    var def = ENEMIES[e.kind], x, y = -def.r - 4;
    if (e.pattern === 'line') x = W / 2 + (e.idx - (e.total - 1) / 2) * 46;
    else if (e.pattern === 'v') x = W / 2 + (e.idx % 2 === 0 ? 1 : -1) * Math.ceil(e.idx / 2) * 50;
    else if (e.pattern === 'sides') x = e.idx % 2 === 0 ? 60 + g.rng() * 60 : W - 60 - g.rng() * 60;
    else if (e.pattern === 'boss') x = W / 2;
    else x = 60 + g.rng() * (W - 120);
    spawnEnemy(g, e.kind, x, y, { pattern: e.pattern });
  }
  function spawnEnemy(g, kind, x, y, extra) {
    var def = ENEMIES[kind]; if (!def) return null;
    var e = { id: g._eid++, kind: kind, x: x, y: y, t: 0, baseX: x, baseY: y, fireT: 1.0 + g.rng(), dead: false };
    for (var f in def) e[f] = def[f];          // hp / speed / r / score / behaviour / armour / amp / freq / turnAt / splits / phases
    e.hp = def.hp; e.maxHp = def.hp; e.armour = def.armour || 0; e.phase = 1;
    if (def.phases) { e.hp = BOSSES.hpPerPhase; e.maxHp = BOSSES.hpPerPhase; }   // the boss shows one phase's worth of hp at a time
    if (extra) for (var k in extra) e[k] = extra[k];
    g.enemies.push(e); g.logEvent('spawn', { id: e.id, kind: kind, x: Math.round(x), y: Math.round(y) });
    return e;
  }
  function damageEnemy(g, e, dmg, source) {
    if (!e || e.dead || dmg <= 0) return;
    if (e.armour > 0) {
      var absorbed = Math.min(e.armour, dmg);
      e.armour -= absorbed; dmg -= absorbed;
      g.logEvent('armour', { id: e.id, kind: e.kind, armour: e.armour, absorbed: absorbed, source: source });
      if (dmg <= 0) return;
    }
    e.hp -= dmg;
    g.logEvent('hit', { id: e.id, kind: e.kind, hp: Math.max(0, e.hp), dmg: dmg, source: source });
    if (e.hp > 0) return;
    // boss phases: revive at the next phase, no kill / score
    if (e.phases && e.phase < e.phases) {
      e.phase += 1; e.hp = BOSSES.hpPerPhase; e.maxHp = BOSSES.hpPerPhase;
      e.x = W / 2; e.baseX = W / 2; e.dead = false;
      g.logEvent('boss-phase', { id: e.id, phase: e.phase });
      return;
    }
    e.dead = true;
    // combo
    if (g.time - g.lastKill <= COMBO_WINDOW) g.combo = Math.min(g.combo + 1, COMBO_MAX);
    else g.combo = 1;
    g.lastKill = g.time;
    var gained = (e.score || 0) * g.combo;
    g.score += gained; g.kills += 1; g.waveKills += 1;
    g.logEvent('kill', { id: e.id, kind: e.kind, combo: g.combo, score: gained });
    // splitter splits into two child scouts
    if (e.splits && e.kind === 'splitter') {
      for (var s = 0; s < e.splits; s++) {
        var child = spawnEnemy(g, 'scout', e.x + (s === 0 ? -18 : 18), e.y, { child: true });
        if (child) child.vy = 160;
      }
    }
    // item drop
    if (e.kind !== 'boss' && g.rng() < ITEM_DROP) {
      var kind = pickItemKind(g.rng());
      g.items.push({ id: g._eid++, kind: kind, x: e.x, y: e.y, vy: ITEM_FALL });
      g.logEvent('item-drop', { id: e.id, item: kind });
    }
  }
  function pickItemKind(r) {
    var total = 0, k;
    for (k in ITEM_WEIGHTS) total += ITEM_WEIGHTS[k];
    var roll = r() * total;
    for (k in ITEM_WEIGHTS) { roll -= ITEM_WEIGHTS[k]; if (roll <= 0) return k; }
    return 'score';
  }

  // ---- firing ----
  function fireWeapon(g) {
    var p = g.player, w = WEAPONS[p.weapon];
    if (!w || p.locked || p.cooldown > 0) return false;
    p.cooldown = 1 / w.rate;
    p.heat = Math.min(100, p.heat + w.heat);
    if (p.heat >= 100) { p.heat = 100; p.locked = true; p.lockUntil = g.time + LOCK_TIME; g.logEvent('overheat', { weapon: p.weapon }); }
    var i, ang, spd = w.speed;
    for (i = 0; i < w.pellets; i++) {
      ang = -Math.PI / 2 + (w.pellets > 1 ? (i - (w.pellets - 1) / 2) * (w.spread || 0) : 0);
      var b = { x: p.x, y: p.y - 6, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, dmg: w.dmg, r: BULLET_R, weapon: p.weapon, hitIds: [] };
      if (w.pierce) b.pierce = w.pierce;
      if (w.splash) b.splash = w.splash;
      if (w.lock) {
        var target = nearestEnemy(g, p.x, p.y, w.lock);
        if (target) b.homing = target;
      }
      g.bullets.push(b);
    }
    g.logEvent('shoot', { weapon: p.weapon, pellets: w.pellets, heat: Math.round(p.heat * 10) / 10 });
    return true;
  }
  function nearestEnemy(g, x, y, range) {
    var best = null, bd = range;
    for (var i = 0; i < g.enemies.length; i++) { var e = g.enemies[i], d = hypot(e.x - x, e.y - y); if (d <= bd) { bd = d; best = e; } }
    return best;
  }
  function enemyFire(g, e, kind) {
    var p = g.player, i, a, n, b;
    if (kind === 'aimed') {
      var dx = p.x - e.x, dy = p.y - e.y, d = hypot(dx, dy) || 1;
      g.ebullets.push({ x: e.x, y: e.y, vx: dx / d * EBULLET.aimedSpeed, vy: dy / d * EBULLET.aimedSpeed, r: EBULLET.r, kind: 'aimed' });
    } else if (kind === 'straight') {
      g.ebullets.push({ x: e.x, y: e.y + (e.r || 8), vx: 0, vy: EBULLET.speed, r: EBULLET.r, kind: 'straight' });
    } else if (kind === 'ring') {
      n = 8 + (e.phase || 1) * 4;
      for (i = 0; i < n; i++) {
        a = (Math.PI * 2 * i) / n;
        g.ebullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * EBULLET.ringSpeed, vy: Math.sin(a) * EBULLET.ringSpeed + 40, r: EBULLET.r, kind: 'ring' });
      }
    } else if (kind === 'fan') {
      var fdx = p.x - e.x, fdy = p.y - e.y, base = Math.atan2(fdy, fdx);
      for (i = -2; i <= 2; i++) {
        a = base + i * 0.22;
        g.ebullets.push({ x: e.x, y: e.y, vx: Math.cos(a) * EBULLET.aimedSpeed, vy: Math.sin(a) * EBULLET.aimedSpeed, r: EBULLET.r, kind: 'fan' });
      }
    }
    g.logEvent('enemy-fire', { id: e.id, kind: e.kind, pattern: kind });
  }

  // ---- stepping ----
  function stepPlayer(g, dt) {
    var p = g.player, inp = g.input;
    var ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    var ay = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    if (ax !== 0 || ay !== 0) {
      var len = hypot(ax, ay);
      ax /= len; ay /= len;
      p.vx += ax * THRUST * dt; p.vy += ay * THRUST * dt;
    }
    var damp = Math.exp(-DAMPING * dt);
    p.vx *= damp; p.vy *= damp;
    var sp = hypot(p.vx, p.vy);
    if (sp > VMAX) { p.vx = p.vx / sp * VMAX; p.vy = p.vy / sp * VMAX; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x < HITBOX_R) { p.x = HITBOX_R; p.vx *= 0.2; }
    if (p.x > W - HITBOX_R) { p.x = W - HITBOX_R; p.vx *= 0.2; }
    if (p.y < HITBOX_R) { p.y = HITBOX_R; p.vy *= 0.2; }
    if (p.y > H - HITBOX_R) { p.y = H - HITBOX_R; p.vy *= 0.2; }
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
    var fired = false;
    if (inp.fire) fired = fireWeapon(g);
    if (!fired) {
      var drain = HEAT_DRAIN * (p.locked ? LOCK_DRAIN_MULT : 1);
      p.heat = Math.max(0, p.heat - drain * dt);
    }
    if (p.locked && g.time >= p.lockUntil && p.heat < UNLOCK_HEAT) {
      p.locked = false; p.lockUntil = 0; g.logEvent('unlock', { heat: Math.round(p.heat * 10) / 10 });
    }
  }
  function stepBullets(g, dt) {
    var i, j, b, e, d;
    for (i = g.bullets.length - 1; i >= 0; i--) {
      b = g.bullets[i];
      if (b.homing && !b.homing.dead && b.homing.hp > 0) {
        var ta = Math.atan2(b.homing.y - b.y, b.homing.x - b.x);
        var ca = Math.atan2(b.vy, b.vx);
        var diff = ta - ca;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        var maxTurn = HOMING_TURN * dt;
        if (diff > maxTurn) diff = maxTurn;
        if (diff < -maxTurn) diff = -maxTurn;
        var sp = hypot(b.vx, b.vy);
        ca += diff;
        b.vx = Math.cos(ca) * sp; b.vy = Math.sin(ca) * sp;
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) { g.bullets.splice(i, 1); continue; }
      var consumed = false;
      for (j = 0; j < g.enemies.length && !consumed; j++) {
        e = g.enemies[j];
        if (e.dead) continue;
        if (b.hitIds && b.hitIds.indexOf(e.id) >= 0) continue;
        if (hypot(e.x - b.x, e.y - b.y) > e.r + b.r) continue;
        if (b.hitIds) b.hitIds.push(e.id);
        damageEnemy(g, e, b.dmg, 'bullet');
        // splash: half damage to nearby enemies
        if (b.splash) {
          for (var k = 0; k < g.enemies.length; k++) {
            var o = g.enemies[k];
            if (o === e || o.dead) continue;
            if (b.hitIds.indexOf(o.id) >= 0) continue;
            if (hypot(o.x - e.x, o.y - e.y) <= b.splash) { b.hitIds.push(o.id); damageEnemy(g, o, b.dmg / 2, 'splash'); }
          }
        }
        if (b.pierce && b.pierce > 0) { b.pierce -= 1; }
        else { g.bullets.splice(i, 1); consumed = true; }
      }
    }
    // finally drop dead enemies (bosses revived inside damageEnemy keep dead = false)
    g.enemies = g.enemies.filter(function (en) { return !en.dead; });
  }
  function stepEBullets(g, dt) {
    var p = g.player, i, eb;
    for (i = g.ebullets.length - 1; i >= 0; i--) {
      eb = g.ebullets[i];
      eb.x += eb.vx * dt; eb.y += eb.vy * dt;
      if (eb.x < -20 || eb.x > W + 20 || eb.y < -20 || eb.y > H + 20) { g.ebullets.splice(i, 1); continue; }
      if (g.time < p.invulnUntil) continue;   // invulnerable: skip the player entirely
      if (hypot(p.x - eb.x, p.y - eb.y) <= p.r + eb.r) {
        g.ebullets.splice(i, 1);
        hitPlayer(g, 'bullet');
      }
    }
  }
  function stepEnemies(g, dt) {
    var p = g.player, i, e;
    for (i = 0; i < g.enemies.length; i++) {
      e = g.enemies[i];
      if (e.dead) continue;
      e.t += dt;
      if (e.behaviour === 'boss') {
        if (e.y < BOSS_Y) { e.y += e.speed * dt; e.baseY = e.y; }
        else { e.y = BOSS_Y; e.x = W / 2 + Math.sin(e.t * BOSS_SWAY_W) * BOSS_SWAY; }
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y >= BOSS_Y - 1) {
          enemyFire(g, e, e.phase === 1 ? 'aimed' : e.phase === 2 ? 'fan' : 'ring');
          e.fireT = 1.5 + g.rng() * 0.6;
        }
      } else if (e.behaviour === 'straight') {
        e.y += (e.vy !== undefined ? e.vy : e.speed) * dt;
        e.baseY = e.y;
      } else if (e.behaviour === 'weave') {
        e.baseY += e.speed * dt; e.y = e.baseY;
        e.x = e.baseX + Math.sin(e.t * (e.freq || 1.5) * Math.PI * 2) * (e.amp || 40);
      } else if (e.behaviour === 'dive') {
        if (e.y < (e.turnAt || 220)) { e.y += e.speed * dt; e.baseY = e.y; }
        else {
          var dx = p.x - e.x, dy = p.y - e.y, d = hypot(dx, dy) || 1;
          e.x += dx / d * e.speed * dt; e.y += dy / d * e.speed * dt; e.baseY = e.y;
        }
      }
      // escape off the bottom: dead, no score
      if (e.y > H + 40) { e.dead = true; g.logEvent('escape', { id: e.id, kind: e.kind }); continue; }
      // periodic single straight shot (not splitter, not a splitter child)
      if (!e.child && e.kind !== 'splitter' && e.behaviour !== 'boss') {
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y > 0) {
          enemyFire(g, e, 'straight');
          e.fireT = 2.5 + g.rng() * 2.0;
        }
      }
      // ram the player
      if (g.status === 'playing' && hypot(p.x - e.x, p.y - e.y) <= e.r + p.r) {
        damageEnemy(g, e, 3, 'ram');
        hitPlayer(g, 'ram');
      }
    }
    g.enemies = g.enemies.filter(function (en) { return !en.dead; });
  }
  function stepItems(g, dt) {
    var p = g.player, i, it;
    for (i = g.items.length - 1; i >= 0; i--) {
      it = g.items[i]; it.y += it.vy * dt;
      if (it.y > H + 20) { g.items.splice(i, 1); continue; }
      if (hypot(p.x - it.x, p.y - it.y) <= p.r + 12) { applyItem(g, it.kind); g.items.splice(i, 1); }
    }
  }
  function applyItem(g, kind) {
    var p = g.player;
    if (kind === 'shield') {
      if (g.shield < MAX_SHIELD) g.shield += 1;
      g.logEvent('item', { kind: 'shield', shield: g.shield });
    } else if (kind === 'bomb') {
      g.bombs += 1;
      g.logEvent('item', { kind: 'bomb', bombs: g.bombs });
    } else if (kind === 'score') {
      var gained = 500 * g.combo;
      g.score += gained;
      g.logEvent('item', { kind: 'score', score: gained });
    } else if (kind === 'weapon') {
      var others = WEAPON_ORDER.filter(function (w) { return w !== p.weapon; });
      var next = others[Math.floor(g.rng() * others.length) % others
