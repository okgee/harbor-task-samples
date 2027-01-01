/* Orchard Lines — renderer and input. Draws the engine state on Canvas 2D and feeds
 * pointer / keyboard input to the engine. Exposes window.__game_state() and window.__step(dt, inputs)
 * so an automated verifier can drive the same game a person plays. No libraries. */
(function () {
  'use strict';
  var E = window.OrchardEngine;
  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var TILE = 64, PAD = 16, BOARD_PX = E.SIZE * TILE;
  canvas.width = PAD * 2 + BOARD_PX; canvas.height = PAD * 2 + BOARD_PX;

  // fruit palette — six hues far apart on the wheel, each with a darker rim (brief.md V1)
  var FRUIT = [
    { name: 'apple',  fill: '#e5484d', rim: '#a52a2a', leaf: '#3e9b4f' },
    { name: 'lemon',  fill: '#f5c542', rim: '#b88a0b', leaf: '#3e9b4f' },
    { name: 'lime',   fill: '#7cc243', rim: '#4b8421', leaf: '#2d6a1a' },
    { name: 'blueberry', fill: '#4f7bde', rim: '#2b4ea6', leaf: '#3e9b4f' },
    { name: 'plum',   fill: '#9a5bd6', rim: '#5e2f92', leaf: '#3e9b4f' },
    { name: 'peach',  fill: '#f2915a', rim: '#b85a23', leaf: '#3e9b4f' }
  ];

  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260101', 10);
  var level = parseInt(params.get('level') || '1', 10);
  var game = E.createGame({ seed: seed, level: level });
  var selected = null, hover = null, selRect = null, animations = [];

  function cellAt(px, py) {
    var x = px - PAD, y = py - PAD;
    if (x < 0 || y < 0 || x >= BOARD_PX || y >= BOARD_PX) return null;
    return { r: Math.floor(y / TILE), c: Math.floor(x / TILE) };
  }

  function pushAnimations(events) {
    // events: [{cells, chain, gained}] — store for the renderer's pop/fall flourish; the engine has already applied them
    animations = events.map(function (ev) { return { cells: ev.cells, chain: ev.chain, t: 0, gained: ev.gained }; });
  }

  function onDown(e) {
    var rect = canvas.getBoundingClientRect();
    var px = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left, py = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
    var cell = cellAt(px, py);
    if (!cell) return;
    if (selected && Math.abs(selected.r - cell.r) + Math.abs(selected.c - cell.c) === 1) {
      var res = game.swap(selected.r, selected.c, cell.r, cell.c);
      if (res.ok) pushAnimations(res.events || []);
      selected = null;
    } else {
      selected = (selected && selected.r === cell.r && selected.c === cell.c) ? null : cell;
    }
    e.preventDefault();
  }
  function onMove(e) {
    var rect = canvas.getBoundingClientRect();
    var px = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left, py = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
    hover = cellAt(px, py);
  }
  canvas.addEventListener('mousedown', onDown); canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('touchstart', onDown, { passive: false }); canvas.addEventListener('touchmove', onMove, { passive: false });

  // keyboard: arrows move the cursor, space selects / swaps (R17)
  var cursor = { r: 0, c: 0 };
  function onKey(e) {
    var k = e.key;
    if (k === 'ArrowUp') cursor.r = Math.max(0, cursor.r - 1);
    else if (k === 'ArrowDown') cursor.r = Math.min(E.SIZE - 1, cursor.r + 1);
    else if (k === 'ArrowLeft') cursor.c = Math.max(0, cursor.c - 1);
    else if (k === 'ArrowRight') cursor.c = Math.min(E.SIZE - 1, cursor.c + 1);
    else if (k === ' ' || k === 'Enter') {
      if (selected) { game.swap(selected.r, selected.c, cursor.r, cursor.c); selected = null; }
      else selected = { r: cursor.r, c: cursor.c };
    } else if (k === 'r' || k === 'R') { restart(); }
    e.preventDefault();
  }
  window.addEventListener('keydown', onKey);

  function restart() { game = E.createGame({ seed: seed, level: level }); selected = null; animations = []; }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawFruit(x, y, kind, scale, alpha) {
    var f = FRUIT[kind], cx = x + TILE / 2, cy = y + TILE / 2, R = TILE * 0.34 * scale;
    ctx.save(); ctx.globalAlpha = alpha;
    ctx.fillStyle = f.rim; ctx.beginPath(); ctx.arc(cx + 2, cy + 3, R + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = f.fill; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
    // highlight
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(cx - R * 0.35, cy - R * 0.4, R * 0.3, 0, Math.PI * 2); ctx.fill();
    // leaf (a small green ellipse at the top-right)
    ctx.fillStyle = f.leaf; ctx.beginPath(); ctx.ellipse(cx + R * 0.45, cy - R * 0.95, R * 0.42, R * 0.2, -0.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function draw() {
    var s = game.state();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // frame (V2)
    ctx.fillStyle = '#fff7e6'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#6b4423'; roundRect(PAD - 8, PAD - 8, BOARD_PX + 16, BOARD_PX + 16, 12); ctx.fill();
    // cells
    for (var r = 0; r < E.SIZE; r++) for (var c = 0; c < E.SIZE; c++) {
      var x = PAD + c * TILE, y = PAD + r * TILE;
      ctx.fillStyle = (r + c) % 2 ? '#f3e2bf' : '#faf0d8'; ctx.fillRect(x, y, TILE, TILE);
    }
    // hint (R14): a pulsing ring around the two tiles
    if (s.hint) {
      var pulse = 0.5 + 0.5 * Math.sin(s.time * 8);
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255, 196, 0,' + (0.55 + 0.45 * pulse) + ')';
      [ [s.hint.r1, s.hint.c1], [s.hint.r2, s.hint.c2] ].forEach(function (p) { roundRect(PAD + p[1] * TILE + 3, PAD + p[0] * TILE + 3, TILE - 6, TILE - 6, 10); ctx.stroke(); });
    }
    // hover + selection
    if (hover && !selected) { ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; roundRect(PAD + hover.c * TILE + 2, PAD + hover.r * TILE + 2, TILE - 4, TILE - 4, 10); ctx.stroke(); }
    if (selected) { ctx.lineWidth = 4; ctx.strokeStyle = '#ffd400'; roundRect(PAD + selected.c * TILE + 2, PAD + selected.r * TILE + 2, TILE - 4, TILE - 4, 10); ctx.stroke(); }
    // keyboard cursor
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; roundRect(PAD + cursor.c * TILE + 4, PAD + cursor.r * TILE + 4, TILE - 8, TILE - 8, 8); ctx.stroke();
    // tiles (pop animation: shrink cells that were just matched for 0.15 s)
    var pop = {};
    animations.forEach(function (a) { if (a.t < 0.15) a.cells.forEach(function (cl) { pop[cl.r + ',' + cl.c] = 1 - a.t / 0.15; }); });
    for (var rr = 0; rr < E.SIZE; rr++) for (var cc = 0; cc < E.SIZE; cc++) {
      var k = s.board[rr][cc]; if (k === undefined || k === null) continue;
      var sc = pop[rr + ',' + cc] !== undefined ? 1 + 0.25 * pop[rr + ',' + cc] : 1;
      drawFruit(PAD + cc * TILE, PAD + rr * TILE, k, sc, 1);
    }
    // floating "+gained" labels
    animations.forEach(function (a) {
      if (a.t < 0.6) {
        var mid = a.cells[Math.floor(a.cells.length / 2)];
        ctx.font = 'bold 22px system-ui, sans-serif'; ctx.fillStyle = 'rgba(40, 90, 30,' + (1 - a.t / 0.6) + ')'; ctx.textAlign = 'center';
        ctx.fillText('+' + a.gained + (a.chain > 1 ? '  x' + a.chain : ''), PAD + mid.c * TILE + TILE / 2, PAD + mid.r * TILE + TILE / 2 - a.t * 40);
      }
    });
    // end-of-level overlay (R15/R16)
    if (s.status !== 'playing') {
      ctx.fillStyle = 'rgba(20, 30, 20, 0.72)'; ctx.fillRect(PAD, PAD, BOARD_PX, BOARD_PX);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.fillText(s.status === 'clear' ? 'Level Clear!' : 'Out of Moves', PAD + BOARD_PX / 2, PAD + BOARD_PX / 2 - 10);
      ctx.font = '20px system-ui, sans-serif'; ctx.fillText(s.score + ' / ' + s.target + '   —   press R to replay', PAD + BOARD_PX / 2, PAD + BOARD_PX / 2 + 30);
    }
    // HUD (V3)
    var hud = document.getElementById('hud');
    hud.innerHTML = '<span>Level ' + s.level + '</span><span>Score <b>' + s.score + '</b> / ' + s.target + '</span><span>Moves <b>' + s.movesLeft + '</b></span>' +
      '<span>Status: ' + s.status + '</span>' + (s.shuffles ? '<span>Shuffles ' + s.shuffles + '</span>' : '');
  }

  var last = performance.now(), acc = 0;
  function frame(now) {
    var dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt;
    // window.__AUTOPILOT (set by the verifier): the real-time loop stops advancing the simulation so
    // that only window.__step(dt) moves the clock; rendering continues. Do not remove.
    if (!window.__AUTOPILOT) { while (acc >= E.STEP) { game.step(E.STEP); acc -= E.STEP; } } else acc = 0;
    animations.forEach(function (a) { a.t += dt; }); animations = animations.filter(function (a) { return a.t < 0.6; });
    draw();
    requestAnimationFrame(frame);
  }

  // ---- verifier interface ----
  window.__game_state = function () { return game.state(); };
  window.__step = function (dt, inputs) {
    // inputs: { swap: [r1,c1,r2,c2] } | { restart: true } | null. Returns the last swap result.
    var out = null;
    if (inputs && inputs.restart) { restart(); }
    if (inputs && inputs.swap && inputs.swap.length === 4) { out = game.swap(inputs.swap[0], inputs.swap[1], inputs.swap[2], inputs.swap[3]); }
    var n = Math.round((dt || 0) / E.STEP);
    for (var i = 0; i < n; i++) game.step(E.STEP);
    return out;
  };
  window.__LEVELS = E.LEVELS;
  window.__ENGINE = { SIZE: E.SIZE, KINDS: E.KINDS, STEP: E.STEP };

  requestAnimationFrame(frame);
})();
