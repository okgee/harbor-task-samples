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
    g.enemies.push(e); g.logEvent('spawn', { id: e.id, ekind: kind, kind: kind, x: Math.round(x), y: Math.round(y) });
    return e;
  }
  function damageEnemy(g, e, dmg, source) {
    if (!e || e.dead) return;
    if (e.armour > 0) {
      var absorbed = Math.min(e.armour, dmg);
      e.armour -= absorbed; dmg -= absorbed;
      if (absorbed > 0) g.logEvent('armour', { id: e.id, kind: e.kind, amount: absorbed });
    }
    if (dmg > 0) e.hp -= dmg;
    g.logEvent('hit', { id: e.id, kind: e.kind, dmg: dmg, source: source });
    if (e.hp > 0) return;
    // boss with phases left revives (no kill, no score)
    if (e.phases && e.phase < e.phases) {
      e.phase += 1; e.hp = BOSSES.hpPerPhase; e.maxHp = BOSSES.hpPerPhase;
      e.x = W / 2; e.baseX = W / 2; e.y = Math.min(e.y, 90); e.fireT = 0.8 + g.rng() * 0.4;
      g.logEvent('boss-phase', { id: e.id, phase: e.phase });
      return;
    }
    e.dead = true;
    if (g.time - g.lastKill <= COMBO_WINDOW) g.combo = Math.min(g.combo + 1, COMBO_MAX);
    else g.combo = 1;
    g.lastKill = g.time;
    var gained = e.score * g.combo;
    g.score += gained; g.kills += 1; g.waveKills += 1;
    g.logEvent('kill', { id: e.id, kind: e.kind, combo: g.combo, score: gained });
    if (e.splits) {
      for (var s = 0; s < e.splits; s++) {
        var child = spawnEnemy(g, 'scout', e.x + (s === 0 ? -18 : 18), e.y, { noFire: true });
        if (child) child.speed = 160;
      }
    }
    if (g.rng() < ITEM_DROP) {
      var kinds = Object.keys(ITEM_WEIGHTS), total = 0, k2;
      for (k2 = 0; k2 < kinds.length; k2++) total += ITEM_WEIGHTS[kinds[k2]];
      var roll = g.rng() * total, pick = kinds[0];
      for (k2 = 0; k2 < kinds.length; k2++) { roll -= ITEM_WEIGHTS[kinds[k2]]; if (roll <= 0) { pick = kinds[k2]; break; } }
      g.items.push({ id: g._eid++, kind: pick, x: e.x, y: e.y, vy: ITEM_FALL });
      g.logEvent('item-drop', { kind: pick, x: Math.round(e.x), y: Math.round(e.y) });
    }
  }

  // ---- firing ----
  function fireWeapon(g) {
    var p = g.player, w = WEAPONS[p.weapon];
    if (p.locked || p.cooldown > 0) return false;
    p.cooldown = 1 / w.rate;
    var target = null;
    if (w.lock) target = nearestEnemy(g, p.x, p.y, w.lock);
    var n = w.pellets;
    for (var i = 0; i < n; i++) {
      var ang = -Math.PI / 2;
      if (n > 1) ang += (i - (n - 1) / 2) * w.spread;
      var b = { x: p.x, y: p.y - 8, vx: Math.cos(ang) * w.speed, vy: Math.sin(ang) * w.speed, dmg: w.dmg, splash: w.splash || 0, pierce: w.pierce || 0, hitIds: [], target: null, speed: w.speed };
      if (target && !target.dead) { b.target = target; var da = Math.atan2(target.y - b.y, target.x - b.x); b.vx = Math.cos(da) * w.speed; b.vy = Math.sin(da) * w.speed; }
      g.bullets.push(b);
    }
    g.logEvent('shoot', { weapon: p.weapon, pellets: n, locked: !!target });
    p.heat = Math.min(100, p.heat + w.heat);
    if (p.heat >= 100) { p.locked = true; p.lockUntil = g.time + LOCK_TIME; g.logEvent('lock', { until: Math.round(p.lockUntil * 100) / 100 }); }
    return true;
  }
  function nearestEnemy(g, x, y, range) {
    var best = null, bd = range;
    for (var i = 0; i < g.enemies.length; i++) { var e = g.enemies[i], d = hypot(e.x - x, e.y - y); if (d <= bd) { bd = d; best = e; } }
    return best;
  }
  function pushEBullet(g, e, vx, vy) { g.ebullets.push({ x: e.x, y: e.y, vx: vx, vy: vy, r: EBULLET.r }); }
  function enemyFire(g, e, kind) {
    var p = g.player, i, a, n;
    if (kind === 'aimed') {
      a = Math.atan2(p.y - e.y, p.x - e.x);
      pushEBullet(g, e, Math.cos(a) * EBULLET.aimedSpeed, Math.sin(a) * EBULLET.aimedSpeed);
    } else if (kind === 'straight') {
      pushEBullet(g, e, 0, EBULLET.speed);
    } else if (kind === 'ring') {
      n = 8 + e.phase * 4;
      for (i = 0; i < n; i++) { a = (i / n) * Math.PI * 2; pushEBullet(g, e, Math.cos(a) * EBULLET.ringSpeed, Math.sin(a) * EBULLET.ringSpeed + 40); }
    } else if (kind === 'fan') {
      for (i = -2; i <= 2; i++) { a = Math.PI / 2 + i * 0.22; pushEBullet(g, e, Math.cos(a) * EBULLET.speed, Math.sin(a) * EBULLET.speed); }
    }
    g.logEvent('enemy-fire', { id: e.id, kind: e.kind, pattern: kind });
  }

  // ---- stepping ----
  function stepPlayer(g, dt) {
    var p = g.player, inp = g.input || {};
    var ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
    var ay = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
    if (ax !== 0 && ay !== 0) { ax *= Math.SQRT1_2; ay *= Math.SQRT1_2; }
    p.vx += (ax * THRUST - DAMPING * p.vx) * dt;
    p.vy += (ay * THRUST - DAMPING * p.vy) * dt;
    var sp = hypot(p.vx, p.vy);
    if (sp > VMAX) { p.vx *= VMAX / sp; p.vy *= VMAX / sp; }
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.x < 4) { p.x = 4; p.vx *= 0.2; }
    else if (p.x > W - 4) { p.x = W - 4; p.vx *= 0.2; }
    if (p.y < 4) { p.y = 4; p.vy *= 0.2; }
    else if (p.y > H - 4) { p.y = H - 4; p.vy *= 0.2; }
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - dt);
    if (p.locked && g.time >= p.lockUntil && p.heat < UNLOCK_HEAT) { p.locked = false; g.logEvent('unlock'); }
    if (inp.fire) fireWeapon(g);
    if (p.heat > 0) p.heat = Math.max(0, p.heat - HEAT_DRAIN * (p.locked ? LOCK_DRAIN_MULT : 1) * dt);
  }
  function stepBullets(g, dt) {
    var i, j, b, e;
    for (i = g.bullets.length - 1; i >= 0; i--) {
      b = g.bullets[i];
      if (b.target && !b.target.dead) {
        var cur = Math.atan2(b.vy, b.vx);
        var want = Math.atan2(b.target.y - b.y, b.target.x - b.x);
        var diff = want - cur;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        var turn = clamp(diff, -8 * dt, 8 * dt);
        var na = cur + turn;
        b.vx = Math.cos(na) * b.speed; b.vy = Math.sin(na) * b.speed;
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) { g.bullets.splice(i, 1); continue; }
      var removed = false;
      for (j = 0; j < g.enemies.length; j++) {
        e = g.enemies[j];
        if (e.dead || b.hitIds.indexOf(e.id) >= 0) continue;
        if (hypot(e.x - b.x, e.y - b.y) <= e.r + 4) {
          b.hitIds.push(e.id);
          damageEnemy(g, e, b.dmg, 'bullet');
          if (b.splash) {
            for (var k = 0; k < g.enemies.length; k++) {
              var e2 = g.enemies[k];
              if (e2 === e || e2.dead || b.hitIds.indexOf(e2.id) >= 0) continue;
              if (hypot(e2.x - e.x, e2.y - e.y) <= b.splash) { b.hitIds.push(e2.id); damageEnemy(g, e2, b.dmg * 0.5, 'splash'); }
            }
          }
          if (b.pierce > 0) { b.pierce -= 1; }
          else { g.bullets.splice(i, 1); removed = true; }
          if (removed) break;
        }
      }
    }
    g.enemies = g.enemies.filter(function (en) { return !en.dead; });
  }
  function stepEBullets(g, dt) {
    var p = g.player, b;
    for (var i = g.ebullets.length - 1; i >= 0; i--) {
      b = g.ebullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.x < -20 || b.x > W + 20 || b.y < -30 || b.y > H + 20) { g.ebullets.splice(i, 1); continue; }
      if (g.time < p.invulnUntil) continue;
      if (hypot(p.x - b.x, p.y - b.y) <= p.r + b.r) {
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
        if (e.y < 90) { e.y += e.speed * dt; }
        else {
          e.y = 90;
          e.swayT = (e.swayT || 0) + dt;
          e.x = W / 2 + Math.sin(e.swayT * 0.8) * 120;
        }
        e.fireT -= dt;
        if (e.fireT <= 0 && e.y >= 89) {
          if (e.phase === 1) enemyFire(g, e, 'aimed');
          else if (e.phase === 2) enemyFire(g, e, 'fan');
          else enemyFire(g, e, 'ring');
          e.fireT = Math.max(0.4, 1.0 - (e.phase - 1) * 0.15);
        }
      } else if (e.behaviour === 'straight') {
        e.y += e.speed * dt;
      } else if (e.behaviour === 'weave') {
        e.baseY += e.speed * dt; e.y = e.baseY;
        e.x = e.baseX + Math.sin(e.t * e.freq * 2) * e.amp;
      } else if (e.behaviour === 'dive') {
        if (!e.diving && e.y >= e.turnAt) e.diving = true;
        if (e.diving) {
          var a = Math.atan2(p.y - e.y, p.x - e.x);
          e.x += Math.cos(a) * e.speed * dt;
          e.y += Math.max(20, Math.sin(a) * e.speed * dt) * 0 + Math.sin(a) * e.speed * dt;
        } else {
          e.y += e.speed * dt;
        }
      }
      if (e.y > H + 40) { e.dead = true; continue; }   // escaped: no score, no kill
      // periodic straight shot (not splitters, not split-spawned scouts)
      if (!e.noFire && e.kind !== 'splitter' && e.behaviour !== 'boss') {
        e.fireT -= dt;
        if (e.fireT <= 0) { enemyFire(g, e, 'straight'); e.fireT = 2.5 + g.rng() * 2.0; }
      }
      // ram the player
      if (g.time >= p.invulnUntil && hypot(p.x - e.x, p.y - e.y) <= e.r + p.r) {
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
    if (kind === 'shield') { g.shield = Math.min(MAX_SHIELD, g.shield + 1); g.logEvent('item', { kind: 'shield' }); }
    else if (kind === 'bomb') { g.bombs += 1; g.logEvent('item', { kind: 'bomb' }); }
    else if (kind === 'score') { var gain = 500 * g.combo; g.score += gain; g.logEvent('item', { kind: 'score', score: gain }); }
    else if (kind === 'weapon') {
      var others = [];
      for (var i = 0; i < WEAPON_ORDER.length; i++) if (WEAPON_ORDER[i] !== p.weapon) others.push(WEAPON_ORDER[i]);
      var pick = others[Math.floor(g.rng() * others.length) % others.length];
      p.weapon = pick; p.cooldown = 0;
      g.logEvent('item', { kind: 'weapon', weapon: pick });
      g.logEvent('weapon', { weapon: pick });
    }
  }
  function hitPlayer(g, cause) {
    var p = g.player;
    if (g.time < p.invulnUntil) return false;
    if (g.shield > 0) {
      g.shield -= 1; p.invulnUntil = g.time + 0.8; g.combo = 1;
      g.logEvent('shield-hit', { cause: cause });
      return true;
    }
    g.lives -= 1; p.invulnUntil = g.time + INVULN;
    p.x = W / 2; p.y = H - 80; p.vx = 0; p.vy = 0;
    g.combo = 1;
    g.logEvent('death', { cause: cause, lives: g.lives });
    if (g.lives <= 0) { g.status = 'over'; g.logEvent('game-over', { score: g.score }); }
    return true;
  }
  function stepSpawner(g, dt) {
    if (g.waveState === 'spawning') {
      g.spawnTimer += dt;
      while (g.spawnQueue.length && g.spawnQueue[0].delay <= g.spawnTimer) {
        g.spawnTimer -= g.spawnQueue[0].delay;
        spawnFromQueue(g, g.spawnQueue.shift());
      }
      if (!g.spawnQueue.length) g.waveState = 'fighting';
    } else if (g.waveState === 'fighting') {
      if (g.enemies.length === 0) {
        g.waveState = 'gap'; g.waveTimer = 0;
        g.logEvent('wave-clear', { wave: g.wave });
      }
    } else if (g.waveState === 'gap') {
      g.waveTimer += dt;
      if (g.waveTimer >= WAVE_GAP) {
        if (g.wave >= WAVES.length) { g.status = 'clear'; g.logEvent('clear', { score: g.score }); }
        else startWave(g, g.wave + 1);
      }
    }
  }
  function step(g, dt) {
    if (g.status !== 'playing' || g.paused) return;
    g.time += dt; g.tick += 1;
    if (g.bombFlash > 0) g.bombFlash = Math.max(0, g.bombFlash - dt);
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
