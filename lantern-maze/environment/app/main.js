/* Lantern Maze — Canvas 2D front-end for the maze engine. Read-only for the task (only engine.js is edited).
 *
 * 480x640 field. The maze is drawn at CELL px per grid cell from the origin (OX, OY); the player is a disc that
 * slides between cells while a move is in progress. Only cells inside the lantern's line-of-sight are drawn at
 * full brightness; the rest is dark (the HUD always shows energy, steps, keys and hammers). Pressing H shows the
 * engine's hint as an arrow on the player's cell. The audio layer synthesises a short click on pick-ups and on
 * a rejected move with Web Audio; it is an OUTPUT only.
 *
 * Keyboard: arrow keys / WASD move (one cell per press), Enter starts, P pause, R restart, H hint, 1-3 select a
 * level on the title screen.
 *
 * Fixed-step simulation: window.__step(dt, inputs) advances exactly dt seconds (whole STEP ticks) and applies
 * discrete actions (move) BEFORE advancing, so a given script always produces the same state.
 *   window.__game_state()   -> engine.state(game)
 *   window.__step(dt, {move:dir} | {start} | {restart, level?} | {pause:bool} | {level} | {set:{x, y, energy, lantern, keys?, hammers?}} | {hint:true})
 *                              dir = 0..3 or 'up' | 'right' | 'down' | 'left'; returns the move result {ok, why?,
 *                              breaks?, opens?} or {ok:true, hint:{dir,len,target}} for {hint:true}; otherwise the tick count
 *   window.__ENGINE         -> the engine's tables and helpers (read-only use)
 *   window.__AUTOPILOT(on)  -> true: the page's own loop runs real key presses (screenshots); false: only __step moves it
 * A move result is the engine's {ok:true, breaks, opens} or {ok:false, why}. */
(function () {
  'use strict';
  var E = window.MazeEngine;
  var params = new URLSearchParams(location.search);
  var levelParam = params.get('level');
  var canvas = document.getElementById('game'), ctx = canvas.getContext('2d');
  var W = E.W, H = E.H, STEP = E.STEP, CELL = E.CELL, OX = E.OX, OY = E.OY;
  var game, autopilot = false, acc = 0, last = 0, running = false, audio = null, hintArrow = null, popups = [];
  var DIR_KEYS = { arrowup: 0, w: 0, arrowright: 1, d: 1, arrowdown: 2, s: 2, arrowleft: 3, a: 3 };
  var KEY_COLORS = { a: '#ffd54f', b: '#4fc3f7', c: '#81c784', d: '#f48fb1' };

  function restart(level) { game = E.createGame({ level: level || levelParam || 'normal' }); hintArrow = null; popups = []; }
  restart();

  function beep(freq, dur) {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'square'; o.frequency.value = freq; g.gain.setValueAtTime(0.0001, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.08, audio.currentTime + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + dur + 0.01);
    } catch (e) { /* no audio device: the game is unaffected */ }
  }
  function pop(text, color) { popups.push({ text: text, color: color, t: game.tick }); }
  function doMove(dir) {
    var before = { picks: game.picks, broken: game.broken, opened: game.opened, rej: game.rejected };
    var r = E.move(game, dir);
    if (r.ok) { beep(660, 0.04); if (game.broken > before.broken) { pop('CRACK', '#ff8a65'); beep(180, 0.12); } if (game.opened > before.opened) { pop('OPEN', '#80cbc4'); beep(880, 0.1); } }
    else if (r.why === 'locked') { pop('LOCKED', '#ef9a9a'); beep(140, 0.1); }
    else if (r.why === 'cracked') { pop('NEED HAMMER', '#ffcc80'); beep(140, 0.1); }
    else if (r.why === 'wall') beep(120, 0.03);
    return r;
  }

  function advance(dt, inputs) {
    var result = null;
    inputs = inputs || {};
    if (inputs.restart) { restart(inputs.level); return 0; }
    if (inputs.start) E.start(game);
    if (typeof inputs.pause === 'boolean') E.setPaused(game, inputs.pause);
    if (inputs.level && game.status === 'ready') restart(inputs.level);
    if (inputs.set) {
      var s = inputs.set;
      if (typeof s.x === 'number' && typeof s.y === 'number') { game.x = s.x; game.y = s.y; game.move = null; }
      if (typeof s.energy === 'number') game.energy = s.energy;
      if (typeof s.lantern === 'number') game.lantern = s.lantern;
      if (typeof s.hammers === 'number') game.hammers = s.hammers;
      if (s.keys) for (var k in s.keys) if (k in game.keys) game.keys[k] = !!s.keys[k];
      if (s.cancelMove) game.move = null;
    }
    if (inputs.hint) { var h = E.hint(game); hintArrow = h ? { dir: h.dir, t: game.tick } : null; result = { ok: true, hint: h }; }
    if (inputs.move !== undefined) result = doMove(inputs.move);
    var n = 0, ticks = Math.round(dt / STEP);
    for (var i = 0; i < ticks; i++) { if (E.step(game, STEP)) n++; }
    // picks that landed during the ticks
    for (var q = 0; q < game.events.length; q++) { var e = game.events[q]; if (e.kind === 'pick' && e.tick > game.tick - ticks) { pop(e.t === 'key' ? 'KEY ' + e.k.toUpperCase() : 'HAMMER', e.t === 'key' ? KEY_COLORS[e.k] : '#b0bec5'); beep(990, 0.08); } }
    return result || n;
  }

  // ---- drawing ----
  function cellRect(x, y) { return [OX + x * CELL, OY + y * CELL]; }
  function draw() {
    ctx.fillStyle = '#0b0e12'; ctx.fillRect(0, 0, W, H);
    var gw = game.grid[0].length, gh = game.grid.length;
    var scale = Math.min(1, (W - 2 * OX) / (gw * CELL), (H - OY - 40) / (gh * CELL));
    ctx.save(); ctx.translate(OX, OY); ctx.scale(scale, scale);
    var vis = {}; var vl = E.visible(game); for (var v = 0; v < vl.length; v++) vis[vl[v][0] + ',' + vl[v][1]] = true;
    var fx = game.move ? game.x + game.move.dx * (game.move.t / E.MOVE_TICKS) : game.x, fy = game.move ? game.y + game.move.dy * (game.move.t / E.MOVE_TICKS) : game.y;
    for (var y = 0; y < gh; y++) for (var x = 0; x < gw; x++) {
      var c = game.grid[y][x], px = x * CELL, py = y * CELL, d = Math.max(Math.abs(x - fx), Math.abs(y - fy)), lit = vis[x + ',' + y];
      if (!lit) { ctx.fillStyle = '#0b0e12'; ctx.fillRect(px, py, CELL, CELL); continue; }
      var fade = Math.max(0.25, 1 - Math.max(0, d - 1) * 0.18);
      if (c === E.WALL) { ctx.fillStyle = shade('#3a4654', fade); ctx.fillRect(px, py, CELL, CELL); ctx.fillStyle = shade('#2a3340', fade); ctx.fillRect(px + 2, py + 2, CELL - 4, CELL - 4); }
      else {
        ctx.fillStyle = shade('#151b22', fade); ctx.fillRect(px, py, CELL, CELL);
        ctx.fillStyle = shade('#1d2530', fade); ctx.fillRect(px, py, CELL, 1); ctx.fillRect(px, py, 1, CELL);
        if (c === E.CRACK) { ctx.fillStyle = shade('#3a4654', fade); ctx.fillRect(px + 4, py + 4, CELL - 8, CELL - 8); ctx.strokeStyle = shade('#8d6e63', fade); ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(px + 8, py + 6); ctx.lineTo(px + 20, py + 16); ctx.lineTo(px + 12, py + 26); ctx.stroke(); }
        if (c === E.EXIT) { ctx.fillStyle = shade('#4fc3f7', fade); ctx.fillRect(px + 6, py + 6, CELL - 12, CELL - 12); ctx.fillStyle = shade('#0b0e12', fade); ctx.font = 'bold ' + Math.round(CELL * 0.5) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('E', px + CELL / 2, py + CELL / 2 + 1); }
        if (c >= 'a' && c <= 'd') { ctx.fillStyle = shade(KEY_COLORS[c], fade); ctx.beginPath(); ctx.arc(px + CELL / 2 - 4, py + CELL / 2, 5, 0, Math.PI * 2); ctx.fill(); ctx.fillRect(px + CELL / 2 - 1, py + CELL / 2 - 1, 10, 3); ctx.fillRect(px + CELL / 2 + 6, py + CELL / 2 - 1, 3, 6); }
        if (c === 'h') { ctx.fillStyle = shade('#b0bec5', fade); ctx.fillRect(px + CELL / 2 - 2, py + 8, 4, 16); ctx.fillStyle = shade('#78909c', fade); ctx.fillRect(px + CELL / 2 - 7, py + 6, 14, 6); }
        if (c >= 'A' && c <= 'D') { var kc = c.toLowerCase(); ctx.fillStyle = shade(game.keys[kc] ? '#263238' : KEY_COLORS[kc], fade); ctx.fillRect(px + 6, py + 4, CELL - 12, CELL - 8); ctx.fillStyle = shade('#0b0e12', fade); ctx.font = 'bold ' + Math.round(CELL * 0.45) + 'px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(c, px + CELL / 2, py + CELL / 2 + 1); }
      }
    }
    // start marker
    ctx.strokeStyle = shade('#90a4ae', 0.6); ctx.lineWidth = 2; ctx.strokeRect(game.start[0] * CELL + 6, game.start[1] * CELL + 6, CELL - 12, CELL - 12);
    // player
    var ppx = (fx + 0.5) * CELL, ppy = (fy + 0.5) * CELL;
    var glow = ctx.createRadialGradient(ppx, ppy, 4, ppx, ppy, CELL * (game.lantern + 0.5)); glow.addColorStop(0, 'rgba(255,213,79,0.35)'); glow.addColorStop(1, 'rgba(255,213,79,0)'); ctx.fillStyle = glow; ctx.fillRect(0, 0, gw * CELL, gh * CELL);
    ctx.fillStyle = '#ffd54f'; ctx.beginPath(); ctx.arc(ppx, ppy, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff8e1'; ctx.beginPath(); ctx.arc(ppx - 3, ppy - 3, 3, 0, Math.PI * 2); ctx.fill();
    // hint arrow
    if (hintArrow && game.tick - hintArrow.t < 120) { var a = hintArrow.dir; ctx.fillStyle = '#ffd54f'; ctx.font = 'bold 22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(['↑', '→', '↓', '←'][a], ppx, ppy - 20); }
    ctx.restore();
    // popups
    popups = popups.filter(function (p) { return game.tick - p.t < 45; });
    for (var i = 0; i < popups.length; i++) { var p = popups[i], al = 1 - (game.tick - p.t) / 45; ctx.globalAlpha = al; ctx.fillStyle = p.color; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.fillText(p.text, W / 2, OY - 10 - (game.tick - p.t) * 0.3); ctx.globalAlpha = 1; }
    // HUD
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left'; ctx.fillStyle = '#eceff1'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.fillText(game.name.toUpperCase(), 14, 28);
    ctx.font = '12px system-ui, sans-serif'; ctx.fillStyle = '#78909c'; ctx.fillText(['', 'I', 'II', 'III'][E.LEVEL_ORDER.indexOf(game.level) + 1] + ' · seed ' + game.seed + ' · steps ' + game.steps, 14, 46);
    // energy bar
    ctx.fillStyle = '#263238'; ctx.fillRect(14, 56, 120, 10);
    ctx.fillStyle = game.energy > 15 ? '#66bb6a' : game.energy > 5 ? '#ffb74d' : '#ef5350'; ctx.fillRect(14, 56, 120 * Math.max(0, game.energy) / E.ENERGY_START, 10);
    ctx.fillStyle = '#90a4ae'; ctx.font = '11px system-ui, sans-serif'; ctx.fillText('energy ' + game.energy, 140, 65);
    // keys + hammers + lantern
    var kx = W - 14; ctx.textAlign = 'right';
    var held = Object.keys(game.keys).filter(function (k) { return game.keys[k]; });
    ctx.fillStyle = '#90a4ae'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText('lantern ' + game.lantern + '  hammer x' + game.hammers + (held.length ? '  keys ' + held.join('').toUpperCase() : ''), kx, 28);
    ctx.textAlign = 'right'; ctx.fillStyle = game.status === 'playing' ? '#90a4ae' : '#eceff1'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText('H hint', kx, 46);
    // overlays
    if (game.status === 'ready') { ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, H / 2 - 80, W, 160); ctx.fillStyle = '#ffd54f'; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('LANTERN MAZE', W / 2, H / 2 - 28); ctx.fillStyle = '#eceff1'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText(game.name + ' · find the keys, open the doors, reach E', W / 2, H / 2 + 4); ctx.fillStyle = '#b0bec5'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText('arrows / WASD move · Enter start · H hint · P pause · R restart · 1-3 level', W / 2, H / 2 + 28); }
    if (game.status === 'won' || game.status === 'lost') { ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.fillRect(0, H / 2 - 80, W, 160); ctx.fillStyle = game.status === 'won' ? '#ffd54f' : '#ef5350'; ctx.font = 'bold 30px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(game.status === 'won' ? 'ESCAPED' : 'LOST IN THE DARK', W / 2, H / 2 - 20); ctx.fillStyle = '#eceff1'; ctx.font = '14px system-ui, sans-serif'; ctx.fillText((game.status === 'won' ? 'energy ' + game.energy + ' left · ' : '') + game.steps + ' steps · ' + game.broken + ' walls broken · R to retry', W / 2, H / 2 + 10); }
    if (game.paused) { ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#eceff1'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('PAUSED', W / 2, H / 2); }
  }
  function shade(hex, f) { var n = parseInt(hex.slice(1), 16), r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f); return 'rgb(' + r + ',' + g + ',' + b + ')'; }

  function frame(ts) {
    if (!last) last = ts;
    var dt = Math.min(0.1, (ts - last) / 1000); last = ts;
    if (running && !game.paused && game.status === 'playing') { acc += dt; while (acc >= STEP) { E.step(game, STEP); acc -= STEP; } }
    draw(); requestAnimationFrame(frame);
  }
  window.addEventListener('keydown', function (ev) {
    var k = ev.key.toLowerCase();
    if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) ev.preventDefault();
    if (ev.repeat) return;
    if (game.status === 'ready' && k === 'enter') { E.start(game); running = true; return; }
    if (k === 'r') { restart(); return; }
    if (k === 'p') { E.setPaused(game, !game.paused); return; }
    if (k === 'h') { var h = E.hint(game); hintArrow = h ? { dir: h.dir, t: game.tick } : null; return; }
    if (game.status === 'ready' && k >= '1' && k <= '3') { restart(E.LEVEL_ORDER[+k - 1]); return; }
    var d = DIR_KEYS[k]; if (d !== undefined) { running = true; doMove(d); }
  });

  // ---- verifier hooks ----
  window.__game_state = function () { return E.state(game); };
  window.__step = function (dt, inputs) { return advance(dt, inputs || {}); };
  window.__ENGINE = E;
  window.__AUTOPILOT = function (on) { autopilot = !!on; running = !!on; };
  requestAnimationFrame(frame);
})();
