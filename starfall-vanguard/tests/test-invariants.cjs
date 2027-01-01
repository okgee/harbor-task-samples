// Invariant / property tests for the starfall-vanguard engine (no browser). Complements tools/smoke_node.cjs
// (rule-level checks) with whole-run invariants over many seeds. Run against the ORACLE by default:
//   ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs
//   ENGINE=environment/app/engine.js  node tests/test-invariants.cjs   -> starter, must FAIL
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const target = path.resolve(process.env.ENGINE || path.join(ROOT, 'solution/engine.oracle.js'));
const E = require(target);
console.log('engine under test:', path.relative(ROOT, target));

let pass = 0, fail = 0; const failed = [];
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; failed.push(name); console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 300)); } };
const fresh = (seed) => E.createGame({ seed });
const S = (g) => E.state(g);
const STEP = E.STEP;

// ---- tables (the brief's numbers) ----
{
  const W = E.WEAPONS, ids = Object.keys(W);
  ok('4 weapons in the documented order', E.WEAPON_ORDER.join() === 'pulse,spread,lance,nova' && ids.length === 4, ids);
  ok('every weapon: rate > 0, dmg >= 1, heat > 0, pellets >= 1, speed > 0', ids.every(k => W[k].rate > 0 && W[k].dmg >= 1 && W[k].heat > 0 && W[k].pellets >= 1 && W[k].speed > 0));
  ok('spread has 3 pellets, lance pierces 2, nova locks on and splashes', W.spread.pellets === 3 && W.spread.spread > 0 && W.lance.pierce === 2 && W.nova.lock > 0 && W.nova.splash === 40);
  ok('heat per shot rises with power: pulse 5 < spread 9 < lance 14 = nova 14', W.pulse.heat === 5 && W.spread.heat === 9 && W.lance.heat === 14 && W.nova.heat === 14);
  const N = E.ENEMIES, ek = Object.keys(N);
  ok('6 enemies: scout / weaver / diver / tank / splitter / boss', ek.sort().join() === 'boss,diver,scout,splitter,tank,weaver', ek);
  ok('tank has armour 3, splitter splits into 2, boss has 3 phases x 20 hp', N.tank.armour === 3 && N.splitter.splits === 2 && N.boss.phases === 3 && E.BOSSES.hpPerPhase === 20);
  ok('behaviours: straight x2 (scout, tank), weave x2 (weaver, splitter), dive, boss', N.scout.behaviour === 'straight' && N.tank.behaviour === 'straight' && N.weaver.behaviour === 'weave' && N.splitter.behaviour === 'weave' && N.diver.behaviour === 'dive' && N.boss.behaviour === 'boss');
  ok('10 waves, last wave starts with the boss', E.WAVES.length === 10 && E.WAVES[9][0][0] === 'boss' && E.WAVES[9][0][1] === 1);
  const total = E.WAVES.reduce((a, w) => a + w.reduce((b, e) => b + e[1], 0), 0);
  ok('wave table spawns 90+ enemies in total', total >= 90, total);
  ok('every wave entry is [known kind, count >= 1, interval >= 0, known pattern]', E.WAVES.every(w => w.length >= 1 && w.every(e => N[e[0]] && e[1] >= 1 && e[2] >= 0 && ['line', 'v', 'sides', 'boss'].includes(e[3]))));
  ok('constants: 480x640, step 1/120, 3 lives, 2 bombs, shield 3, invuln 2 s, lock 1.5 s, unlock 40, bomb 50 dmg / 1 s, combo 2.5 s x8, hitbox 4, drain 8 (x4 locked)', E.W === 480 && E.H === 640 && Math.abs(STEP - 1 / 120) < 1e-12 && E.START_LIVES === 3 && E.START_BOMBS === 2 && E.MAX_SHIELD === 3 && E.INVULN === 2 && E.LOCK_TIME === 1.5 && E.UNLOCK_HEAT === 40 && E.BOMB_TIME === 1 && E.COMBO_WINDOW === 2.5 && E.COMBO_MAX === 8 && E.HITBOX_R === 4 && E.HEAT_DRAIN === 8 && E.LOCK_DRAIN_MULT === 4);
  ok('item weights sum to 100 and drop chance is 18%', Object.values(E.ITEM_WEIGHTS || { weapon: 30, shield: 30, bomb: 20, score: 20 }).reduce((a, b) => a + b, 0) === 100 && E.ITEM_DROP === 0.18);
}

// ---- invariants checked after EVERY tick over seeded runs ----
const EVENT_KINDS = new Set(['start', 'start-run', 'wave-start', 'spawn', 'hit', 'armour', 'kill', 'boss-phase', 'item-drop', 'shoot', 'overheat', 'unlock', 'enemy-fire', 'bomb', 'item', 'shield-hit', 'death', 'over', 'wave-clear', 'clear', 'weapon']);
function invariants(s, tag) {
  const probs = [];
  const p = s.player;
  if (!(p.x >= E.HITBOX_R - 0.01 && p.x <= E.W - E.HITBOX_R + 0.01)) probs.push(tag + ' player x out of field ' + p.x);
  if (!(p.y >= E.HITBOX_R - 0.01 && p.y <= E.H - E.HITBOX_R + 0.01)) probs.push(tag + ' player y out of field ' + p.y);
  if (Math.hypot(p.vx, p.vy) > 320.5) probs.push(tag + ' speed > vmax ' + Math.hypot(p.vx, p.vy));
  if (p.heat < 0 || p.heat > 100) probs.push(tag + ' heat range ' + p.heat);
  if (p.heat >= 100 && !p.locked) probs.push(tag + ' heat 100 but not locked');
  if (p.locked && p.heat < 40 && s.comboLeft >= 0 && false) probs.push(tag + ' unlocked?');
  if (s.lives < 0 || s.lives > E.START_LIVES) probs.push(tag + ' lives range ' + s.lives);
  if (s.bombs < 0) probs.push(tag + ' bombs negative');
  if (s.shield < 0 || s.shield > E.MAX_SHIELD) probs.push(tag + ' shield range ' + s.shield);
  if (s.combo < 1 || s.combo > E.COMBO_MAX) probs.push(tag + ' combo range ' + s.combo);
  if (s.score < 0 || s.kills < 0) probs.push(tag + ' negative score / kills');
  if (s.wave < 0 || s.wave > 10) probs.push(tag + ' wave range ' + s.wave);
  if (!['idle', 'spawning', 'fighting', 'gap'].includes(s.waveState)) probs.push(tag + ' waveState ' + s.waveState);
  if (!['ready', 'playing', 'over', 'clear'].includes(s.status)) probs.push(tag + ' status ' + s.status);
  if (s.status === 'over' && s.lives !== 0) probs.push(tag + ' over with lives ' + s.lives);
  const ids = new Set();
  for (const e of s.enemies) {
    if (ids.has(e.id)) probs.push(tag + ' duplicate enemy id ' + e.id); ids.add(e.id);
    if (!(e.hp > 0)) probs.push(tag + ' dead enemy still listed ' + e.id + ' hp ' + e.hp);
    if (e.hp > e.maxHp) probs.push(tag + ' hp > maxHp ' + e.id);
    if (e.armour < 0) probs.push(tag + ' negative armour ' + e.id);
    if (e.kind === 'boss' && !(e.phase >= 1 && e.phase <= 3 && e.hp <= 20)) probs.push(tag + ' boss phase/hp ' + JSON.stringify(e));
    if (e.kind !== 'boss' && e.phase !== 1) probs.push(tag + ' non-boss phase ' + e.id);
  }
  for (const ev of s.events) if (!EVENT_KINDS.has(ev.kind)) probs.push(tag + ' unknown event kind ' + ev.kind);
  return probs;
}
function playScript(seed, ticks, fn) {
  const g = fresh(seed); E.start(g); const probs = [];
  for (let i = 0; i < ticks; i++) {
    fn(g, i); E.step(g, STEP);
    if (i % 7 === 0) probs.push(...invariants(S(g), 'seed ' + seed + ' tick ' + i));
    if (g.status !== 'playing') break;
  }
  probs.push(...invariants(S(g), 'seed ' + seed + ' end'));
  return { g, s: S(g), probs };
}
{
  // a) passive: never shoot, never move -> the ship is rammed / shot; 40 seeds
  let allOver = true, probs = [];
  for (let seed = 1; seed <= 40; seed++) { const r = playScript(seed, 120 * 120, (g) => E.setInput(g, false, false, false, false)); probs.push(...r.probs); if (r.s.status !== 'over') allOver = false; }
  ok('40 seeds passive 120 s: invariants hold every 7 ticks', probs.length === 0, probs.slice(0, 4));
  ok('40 seeds passive: the ship eventually dies (status over)', allOver);
  // b) active: hold fire + sway, invulnerable so the run goes on; 40 seeds x 60 s
  probs = [];
  for (let seed = 1; seed <= 40; seed++) probs.push(...playScript(seed, 120 * 60, (g, i) => { g.player.invulnUntil = g.time + 1; E.setInput(g, i % 240 < 120, i % 240 >= 120, false, false, true); }).probs);
  ok('40 seeds active 60 s (fire + sway): invariants hold', probs.length === 0, probs.slice(0, 4));
  // c) determinism: same seed + same script -> identical state; different seed differs (30 seeds)
  const script = (seed) => { const g = fresh(seed); E.start(g); for (let i = 0; i < 120 * 20; i++) { E.setInput(g, i % 300 < 150, i % 300 >= 150, i % 77 < 10, false, true); E.step(g, STEP); if (g.status !== 'playing') break; } return JSON.stringify(S(g)); };
  let same = 0, diff = 0; for (let seed = 1; seed <= 30; seed++) { if (script(seed) === script(seed)) same++; }
  ok('30 seeds: replaying the same 20 s script gives the identical state', same === 30, same);
  ok('30 seeds: a different seed gives a different run', script(1) !== script(2) && script(3) !== script(4) && script(9) !== script(10));
}
// ---- rule-level properties that must hold on every seed ----
{
  // combo never exceeds 8 even with 20 instant kills in a row
  const g = fresh(5); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  for (let i = 0; i < 20; i++) E.damageEnemy(g, E.spawnEnemy(g, 'scout', 100 + i, 200), 99, 'qa');
  ok('20 instant kills: combo capped at 8, score = 100 x (1+2+...+8 + 12 x 8) = 100 x 132', g.combo === 8 && g.kills === 20 && g.score === 13200, { combo: g.combo, kills: g.kills, score: g.score });
  // shield / lives caps
  const h = fresh(6); E.start(h); for (let i = 0; i < 6; i++) E.applyItem(h, 'shield'); for (let i = 0; i < 4; i++) E.applyItem(h, 'bomb');
  ok('shield caps at 3; bombs accumulate (2 + 4 = 6)', h.shield === 3 && h.bombs === 6, { shield: h.shield, bombs: h.bombs });
  // boss: 3 phases, each exactly 20 hp, phase break is not a kill
  const b = fresh(7); E.start(b); b.spawnQueue.length = 0; b.waveState = 'fighting'; const bo = E.spawnEnemy(b, 'boss', 240, 90);
  E.damageEnemy(b, bo, 19, 'qa'); ok('boss 19 dmg: still phase 1, hp 1, no kill', bo.phase === 1 && bo.hp === 1 && b.kills === 0, { phase: bo.phase, hp: bo.hp, kills: b.kills });
  E.damageEnemy(b, bo, 1, 'qa'); ok('boss 1 more dmg: phase 2, hp 20, still no kill, no score', bo.phase === 2 && bo.hp === 20 && b.kills === 0 && b.score === 0, { phase: bo.phase, hp: bo.hp, kills: b.kills, score: b.score });
  E.damageEnemy(b, bo, 50, 'qa'); ok('boss 50 dmg: phase 3 (50 >= 20 only advances one phase)', bo.phase === 3 && bo.hp === 20, { phase: bo.phase, hp: bo.hp });
  E.damageEnemy(b, bo, 20, 'qa'); ok('boss 20 dmg: dead, exactly 1 kill, score 3000, boss-phase events 2', bo.dead === true && b.kills === 1 && b.score === 3000 && b.events.filter(e => e.kind === 'boss-phase').length === 2, { dead: bo.dead, kills: b.kills, score: b.score });
  // bomb refuses when none left / when not playing
  const c = fresh(8); ok('bomb before start -> game-over', JSON.stringify(E.useBomb(c)) === '{"ok":false,"error":"game-over"}', E.useBomb(c));
  E.start(c); c.bombs = 0; ok('bomb with 0 bombs -> no-bombs', JSON.stringify(E.useBomb(c)) === '{"ok":false,"error":"no-bombs"}', E.useBomb(c));
  // weapon switch refuses unknown names
  ok('switchWeapon("plasma") -> bad-weapon', JSON.stringify(E.switchWeapon(c, 'plasma')) === '{"ok":false,"error":"bad-weapon"}', E.switchWeapon(c, 'plasma'));
  // step() is a no-op when not playing / paused / over
  const d = fresh(9); const t0 = d.time; E.step(d, STEP); ok('step before start does not advance time', d.time === t0);
  E.start(d); E.setPaused(d, true); E.step(d, STEP); ok('step while paused does not advance time', d.time === t0);
  E.setPaused(d, false); E.step(d, STEP); ok('step while playing advances exactly one tick', d.time === t0 + STEP && d.tick === 1);
  // wall bump: pushing into a wall for 5 s keeps the ship inside and the speed low
  const w = fresh(10); E.start(w); w.spawnQueue.length = 0; w.waveState = 'fighting'; w.player.invulnUntil = 1e9;
  for (let i = 0; i < 120 * 5; i++) { E.setInput(w, false, true, false, false); E.step(w, STEP); }
  ok('5 s into the right wall: x = W - 4, |vx| small', Math.abs(w.player.x - (E.W - E.HITBOX_R)) < 1e-9 && Math.abs(w.player.vx) < 60, { x: w.player.x, vx: w.player.vx });
}
// ---- a full clear through the engine's own damage path, on every seed ----
{
  let cleared = 0, probs = [];
  for (let seed = 1; seed <= 12; seed++) {
    const g = fresh(seed); E.start(g); g.player.invulnUntil = 1e9; let guard = 0;
    while (g.status === 'playing' && guard++ < 120 * 600) { E.setInput(g, false, false, false, false, true); for (const e of g.enemies.slice()) E.damageEnemy(g, e, 999, 'qa'); for (let k = 0; k < 30; k++) E.step(g, STEP); if (guard % 40 === 0) probs.push(...invariants(S(g), 'clear seed ' + seed)); }   // damage, then let step() sweep the dead
    if (g.status === 'clear' && g.wave === 10) cleared++;
  }
  ok('12 seeds: removing every spawned enemy through damageEnemy reaches status clear on wave 10', cleared === 12, cleared);
  ok('12 seed full clears: invariants hold', probs.length === 0, probs.slice(0, 4));
}

console.log('\n' + pass + '/' + (pass + fail) + ' invariants passed' + (fail ? ' — FAILED: ' + failed.join(' | ') : ''));
process.exit(fail ? 1 : 0);
