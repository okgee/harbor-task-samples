/* Garden Duel — Canvas 2D front-end for the card duel engine. Read-only for the task (only engine.js is edited).
 *
 * Layout (640x480): enemy hero top-left, enemy board row, player board row, player hero bottom-left, hand along
 * the bottom. Cards are drawn in code (no images). Mouse: click a card to pick it up, click a target (or the
 * board for a unit) to play; click a ready unit then an enemy target to attack. Keyboard: 1-9 pick a card,
 * Esc cancel, Enter / Space end turn, R restart.
 *
 * Verifier hooks: window.__game_state(), window.__act(action), window.__ENGINE. All actions are synchronous
 * and deterministic; the AI turn runs inside the same __act({end:true}) call. */
(function () {
  'use strict';
  var E = window.DuelEngine;
  var params = new URLSearchParams(location.search);
  var seed = parseInt(params.get('seed') || '20260102', 10);
  var canvas = document.getElementById('game'), ctx = canvas.getContext('2d'), hud = document.getElementById('hud');
  var W = 640, H = 480;
  var game, selected = null, targeting = null, message = '', messageT = 0, animT = 0;

  function restart() { game = E.createGame({ seed: seed }); selected = null; targeting = null; message = ''; }
  restart();

  function say(s) { message = s; messageT = 1.6; }
  function cardRect(i, n) { var cw = 64, ch = 88, gap = 6, total = n * cw + (n - 1) * gap, x0 = (W - total) / 2; return { x: x0 + i * (cw + gap), y: H - ch - 6, w: cw, h: ch }; }
  function unitRect(side, i, n) { var uw = 56, uh = 72, gap = 10, total = n * uw + (n - 1) * gap, x0 = (W - total) / 2 + 60; return { x: x0 + i * (uw + gap), y: side === 'ai' ? 62 : 262, w: uw, h: uh }; }
  function heroRect(side) { return { x: 16, y: side === 'ai' ? 62 : 262, w: 76, h: 72 }; }
  function inRect(px, py, r) { return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h; }
  function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r); ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h); ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r); ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath(); }

  var CARD_COLORS = { unit: '#2e5d34', spell: '#5b3d8a' };
  var TYPE_LABEL = { unit: 'Unit', spell: 'Spell' };

  function drawCard(c, r, opts) {
    opts = opts || {};
    var affordable = opts.affordable !== false;
    ctx.save(); if (opts.lift) ctx.translate(0, -14);
    rrect(r.x, r.y, r.w, r.h, 6); ctx.fillStyle = CARD_COLORS[c.type] || '#333'; ctx.fill();
    ctx.strokeStyle = opts.selected ? '#ffd54f' : (affordable ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)'); ctx.lineWidth = opts.selected ? 3 : 1; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 10px system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText(c.name.slice(0, 11), r.x + 6, r.y + 14);
    ctx.fillStyle = '#90caf9'; ctx.beginPath(); ctx.arc(r.x + r.w - 10, r.y + 10, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0b1a2a'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(String(c.cost), r.x + r.w - 10, r.y + 14);
    // art box
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(r.x + 6, r.y + 20, r.w - 12, 32);
    ctx.fillStyle = '#cfe8cf'; ctx.font = '9px system-ui, sans-serif'; ctx.fillText(TYPE_LABEL[c.type], r.x + r.w / 2, r.y + 40);
    if (c.taunt) { ctx.fillStyle = '#ffd54f'; ctx.fillText('Taunt', r.x + r.w / 2, r.y + 50); }
    if (c.charge) { ctx.fillStyle = '#ff8a65'; ctx.fillText('Charge', r.x + r.w / 2, r.y + 50); }
    if (c.type === 'unit') { ctx.font = 'bold 12px system-ui, sans-serif'; ctx.fillStyle = '#ffcc80'; ctx.textAlign = 'left'; ctx.fillText(String(c.atk), r.x + 8, r.y + r.h - 8); ctx.fillStyle = '#ef9a9a'; ctx.textAlign = 'right'; ctx.fillText(String(c.hp), r.x + r.w - 8, r.y + r.h - 8); }
    else { ctx.fillStyle = '#ce93d8'; ctx.font = '8px system-ui, sans-serif'; ctx.textAlign = 'center'; var fx = c.effect || {}; ctx.fillText(fx.kind === 'damage' ? 'Dmg ' + fx.n : fx.kind === 'heal' ? 'Heal ' + fx.n : fx.kind === 'buff' ? '+' + fx.atk + '/+' + fx.hp : 'Draw ' + fx.n, r.x + r.w / 2, r.y + r.h - 8); }
    ctx.restore();
  }
  function drawUnit(u, r, side, ready) {
    ctx.save();
    rrect(r.x, r.y, r.w, r.h, 6); ctx.fillStyle = side === 'player' ? '#1f4a2a' : '#4a1f2a'; ctx.fill();
    ctx.strokeStyle = ready ? '#ffd54f' : (u.taunt ? '#ffb300' : 'rgba(255,255,255,0.25)'); ctx.lineWidth = ready ? 3 : (u.taunt ? 2.5 : 1); ctx.stroke();
    if (u.taunt) { ctx.strokeStyle = '#ffb300'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(r.x + r.w / 2, r.y + 22, 15, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#fff'; ctx.font = 'bold 9px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(u.name.slice(0, 9), r.x + r.w / 2, r.y + 10);
    ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.font = '8px system-ui, sans-serif'; ctx.fillText(u.sleeping ? 'sleeping' : (u.attacksLeft > 0 ? 'ready' : 'done'), r.x + r.w / 2, r.y + r.h - 26);
    ctx.font = 'bold 15px system-ui, sans-serif'; ctx.fillStyle = '#ffcc80'; ctx.textAlign = 'left'; ctx.fillText(String(u.atk), r.x + 7, r.y + r.h - 6);
    ctx.fillStyle = u.hp < u.maxHp ? '#ef5350' : '#ef9a9a'; ctx.textAlign = 'right'; ctx.fillText(String(u.hp), r.x + r.w - 7, r.y + r.h - 6);
    if (selected === u.uid && side === 'player') { ctx.strokeStyle = '#ffd54f'; ctx.lineWidth = 2; ctx.setLineDash([4, 3]); rrect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 8); ctx.stroke(); }
    ctx.restore();
  }
  function drawHero(side, s) {
    var r = heroRect(side); ctx.save();
    rrect(r.x, r.y, r.w, r.h, 8); ctx.fillStyle = side === 'player' ? '#154a3a' : '#4a1518'; ctx.fill();
    ctx.strokeStyle = (targeting && targeting.side === side && targeting.kind === 'hero') ? '#ff5252' : 'rgba(255,255,255,0.3)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(side === 'player' ? 'You' : 'Garden AI', r.x + r.w / 2, r.y + 18);
    ctx.font = 'bold 16px system-ui, sans-serif'; ctx.fillText(String(s.hp), r.x + r.w / 2, r.y + 42);
    ctx.font = '9px system-ui, sans-serif'; ctx.fillStyle = '#90caf9'; ctx.fillText(s.mana + '/' + s.maxMana, r.x + r.w / 2, r.y + 58);
    ctx.restore();
  }

  function draw() {
    var s = E.state(game);
    ctx.fillStyle = '#1b2430'; ctx.fillRect(0, 0, W, H);
    // board felt
    var grad = ctx.createLinearGradient(0, 0, 0, H); grad.addColorStop(0, '#2f5d3a'); grad.addColorStop(1, '#244a2e');
    ctx.fillStyle = grad; ctx.fillRect(100, 56, W - 116, 286);
    drawHero('ai', s.ai); drawHero('player', s.player);
    var i, r;
    for (i = 0; i < s.ai.board.length; i++) drawUnit(s.ai.board[i], unitRect('ai', i, s.ai.board.length), 'ai', false);
    for (i = 0; i < s.player.board.length; i++) { var u = s.player.board[i]; drawUnit(u, unitRect('player', i, s.player.board.length), 'player', u.attacksLeft > 0 && !u.sleeping && s.active === 'player' && s.status === 'playing'); }
    // hand
    for (i = 0; i < s.player.hand.length; i++) { var c = s.player.hand[i]; drawCard(c, cardRect(i, s.player.hand.length), { affordable: c.cost <= s.player.mana, selected: selected === c.uid, lift: selected === c.uid }); }
    // end-turn button
    rrect(W - 86, 206, 72, 32, 6); ctx.fillStyle = s.active === 'player' && s.status === 'playing' ? '#c62828' : '#444'; ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('End turn', W - 50, 226);
    ctx.font = '10px system-ui, sans-serif'; ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillText('Turn ' + s.turn, W - 50, 250);
    // decks
    ctx.fillStyle = 'rgba(255,255,255,0.08)'; rrect(12, 150, 40, 54, 4); ctx.fill(); rrect(12, 196, 40, 54, 4); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.font = '9px system-ui, sans-serif'; ctx.fillText('AI ' + s.ai.deck, 32, 180); ctx.fillText('You ' + s.player.deck, 32, 226);
    if (messageT > 0) { ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(W / 2 - 120, 190, 240, 26); ctx.fillStyle = '#fff'; ctx.font = 'bold 12px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(message, W / 2, 208); }
    if (targeting) { ctx.fillStyle = '#ffd54f'; ctx.font = 'bold 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('Choose a target — Esc to cancel', W / 2, 48); }
    if (s.status !== 'playing') { ctx.fillStyle = 'rgba(10,15,25,0.7)'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#fff'; ctx.font = 'bold 34px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(s.status === 'won' ? 'You win' : s.status === 'lost' ? 'You lose' : 'Draw', W / 2, H / 2 - 10); ctx.font = '15px system-ui, sans-serif'; ctx.fillText('press R to restart', W / 2, H / 2 + 24); }
  }

  // ---- hit testing ----
  function hitTest(px, py) {
    var s = E.state(game), i;
    for (i = 0; i < s.player.hand.length; i++) if (inRect(px, py, cardRect(i, s.player.hand.length))) return { kind: 'card', card: s.player.hand[i] };
    for (i = 0; i < s.ai.board.length; i++) if (inRect(px, py, unitRect('ai', i, s.ai.board.length))) return { kind: 'unit', side: 'ai', unit: s.ai.board[i] };
    for (i = 0; i < s.player.board.length; i++) if (inRect(px, py, unitRect('player', i, s.player.board.length))) return { kind: 'unit', side: 'player', unit: s.player.board[i] };
    if (inRect(px, py, heroRect('ai'))) return { kind: 'hero', side: 'ai' };
    if (inRect(px, py, heroRect('player'))) return { kind: 'hero', side: 'player' };
    if (inRect(px, py, { x: W - 86, y: 206, w: 72, h: 32 })) return { kind: 'end' };
    return null;
  }
  function isTauntInWay() { return E.state(game).ai.board.some(function (u) { return u.taunt; }); }

  function onClick(e) {
    var rect = canvas.getBoundingClientRect(), px = (e.clientX - rect.left) * (W / rect.width), py = (e.clientY - rect.top) * (H / rect.height);
    var s = E.state(game); if (s.status !== 'playing') return;
    var hit = hitTest(px, py); if (!hit) { selected = null; targeting = null; return; }
    if (hit.kind === 'end') { doAction({ end: true }); selected = null; targeting = null; return; }
    if (targeting) {
      var tgt = hit.kind === 'hero' ? { side: hit.side, kind: 'hero' } : hit.kind === 'unit' ? { side: hit.side, kind: 'unit', uid: hit.unit.uid } : null;
      if (!tgt) { say('Pick a valid target'); return; }
      var r = doAction({ play: { uid: targeting.uid, target: tgt } }); if (!r.ok) say(r.error); targeting = null; selected = null; return;
    }
    if (selected !== null && typeof selected === 'number' && hit.kind !== 'card') {
      // attacking: selected is a unit uid
      if (hit.side === 'ai') { var ra = doAction({ attack: { uid: selected, target: hit.kind === 'hero' ? { side: 'ai', kind: 'hero' } : { side: 'ai', kind: 'unit', uid: hit.unit.uid } } }); if (!ra.ok) say(ra.error); }
      selected = null; return;
    }
    if (hit.kind === 'card') {
      var c = hit.card, idx = s.player.hand.findIndex(function (x) { return x.uid === c.uid; });
      if (c.cost > s.player.mana) { say('Not enough mana'); return; }
      if (c.type === 'unit') { if (s.player.board.length >= E.BOARD_MAX) { say('Board is full'); return; } var rp = doAction({ play: { uid: c.uid, target: null } }); if (!rp.ok) say(rp.error); selected = null; targeting = null; return; }
      if (c.effect.target === 'none') { var rd = doAction({ play: { uid: c.uid, target: null } }); if (!rd.ok) say(rd.error); selected = null; targeting = null; return; }
      targeting = { uid: c.uid }; selected = c.uid; return;
    }
    if (hit.kind === 'unit' && hit.side === 'player') { if (hit.unit.sleeping) say('Sleeping this turn'); else if (hit.unit.attacksLeft <= 0) say('Already attacked'); else if (isTauntInWay()) say('A taunt unit is in the way'); selected = hit.unit.uid; return; }
    if (hit.kind === 'hero' && hit.side === 'player' && selected !== null) { selected = null; }
  }
  function onKey(e) {
    var s = E.state(game), k = e.key;
    if (k === 'r' || k === 'R') { restart(); return; }
    if (k === 'Escape') { selected = null; targeting = null; return; }
    if (k === 'Enter' || k === ' ') { if (s.status === 'playing') { doAction({ end: true }); selected = null; targeting = null; } e.preventDefault(); return; }
    if (k >= '1' && k <= '9') { var i = parseInt(k, 10) - 1; if (s.player.hand[i]) { var c = s.player.hand[i]; if (c.type === 'unit' || c.effect.target === 'none') { var r = doAction({ play: { uid: c.uid, target: null } }); if (!r.ok) say(r.error); } else { targeting = { uid: c.uid }; selected = c.uid; } } }
  }
  canvas.addEventListener('mousedown', onClick);
  window.addEventListener('keydown', onKey);

  // ---- verifier interface (synchronous, deterministic) ----
  var lastAction = null;
  function doAction(a) { lastAction = E.act(game, a); return lastAction; }
  window.__game_state = function () { return E.state(game); };
  window.__act = function (a) { var r = doAction(a); return r; };
  window.__ENGINE = { HERO_HP: E.HERO_HP, HAND_MAX: E.HAND_MAX, BOARD_MAX: E.BOARD_MAX, MANA_MAX: E.MANA_MAX, START_HAND: E.START_HAND, CARDS: E.CARDS, DECK_LIST: E.DECK_LIST };
  window.__RECTS = function () { var s = E.state(game), i, out = { hand: [], aiBoard: [], playerBoard: [], aiHero: heroRect('ai'), playerHero: heroRect('player'), endTurn: { x: W - 86, y: 206, w: 72, h: 32 } }; for (i = 0; i < s.player.hand.length; i++) out.hand.push(cardRect(i, s.player.hand.length)); for (i = 0; i < s.ai.board.length; i++) out.aiBoard.push(unitRect('ai', i, s.ai.board.length)); for (i = 0; i < s.player.board.length; i++) out.playerBoard.push(unitRect('player', i, s.player.board.length)); return out; };

  var last = 0;
  function frame(t) {
    var dt = Math.min(0.05, (t - last) / 1000); last = t; if (messageT > 0) messageT -= dt; animT += dt;
    draw(); requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
