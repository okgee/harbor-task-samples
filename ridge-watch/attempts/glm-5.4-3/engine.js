/* Ridge Watch — fixed-path tower defense core (COMPLETE).
 * Pure logic: no DOM, no canvas, no timers. The same seed + the same build script must always
 * produce the same state, because every step is taken at a fixed STEP and the wave tables are data.
 *
 * Coordinates: row 0 is the top, col 0 is the left. `dist` is distance travelled along the lane in
 * tiles (0 = entry, pathLength() = exit).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RidgeEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var COLS = 16, ROWS = 10, TILE = 48, STEP = 1 / 30, END_STEP = 1 / 30;
  var PAD = 12;

  // ---- lane: serpentine, enters at (0,0), exits at (9,15). Every cell in this list is a path cell. ----
  var PATH_CELLS = (function () {
    var cells = [], r = 0;
    for (var band = 0; band < 5; band++) {
      var row = band * 2;                       // bands at rows 0,2,4,6,8
      if (band % 2 === 0) { for (var c = 0; c < COLS; c++) cells.push([row, c]); }
      else { for (var c2 = COLS - 1; c2 >= 0; c2--) cells.push([row, c2]); }
      if (band < 4) cells.push([row + 1, band % 2 === 0 ? COLS - 1 : 0]);   // the single-cell drop to the next band
    }
    return cells;
  })();

  var PATH_SET = {}; PATH_CELLS.forEach(function (p, i) { PATH_SET[p[0] + ',' + p[1]] = i; });

  // ---- tower types: cost, range (tiles), rate (shots/s), damage, special ----
  var TOWERS = {
    gun:    { name: 'Gun',     cost: 50,  range: 2.6, rate: 2.0, dmg: 6,  color: '#4f7bde', special: null },
    cannon: { name: 'Cannon',  cost: 90,  range: 2.2, rate: 0.6, dmg: 22, color: '#e5484d', special: 'splash', splash: 1.0 },
    frost:  { name: 'Frost',   cost: 70,  range: 2.4, rate: 1.0, dmg: 2,  color: '#7cc243', special: 'slow', slow: 0.5, slowFor: 2.0 },
    tesla:  { name: 'Tesla',   cost: 120, range: 2.8, rate: 0.8, dmg: 10, color: '#9a5bd6', special: 'chain', chain: 3 }
  };
  var TOWER_ORDER = ['gun', 'cannon', 'frost', 'tesla'];

  // ---- enemies: hp, speed (tiles/s), bounty, armour (flat damage reduction per hit) ----
  var ENEMIES = {
    runner:  { name: 'Runner',  hp: 30,  speed: 1.6, bounty: 6,  armour: 0,  color: '#f5c542', r: 0.30 },
    brute:   { name: 'Brute',   hp: 120, speed: 0.8, bounty: 14, armour: 2,  color: '#b85a23', r: 0.38 },
    swift:   { name: 'Swift',   hp: 22,  speed: 2.4, bounty: 7,  armour: 0,  color: '#f2915a', r: 0.26 },
    tank:    { name: 'Tank',    hp: 400, speed: 0.5, bounty: 40, armour: 4,  color: '#6b7a8f', r: 0.44 },
    swarm:   { name: 'Swarm',   hp: 12,  speed: 1.9, bounty: 2,  armour: 0,  color: '#a52a2a', r: 0.20 }
  };

  // ---- 12-wave table: each row = list of [kind, count, gap(s)] groups, spawned in order, groups 1.2 s apart ----
  var WAVES = [
    { groups: [['runner', 6, 0.8]] },
    { groups: [['runner', 8, 0.7], ['swift', 3, 0.6]] },
    { groups: [['brute', 4, 1.0], ['runner', 6, 0.6]] },
    { groups: [['swift', 10, 0.4], ['brute', 3, 1.0]] },
    { groups: [['swarm', 16, 0.25], ['runner', 8, 0.6]] },
    { groups: [['tank', 2, 2.0], ['runner', 10, 0.5]] },
    { groups: [['brute', 8, 0.8], ['swift', 10, 0.4]] },
    { groups: [['tank', 3, 1.8], ['swarm', 20, 0.2]] },
    { groups: [['brute', 10, 0.7], ['tank', 3, 1.6]] },
    { groups: [['swift', 18, 0.3], ['runner', 12, 0.45]] },
    { groups: [['tank', 5, 1.4], ['brute', 10, 0.6]] },
    { groups: [['tank', 6, 1.2], ['brute', 12, 0.5], ['swift', 12, 0.35]] }
  ];
  var BONUS_PER_WAVE = 20;       // gold paid when a wave is cleared

  // ---- upgrade: level 1..3; each upgrade multiplies dmg x1.6 and adds +0.2 range; cost = 70% of base x level ----
  var UPGRADE = { dmgMul: [1, 1.6, 2.56], rangeAdd: [0, 0.2, 0.4], cost: function (base, lvl) { return Math.round(base * 0.7 * lvl); } };
  var SELL_RATE = 0.6;

  var START_GOLD = 220, START_LIVES = 20;
  var GROUP_GAP = 1.2;           // seconds between groups
  var PROJ_SPEED = 8;            // tiles/s for homing projectiles
  var CHAIN_RANGE = 1.5, CHAIN_MUL = 0.7;

  // ---- deterministic PRNG (mulberry32) ----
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
    var startWave = opts.wave || 1;
    var rng = mulberry32(seed);
    var g = {
      seed: seed, rng: rng, time: 0, tick: 0,
      gold: START_GOLD, lives: START_LIVES, score: 0,
      wave: 0,                          // 0 = pre-wave (building phase); 1..12 once started
      wavePhase: 'build',               // build | spawning | clearing | won | lost
      spawnQueue: [], spawnTimer: 0, groupTimer: 0, pendingGroups: [], groupsStarted: 0,
      enemies: [], towers: [], projectiles: [], effects: [],
      speed: 1, paused: false,
      log: []
    };
    function logEvent(kind, data) { var row = Object.assign({ t: Math.round(g.time * 1000) / 1000 }, data || {}); row.kind = kind; g.log.push(row); if (g.log.length > 500) g.log.shift(); }
    g.logEvent = logEvent;
    if (startWave > 1) { g.wave = startWave - 1; g.wavePhase = 'build'; g.gold += (startWave - 1) * 60; }
    return g;
  }

  // ---- geometry ----
  function pathLength() { return PATH_CELLS.length; }          // in tiles; one cell = 1.0
  function distToCell(d) {
    // position at distance d (tiles) along the lane -> fractional {x, y} in tile units
    var i = Math.floor(d), f = d - i;
    var a = PATH_CELLS[Math.min(i, PATH_CELLS.length - 1)], b = PATH_CELLS[Math.min(i + 1, PATH_CELLS.length - 1)];
    return { x: a[1] + (b[1] - a[1]) * f, y: a[0] + (b[0] - a[0]) * f };
  }
  function towerCenter(t) { return { x: t.c + 0.5, y: t.r + 0.5 }; }
  function dist2(ax, ay, bx, by) { var dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; }

  function isPath(r, c) { return (r + ',' + c) in PATH_SET; }
  function towerAt(g, r, c) { for (var i = 0; i < g.towers.length; i++) { var t = g.towers[i]; if (t.r === r && t.c === c) return t; } return null; }

  function canPlace(g, r, c, type) {
    if (!TOWERS[type]) return { ok: false, reason: 'unknown-tower' };
    if (!(r >= 0 && r < ROWS && c >= 0 && c < COLS)) return { ok: false, reason: 'out-of-grid' };
    if (isPath(r, c)) return { ok: false, reason: 'on-path' };
    if (towerAt(g, r, c)) return { ok: false, reason: 'occupied' };
    if (g.gold < TOWERS[type].cost) return { ok: false, reason: 'no-gold' };
    return { ok: true };
  }

  function placeTower(g, r, c, type) {
    var chk = canPlace(g, r, c, type);
    if (!chk.ok) return chk;
    g.gold -= TOWERS[type].cost;
    var t = { id: g.towers.length + 1, type: type, r: r, c: c, lvl: 1, cooldown: 0, invested: TOWERS[type].cost, spent: 0, kills: 0 };
    g.towers.push(t);
    g.logEvent('place', { tower: t.id, type: type, r: r, c: c });
    return { ok: true, tower: t.id };
  }

  function towerStats(t) {
    var b = TOWERS[t.type];
    return { dmg: b.dmg * UPGRADE.dmgMul[t.lvl - 1], range: Math.round((b.range + UPGRADE.rangeAdd[t.lvl - 1]) * 100) / 100, rate: b.rate };
  }
  function upgradeCost(t) { return UPGRADE.cost(TOWERS[t.type].cost, t.lvl); }

  function upgradeTower(g, r, c) {
    var t = towerAt(g, r, c); if (!t) return { ok: false, reason: 'no-tower' };
    if (t.lvl >= 3) return { ok: false, reason: 'max-level' };
    var cost = upgradeCost(t); if (g.gold < cost) return { ok: false, reason: 'no-gold' };
    g.gold -= cost; t.lvl += 1; t.invested += cost;
    g.logEvent('upgrade', { tower: t.id, lvl: t.lvl });
    return { ok: true, lvl: t.lvl, cost: cost };
  }
  function sellTower(g, r, c) {
    var t = towerAt(g, r, c); if (!t) return { ok: false, reason: 'no-tower' };
    var refund = Math.floor(t.invested * SELL_RATE);
    g.gold += refund; g.towers.splice(g.towers.indexOf(t), 1);
    g.logEvent('sell', { tower: t.id, refund: refund });
    return { ok: true, refund: refund };
  }

  function startWave(g) {
    if (g.wavePhase !== 'build') return { ok: false, reason: g.wavePhase };
    if (g.wave >= WAVES.length) return { ok: false, reason: 'no-more-waves' };
    g.wave += 1;
    g.pendingGroups = WAVES[g.wave - 1].groups.map(function (x) { return { kind: x[0], left: x[1], gap: x[2] }; });
    g.groupTimer = GROUP_GAP; g.spawnTimer = 0; g.spawnQueue = []; g.groupsStarted = 0;
    g.wavePhase = 'spawning';
    g.logEvent('wave', { wave: g.wave });
    return { ok: true, wave: g.wave };
  }

  function spawnEnemy(g, kind) {
    var b = ENEMIES[kind];
    var e = { id: g.enemies.length + g.tick, kind: kind, hp: b.hp, maxHp: b.hp, dist: 0, slowUntil: 0, armour: b.armour, alive: true, leaked: false };
    g.enemies.push(e); g.logEvent('spawn', { enemy: e.id, enemy_kind: kind });
  }

  // ---- targeting: "first" = greatest dist among in-range enemies; tesla chains to up to N nearest ----
  function pickTarget(g, t, st) {
    var ctr = towerCenter(t), best = null, r2 = st.range * st.range;
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i]; if (!e.alive) continue;
      var p = distToCell(e.dist);
      if (dist2(p.x, p.y, ctr.x, ctr.y) > r2) continue;
      if (best === null || e.dist > best.dist) best = e;
    }
    return best;
  }

  function dealDamage(g, e, dmg, source, kind) {
    if (!e.alive) return 0;
    var applied = Math.max(1, Math.round(dmg - e.armour));
    e.hp -= applied;
    if (e.hp <= 0) {
      e.hp = 0; e.alive = false;
      var bounty = ENEMIES[e.kind].bounty;
      g.gold += bounty; g.score += bounty * 10;
      if (source) source.kills += 1;
      g.logEvent('kill', { enemy: e.id, enemy_kind: e.kind, bounty: bounty, kind: kind || 'hit' });
    }
    return applied;
  }

  function fire(g, t, st, target) {
    t.cooldown = 1 / st.rate;
    var b = TOWERS[t.type];
    var ctr = towerCenter(t);
    if (b.special === 'chain') {
      // instant hit, chaining to nearest unvisited living enemy within CHAIN_RANGE of the previous one
      var hit = [], prev = target, dmg = st.dmg;
      var cur = target;
      while (cur && hit.length < b.chain) {
        hit.push(cur);
        dealDamage(g, cur, dmg, t, 'chain');
        g.effects.push({ x: distToCell(cur.dist).x, y: distToCell(cur.dist).y, t: 0, kind: 'chain' });
        dmg *= CHAIN_MUL;
        var pp = distToCell(cur.dist), best = null, bd = CHAIN_RANGE * CHAIN_RANGE;
        for (var i = 0; i < g.enemies.length; i++) {
          var e = g.enemies[i];
          if (!e.alive || hit.indexOf(e) !== -1) continue;
          var ep = distToCell(e.dist);
          var d2 = dist2(ep.x, ep.y, pp.x, pp.y);
          if (d2 <= bd && (best === null || d2 < bd || (d2 === bd && e.dist > best.dist))) { best = e; bd = d2; }
        }
        cur = best;
      }
      return;
    }
    g.projectiles.push({
      x: ctr.x, y: ctr.y, target: target, dmg: st.dmg, speed: PROJ_SPEED,
      type: t.type, splash: b.splash || 0, slowFor: b.slowFor || 0, source: t
    });
  }

  function stepProjectiles(g, dt) {
    var keep = [];
    for (var i = 0; i < g.projectiles.length; i++) {
      var p = g.projectiles[i];
      if (!p.target.alive) continue;                     // target already dead: projectile vanishes
      var tp = distToCell(p.target.dist);
      var dx = tp.x - p.x, dy = tp.y - p.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      var step = p.speed * dt;
      if (d <= step) {
        // reached: resolve on impact, centred on the landing point (the target's position)
        if (p.splash > 0) {
          for (var j = 0; j < g.enemies.length; j++) {
            var e = g.enemies[j]; if (!e.alive) continue;
            var ep = distToCell(e.dist);
            if (dist2(ep.x, ep.y, tp.x, tp.y) <= p.splash * p.splash) dealDamage(g, e, p.dmg, p.source, 'splash');
          }
        } else {
          dealDamage(g, p.target, p.dmg, p.source, 'hit');
          if (p.slowFor > 0 && p.target.alive) p.target.slowUntil = g.time + p.slowFor;
          else if (p.slowFor > 0) p.target.slowUntil = g.time + p.slowFor;
        }
        g.effects.push({ x: tp.x, y: tp.y, t: 0, kind: p.type });
        continue;
      }
      p.x += dx / d * step; p.y += dy / d * step;
      keep.push(p);
    }
    g.projectiles = keep;
  }

  function stepEnemies(g, dt) {
    var L = pathLength();
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i]; if (!e.alive) continue;
      var sp = ENEMIES[e.kind].speed * (g.time < e.slowUntil ? 0.5 : 1);
      e.dist += sp * dt;
      if (e.dist >= L) { e.alive = false; e.leaked = true; g.lives -= 1; g.logEvent('leak', { enemy: e.id, enemy_kind: e.kind }); }
    }
    g.enemies = g.enemies.filter(function (e) { return e.alive; });
  }

  function stepTowers(g, dt) {
    for (var i = 0; i < g.towers.length; i++) {
      var t = g.towers[i]; t.cooldown -= dt; if (t.cooldown > 0) continue;
      var st = towerStats(t);
      var target = pickTarget(g, t, st); if (!target) continue;
      fire(g, t, st, target);
    }
  }

  function stepSpawner(g, dt) {
    if (g.wavePhase !== 'spawning') return;
    if (g.spawnQueue.length > 0) {
      var sq = g.spawnQueue[0];
      g.spawnTimer -= dt;
      while (g.spawnTimer <= 0 && sq.left > 0) {
        sq.left -= 1;
        spawnEnemy(g, sq.kind);
        g.spawnTimer += sq.gap;
      }
      if (sq.left <= 0) { g.spawnQueue.shift(); g.groupTimer = GROUP_GAP; }
      return;
    }
    if (g.pendingGroups.length > 0) {
      // the first group of a wave starts without delay; later groups wait GROUP_GAP after the previous one
      if (g.groupsStarted > 0) {
        g.groupTimer -= dt;
        if (g.groupTimer > 0) return;
      }
      var gr = g.pendingGroups.shift();
      g.spawnQueue.push({ kind: gr.kind, left: gr.left, gap: gr.gap });
      g.spawnTimer = 0;            // first enemy of the group appears on the next tick
      g.groupsStarted += 1;
    }
  }

  function step(g, dt) {
    if (g.paused) return;
    dt = dt * g.speed;
    if (g.wavePhase === 'won' || g.wavePhase === 'lost') return;
    if (dt <= 0) return;
    g.time += dt; g.tick += 1;
    stepSpawner(g, dt); stepEnemies(g, dt); stepTowers(g, dt); stepProjectiles(g, dt);
    // effects lifetime
    g.effects.forEach(function (fx) { fx.t += dt; }); g.effects = g.effects.filter(function (fx) { return fx.t < 0.4; });
    // wave complete?
    if (g.wavePhase === 'spawning' && g.spawnQueue.length === 0 && g.pendingGroups.length === 0 && g.enemies.length === 0 && g.projectiles.length === 0) {
      g.gold += BONUS_PER_WAVE; g.score += 100;
      if (g.wave >= WAVES.length) { g.wavePhase = 'won'; g.logEvent('won', { score: g.score }); }
      else { g.wavePhase = 'build'; g.logEvent('clear', { wave: g.wave, bonus: BONUS_PER_WAVE }); }
    }
    if (g.lives <= 0) { g.lives = 0; g.wavePhase = 'lost'; g.logEvent('lost', { wave: g.wave }); }
  }

  // ---- read-only snapshot (plain JSON) ----
  function state(g) {
    return {
      time: Math.round(g.time * 1000) / 1000, tick: g.tick, gold: g.gold, lives: g.lives, score: g.score,
      wave: g.wave, phase: g.wavePhase, speed: g.speed, paused: g.paused,
      enemies: g.enemies.map(function (e) { var p = distToCell(e.dist); return { id: e.id, kind: e.kind, hp: e.hp, dist: Math.round(e.dist * 1000) / 1000, x: Math.round(p.x * 1000) / 1000, y: Math.round(p.y * 1000) / 1000, slowed: g.time < e.slowUntil }; }),
      towers: g.towers.map(function (t) { var st = towerStats(t); return { id: t.id, type: t.type, r: t.r, c: t.c, lvl: t.lvl, dmg: Math.round(st.dmg * 100) / 100, range: st.range, kills: t.kills }; }),
      projectiles: g.projectiles.length,
      pendingGroups: g.pendingGroups.length, spawnQueue: g.spawnQueue.length
    };
  }

  return {
    COLS: COLS, ROWS: ROWS, TILE: TILE, STEP: STEP, PAD: PAD,
    PATH_CELLS: PATH_CELLS, PATH_SET: PATH_SET, TOWERS: TOWERS, TOWER_ORDER: TOWER_ORDER, ENEMIES: ENEMIES, WAVES: WAVES,
    UPGRADE: UPGRADE, SELL_RATE: SELL_RATE, START_GOLD: START_GOLD, START_LIVES: START_LIVES, BONUS_PER_WAVE: BONUS_PER_WAVE,
    createGame: createGame, placeTower: placeTower, upgradeTower: upgradeTower, sellTower: sellTower, startWave: startWave, step: step, state: state,
    canPlace: canPlace, upgradeCost: upgradeCost, towerStats: towerStats, distToCell: distToCell, pathLength: pathLength, isPath: isPath
  };
});
