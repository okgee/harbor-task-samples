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
  var THRUST = 1400, DAMPING = 6.0, VMAX = 320;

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
    // TODO(R14): armour absorbs first; hp -= rest; on 0 hp: combo (<= COMBO_WINDOW since last kill -> +1 up to COMBO_MAX, else 1),
    //   score += def.score * combo, kills += 1; boss with phases left revives at the next phase (no kill / score);
    //   splitter spawns its scouts; rng() < ITEM_DROP drops a weighted item. Return nothing.
    var def = ENEMIES[e.kind], orig = dmg;
    if (dmg <= 0) return;
    if (e.armour > 0) {
      var absorb = Math.min(e.armour, Math.floor(dmg));
      if (absorb > 0) {
        e.armour -= absorb; dmg -= absorb;
        g.logEvent('armour', { id: e.id, kind: e.kind, absorbed: absorb, armour: e.armour, source: source });
      }
    }
    if (dmg > 0) e.hp -= dmg;
    g.logEvent('hit', { id: e.id, kind: e.kind, dmg: orig, hp: Math.max(0, Math.round(e.hp * 10) / 10), source: source });
    if (e.hp > 0) return;
    // ---- would die ----
    if (e.kind === 'boss' && e.phase < e.phases) {
      e.phase += 1; e.hp = BOSSES.hpPerPhase; e.maxHp = BOSSES.hpPerPhase;
      e.x = W / 2; e.dead = false;
      g.logEvent('boss-phase', { id: e.id, phase: e.phase });
      return;                       // phase change: not a kill, no score
    }
    e.dead = true;
    if (g.time - g.lastKill <= COMBO_WINDOW) g.combo = Math.min(COMBO_MAX, g.combo + 1); else g.combo = 1;
    g.score += e.score * g.combo; g.kills += 1; g.waveKills += 1; g.lastKill = g.time;
    g.logEvent('kill', { id: e.id, kind: e.kind, combo: g.combo, score: e.score * g.combo });
    if (e.kind === 'splitter' && e.splits) {
      for (var k = 0; k < e.splits; k++) {
        var s = spawnEnemy(g, 'scout', e.x + (k === 0 ? -18 : 18), e.y, {});
        if (s) { s.fragment = true; s.speed = 160; s.baseX = s.x; s.baseY = s.y; }
      }
    }
    if (g.rng() < ITEM_DROP) {
      var r = g.rng() * 100, acc = 0, kind2 = 'score';
      for (var ik in ITEM_WEIGHTS) { acc += ITEM_WEIGHTS[ik]; if (r < acc) { kind2 = ik; break; } }
      g.items.push({ id: g._eid++, kind: kind2, x: e.x, y: e.y, vy: ITEM_FALL });
      g.logEvent('item-drop', { kind: kind2, x: Math.round(e.x), y: Math.round(e.y) });
    }
  }

  // ---- firing ----
  function fireWeapon(g) {
    // TODO(R7): refuse when locked or cooldown > 0 (return false); set cooldown = 1 / rate; heat += w.heat (cap 100);
    //   at 100 -> locked until time + LOCK_TIME; spawn w.pellets bullets (spread fan, lock-on when w.lock); 'shoot' event.
    var p = g.player, w = WEAPONS[p.weapon];
    if (!w) return false;
    if (p.locked || p.cooldown > 0) return false;
    p.cooldown = 1 / w.rate;
    p.heat = Math.min(100, p.heat + w.heat);
    if (p.heat >= 100) { p.locked = true; p.lockUntil = g.time + LOCK_TIME; g.logEvent('lock', { heat: 100, until: p.lockUntil }); }
    var target = null;
    if (w.lock) { var ne = nearestEnemy(g, p.x, p.y, w.lock); if (ne) target = ne.id; }
    for (var i = 0; i < w.pellets; i++) {
      var ang = w.pellets > 1 ? (i / (w.pellets - 1) - 0.5) * 2 * w.spread : 0;
      var sp = w.speed;
      g.bullets.push({
        x: p.x, y: p.y - 8, vx: Math.sin(ang) * sp, vy: -Math.cos(ang) * sp,
        speed: sp, dmg: w.dmg, pierce: w.pierce || 0, splash: w.splash || 0,
        target: target, hit: []
      });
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
    // TODO(R11): push enemy bullets for kind 'aimed' | 'straight' | 'ring' (8 + phase * 4) | 'fan' (-2..2 x 0.22 rad); 'enemy-fire' event.
    var p = g.player, sx = e.x, sy = e.y, i, n = 0;
    if (kind === 'aimed') {
      var d = hypot(p.x - sx, p.y - sy) || 1;
      g.ebullets.push({ x: sx, y: sy, vx: (p.x - sx) / d * EBULLET.aimedSpeed, vy: (p.y - sy) / d * EBULLET.aimedSpeed, r: EBULLET.r });
      n = 1;
    } else if (kind === 'straight') {
      g.ebullets.push({ x: sx, y: sy, vx: 0, vy: EBULLET.speed, r: EBULLET.r });
      n = 1;
    } else if (kind === 'ring') {
      n = 8 + (e.phase || 1) * 4;
      for (i = 0; i < n; i++) {
        var a = (i / n) * Math.PI * 2;
        g.ebullets.push({ x: sx, y: sy, vx: Math.cos(a) * EBULLET.ringSpeed, vy: Math.sin(a) * EBULLET.ringSpeed + 40, r: EBULLET.r });
      }
    } else if (kind === 'fan') {
      var base = Math.atan2(p.y - sy, p.x - sx);
      n = 5;
      for (i = -2; i <= 2; i++) {
        var fa = base + i * 0.22;
        g.ebullets.push({ x: sx, y: sy, vx: Math.cos(fa) * EBULLET.aimedSpeed, vy: Math.sin(fa) * EBULLET.aimedSpeed, r: EBULLET.r });
      }
    }
    g.logEvent('enemy-fire', { id: e.id, kind: e.kind, pattern: kind, count: n });
  }

  // ---- stepping ----
  function stepPlayer(g, dt) {
    // TODO
