/* Garden Snake — renderer and input. Draws the engine state on Canvas 2D and feeds keyboard input to the
 * engine. Exposes window.__game_state() and window.__step(dt, inputs) so an automated verifier can drive the
 * same game a person plays. No libraries. */
(function () {
  'use strict';
  var E = window.SnakeEngine;
  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  canvas.width = E.W; canvas.height = E.H;

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260102', 10);
  var layout = parseInt(params.get('layout') || '1', 10);
  var game = E.createGame({ seed: seed, layout: layout });
  var message = '', messageT = 0;

  function say(s) { message = s; messageT = 1.5; }
  function restart() { game = E.createGame({ seed: seed, layout: layout }); message = ''; }
  function onKey(e) {
    var k = e.key, dir = null;
    if (k === 'ArrowUp' || k === 'w' || k === 'W') dir = 'up';
    else if (k === 'ArrowDown' || k === 's' || k === 'S') dir = 'down';
    else if (k === 'ArrowLeft' || k === 'a' || k === 'A') dir = 'left';
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') dir = 'right';
    else if (k === ' ' || k === 'Enter') { if (game.status === 'ready') { E.start(game); say('Go!'); } else if (game.status === 'over') { restart(); } }
    else if (k === 'p' || k === 'P') { E.setPaused(game, !game.paused); say(game.paused ? 'Paused' : 'Resumed'); }
    else if (k === 'r' || k === 'R') restart();
    else return;
    if (dir) E.turn(game, dir);
    e.preventDefault();
  }
  window.addEventListener('keydown', onKey);
  canvas.addEventListener('mousedown', function () { if (game.status === 'ready') { E.start(game); say('Go!'); } else if (game.status === 'over') restart(); });

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shade(hex, f) { var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return 'rgb(' + Math.round(r * f) + ',' + Math.round(g * f) + ',' + Math.round(b * f) + ')'; }
  function cellRect(r, c) { return { x: E.PAD + c * E.CELL, y: E.TOP + r * E.CELL, w: E.CELL, h: E.CELL }; }

  function draw() {
    var s = E.state(game);
    ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, E.W, E.H);
    // board
    ctx.fillStyle = '#dfe8d0'; ctx.fillRect(E.PAD, E.TOP, E.COLS * E.CELL, E.ROWS * E.CELL);
    for (var r = 0; r < E.ROWS; r++) for (var c = 0; c < E.COLS; c++) if ((r + c) % 2) { ctx.fillStyle = 'rgba(0,0,0,0.04)'; ctx.fillRect(E.PAD + c * E.CELL, E.TOP + r * E.CELL, E.CELL, E.CELL); }
    // walls
    Object.keys(game.walls).forEach(function (k) { var w = game.walls[k], rc = cellRect(w.r, w.c); ctx.fillStyle = '#6b7a8f'; ctx.fillRect(rc.x + 1, rc.y + 1, rc.w - 2, rc.h - 2); ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(rc.x + 3, rc.y + 3, rc.w - 6, 4); });
    // food
    [game.food, game.special].forEach(function (f) {
      if (!f) return;
      var p = E.cellCenter(f.r, f.c), def = E.FOODS[f.kind];
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(p.x + 1, p.y + 2, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = def.color; ctx.beginPath(); ctx.arc(p.x, p.y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.arc(p.x - 2.5, p.y - 2.5, 2.5, 0, Math.PI * 2); ctx.fill();
      if (f === game.special) {   // expiry ring
        var left = Math.max(0, (f.expires - game.time) / E.FOOD_LIFE);
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p.x, p.y, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left); ctx.stroke();
      }
      if (f.kind === 'golden') { ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.beginPath(); for (var i = 0; i < 4; i++) { var a = i * Math.PI / 2 + game.time; ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(a) * 13, p.y + Math.sin(a) * 13); } ctx.stroke(); }
    });
    // snake
    var ghost = game.time < game.effectsOn.ghost;
    game.snake.forEach(function (p, i) {
      var rc = cellRect(p.r, p.c), head = i === 0;
      ctx.fillStyle = ghost ? 'rgba(79,123,222,0.75)' : (head ? '#2e7d32' : (i % 2 ? '#388e3c' : '#43a047'));
      roundRect(rc.x + 2, rc.y + 2, rc.w - 4, rc.h - 4, head ? 7 : 5); ctx.fill();
      if (head) {
        ctx.fillStyle = '#fff'; var d = game.dir, ex = rc.x + rc.w / 2 + d.c * 5, ey = rc.y + rc.h / 2 + d.r * 5;
        ctx.beginPath(); ctx.arc(ex - d.r * 4, ey - d.c * 4, 2.5, 0, Math.PI * 2); ctx.arc(ex + d.r * 4, ey + d.c * 4, 2.5, 0, Math.PI * 2); ctx.fill();
      }
    });
    // slow / ghost tint bar
    if (game.time < game.effectsOn.slow) { ctx.fillStyle = 'rgba(124,194,67,0.18)'; ctx.fillRect(E.PAD, E.TOP + E.ROWS * E.CELL - 4, E.COLS * E.CELL * Math.min(1, (game.effectsOn.slow - game.time) / 5), 4); }
    if (ghost) { ctx.fillStyle = 'rgba(79,123,222,0.25)'; ctx.fillRect(E.PAD, E.TOP, E.COLS * E.CELL, E.ROWS * E.CELL); }
    // overlays
    ctx.textAlign = 'center';
    if (s.status === 'ready') { ctx.fillStyle = 'rgba(10,15,25,0.55)'; ctx.fillRect(E.PAD, E.TOP, E.COLS * E.CELL, E.ROWS * E.CELL); ctx.fillStyle = '#fff'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.fillText('Garden Snake', E.W / 2, E.H / 2 - 30); ctx.font = '16px system-ui, sans-serif'; ctx.fillText('Arrows / WASD to steer · Space or click to start · P pause · R restart', E.W / 2, E.H / 2 + 6); }
    if (s.status === 'respawn') { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.fillText('Respawning…', E.W / 2, E.H / 2); }
    if (s.status === 'over') { ctx.fillStyle = 'rgba(10,15,25,0.7)'; ctx.fillRect(0, 0, E.W, E.H); ctx.fillStyle = '#fff'; ctx.font = 'bold 40px system-ui, sans-serif'; ctx.fillText('Garden Over', E.W / 2, E.H / 2 - 10); ctx.font = '18px system-ui, sans-serif'; ctx.fillText('score ' + s.score + '  —  press R to restart', E.W / 2, E.H / 2 + 26); }
    if (s.paused && s.status === 'playing') { ctx.fillStyle = 'rgba(10,15,25,0.5)'; ctx.fillRect(E.PAD, E.TOP, E.COLS * E.CELL, E.ROWS * E.CELL); ctx.fillStyle = '#fff'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.fillText('Paused', E.W / 2, E.H / 2); }
    // HUD
    var hud = document.getElementById('hud');
    var eff = []; if (s.effectsOn.slow > 0) eff.push('Slow ' + s.effectsOn.slow.toFixed(1) + 's'); if (s.effectsOn.ghost > 0) eff.push('Ghost ' + s.effectsOn.ghost.toFixed(1) + 's');
    hud.innerHTML = '<span>' + s.layoutName + '</span><span>Score <b>' + s.score + '</b></span><span>Lives <b>' + s.lives + '</b></span><span>Apples <b>' + s.apples + '</b></span><span>Speed <b>' + s.tickRate + '</b>/s</span><span>Combo <b>x' + s.combo + '</b>' + (s.comboLeft > 0 && s.combo > 1 ? ' (' + s.comboLeft.toFixed(1) + 's)' : '') + '</span><span>Length <b>' + s.snake.length + '</b></span><span>Status: ' + s.status + '</span>' + (eff.length ? '<span class="eff">' + eff.join(' · ') + '</span>' : '');
    if (messageT > 0) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(E.PAD, 2, 200, 20, 6); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText(message, E.PAD + 10, 17); }
  }

  var last = performance.now(), acc = 0;
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
    // window.__AUTOPILOT (set by the verifier): the real-time loop stops advancing the simulation so
    // that only window.__step(dt) moves the clock; rendering continues. Do not remove.
    if (!window.__AUTOPILOT) { while (acc >= E.STEP) { E.step(game, E.STEP); acc -= E.STEP; } } else acc = 0;
    if (messageT > 0) messageT -= dt;
    draw();
    requestAnimationFrame(frame);
  }

  // ---- verifier interface ----
  window.__game_state = function () { return E.state(game); };
  window.__step = function (dt, inputs) {
    // inputs: { turn: 'up'|'down'|'left'|'right' } | { start: true } | { pause: bool } | { restart: true }
    //         | { food: { r, c, kind } }  (test hook: places the apple slot at a cell, as if rolled there)
    //         | { special: { r, c, kind } | null }  (test hook: places / clears the special slot)
    //         | { autopilot: bool }. Applied before the clock advances. Returns the last action result or null.
    var out = null;
    if (inputs) {
      if (inputs.restart) { restart(); out = { ok: true, restarted: true }; }
      if (inputs.turn) out = { ok: true, turned: E.turn(game, inputs.turn) };
      if (inputs.start) out = { ok: true, started: E.start(game) };
      if (typeof inputs.pause === 'boolean') out = { ok: true, paused: E.setPaused(game, inputs.pause) };
      if (inputs.food) { game.food = { r: inputs.food.r, c: inputs.food.c, kind: inputs.food.kind || 'apple', born: game.time, expires: Infinity }; out = { ok: true, food: inputs.food }; }
      if ('special' in inputs) { game.special = inputs.special ? { r: inputs.special.r, c: inputs.special.c, kind: inputs.special.kind, born: game.time, expires: game.time + E.FOOD_LIFE } : null; out = { ok: true, special: inputs.special }; }
      if (typeof inputs.autopilot === 'boolean') { E.setAutopilot(game, inputs.autopilot); out = { ok: true, autopilot: inputs.autopilot }; }
    }
    var n = Math.round((dt || 0) / E.STEP);
    for (var i = 0; i < n; i++) E.step(game, E.STEP);
    return out;
  };
  window.__ENGINE = { COLS: E.COLS, ROWS: E.ROWS, CELL: E.CELL, W: E.W, H: E.H, STEP: E.STEP, PAD: E.PAD, TOP: E.TOP, TICK_RATE: E.TICK_RATE, TICK_RATE_MAX: E.TICK_RATE_MAX, SPEED_EVERY: E.SPEED_EVERY, COMBO_WINDOW: E.COMBO_WINDOW, COMBO_MAX: E.COMBO_MAX, FOOD_LIFE: E.FOOD_LIFE, START_LIVES: E.START_LIVES, FOODS: E.FOODS, LAYOUTS: E.LAYOUTS };

  requestAnimationFrame(frame);
})();
