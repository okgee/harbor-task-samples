/* Kiln Breaker — renderer and input. Draws the engine state on Canvas 2D and feeds keyboard / mouse input
 * to the engine. Exposes window.__game_state() and window.__step(dt, inputs) so an automated verifier can
 * drive the same game a person plays. No libraries. */
(function () {
  'use strict';
  var E = window.KilnEngine;
  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  canvas.width = E.W; canvas.height = E.H;

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260102', 10);
  var level = parseInt(params.get('level') || '1', 10);
  var game = E.createGame({ seed: seed, level: level });
  var keys = { left: false, right: false }, mouseMode = false, message = '', messageT = 0;

  function say(s) { message = s; messageT = 1.5; }
  function restart() { game = E.createGame({ seed: seed, level: level }); message = ''; }

  function onKey(e, down) {
    var k = e.key;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') keys.left = down;
    else if (k === 'ArrowRight' || k === 'd' || k === 'D') keys.right = down;
    else if (down && (k === ' ' || k === 'Enter')) { var n = E.launch(game); if (n) say('Launched'); else if (game.status === 'clear') { var r = E.nextLevel(game); if (r.ok) say('Level ' + r.level); } }
    else if (down && (k === 'r' || k === 'R')) restart();
    else return;
    e.preventDefault(); mouseMode = false; E.setPaddleInput(game, keys.left, keys.right);
  }
  window.addEventListener('keydown', function (e) { onKey(e, true); });
  window.addEventListener('keyup', function (e) { onKey(e, false); });

  function onMove(e) { var rect = canvas.getBoundingClientRect(); mouseMode = true; E.movePaddleTo(game, (e.clientX - rect.left) - game.paddle.w / 2); E.setPaddleInput(game, false, false); }
  function onClick() { if (game.status === 'serve') { E.launch(game); say('Launched'); } else if (game.status === 'clear') { var r = E.nextLevel(game); if (r.ok) say('Level ' + r.level); } }
  canvas.addEventListener('mousemove', onMove); canvas.addEventListener('mousedown', onClick);
  canvas.addEventListener('touchmove', function (e) { var rect = canvas.getBoundingClientRect(); mouseMode = true; E.movePaddleTo(game, (e.touches[0].clientX - rect.left) - game.paddle.w / 2); e.preventDefault(); }, { passive: false });
  canvas.addEventListener('touchstart', function (e) { onClick(); }, { passive: true });

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function shade(hex, f) { var n = parseInt(hex.slice(1), 16), r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255; return 'rgb(' + Math.round(r * f) + ',' + Math.round(g * f) + ',' + Math.round(b * f) + ')'; }

  function drawBrick(b) {
    var rc = E.brickRect(b), def = E.BRICKS[b.type];
    if (!b.alive) return;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; roundRect(rc.x + 2, rc.y + 3, rc.w, rc.h, 4); ctx.fill();
    ctx.fillStyle = def.color; roundRect(rc.x, rc.y, rc.w, rc.h, 4); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.3)'; roundRect(rc.x + 3, rc.y + 3, rc.w - 6, 5, 2); ctx.fill();
    if (def.special === 'unbreakable') { ctx.strokeStyle = '#2b3440'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(rc.x + 6, rc.y + rc.h - 6); ctx.lineTo(rc.x + rc.w - 6, rc.y + 6); ctx.stroke(); }
    if (def.special === 'blast') { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(rc.x + rc.w / 2, rc.y + rc.h / 2, 4, 0, Math.PI * 2); ctx.fill(); }
    if (def.special === 'drops') { ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('?', rc.x + rc.w / 2, rc.y + rc.h / 2 + 4); }
    // hp pips (2 / 3 hit)
    for (var i = 0; i < (b.hp === Infinity ? 0 : b.hp - 1); i++) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.beginPath(); ctx.arc(rc.x + 8 + i * 8, rc.y + rc.h - 6, 2.5, 0, Math.PI * 2); ctx.fill(); }
  }
  function drawBall(b) {
    var fire = game.time < game.effectsOn.fire || b.fire;
    ctx.fillStyle = fire ? 'rgba(255,112,67,0.45)' : 'rgba(255,255,255,0.25)'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r + 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = fire ? '#ff7043' : '#fff'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.arc(b.x - 1.5, b.y - 1.5, 1.5, 0, Math.PI * 2); ctx.fill();
  }
  function draw() {
    var s = E.state(game);
    ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, E.W, E.H);
    // frame
    ctx.strokeStyle = '#3b4a5c'; ctx.lineWidth = 4; ctx.strokeRect(E.PAD - 2, E.TOP - 22, E.W - E.PAD * 2 + 4, E.H - E.TOP + 22 - 4);
    // bricks
    game.bricks.forEach(drawBrick);
    // power-ups
    game.powerups.forEach(function (p) {
      var col = E.POWERUPS[p.kind].color;
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; roundRect(p.x - 11, p.y - 8, 22, 18, 5); ctx.fill();
      ctx.fillStyle = col; roundRect(p.x - 12, p.y - 9, 22, 18, 5); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(E.POWERUPS[p.kind].name.slice(0, 2).toUpperCase(), p.x, p.y + 4);
    });
    // lasers
    ctx.fillStyle = '#c77dff'; game.lasers.forEach(function (l) { ctx.fillRect(l.x - 1.5, l.y - 10, 3, 10); });
    // paddle (wide = blue tint)
    var pd = game.paddle;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; roundRect(pd.x + 2, pd.y + 3, pd.w, pd.h, 6); ctx.fill();
    ctx.fillStyle = game.time < game.effectsOn.wide ? '#4f7bde' : '#e9ecef'; roundRect(pd.x, pd.y, pd.w, pd.h, 6); ctx.fill();
    ctx.fillStyle = '#9aa5b1'; roundRect(pd.x + pd.w / 2 - 10, pd.y + 3, 20, pd.h - 6, 3); ctx.fill();
    // balls
    game.balls.forEach(drawBall);
    // effects
    game.effects.forEach(function (fx) { var a = 1 - fx.t / 0.4; ctx.fillStyle = 'rgba(255,160,80,' + a * 0.7 + ')'; ctx.beginPath(); ctx.arc(fx.x, fx.y, 10 + fx.t * 160, 0, Math.PI * 2); ctx.fill(); });
    // serve hint
    if (s.status === 'serve') { ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '16px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Click or press Space to launch', E.W / 2, E.H - 90); }
    // overlays
    if (s.status === 'clear') { ctx.fillStyle = 'rgba(10,15,25,0.7)'; ctx.fillRect(0, 0, E.W, E.H); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 40px system-ui, sans-serif'; ctx.fillText('Kiln ' + s.level + ' Cleared!', E.W / 2, E.H / 2 - 10); ctx.font = '18px system-ui, sans-serif'; ctx.fillText('score ' + s.score + '  —  Space / click for the next kiln', E.W / 2, E.H / 2 + 26); }
    if (s.status === 'over') { ctx.fillStyle = 'rgba(10,15,25,0.7)'; ctx.fillRect(0, 0, E.W, E.H); ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 40px system-ui, sans-serif'; ctx.fillText('Kiln Lost', E.W / 2, E.H / 2 - 10); ctx.font = '18px system-ui, sans-serif'; ctx.fillText('score ' + s.score + '  —  press R to restart', E.W / 2, E.H / 2 + 26); }
    // HUD
    var hud = document.getElementById('hud');
    var eff = Object.keys(s.effectsOn).filter(function (k) { return s.effectsOn[k] > 0; }).map(function (k) { return E.POWERUPS[k].name + ' ' + s.effectsOn[k].toFixed(1) + 's'; }).join(' · ');
    hud.innerHTML = '<span>Kiln <b>' + s.level + '</b>/5</span><span>Score <b>' + s.score + '</b></span><span>Lives <b>' + s.lives + '</b></span><span>Bricks <b>' + s.bricksBroken + '</b>/' + s.bricksTotal + '</span><span>Balls <b>' + s.balls.length + '</b></span><span>Status: ' + s.status + '</span>' + (eff ? '<span class="eff">' + eff + '</span>' : '');
    if (messageT > 0) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(E.PAD, E.TOP - 48, 200, 24, 6); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = '13px system-ui, sans-serif'; ctx.fillText(message, E.PAD + 10, E.TOP - 31); }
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
    // inputs: { left: bool, right: bool } | { paddle_x: number } | { launch: true } | { next_level: true } | { restart: true } | { autopilot: bool } | null
    //         | { powerup: 'wide'|'multi'|... } (test hook: activates as if caught). Returns the last action result or null.
    var out = null;
    if (inputs) {
      if (inputs.restart) { restart(); out = { ok: true, restarted: true }; }
      if (typeof inputs.left === 'boolean' || typeof inputs.right === 'boolean') { keys.left = !!inputs.left; keys.right = !!inputs.right; E.setPaddleInput(game, keys.left, keys.right); }
      if (typeof inputs.paddle_x === 'number') { E.movePaddleTo(game, inputs.paddle_x); out = { ok: true, x: game.paddle.x }; }
      if (inputs.launch) { out = { ok: true, launched: E.launch(game) }; }
      if (inputs.next_level) { out = E.nextLevel(game); }
      if (inputs.powerup) { E.activate(game, inputs.powerup); out = { ok: true, powerup: inputs.powerup}; }
      if (typeof inputs.autopilot === 'boolean') { E.setAutopilot(game, inputs.autopilot); out = { ok: true, autopilot: inputs.autopilot }; }
    }
    var n = Math.round((dt || 0) / E.STEP);
    for (var i = 0; i < n; i++) E.step(game, E.STEP);
    return out;
  };
  window.__ENGINE = { COLS: E.COLS, ROWS: E.ROWS, CELL_W: E.CELL_W, CELL_H: E.CELL_H, W: E.W, H: E.H, STEP: E.STEP, PAD: E.PAD, TOP: E.TOP, BRICKS: E.BRICKS, POWERUPS: E.POWERUPS, LEVELS: E.LEVELS, BALL_SPEED: E.BALL_SPEED, PADDLE_W: E.PADDLE_W, PADDLE_WIDE: E.PADDLE_WIDE, PADDLE_Y: E.PADDLE_Y };

  requestAnimationFrame(frame);
})();
