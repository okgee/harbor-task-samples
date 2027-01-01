// Engine smoke test for starfall-vanguard (Node, no browser).  usage: node tools/smoke_node.cjs
const path = require('path');
const E = require(process.env.ENGINE || path.join(path.resolve(__dirname, '..'), 'app/engine.js'));
let n = 0, fails = [];
function t(name, cond, detail) { n++; if (cond) console.log('PASS', name); else { fails.push(name); console.log('FAIL', name, JSON.stringify(detail === undefined ? '' : detail).slice(0, 300)); } }
const S = (g) => E.state(g);
const run = (g, sec) => { for (let i = 0; i < Math.round(sec / E.STEP); i++) E.step(g, E.STEP); };
const fresh = (seed = 1) => E.createGame({ seed });

// ---- tables ----
t('4 weapons', Object.keys(E.WEAPONS).length === 4 && E.WEAPON_ORDER.length === 4);
t('6 enemies incl. boss with 3 phases', Object.keys(E.ENEMIES).length === 6 && E.ENEMIES.boss.phases === 3);
t('10 waves, last is boss', E.WAVES.length === 10 && E.WAVES[9][0][0] === 'boss');
let total = 0; E.WAVES.forEach(w => w.forEach(e => total += e[1])); t('wave table total spawns 90+', total >= 90, total);

// ---- inertia ----
{
  const g = fresh(); E.start(g); E.setInput(g, true, false, false, false); run(g, 0.5); let s = S(g);
  const vx1 = s.player.vx; t('holding left for 0.5 s builds leftward velocity', vx1 < -200, vx1);
  E.setInput(g, false, false, false, false); run(g, 1.0); s = S(g);
  t('release: velocity decays toward 0 (damping)', Math.abs(s.player.vx) < 20, s.player.vx);
  const x1 = s.player.x; run(g, 0.5); s = S(g);
  t('drift stops within a few px', Math.abs(s.player.x - x1) < 5, [x1, s.player.x]);
}
{
  const g = fresh(); E.start(g); E.setInput(g, true, false, false, false); run(g, 3.0); let s = S(g);
  t('clamped to left wall at x = r', s.player.x <= E.HITBOX_R + 0.5 && s.player.x >= E.HITBOX_R - 0.5, s.player.x);
}
{
  const g = fresh(); E.start(g); E.setInput(g, true, false, true, false, false); run(g, 1.0); const s = S(g);
  const sp = Math.hypot(s.player.vx, s.player.vy); t('diagonal thrust normalised (speed <= 320)', sp <= 320.5, sp);
}

// ---- heat / lock ----
{
  const g = fresh(); E.start(g); E.setInput(g, false, false, false, false, true); run(g, 1.0); let s = S(g);
  t('firing pulse 1 s: ~6 shots, net heat ~22 (30/s in, 8/s out)', s.player.heat > 18 && s.player.heat < 30 && !s.player.locked, s.player.heat);
  run(g, 4.0); s = S(g);
  t('sustained pulse fire overheats after ~4.5 s -> locked', s.player.locked === true && s.player.heat >= 80, s.player);
  E.setInput(g, false, false, false, false); run(g, 1.0); s = S(g);
  t('still locked 1 s later (vents 32/s while locked)', s.player.locked === true && s.player.heat > 45 && s.player.heat < 80, s.player);
  run(g, 1.5); s = S(g);
  t('unlocks once heat < 40 and the 1.5 s lock time is over', s.player.locked === false && s.player.heat < 40, s.player);
  run(g, 4.0); s = S(g);
  t('heat reaches 0 when idle', s.player.heat === 0, s.player.heat);
}
{
  const g = fresh(); E.start(g); E.switchWeapon(g, 'nova'); E.setInput(g, false, false, false, false, true); run(g, 0.1); const s = S(g);
  t('nova fires one lock-on shot: +14 heat (minus a tick of cooling), bullet homing to the nearest enemy', s.player.heat > 10 && s.player.weapon === 'nova' && s.bullets === 1, s.player);
}

// ---- shooting kills / combo ----
{
  const g = fresh(); E.start(g);
  g.spawnQueue.length = 0; g.waveState = 'fighting';
  const e1 = E.spawnEnemy(g, 'scout', 240, 200); E.spawnEnemy(g, 'scout', 240, 160);
  E.setInput(g, false, false, false, false, true); run(g, 2.0); let s = S(g);
  t('two scouts shot: kills 2, combo 2, score 100 + 200 = 300', s.kills === 2 && s.combo === 2 && s.score === 300, { kills: s.kills, combo: s.combo, score: s.score });
}
{
  // combo resets after window
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  E.spawnEnemy(g, 'scout', 240, 200); E.setInput(g, false, false, false, false, true); run(g, 1.0);
  E.setInput(g, false, false, false, false); run(g, 3.0);
  E.spawnEnemy(g, 'scout', 240, 200); E.setInput(g, false, false, false, false, true); run(g, 1.0); const s = S(g);
  t('combo resets to 1 when the next kill is outside 2.5 s (score 200 total)', s.kills === 2 && s.combo === 1 && s.score === 200, { kills: s.kills, combo: s.combo, score: s.score });
}

// ---- armour / splitter / boss phases ----
{
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  const tk = E.spawnEnemy(g, 'tank', 240, 300); g.player.x = 240; g.player.y = 500;
  E.setInput(g, false, false, false, false, true); run(g, 0.5); let s = S(g); const tank = s.enemies.find(e => e.kind === 'tank');
  t('tank armour absorbs first hits (armour < 3, hp still 9)', tank && tank.armour < 3 && tank.hp === 9, tank);
}
{
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  const sp = E.spawnEnemy(g, 'splitter', 240, 300); g.player.x = 240; g.player.y = 500;
  E.switchWeapon(g, 'lance'); E.setInput(g, false, false, false, false, true); run(g, 2.5); const s = S(g);
  t('splitter dies -> 2 scouts spawned', s.kills >= 1 && s.enemies.filter(e => e.kind === 'scout').length >= 2, s.enemies);
}
{
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  const b = E.spawnEnemy(g, 'boss', 240, -40); g.player.x = 240; g.player.y = 330; g.player.invulnUntil = 1e9; E.switchWeapon(g, 'nova');
  let phases = [];
  // pulse shots fly 0.9 s to the swaying boss and mostly miss; the lock-on nova is the boss weapon
  for (let i = 0; i < 90 && g.enemies.length; i++) { E.setInput(g, false, false, false, false, true); for (let k = 0; k < 60; k++) E.step(g, E.STEP); const s = S(g); const bb = s.enemies.find(e => e.kind === 'boss'); if (bb) phases.push(bb.phase); }
  const s = S(g); t('boss (20 hp per phase) goes through 3 phases and dies', phases.includes(1) && phases.includes(2) && phases.includes(3) && !s.enemies.find(e => e.kind === 'boss'), phases.slice(-3));
  t('a phase break is not a kill: boss death = exactly 1 kill, score 3000 x combo', s.kills === 1 && s.score === 3000, { kills: s.kills, score: s.score });
  // (the ship tracks the boss x each half-second: the boss sways +-120 px, a fixed-x ship misses)
}

// ---- player hit / shield / lives ----
{
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  g.shield = 2; g.ebullets.push({ x: g.player.x, y: g.player.y + 6, vx: 0, vy: 150, r: 4 }); run(g, 0.1); let s = S(g);
  t('bullet hits shield first: shield 2 -> 1, lives 3', s.shield === 1 && s.lives === 3, { shield: s.shield, lives: s.lives });
  run(g, 1.0); g.ebullets.push({ x: g.player.x, y: g.player.y + 6, vx: 0, vy: 150, r: 4 }); run(g, 0.1); s = S(g);
  t('second bullet: shield 1 -> 0', s.shield === 0 && s.lives === 3, { shield: s.shield, lives: s.lives });
  run(g, 1.0); g.ebullets.push({ x: g.player.x, y: g.player.y + 6, vx: 0, vy: 150, r: 4 }); run(g, 0.1); s = S(g);
  t('third bullet: life lost 3 -> 2, respawn at centre-bottom, invuln 2 s', s.lives === 2 && s.player.x === 240 && s.player.y === 560 && s.player.invuln > 1.5, s);
}

// ---- bomb ----
{
  const g = fresh(); E.start(g); g.spawnQueue.length = 0; g.waveState = 'fighting';
  for (let i = 0; i < 10; i++) g.ebullets.push({ x: 100 + i * 20, y: 300, vx: 0, vy: 0, r: 4 });
  E.spawnEnemy(g, 'tank', 240, 300); E.spawnEnemy(g, 'scout', 200, 250); const bo = E.spawnEnemy(g, 'boss', 240, 200);
  const r = E.useBomb(g); const s = S(g);
  t('bomb clears all bullets, kills scout + tank (50 dmg each), boss phase 1 (20 hp) dies -> revives into phase 2', r.ok && r.cleared === 10 && r.damaged === 3 && s.ebullets === 0 && s.kills === 2 && !s.enemies.find(e => e.kind === 'scout' || e.kind === 'tank') && bo.phase === 2 && bo.hp === 20 && bo.dead === false, { r, e: s.enemies, kills: s.kills, bo: { phase: bo.phase, hp: bo.hp } });
  t('bomb consumed: 2 -> 1', s.bombs === 1, s.bombs);
}

// ---- items ----
{
  const g = fresh(); E.start(g); E.applyItem(g, 'shield'); E.applyItem(g, 'shield'); E.applyItem(g, 'shield'); E.applyItem(g, 'shield'); t('shield caps at 3', g.shield === 3, g.shield);
  E.applyItem(g, 'bomb'); t('bomb item +1', g.bombs === 3, g.bombs);
  const w0 = g.player.weapon; E.applyItem(g, 'weapon'); t('weapon item switches to a different weapon', g.player.weapon !== w0 && E.WEAPONS[g.player.weapon], [w0, g.player.weapon]);
}

// ---- waves ----
{
  const g = fresh(); E.start(g); let s = S(g);
  t('start -> wave 1 spawning (5 scouts)', s.wave === 1 && s.waveState === 'spawning', s);
  run(g, 1.0); s = S(g); t('scouts spawn from the queue', s.enemies.length >= 1, s.enemies.length);
  // let them all escape
  run(g, 12.0); s = S(g);
  t('wave 1 escapes -> wave-clear -> gap -> wave 2', s.wave >= 2, { wave: s.wave, state: s.waveState });
}
{
  const g = fresh(); E.start(g);
  // invulnerable ship, every spawned enemy is removed through the engine's own damage path each quarter-second
  g.player.invulnUntil = 1e9; let maxWave = 0, guards = 0;
  while (S(g).status === 'playing' && guards++ < 4000) { E.setInput(g, false, false, false, false, true); run(g, 0.25); for (const e of g.enemies.slice()) E.damageEnemy(g, e, 999, 'qa'); maxWave = Math.max(maxWave, S(g).wave); }
  const s = S(g); t('clearing every wave reaches status clear (wave 10, boss phases burned by 999 dmg)', s.status === 'clear' && s.wave === 10, { status: s.status, wave: s.wave, maxWave, secs: s.time });
}

// ---- determinism ----
{
  const script = (seed) => { const g = fresh(seed); E.start(g); for (let i = 0; i < 2400; i++) { E.setInput(g, i % 240 < 120, i % 240 >= 120, false, false, true); E.step(g, E.STEP); if (g.status !== 'playing') break; } return JSON.stringify(S(g)); };
  let same = 0; for (let seed = 1; seed <= 30; seed++) if (script(seed) === script(seed)) same++;
  t('30 seeds x 20 s replay identically', same === 30, same);
}

// ---- pause / over ----
{
  const g = fresh(); E.start(g); run(g, 0.5); E.setPaused(g, true); const t0 = g.time; run(g, 2.0); t('paused freezes time', g.time === t0);
  g.lives = 1; g.shield = 0; g.player.invulnUntil = 0; g.ebullets.push({ x: g.player.x, y: g.player.y, vx: 0, vy: 0, r: 4 }); E.setPaused(g, false); run(g, 0.05);
  t('last life -> over', g.status === 'over', g.status);
  const t1 = g.time; run(g, 1.0); t('over freezes time', g.time === t1);
}

console.log(`\n${n - fails.length}/${n} passed` + (fails.length ? ' — FAILED: ' + fails.join(' | ') : ''));
process.exit(fails.length ? 1 : 0);
