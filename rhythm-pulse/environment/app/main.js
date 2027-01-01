/* Rhythm Pulse — Canvas 2D front-end for the rhythm engine. Read-only for the task (only engine.js is edited).
 *
 * 480x640 field, four lanes (D F J K). Notes scroll down to the judgement line at y 560; a tap is a 90 px wide
 * rounded tile, a hold is a tile plus a bar down to its end. Judgement text pops above the line. The HUD shows
 * score, combo, HP bar, chart and the calibrated offset. The audio layer synthesises a short click on every
 * press with Web Audio (pitch by lane); it is an OUTPUT only — the judge never reads the audio clock.
 *
 * Keyboard: D F J K hit lanes 0-3, Enter starts, P pause, R restart, [ / ] change offset by -5 ms / +5 ms,
 * 1-3 select a chart on the title screen.
 *
 * Fixed-step simulation: window.__step(dt, inputs) advances exactly dt seconds (whole STEP ticks) and applies
 * discrete actions (press / release) BEFORE advancing, so a given script always produces the same state.
 *   window.__game_state()   -> engine.state(game)
 *   window.__step(dt, {press:lane} | {release:lane} | {start} | {restart, chart?} | {pause:bool} | {offset:sec} | {set:{time,hp,offset}})
 *   window.__ENGINE         -> the engine's tables and helpers (read-only use)
 *   window.__AUTOPILOT(on)  -> true: the page's own loop runs the game (screenshots); false: only __step moves it
 * A press/release returns the engine's judgement {ok, judge, nid, delta}; other inputs return the tick count. */
(function () {
  'use strict';
  var E = window.RhythmEngine;
  var params = new URLSearchParams(location.search);
  var chartParam = params.get('chart');
  var canvas = document.getElementById('game'), ctx = canvas.getContext('2d');
  var W = E.W, H = E.H, STEP = E.STEP;
  var LANES = E.LANES, HIT_Y = E.HIT_Y, SCROLL = E.SCROLL;
  var LANE_W = 100, LANE_X0 = (W - LANES * LANE_W) / 2;   // 40 .. 440
  var LANE_KEYS = ['d', 'f', 'j', 'k'], LANE_COLORS = ['#ef5350', '#ffb74d', '#66bb6a', '#42a5f5'];
  var game, keys = {}, autopilot = false, acc = 0, last = 0, running = false, audio = null;
  var popups = [];   // {text, color, lane, t}

  function restart(chart) { game = E.createGame({ chart: chart || chartParam || 'normal' }); acc = 0; popups = []; }
  restart();

  // ---- audio (output only) ----
  function beep(lane) {
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain(), f = [523.25, 659.25, 783.99, 1046.5][lane];
      o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.18, audio.currentTime + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.12);
      o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + 0.13);
    } catch (e) { /* no audio device: the game is unaffected */ }
  }
  function doPress(lane) { var r = E.press(game, lane); if (r.ok && r.judge && r.judge !== 'ghost') popups.push({ text: r.judge.toUpperCase(), color: r.judge === 'perfect' ? '#ffd54f' : r.judge === 'great' ? '#4fc3f7' : '#81c784', lane: lane, t: game.time }); else if (r.ok) popups.push({ text: '...', color: '#78909c', lane: lane, t: game.time }); if (r.ok) beep(lane); return r; }
  function doRelease(lane) { var r = E.release(game, lane); if (r.ok && r.judge === 'break') popups.push({ text: 'BREAK', color: '#ef5350', lane: lane, t: game.time }); return r; }

  // Advance exactly dt seconds (whole ticks). Actions run before the ticks.
  function advance(dt, inputs) {
    var result = null;
    inputs = inputs || {};
    if (inputs.restart) { restart(inputs.chart); return 0; }
    if (inputs.start) E.start(game);
    if (typeof inputs.pause === 'boolean') E.setPaused(game, inputs.pause);
    if (typeof inputs.offset === 'number') E.setOffset(game, inputs.offset);
    if (inputs.chart && game.status === 'ready') restart(inputs.chart);
    if (inputs.set) { var s = inputs.set; if (typeof s.time === 'number') { game.time = Math.round(s.time / STEP) * STEP; game.tick = Math.round(game.time / STEP); game.next = 0; } if (typeof s.hp === 'number') game.hp = s.hp; if (typeof s.offset === 'number') E.setOffset(game, s.offset); if (s.releaseAll) { for (var l = 0; l < LANES; l++) if (game.lanes[l]) E.release(game, l); } }
    if (typeof inputs.press === 'number') result = doPress(inputs.press);
    if (typeof inputs.release === 'number') result = doRelease(inputs.release);
    var n = 0, ticks = Math.round(dt / STEP);
    for (var i = 0; i < ticks; i++) { E.step(game, STEP); n++; }
    return result || n;
  }

  // ---- drawing ----
  function rrect(x, y, w, h, r) { r = Math.min(r, h / 2, w / 2); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath(); }
  function laneX(l) { return LANE_X0 + l * LANE_W; }
  function draw() {
    ctx.fillStyle = '#101418'; ctx.fillRect(0, 0, W, H);
    // lanes
    for (var l = 0; l < LANES; l++) {
      ctx.fillStyle = game.lanes[l] ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.02)'; ctx.fillRect(laneX(l), 0, LANE_W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(laneX(l), 0, 1, H);
    }
    // beat lines (every beat; stronger every 4)
    var spb = 60 / game.bpm, firstBeat = Math.ceil(game.time / spb), lastBeat = Math.floor((game.time + (HIT_Y) / SCROLL) / spb);
    for (var b = firstBeat; b <= lastBeat; b++) { if (b < 0) continue; var y = HIT_Y - (b * spb - game.time) * SCROLL; ctx.fillStyle = b % 4 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.05)'; ctx.fillRect(LANE_X0, y, LANES * LANE_W, b % 4 === 0 ? 2 : 1); }
    // notes
    for (var i = 0; i < game.notes.length; i++) {
      var n = game.notes[i]; if (n.headJudge && !(n.type === 'hold' && n.holding)) continue;
      var ny = HIT_Y - (n.t + game.offset - game.time) * SCROLL; if (ny < -200 || (n.type !== 'hold' && ny > HIT_Y + 60)) continue;
      var x = laneX(n.lane) + 10, col = LANE_COLORS[n.lane];
      if (n.type === 'hold') {
        var ey = HIT_Y - (n.end + game.offset - game.time) * SCROLL, top = Math.min(ny, ey), bot = Math.max(ny, HIT_Y);
        if (n.headJudge) { top = Math.min(ey, HIT_Y); ny = HIT_Y; }
        if (bot > top) { ctx.fillStyle = col; ctx.globalAlpha = n.broken ? 0.25 : 0.55; ctx.fillRect(x + 22, Math.max(0, top), LANE_W - 64, bot - Math.max(0, top)); ctx.globalAlpha = 1; }
        if (!n.headJudge || !n.holding) { ctx.fillStyle = col; ctx.fillRect(x + 22, Math.max(0, ey) - 6, LANE_W - 64, 12); }
      }
      if (!n.headJudge) { ctx.fillStyle = col; rrect(x, ny - 16, LANE_W - 20, 32, 8); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.25)'; rrect(x + 6, ny - 10, LANE_W - 32, 8, 4); ctx.fill(); }
      else if (n.type === 'hold' && n.holding) { ctx.fillStyle = col; rrect(x, HIT_Y - 16, LANE_W - 20, 32, 8); ctx.fill(); }
    }
    // judgement line + receptors
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(LANE_X0, HIT_Y - 2, LANES * LANE_W, 4);
    for (var k = 0; k < LANES; k++) { ctx.fillStyle = LANE_COLORS[k]; ctx.globalAlpha = game.lanes[k] ? 0.35 : 0.22; rrect(laneX(k) + 10, HIT_Y - 30, LANE_W - 20, 60, 10); ctx.fill(); ctx.strokeStyle = LANE_COLORS[k]; ctx.lineWidth = 2; ctx.globalAlpha = game.lanes[k] ? 1 : 0.6; ctx.stroke(); ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(LANE_KEYS[k].toUpperCase(), laneX(k) + LANE_W / 2, HIT_Y + 50); }
    // popups
    popups = popups.filter(function (p) { return game.time - p.t < 0.6; });
    for (var q = 0; q < popups.length; q++) { var p = popups[q], a = 1 - (game.time - p.t) / 0.6; ctx.globalAlpha = a; ctx.fillStyle = p.color; ctx.font = 'bold 18px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(p.text, laneX(p.lane) + LANE_W / 2, HIT_Y - 70 - (game.time - p.t) * 40); ctx.globalAlpha = 1; }
    // HUD
    ctx.textAlign = 'left'; ctx.fillStyle = '#eceff1'; ctx.font = 'bold 22px system-ui, sans-serif'; ctx.fillText(String(game.score).padStart(7, '0'), 14, 30);
    ctx.textAlign = 'right'; ctx.fillStyle = game.combo >= 10 ? '#ffd54f' : '#90a4ae'; ctx.font = 'bold 20px system-ui, sans-serif'; ctx.fillText(game.combo + ' combo', W - 14, 30);
    ctx.textAlign = 'left'; ctx.fillStyle = '#78909c'; ctx.font = '12px system-ui, sans-serif'; ctx.fillText(E.CHARTS[game.chart].name + ' · ' + game.bpm + ' BPM · x' + E.mult(game).toFixed(1), 14, 50);
    ctx.fillText('offset ' + (game.offset >= 0 ? '+' : '') + Math.round(game.offset * 1000) + ' ms  [ / ]', 14, 66);
    // HP bar
    ctx.fillStyle = '#263238'; ctx.fillRect(14, 74, 120, 8); ctx.fillStyle = game.hp > 30 ? '#66bb6a' : '#ef5350'; ctx.fillRect(14, 74, 120 * Math.max(0, game.hp) / 100, 8);
    if (game.status === 'ready') { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, H / 2 - 70, W, 140); ctx.fillStyle = '#eceff1'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('RHYTHM PULSE', W / 2, H / 2 - 20); ctx.font = '14px system-ui, sans-serif'; ctx.fillStyle = '#b0bec5'; ctx.fillText('D F J K · Enter to start · 1-3 chart · [ ] offset', W / 2, H / 2 + 14); }
    if (game.status === 'clear' || game.status === 'over') { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(0, H / 2 - 70, W, 140); ctx.fillStyle = game.status === 'clear' ? '#ffd54f' : '#ef5350'; ctx.font = 'bold 28px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(game.status === 'clear' ? 'CLEAR' : 'FAILED', W / 2, H / 2 - 20); ctx.fillStyle = '#eceff1'; ctx.font = '16px system-ui, sans-serif'; ctx.fillText(game.score + ' · max combo ' + game.maxCombo + ' · R to retry', W / 2, H / 2 + 14); }
    if (game.paused) { ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#eceff1'; ctx.font = 'bold 24px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('PAUSED', W / 2, H / 2); }
  }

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
    if (game.status === 'ready' && k >= '1' && k <= '3') { restart(E.CHART_ORDER[+k - 1]); return; }
    if (k === '[') { E.setOffset(game, game.offset - E.OFFSET_STEP); return; }
    if (k === ']') { E.setOffset(game, game.offset + E.OFFSET_STEP); return; }
    var lane = LANE_KEYS.indexOf(k); if (lane >= 0 && !keys[k]) { keys[k] = true; doPress(lane); }
  });
  window.addEventListener('keyup', function (ev) { var k = ev.key.toLowerCase(); keys[k] = false; var lane = LANE_KEYS.indexOf(k); if (lane >= 0) doRelease(lane); });

  // ---- verifier hooks ----
  window.__game_state = function () { return E.state(game); };
  window.__step = function (dt, inputs) { return advance(dt, inputs || {}); };
  window.__ENGINE = E;
  window.__AUTOPILOT = function (on) { autopilot = !!on; running = !!on; };
  requestAnimationFrame(frame);
})();
