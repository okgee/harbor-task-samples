/* Ridge Watch — renderer and input. Draws the engine state on Canvas 2D and feeds pointer / keyboard
 * input to the engine. Exposes window.__game_state() and window.__step(dt, inputs) so an automated
 * verifier can drive the same game a person plays. No libraries. */
(function () {
  'use strict';
  var E = window.RidgeEngine;
  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var T = E.TILE, PAD = E.PAD;
  canvas.width = PAD * 2 + E.COLS * T; canvas.height = PAD * 2 + E.ROWS * T;

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260102', 10);
  var wave = parseInt(params.get('wave') || '1', 10);
  var game = E.createGame({ seed: seed, wave: wave });
  var hover = null, buildType = 'gun', message = '', messageT = 0;

  function cellAt(px, py) {
    var x = px - PAD, y = py - PAD;
    if (x < 0 || y < 0 || x >= E.COLS * T || y >= E.ROWS * T) return null;
    return { r: Math.floor(y / T), c: Math.floor(x / T) };
  }
  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function say(s) { message = s; messageT = 1.6; }

  function onClick(e) {
    var rect = canvas.getBoundingClientRect();
    var px = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left, py = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
    var cell = cellAt(px, py); if (!cell) return;
    // build panel is a 4-slot strip on the right of the HUD; clicking the canvas = act on the cell
    var existing = game.towers.filter(function (t) { return t.r === cell.r && t.c === cell.c; })[0];
    if (existing) {
      // click a tower: upgrade (shift = sell)
      var res = e.shiftKey ? E.sellTower(game, cell.r, cell.c) : E.upgradeTower(game, cell.r, cell.c);
      say(res.ok ? (e.shiftKey ? 'Sold +' + res.refund : 'Upgraded to L' + res.lvl) : res.reason);
    } else {
      var r2 = E.placeTower(game, cell.r, cell.c, buildType);
      say(r2.ok ? TOWERS_NAME(buildType) + ' placed' : r2.reason);
    }
    e.preventDefault();
  }
  function TOWERS_NAME(k) { return E.TOWERS[k].name; }
  canvas.addEventListener('mousedown', onClick);
  canvas.addEventListener('touchstart', onClick, { passive: false });
  canvas.addEventListener('mousemove', function (e) { var rect = canvas.getBoundingClientRect(); hover = cellAt(e.clientX - rect.left, e.clientY - rect.top); });

  // build panel buttons
  var panel = document.getElementById('panel');
  E.TOWER_ORDER.forEach(function (k) {
    var b = document.createElement('button'); b.className = 'tw'; b.dataset.type = k; b.id = 'build-' + k;
    b.textContent = E.TOWERS[k].name + ' ' + E.TOWERS[k].cost;
    b.addEventListener('click', function () { buildType = k; updatePanel(); });
    panel.appendChild(b);
  });
  function updatePanel() { Array.prototype.forEach.call(panel.children, function (b) { b.className = 'tw' + (b.dataset.type === buildType ? ' on' : '') + (game.gold < E.TOWERS[b.dataset.type].cost ? ' poor' : ''); }); }

  var startBtn = document.getElementById('start');
  startBtn.addEventListener('click', function () { var r = E.startWave(game); say(r.ok ? 'Wave ' + r.wave : r.reason); });
  var speedBtn = document.getElementById('speed');
  speedBtn.addEventListener('click', function () { game.speed = game.speed === 1 ? 2 : 1; updateSpeed(); });
  function updateSpeed() { speedBtn.textContent = game.speed === 1 ? 'x1' : 'x2'; speedBtn.className = game.speed === 2 ? 'on' : ''; }
  var pauseBtn = document.getElementById('pause');
  pauseBtn.addEventListener('click', function () { game.paused = !game.paused; pauseBtn.className = game.paused ? 'on' : ''; });

  function onKey(e) {
    var k = e.key;
    if (k === '1' || k === '2' || k === '3' || k === '4') { buildType = E.TOWER_ORDER[+k - 1]; updatePanel(); }
    else if (k === ' ') { var r = E.startWave(game); say(r.ok ? 'Wave ' + r.wave : r.reason); }
    else if (k === 'p' || k === 'P') { game.paused = !game.paused; pauseBtn.className = game.paused ? 'on' : ''; }
    else if (k === 'f' || k === 'F') { game.speed = game.speed === 1 ? 2 : 1; updateSpeed(); }
    else if (k === 'r' || k === 'R') { restart(); }
    e.preventDefault();
  }
  window.addEventListener('keydown', onKey);
  function restart() { game = E.createGame({ seed: seed, wave: wave }); message = ''; updateSpeed(); pauseBtn.className = ''; }

  function drawTower(t) {
    var x = PAD + t.c * T, y = PAD + t.r * T, col = E.TOWERS[t.type].color, cx = x + T / 2, cy = y + T / 2;
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; roundRect(x + 5, y + 7, T - 10, T - 10, 8); ctx.fill();
    ctx.fillStyle = col; roundRect(x + 4, y + 4, T - 8, T - 8, 8); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; roundRect(x + 8, y + 8, T - 16, 10, 4); ctx.fill();
    // barrel: a dark disc with a white centre; cannon = bigger disc, frost = ring, tesla = diamond
    ctx.fillStyle = '#1f2937';
    if (t.type === 'tesla') { ctx.beginPath(); ctx.moveTo(cx, y + 14); ctx.lineTo(x + T - 14, cy); ctx.lineTo(cx, y + T - 14); ctx.lineTo(x + 14, cy); ctx.closePath(); ctx.fill(); }
    else if (t.type === 'frost') { ctx.lineWidth = 5; ctx.strokeStyle = '#1f2937'; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.stroke(); }
    else { ctx.beginPath(); ctx.arc(cx, cy, t.type === 'cannon' ? 12 : 8, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx, cy, 3, 0, Math.PI * 2); ctx.fill();
    // level pips
    ctx.fillStyle = '#ffd400';
    for (var i = 0; i < t.lvl; i++) { ctx.beginPath(); ctx.arc(x + 10 + i * 9, y + T - 9, 3, 0, Math.PI * 2); ctx.fill(); }
  }
  function drawEnemy(e) {
    var p = E.distToCell(e.dist), cx = PAD + p.x * T + T / 2, cy = PAD + p.y * T + T / 2, b = E.ENEMIES[e.kind], R = b.r * T;
    ctx.fillStyle = 'rgba(0,0,0,0.2)'; ctx.beginPath(); ctx.ellipse(cx + 2, cy + 3, R, R * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = e.slowed ? '#9fd8ff' : b.color; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)'; ctx.beginPath(); ctx.arc(cx - R * 0.35, cy - R * 0.4, R * 0.3, 0, Math.PI * 2); ctx.fill();
    // hp bar
    var w = T * 0.8, hpFrac = Math.max(0, e.hp / e.maxHp);
    ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(cx - w / 2, cy - R - 7, w, 4);
    ctx.fillStyle = hpFrac > 0.5 ? '#4caf50' : hpFrac > 0.25 ? '#ff9800' : '#f44336'; ctx.fillRect(cx - w / 2, cy - R - 7, w * hpFrac, 4);
  }

  function draw() {
    var s = E.state(game);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#dfe8d0'; ctx.fillRect(0, 0, canvas.width, canvas.height);     // grass
    // path
    for (var i = 0; i < E.PATH_CELLS.length; i++) { var pc = E.PATH_CELLS[i]; ctx.fillStyle = (i % 2) ? '#c9a66b' : '#d4b37a'; ctx.fillRect(PAD + pc[1] * T, PAD + pc[0] * T, T, T); }
    // entry / exit markers
    ctx.fillStyle = '#2e7d32'; ctx.fillRect(PAD, PAD, T, T);
    ctx.fillStyle = '#c62828'; var last = E.PATH_CELLS[E.PATH_CELLS.length - 1]; ctx.fillRect(PAD + last[1] * T, PAD + last[0] * T, T, T);
    // grid lines
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 1;
    for (var c = 0; c <= E.COLS; c++) { ctx.beginPath(); ctx.moveTo(PAD + c * T, PAD); ctx.lineTo(PAD + c * T, PAD + E.ROWS * T); ctx.stroke(); }
    for (var r = 0; r <= E.ROWS; r++) { ctx.beginPath(); ctx.moveTo(PAD, PAD + r * T); ctx.lineTo(PAD + E.COLS * T, PAD + r * T); ctx.stroke(); }
    // build preview: range circle + red tint if illegal
    if (hover && game.wavePhase !== 'won' && game.wavePhase !== 'lost') {
      var hx = PAD + hover.c * T, hy = PAD + hover.r * T, chk = E.canPlace(game, hover.r, hover.c, buildType);
      ctx.fillStyle = chk.ok ? 'rgba(255,255,255,0.25)' : 'rgba(220,40,40,0.3)'; ctx.fillRect(hx, hy, T, T);
      var st = { range: E.TOWERS[buildType].range };
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(hx + T / 2, hy + T / 2, st.range * T, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    // towers + their ranges when hovering one
    s.towers.forEach(function (t) {
      if (hover && hover.r === t.r && hover.c === t.c) { ctx.strokeStyle = 'rgba(79,123,222,0.5)'; ctx.setLineDash([6, 4]); ctx.beginPath(); ctx.arc(PAD + t.c * T + T / 2, PAD + t.r * T + T / 2, t.range * T, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]); }
      drawTower(t);
    });
    // enemies
    game.enemies.forEach(drawEnemy);
    // projectiles
    game.projectiles.forEach(function (p) {
      ctx.fillStyle = p.special === 'splash' ? '#ff7043' : p.special === 'slow' ? '#b3e5fc' : '#fff';
      ctx.beginPath(); ctx.arc(PAD + p.x * T, PAD + p.y * T, p.special === 'splash' ? 5 : 3, 0, Math.PI * 2); ctx.fill();
    });
    // effects
    game.effects.forEach(function (fx) {
      var a = 1 - fx.t / 0.4;
      if (fx.kind === 'hit') { ctx.strokeStyle = 'rgba(255,255,255,' + a + ')'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(PAD + fx.x * T, PAD + fx.y * T, 6 + fx.t * 30, 0, Math.PI * 2); ctx.stroke(); }
      else if (fx.kind === 'boom') { ctx.fillStyle = 'rgba(255,120,60,' + a * 0.6 + ')'; ctx.beginPath(); ctx.arc(PAD + fx.x * T, PAD + fx.y * T, 8 + fx.t * 60, 0, Math.PI * 2); ctx.fill(); }
      else if (fx.kind === 'bolt') { ctx.strokeStyle = 'rgba(200,140,255,' + a + ')'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(PAD + fx.x0 * T, PAD + fx.y0 * T); ctx.lineTo(PAD + fx.x1 * T, PAD + fx.y1 * T); ctx.stroke(); }
    });
    // end overlay
    if (s.phase === 'won' || s.phase === 'lost') {
      ctx.fillStyle = 'rgba(20,30,20,0.7)'; ctx.fillRect(PAD, PAD, E.COLS * T, E.ROWS * T);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 36px system-ui, sans-serif';
      ctx.fillText(s.phase === 'won' ? 'Ridge Held!' : 'Ridge Overrun', PAD + E.COLS * T / 2, PAD + E.ROWS * T / 2 - 8);
      ctx.font = '18px system-ui, sans-serif'; ctx.fillText('score ' + s.score + '   —   press R to restart', PAD + E.COLS * T / 2, PAD + E.ROWS * T / 2 + 26);
    }
    // message toast
    if (messageT > 0) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; roundRect(PAD + 8, PAD + 8, 220, 28, 8); ctx.fill(); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText(message, PAD + 18, PAD + 27); }
    // HUD
    var hud = document.getElementById('hud');
    hud.innerHTML = '<span>Wave <b>' + s.wave + '</b>/12</span><span>Gold <b>' + s.gold + '</b></span><span>Lives <b>' + s.lives + '</b></span><span>Score <b>' + s.score + '</b></span><span>Phase: ' + s.phase + '</span>';
    var waveInfo = document.getElementById('waveinfo');
    var next = E.WAVES[s.wave] ? E.WAVES[s.wave].groups.map(function (g) { return E.ENEMIES[g[0]].name + ' x' + g[1]; }).join(',  ') : '—';
    waveInfo.textContent = s.phase === 'build' ? 'Next wave ' + (s.wave + 1) + ': ' + next : (s.phase === 'spawning' ? 'Wave ' + s.wave + ' in progress' : '—');
    updatePanel();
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
    // inputs: { place: [r,c,type] } | { upgrade: [r,c] } | { sell: [r,c] } | { start_wave: true } | { speed: 1|2 } | { pause: bool }
    //         | { restart: true } | null.  Returns the result of the last building action (or null).
    var out = null;
    if (inputs) {
      if (inputs.restart) { restart(); }
      if (inputs.speed === 1 || inputs.speed === 2) { game.speed = inputs.speed; updateSpeed(); }
      if (typeof inputs.pause === 'boolean') { game.paused = inputs.pause; }
      if (inputs.place && inputs.place.length === 3) { out = E.placeTower(game, inputs.place[0], inputs.place[1], inputs.place[2]); }
      if (inputs.upgrade && inputs.upgrade.length === 2) { out = E.upgradeTower(game, inputs.upgrade[0], inputs.upgrade[1]); }
      if (inputs.sell && inputs.sell.length === 2) { out = E.sellTower(game, inputs.sell[0], inputs.sell[1]); }
      if (inputs.start_wave) { out = E.startWave(game); }
    }
    var n = Math.round((dt || 0) / E.STEP);
    for (var i = 0; i < n; i++) E.step(game, E.STEP);
    return out;
  };
  window.__ENGINE = { COLS: E.COLS, ROWS: E.ROWS, TILE: E.TILE, STEP: E.STEP, PAD: E.PAD, PATH_CELLS: E.PATH_CELLS, TOWERS: E.TOWERS, ENEMIES: E.ENEMIES, WAVES: E.WAVES };

  requestAnimationFrame(frame);
})();
