/* Starfall Vanguard — Canvas 2D front-end for the shooter engine. Read-only for the task (only engine.js is edited).
 *
 * 480x640 field. The ship drifts with inertia (thrust + damping), so holding a direction accelerates and letting
 * go keeps it sliding a little. Weapons build heat; at 100 the gun locks until heat drops below 40.
 * Keyboard: WASD / arrows move, Space or J fires (hold), 1-4 switch weapon, B or K bomb, P pause, R restart.
 *
 * Fixed-step simulation: the page accumulates real time and calls engine.step(game, STEP) in STEP-sized slices, so
 * a given input script always produces the same state regardless of frame rate. Verifier hooks:
 *   window.__game_state()            -> engine.state(game)
 *   window.__step(dt, inputs)        -> advances exactly dt seconds (rounded to whole STEP ticks) with the given
 *                                      inputs; inputs = {left,right,up,down,fire} | {start} | {pause:bool} |
 *                                      {restart} | {weapon:'nova'} | {bomb} | {spawn:{kind,x,y}} | {set:{...}} | {wave:n}
 *   window.__ENGINE                  -> the engine's tables and helpers (read-only use)
 *   window.__AUTOPILOT               -> set true to let the page's own loop run the game (used for screenshots)
 * All hooks are synchronous and deterministic. */
(function () {
  'use strict';
  var E = window.StarEngine;
  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260102', 10);
  var canvas = document.getElementById('game'), ctx = canvas.getContext('2d'), hud = document.getElementById('hud');
  var W = E.W, H = E.H, STEP = E.STEP;
  var game, keys = {}, autopilot = false, acc = 0, last = 0, running = false;

  function restart() { game = E.createGame({ seed: seed }); acc = 0; }
  restart();

  function currentInput() {
    var k = keys;
    return { left: !!(k['a'] || k['arrowleft']), right: !!(k['d'] || k['arrowright']), up: !!(k['w'] || k['arrowup']), down: !!(k['s'] || k['arrowdown']), fire: !!(k[' '] || k['j'] || k['space']) };
  }

  // Advance exactly dt seconds (whole ticks). Returns the number of ticks stepped.
  function advance(dt, inputs) {
    var result = null;
    if (inputs && inputs.restart) { restart(); return 0; }
    if (inputs && inputs.start) { E.start(game); }
    if (inputs && typeof inputs.pause === 'boolean') { E.setPaused(game, inputs.pause); }
    if (inputs && inputs.weapon) { result = E.switchWeapon(game, inputs.weapon); }
    if (inputs && inputs.bomb) { result = E.useBomb(game); }
    if (inputs && inputs.spawn) { E.spawnEnemy(game, inputs.spawn.kind, inputs.spawn.x, inputs.spawn.y, inputs.spawn.extra); }
    if (inputs && inputs.set) { var s = inputs.set, p = game.player; if (typeof s.x === 'number') p.x = s.x; if (typeof s.y === 'number') p.y = s.y; if (typeof s.vx === 'number') p.vx = s.vx; if (typeof s.vy === 'number') p.vy = s.vy; if (typeof s.heat === 'number') p.heat = s.heat; if (typeof s.invuln === 'number') p.invulnUntil = game.time + s.invuln; if (typeof s.shield === 'number') game.shield = s.shield; if (typeof s.lives === 'number') game.lives = s.lives; if (typeof s.bombs === 'number') game.bombs = s.bombs; if (s.clearEnemies) game.enemies.length = 0; if (s.clearBullets) { game.bullets.length = 0; game.ebullets.length = 0; } if (s.stopSpawner) { game.spawnQueue.length = 0; game.waveState = 'fighting'; } }
    if (inputs && typeof inputs.wave === 'number') { game.enemies.length = 0; game.ebullets.length = 0; E.startWave(game, inputs.wave); }
    var n = 0, ticks = Math.round(dt / STEP);
    E.setInput(game, inputs ? !!inputs.left : false, inputs ? !!inputs.right : false, inputs ? !!inputs.up : false, inputs ? !!inputs.down : false, inputs ? !!inputs.fire : false);
    for (var i = 0; i < ticks; i++) { E.step(game, STEP); n++; }
    return result || n;
  }

  // ---- drawing ----
  var STARS = (function () { var a = [], i; for (i = 0; i < 70; i++) a.push({ x: (i * 97) % W, y: (i * 53) % H, s: (i % 3) + 1, v: 20 + (i % 4) * 15 }); return a; })();
  function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath(); }
  function ship(x, y, color) {
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(9, 8); ctx.lineTo(4, 5); ctx.lineTo(0, 10); ctx.lineTo(-4, 5); ctx.lineTo(-9, 8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e3f2fd'; ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(3, 2); ctx.lineTo(-3, 2); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
  function drawEnemy(e) {
    var def = E.ENEMIES[e.kind], c = def ? def.color : '#f00';
    ctx.save(); ctx.translate(e.x, e.y); ctx.fillStyle = c; ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 1;
    if (e.kind === 'boss') { ctx.beginPath(); ctx.moveTo(-34, -10); ctx.lineTo(34, -10); ctx.lineTo(26, 14); ctx.lineTo(0, 30); ctx.lineTo(-26, 14); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.fillStyle = '#ffcdd2'; ctx.beginPath(); ctx.arc(-14, 2, 5, 0, 7); ctx.arc(14, 2, 5, 0, 7); ctx.fill(); }
    else if (e.kind === 'tank') { ctx.fillRect(-16, -12, 32, 24); ctx.strokeRect(-16, -12, 32, 24); ctx.fillStyle = '#d7ccc8'; ctx.fillRect(-10, -6, 20, 12); }
    else if (e.kind === 'splitter') { ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(14, 0); ctx.lineTo(0, 14); ctx.lineTo(-14, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.strokeStyle = c; ctx.beginPath(); ctx.moveTo(0, -14); ctx.lineTo(0, 14); ctx.stroke(); }
    else if (e.kind === 'diver') { ctx.beginPath(); ctx.moveTo(0, 12); ctx.lineTo(12, -10); ctx.lineTo(0, -4); ctx.lineTo(-12, -10); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    else if (e.kind === 'weaver') { ctx.beginPath(); ctx.ellipse(0, 0, 13, 8, 0, 0, 7); ctx.fill(); ctx.stroke(); }
    else { ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(10, 0); ctx.lineTo(0, 10); ctx.lineTo(-10, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    ctx.restore();
    if (e.hp < e.maxHp) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(e.x - 12, e.y - e.r - 8, 24, 3); ctx.fillStyle = '#ef5350'; ctx.fillRect(e.x - 12, e.y - e.r - 8, 24 * Math.max(0, e.hp / e.maxHp), 3); }
  }
  function draw() {
    var g = game, p = g.player, i, b, e;
    // starfield scrolls with time (deterministic: derived from g.time)
    ctx.fillStyle = '#0b1020'; ctx.fillRect(0, 0, W, H);
    for (i = 0; i < STARS.length; i++) { var st = STARS[i], y = (st.y + g.time * st.v) % H; ctx.fillStyle = st.s === 1 ? '#455a64' : st.s === 2 ? '#90a4ae' : '#eceff1'; ctx.fillRect(st.x, y, st.s, st.s); }
    if (g.status === 'ready') {
      ctx.fillStyle = '#eceff1'; ctx.textAlign = 'center'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.fillText('STARFALL VANGUARD', W / 2, 250);
      ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#b0bec5'; ctx.fillText('WASD / arrows to drift · Space to fire · 1-4 weapons · B bomb', W / 2, 290);
      ctx.fillText('Kill quickly for combo · watch the heat bar', W / 2, 312);
      ctx.fillStyle = '#4fc3f7'; ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillText('Press ENTER to launch', W / 2, 370);
      ship(p.x, p.y - 60, '#4fc3f7');
    } else {
      // items
      for (i = 0; i < g.items.length; i++) { var it = g.items[i]; ctx.fillStyle = it.kind === 'weapon' ? '#ce93d8' : it.kind === 'shield' ? '#80deea' : it.kind === 'bomb' ? '#ff8a65' : '#ffd54f'; ctx.beginPath(); ctx.arc(it.x, it.y, 9, 0, 7); ctx.fill(); ctx.fillStyle = '#0b1020'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(it.kind[0].toUpperCase(), it.x, it.y + 4); }
      // enemies
      for (i = 0; i < g.enemies.length; i++) drawEnemy(g.enemies[i]);
      // bullets
      for (i = 0; i < g.bullets.length; i++) { b = g.bullets[i]; ctx.fillStyle = (E.WEAPONS[b.kind] || {}).color || '#fff'; ctx.beginPath(); ctx.ellipse(b.x, b.y, 2.5, b.kind === 'lance' ? 10 : 6, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = '#ff5252'; for (i = 0; i < g.ebullets.length; i++) { b = g.ebullets[i]; ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, 7); ctx.fill(); ctx.fillStyle = '#ffcdd2'; ctx.beginPath(); ctx.arc(b.x, b.y, 2, 0, 7); ctx.fill(); ctx.fillStyle = '#ff5252'; }
      // player
      if (g.status === 'playing' && !(g.time < p.invulnUntil && Math.floor(g.time * 12) % 2 === 0)) ship(p.x, p.y, '#4fc3f7');
      if (g.shield > 0) { ctx.strokeStyle = 'rgba(128,222,234,0.8)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 18, 0, 7); ctx.stroke(); }
      if (g.bombFlash > 0) { ctx.fillStyle = 'rgba(255,255,255,' + Math.min(0.7, g.bombFlash) + ')'; ctx.fillRect(0, 0, W, H); }
      if (g.status === 'over' || g.status === 'clear') {
        ctx.fillStyle = 'rgba(5,8,16,0.72)'; ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = g.status === 'clear' ? '#ffd54f' : '#ef5350'; ctx.textAlign = 'center'; ctx.font = 'bold 30px system-ui, sans-serif';
        ctx.fillText(g.status === 'clear' ? 'SECTOR CLEAR' : 'SHIP LOST', W / 2, 290);
        ctx.fillStyle = '#eceff1'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText('Score ' + g.score + ' · ' + g.kills + ' kills · wave ' + g.wave, W / 2, 322);
        ctx.fillStyle = '#b0bec5'; ctx.fillText('Press R to fly again', W / 2, 352);
      }
      if (g.paused) { ctx.fillStyle = 'rgba(5,8,16,0.6)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#eceff1'; ctx.textAlign = 'center'; ctx.font = 'bold 26px system-ui, sans-serif'; ctx.fillText('PAUSED', W / 2, 320); }
    }
    // HUD (drawn into the canvas so a verifier can read it from pixels)
    ctx.textAlign = 'left'; ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.fillStyle = '#eceff1'; ctx.fillText('SCORE ' + g.score, 10, 18);
    ctx.fillText('WAVE ' + g.wave + '/10', W - 84, 18);
    ctx.fillStyle = '#ffd54f'; ctx.fillText('x' + g.combo, W / 2 - 10, 18);
    ctx.fillStyle = '#ff8a80'; for (i = 0; i < g.lives; i++) { ctx.beginPath(); ctx.arc(16 + i * 16, 36, 5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#80deea'; for (i = 0; i < g.shield; i++) { ctx.beginPath(); ctx.arc(90 + i * 16, 36, 5, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#ff8a65'; for (i = 0; i < g.bombs; i++) { ctx.beginPath(); ctx.arc(160 + i * 16, 36, 5, 0, 7); ctx.fill(); }
    // heat bar at the bottom: background #263238, fill turns red (#ff5252) when locked, amber (#ffb74d) >= 60
    var hx = 10, hy = H - 18, hw = W - 20, hh = 8;
    ctx.fillStyle = '#263238'; ctx.fillRect(hx, hy, hw, hh);
    var fill = p.locked ? '#ff5252' : p.heat >= 60 ? '#ffb74d' : '#4fc3f7';
    if (p.heat > 0) { ctx.fillStyle = fill; ctx.fillRect(hx, hy, hw * p.heat / 100, hh); }
    ctx.fillStyle = '#b0bec5'; ctx.font = '11px system-ui, sans-serif'; ctx.fillText(E.WEAPONS[p.weapon].name.toUpperCase() + (p.locked ? ' · LOCKED' : ''), hx, hy - 4);
    ctx.fillText('HEAT', hx + hw - 34, hy - 4);
    if (hud) hud.textContent = 'Starfall Vanguard · seed ' + seed;
  }

  // ---- loop ----
  function frame(ts) {
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    if (running && !game.paused && game.status === 'playing') { acc += dt; var inp = currentInput(); while (acc >= STEP) { E.setInput(game, inp.left, inp.right, inp.up, inp.down, inp.fire); E.step(game, STEP); acc -= STEP; } }
    draw(); requestAnimationFrame(frame);
  }
  window.addEventListener('keydown', function (ev) {
    var k = ev.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) ev.preventDefault();
    if (game.status === 'ready' && k === 'enter') { E.start(game); running = true; return; }
    if (k === 'r') { restart(); if (autopilot || running) { /* stay on the title screen until Enter */ } return; }
    if (k === 'p') { E.setPaused(game, !game.paused); return; }
    if (k >= '1' && k <= '4') { E.switchWeapon(game, E.WEAPON_ORDER[+k - 1]); return; }
    if (k === 'b' || k === 'k') { E.useBomb(game); return; }
    keys[k] = true;
  });
  window.addEventListener('keyup', function (ev) { keys[ev.key.toLowerCase()] = false; });
  canvas.addEventListener('mousedown', function () { if (game.status === 'ready') { E.start(game); running = true; } });

  // ---- verifier hooks ----
  window.__game_state = function () { return E.state(game); };
  window.__step = function (dt, inputs) { return advance(dt, inputs || {}); };
  window.__ENGINE = E;
  window.__AUTOPILOT = function (on) { autopilot = !!on; running = !!on; };   // true: the page's own loop runs the game (screenshots); false: only __step moves it
  requestAnimationFrame(frame);
})();
