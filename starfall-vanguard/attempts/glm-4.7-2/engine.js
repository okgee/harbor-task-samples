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
  var THRUST = 1400, DAMPING = 6.0, VMAX = 320, FIELD_R = 4;
  var SHIELD_INVULN = 0.8;
  var HOMING_TURN = 4.5;             // rad/s for nova lock-on bullets
  var BOSS_STOP_Y = 90, BOSS_SWAY = 120, BOSS_SWAY_W = 1.2;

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
    weaver:   { name: 'Weaver',   hp: 3,  speed: 90,  r: 11, score: 150, behaviour: 'weave',      color: '#ab47bc', amp: 60, freq: 2.0 },
    diver:    { name: 'Diver',    hp: 4,  speed: 110, r: 12, score: 200, behaviour: 'dive',       color: '#ff7043', turnAt: 220 },
    tank:     { name: 'Tank',     hp: 9,  speed: 55,  r: 16, score: 350, behaviour: 'straight',  color: '#8d6e63', armour: 3 },
    splitter: { name: 'Splitter', hp: 5,  speed: 80,  r: 14, score: 250, behaviour: 'weave',      color: '#26c6da', amp: 40, freq: 1.3, splits: 2 },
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
      bombFlash: 0, events: [], _eid: 1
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
    g.wave = n; g.waveState = 'spawning'; g.spawnQueue = []; g.spawnTimer = 0; g.waveTimer = 0; g.waveKills = 0;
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
    g.enemies.push(e); g.logEvent('spawn', { id: e.id, ekind: kind, kind: kind, x: Math.round(x), y: Math.round(y) });
    return e;
  }
  function damageEnemy(g, e, dmg, source) {
    if (!e || e.dead) return;
    // armour absorbs first
    if (e.armour > 0 && dmg > 0) {
      var a = Math.min(e.armour, dmg);
      e.armour -= a; dmg -= a;
      g.logEvent('armour', { id: e.id, armour: e.armour, source: source || 'bullet' });
    }
    if (dmg > 0) e.hp -= dmg;
    if (e.hp > 0) { g.logEvent('hit', { id: e.id, hp: Math.max(0, e.hp), source: source || 'bullet' }); return; }
    // hp depleted
    if (e.kind === 'boss' && e.phase < (ENEMIES.boss.phases || 3)) {
      // boss phase transition: revive, no kill / no score
      e.phase += 1;
      e.hp = BOSSES.hpPerPhase; e.maxHp = BOSSES.hpPerPhase;
      e.x = W / 2; e.baseX = W / 2; e.t = 0;
      g.logEvent('boss-phase', { id: e.id, phase: e.phase });
      return;
    }
    e.dead = true;
    // combo
    if (g.time - g.lastKill <= COMBO_WINDOW) g.combo = Math.min(COMBO_MAX, g.combo + 1);
    else g.combo = 1;
    g.lastKill = g.time;
    g.score += (e.score || 0) * g.combo;
    g.kills += 1; g.waveKills += 1;
    g.logEvent('kill', { id: e.id, kind: e.kind, combo: g.combo, score: g.score });
    // splitter splits into 2 scouts (they rush, never fire)
    if (e.splits) {
      for (var i = 0; i < e.splits; i++) {
        var s = spawnEnemy(g, 'scout', clamp(e.x + (i === 0 ? -18 : 18), 20, W - 20), e.y, { fromSplit: true, speed: 160, vy0: 160 });
        if (s) s.fireT = Infinity;
      }
    }
    // item drop (seeded)
    if (g.rng() < ITEM_DROP) {
      var total = 0, k;
      for (k in ITEM_WEIGHTS) total += ITEM_WEIGHTS[k];
      var roll = g.rng() * total, acc = 0, pick = 'score';
      for (k in ITEM_WEIGHTS) { acc += ITEM_WEIGHTS[k]; if (roll < acc) { pick = k; break; } }
      g._eid += 0;
      g.items.push({ id: g._eid++, kind: pick, x: e.x, y: e.y, vy: ITEM_FALL });
      g.logEvent('item-drop', { kind: pick, x: Math.round(e.x), y: Math.round(e.y) });
    }
  }

  // ---- firing ----
  function fireWeapon(g) {
    var p = g.player, w = WEAPONS[p.weapon];
    if (!w) return false;
    if (p.locked) return false;
    if (p.cooldown > 0) return false;
    p.cooldown = 1 / w.rate;
    p.heat = Math.min(100, p.heat + w.heat);
    if (p.heat >= 100) { p.locked = true; p.lockUntil = g.time + LOCK_TIME; }
    // spawn pellets
    var i, ang;
    for (i = 0; i < w.pellets; i++) {
      ang = -Math.PI / 2 + (w.pellets > 1 ? (i - (w.pellets - 1) / 2) * w.spread : 0);
      var b = {
        id: g._eid++, x: p.x, y: p.y - 12,
        vx: Math.cos(ang) * w.speed, vy: Math.sin(ang) * w.speed,
        dmg: w.dmg, r: 3, pierce: w.pierce || 0, splash: w.splash || 0,
        homing: 0, hitIds: [], weapon: p.weapon, dead: false
      };
      if (w.lock) {
        var tgt = nearestEnemy(g, p.x, p.y, w.lock);
        if (tgt) { b.homing = tgt.id; b.homingTurn = HOMING_TURN; }
      }
      g.bullets.push(b);
    }
    g.logEvent('shoot', { weapon: p.weapon, heat: Math.round(p.heat * 10) / 10, pellets: w.pellets });
    return true;
  }
  function nearestEnemy(g, x, y, range) {
    var best = null, bd = range;
    for (var i = 0; i < g.enemies.length; i++) { var e = g.enemies[i], d = hypot(e.x - x, e.y - y); if (d <= bd) { bd = d; best = e; } }
    return best;
  }
  function enemyFire(g, e, kind) {
    if (g.status !== 'playing') return;
    var p = g.player, i, n, base, sp, b;
    if (kind === 'aimed') {
      var d = Math.max(1, hypot(p.x - e.x, p.y - e.y));
      sp = EBULLET.aimedSpeed;
      b = { id: g._eid++, x: e.x, y: e.y, vx: (p.x - e.x) / d * sp, vy: (p.y - e.y) / d * sp, r: EBULLET.r, drift: 0 };
      g.ebullets.push(b);
    } else if (kind === 'straight') {
      b = { id: g._eid++, x: e.x, y: e.y, vx: 0, vy: EBULLET.speed, r: EBULLET.r, drift: 0 };
      g.ebullets.push(b);
    } else if (kind === 'ring') {
      n = 8 + (e.phase || 1) * 4;
      for (i = 0; i < n; i++) {
        base = (i / n) * Math.PI * 2;
        b = { id: g._eid++, x: e.x, y: e.y, vx: Math.cos(base) * EBULLET.ringSpeed, vy: Math.sin(base) * EBULLET.ringSpeed, r: EBULLET.r, drift: 40 };
        g.ebullets.push(b);
      }
    } else if (kind === 'fan') {
      for (i = -2; i <= 2; i++) {
        base = -Math.PI / 2 === 0 ? 0 : Math.PI / 2;   // downward base direction
        var a2 = Math.PI / 2 + i * 0.22;               // angle measured downward
        b = { id: g._eid++, x: e.x, y: e.y, vx: Math.cos(a2) * EBULLET.speed, vy: Math.sin(a2) * EBULLET.speed, r: EBULLET.r, drift: 0 };
        g.ebullets.push(b);
      }
    } else return;
    g.logEvent('enemy-fire', { id: e.id, ekind: e.kind, pattern: kind });
  }

  // ---- stepping ----
  function stepPlayer(g, dt) {
    var p = g.player;
    // thrust (normalized diagonals)
    var ax = (g.input.right ? 1 : 0) - (g.input.left ? 1 : 0);
    var ay = (g.input.down ? 1 : 0) - (g.input.up ? 1 : 0);
    var l = hypot(ax, ay);
    if (l > 0) { ax /= l; ay /= l; }
    p.vx += ax * THRUST * dt;
    p.vy += ay * THRUST * dt;
    // damping
    p.vx -= p.vx * DAMPING * dt;
    p.vy -= p.vy * DAMPING * dt;
    // speed cap
    var v = hypot(p.vx, p.vy);
    if (v > VMAX) { p.vx = p.vx / v * VMAX; p.vy = p.vy / v * VMAX; }
    // move
    p.x += p.vx * dt; p.y += p.vy * dt;
    // field clamp + wall bump (velocity x 0.2)
    if (p.x < FIELD_R) { p.x = FIELD_R; p.vx *= 0.2; }
    if (p.x > W - FIELD_R) { p.x = W - FIELD_R; p.vx *= 0.2; }
    if (p.y < FIELD_R) { p.y = FIELD_R; p.vy *= 0.2; }
    if (p.y > H - FIELD_R) { p.y = H - FIELD_R; p.vy *= 0.2; }
    // cooldown
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
    // lock / unlock rule
    if (p.locked) {
      if (g.time >= p.lockUntil && p.heat < UNLOCK_HEAT) { p.locked = false; p.lockUntil = 0; }
    }
    // heat drain (x4 while locked)
    var drain = HEAT_DRAIN * (p.locked ? LOCK_DRAIN_MULT : 1);
    p.heat = Math.max(0, p.heat - drain * dt);
    // fire
    if (g.input.fire) fireWeapon(g);
  }

  function findEnemy(g, id) {
    for (var i = 0; i < g.enemies.length; i++) if (g.enemies[i].id === id) return g.enemies[i];
    return null;
  }

  function stepBullets(g, dt) {
    var i, j, b, e, d, hit;
    for (i = g.bullets.length - 1; i >= 0; i--) {
      b = g.bullets[i];
      if (b.dead) { g.bullets.splice(i, 1); continue; }
      // homing turn toward target
      if (b.homing) {
        var tgt = findEnemy(g, b.homing);
        if (tgt && !tgt.dead) {
          var cur = Math.atan2(b.vy, b.vx);
          var want = Math.atan2(tgt.y - b.y, tgt.x - b.x);
          var diff = want - cur;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          var turn = clamp(diff, -b.homingTurn * dt, b.homingTurn * dt);
          var sp = hypot(b.vx, b.vy);
          cur += turn;
          b.vx = Math.cos(cur) * sp; b.vy = Math.sin(cur) * sp;
        } else b.homing = 0;
      }
      // move
      b.x += b.vx * dt; b.y += b.vy * dt;
      // out of bounds
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) { g.bullets.splice(i, 1); continue; }
      // collisions
      hit = false;
      for (j = 0; j < g.enemies.length; j++) {
        e = g.enemies[j];
        if (e.dead) continue;
        if (b.hitIds.indexOf(e.id) >= 0) continue;
        if (hypot(e.x - b.x, e.y - b.y) > e.r + b.r) continue;
        damageEnemy(g, e, b.dmg, 'bullet');
        // splash: half damage to nearby enemies
        if (b.splash > 0) {
          for (var k = 0; k < g.enemies.length; k++) {
            var o = g.enemies[k];
            if (o.dead || o.id === e.id || b.hitIds.indexOf(o.id) >= 0) continue;
            if (hypot(o.x - b.x, o.y - b.y) <= b.splash) damageEnemy(g, o, Math.ceil(b.dmg / 2), 'splash');
          }
        }
        if (b.pierce > 0) { b.pierce -= 1; b.hitIds.push(e.id); }
        else { hit = true; }
        break;
      }
      if (hit) g.bullets.splice(i, 1);
    }
    // finally drop dead enemies
    g.enemies = g.enemies.filter(function (x) { return !x.dead; });
  }

  function stepEBullets(g, dt) {
    var i, b, p = g.player;
    for (i = g.ebullets.length - 1; i >= 0; i--) {
      b = g.ebullets[i];
      if (b.drift) b.vy += b.drift * dt;
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) { g.ebullets.splice(i, 1); continue; }
      if (g.time < p.invulnUntil) continue;   // skip while invulnerable
      if (hypot(p.x - b.x, p.y - b.y) <= p.r + b.r) {
        g.ebullets.splice(i, 1);
        hitPlayer(g, 'bullet');
      }
    }
  }

  function stepEnemies(g, dt) {
    var i, e, p = g.player, fired;
    for (i = 0; i < g.enemies.length; i++) {
      e = g.enemies[i];
      if (e.dead) continue;
      e.t += dt;
      fired = false;
      if (e.behaviour === 'boss') {
        // descend to y=90 then sway ±120 around centre
        if (e.y < BOSS_STOP_Y) e.y += e.speed * dt;
        else e.x = W / 2 + Math.sin(e.t * BOSS_SWAY_W) * BOSS_SWAY;
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y > 20) {
          enemyFire(g, e, e.phase === 1 ? 'aimed' : e.phase === 2 ? 'fan' : 'ring');
          e.fireT = Math.max(0.8, 2.2 - e.phase * 0.3);
          fired = true;
        }
      } else if (e.behaviour === 'straight') {
        e.y += (e.speed || 0) * dt;
      } else if (e.behaviour === 'weave') {
        e.baseY += e.speed * dt;
        e.y = e.baseY;
        e.x = e.baseX + Math.sin(e.t * (e.freq || 2)) * (e.amp || 40);
      } else if (e.behaviour === 'dive') {
        if (e.y < (e.turnAt || 220)) {
          e.y += e.speed * dt;
        } else {
          var dx = p.x - e.x, dy = p.y - e.y, dd = Math.max(1, hypot(dx, dy));
          e.x += dx / dd * e.speed * dt;
          e.y += dy / dd * e.speed * dt;
        }
      }
      // periodic straight shots (not splitters, not split-spawned scouts, not boss)
      if (e.behaviour !== 'boss' && !e.fromSplit && e.kind !== 'splitter' && !fired) {
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y > 0) {
          enemyFire(g, e, 'aimed');
          e.fireT = 2.5 + g.rng() * 2.0;
        }
      }
      // escape off the bottom (dead, no score)
      if (e.y > H + 40) { e.dead = true; g.logEvent('escape', { id: e.id, ekind: e.kind }); continue; }
      // ram collision
      if (g.status === 'playing' && hypot(p.x - e.x, p.y - e.y) <= e.r + p.r) {
        damageEnemy(g, e, 3, 'ram');
        hitPlayer(g, 'ram');
      }
    }
    g.enemies = g.enemies.filter(function (x) { return !x.dead; });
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
      g.shield = Math.min(MAX_SHIELD, g.shield + 1);
    } else if (kind === 'bomb') {
      g.bombs += 1;
    } else if (kind === 'score') {
      g.score += 500 * g.combo;
    } else if (kind === 'weapon') {
      var others = WEAPON_ORDER.filter(function (n) { return n !== p.weapon; });
      var pick = others[Math.min(others.length - 1, Math.floor(g.rng() * others.length))];
      p.weapon = pick; p.cooldown = 0;
      g.logEvent('weapon', { weapon: pick, via: 'item' });
    } else return;
    g.logEvent('item', { kind: kind });
  }
  function hitPlayer(g, cause) {
    var p = g.player;
    if (g.status !== 'playing') return;
    if (g.time < p.invulnUntil) return;
    if (g.shield > 0) {
      g.shield -= 1;
      p.invulnUntil = g.time + SHIELD_INVULN;
      g.combo = 1;
      g.logEvent('shield-hit', { shield: g.shield, cause: cause });
      return;
    }
    g.lives -= 1;
    p.invulnUntil = g.time + INVULN;
    p.x = W / 2; p.y = H - 80;
    p.vx = 0; p.vy = 0;
    g.combo = 1;
    g.logEvent('death', { lives: g.lives, cause: cause });
    if (g.lives <= 0) { g.status = 'over'; g.logEvent('game-over', {}); }
  }
  function stepSpawner(g, dt) {
    if (g.waveState === 'spawning') {
      g.spawnTimer += dt;
      while (g.spawnQueue.length > 0 && g.spawnTimer >= g.spawnQueue[0].delay) {
        g.spawnTimer -= g.spawnQueue[0].delay;
        spawnFromQueue(g, g.spawnQueue.shift());
      }
      if (g.spawnQueue.length === 0) g.waveState = 'fighting';
    } else if (g.waveState === 'fighting') {
      if (g.enemies.length === 0) {
        g.waveState = 'gap'; g.waveTimer = 0;
        g.logEvent('wave-clear', { wave: g.wave, kills: g.waveKills });
      }
    } else if (g.waveState === 'gap') {
      g.waveTimer += dt;
      if (g.waveTimer >= WAVE_GAP) {
        if (g.wave >= WAVES.length) {
          g.waveState = 'idle';
          g.status = 'clear';
          g.logEvent('game-clear', { score: g.score });
        } else {
          startWave(g, g.wave + 1);
        }
      }
    }
  }
  function step(g, dt) {
    if (g.status !== 'playing') return;
    if (g.paused) return;
    g.time += dt; g.tick += 1;
    if (g.bombFlash > 0) g.bombFlash = Math.max(0, g.bombFlash - dt);
    if (!g.input) g.input = { left: false, right: false, up: false, down: false, fire: false };
    stepPlayer(g, dt);
    stepSpawner(g, dt);
    stepEnemies(g, dt);
    stepBullets(g, dt);
    stepEBullets(g, dt);
    stepItems(g, dt);
  }

  function state(g) {
    var p = g.player;
    return {
      time: Math.round(g.time * 1000) / 1000, tick: g.tick, status: g.status, paused: g.paused, score: g.score, lives: g.lives, bombs: g.bombs, shield: g.shield,
      combo: g.combo, comboLeft: Math.max(0, Math.round((COMBO_WINDOW - (g.time - g.lastKill)) * 10) / 10), kills: g.kills, wave: g.wave, waveState: g.waveState,
      player: { x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, vx: Math.round(p.vx * 10) / 10, vy: Math.round(p.vy * 10) / 10, weapon: p.weapon, heat: Math.round(p.heat * 10) / 10, locked: p.locked, invuln: Math.max(0, Math.round((p.invulnUntil - g.time) * 10) / 10) },
      enemies: g.enemies.map(function (e) { return { id: e.id, kind: e.kind, x: Math.round(e.x), y: Math.round(e.y), hp: e.hp, maxHp: e.maxHp, armour: e.armour, phase: e.phase }; }),
      bullets: g.bullets.length, ebullets: g.ebullets.length, items: g.items.map(function (it) { return { id: it.id, kind: it.kind, x: Math.round(it.x), y: Math.round(it.y) }; }),
      events: g.events.slice(-24)
    };
  }

  return { W: W, H: H, STEP: STEP, START_LIVES: START_LIVES, START_BOMBS: START_BOMBS, MAX_SHIELD: MAX_SHIELD, INVULN: INVULN, LOCK_TIME: LOCK_TIME, UNLOCK_HEAT: UNLOCK_HEAT, BOMB_TIME: BOMB_TIME,
    COMBO_WINDOW: COMBO_WINDOW, COMBO_MAX: COMBO_MAX, HITBOX_R: HITBOX_R, HEAT_DRAIN: HEAT_DRAIN, LOCK_DRAIN_MULT: LOCK_DRAIN_MULT, WEAPONS: WEAPONS, WEAPON_ORDER: WEAPON_ORDER, ENEMIES: ENEMIES, BOSSES: BOSSES, WAVES: WAVES, WAVE_GAP: WAVE_GAP, ITEMS: ITEMS, ITEM_DROP: ITEM_DROP,
    createGame: createGame, setInput: setInput, start: start, setPaused: setPaused, switchWeapon: switchWeapon, useBomb: useBomb, step: step, state: state,
    startWave: startWave, spawnEnemy: spawnEnemy, damageEnemy: damageEnemy, applyItem: applyItem, fireWeapon: fireWeapon };
});
