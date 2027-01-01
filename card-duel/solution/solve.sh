#!/bin/bash
# Oracle for garden-duel: complete engine.js (turn flow with mana ramp, seeded deck + draw with hand limit and
# fatigue, playing units / targeted spells, summoning sickness and charge, taunt, simultaneous combat, on-death
# cascade through a pending queue, win / loss detection, deterministic priority AI, state()) written into
# $WS/app/. Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_DUEL_ORACLE'
/* Garden Duel — deterministic 1v1 card battle core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
 *
 * World model: two sides ("player" / "ai"), each with a hero (30 hp), mana, a deck, a hand and a board (max 5
 * units). The active side plays cards and attacks; ending the player's turn runs the AI turn synchronously and
 * hands back to the player. Every random draw comes from the seeded generator, so the same seed + the same
 * action sequence always produces the same state. Combat damage is simultaneous; deaths are processed through a
 * queue so an on-death effect that kills another unit fires that unit's on-death effect too.
 *
 * Exposed as window.DuelEngine (UMD: node tests can require the same file). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.DuelEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var HERO_HP = 30, HAND_MAX = 10, BOARD_MAX = 5, MANA_MAX = 10, START_HAND = 4;

  var CARDS = {
    sprout:         { id: 'sprout',         name: 'Sprout',        type: 'unit',  cost: 1, atk: 1, hp: 2 },
    thornling:      { id: 'thornling',      name: 'Thornling',     type: 'unit',  cost: 2, atk: 2, hp: 3 },
    bumblebee:      { id: 'bumblebee',      name: 'Bumblebee',     type: 'unit',  cost: 2, atk: 3, hp: 1, charge: true },
    'hedge-guardian': { id: 'hedge-guardian', name: 'Hedge Guardian', type: 'unit', cost: 3, atk: 2, hp: 5, taunt: true },
    'seed-pod':     { id: 'seed-pod',       name: 'Seed Pod',      type: 'unit',  cost: 2, atk: 0, hp: 3, taunt: true, onDeath: { kind: 'damage-enemy-units', n: 2 } },
    'wisp-mother':  { id: 'wisp-mother',    name: 'Wisp Mother',   type: 'unit',  cost: 3, atk: 2, hp: 2, onDeath: { kind: 'draw', n: 1 } },
    'rose-knight':  { id: 'rose-knight',    name: 'Rose Knight',   type: 'unit',  cost: 4, atk: 4, hp: 4, onDeath: { kind: 'damage-enemy-hero', n: 2 } },
    'oak-elder':    { id: 'oak-elder',      name: 'Oak Elder',     type: 'unit',  cost: 5, atk: 4, hp: 6 },
    spark:          { id: 'spark',          name: 'Spark',         type: 'spell', cost: 1, effect: { kind: 'damage', n: 2, target: 'any' } },
    lightning:      { id: 'lightning',      name: 'Lightning',     type: 'spell', cost: 3, effect: { kind: 'damage', n: 4, target: 'any' } },
    dew:            { id: 'dew',            name: 'Dew',           type: 'spell', cost: 2, effect: { kind: 'heal', n: 4, target: 'friendly' } },
    fertilizer:     { id: 'fertilizer',     name: 'Fertilizer',    type: 'spell', cost: 2, effect: { kind: 'buff', atk: 2, hp: 2, target: 'friendly-unit' } },
    prune:          { id: 'prune',          name: 'Prune',         type: 'spell', cost: 1, effect: { kind: 'draw', n: 1, target: 'none' } },
    harvest:        { id: 'harvest',        name: 'Harvest',       type: 'spell', cost: 3, effect: { kind: 'draw', n: 2, target: 'none' } }
  };
  var DECK_LIST = (function () { var ids = Object.keys(CARDS), d = [], i; for (i = 0; i < ids.length; i++) d.push(ids[i], ids[i]); d.push('sprout', 'spark'); return d; })();  // 30

  function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  function other(side) { return side === 'player' ? 'ai' : 'player'; }
  function ok(extra) { var r = { ok: true }; if (extra) for (var k in extra) r[k] = extra[k]; return r; }
  function err(code) { return { ok: false, error: code }; }

  // ---- setup ----
  function newSide(name) { return { name: name, hp: HERO_HP, maxHp: HERO_HP, mana: 0, maxMana: 0, fatigue: 0, deck: [], hand: [], board: [] }; }
  function buildDeck(g, side) {
    var d = DECK_LIST.slice(), i, j, t;
    for (i = d.length - 1; i > 0; i--) { j = Math.floor(g.rng() * (i + 1)); t = d[i]; d[i] = d[j]; d[j] = t; }
    g[side].deck = d;
  }
  function inst(g, id) {
    var c = CARDS[id]; if (!c) return null;
    return { uid: g.uid++, id: id, name: c.name, type: c.type, cost: c.cost, atk: c.atk || 0, hp: c.hp || 0, maxHp: c.hp || 0,
      taunt: !!c.taunt, charge: !!c.charge, onDeath: c.onDeath || null, effect: c.effect || null, side: null, sleeping: false, attacksLeft: 0, dead: false };
  }
  function log(g, type, data) { var e = { seq: g.seq, type: type }; if (data) for (var k in data) e[k] = data[k]; g.log.push(e); if (g.log.length > 60) g.log.shift(); }

  function createGame(opts) {
    var seed = (opts && opts.seed) || 20260102;
    var g = { seed: seed, rng: mulberry32(seed), seq: 0, turn: 0, active: null, status: 'playing', player: newSide('player'), ai: newSide('ai'), events: [], log: [], uid: 1, pending: [] };
    buildDeck(g, 'player'); buildDeck(g, 'ai');
    drawCards(g, 'player', START_HAND); drawCards(g, 'ai', START_HAND);
    startTurn(g, 'player');
    return g;
  }

  // ---- turn flow ----
  function startTurn(g, side) {
    var s = g[side]; g.active = side; if (side === 'player') g.turn += 1;
    s.maxMana = Math.min(MANA_MAX, s.maxMana + 1); s.mana = s.maxMana;
    for (var i = 0; i < s.board.length; i++) { s.board[i].sleeping = false; s.board[i].attacksLeft = 1; }
    log(g, 'turn-start', { side: side, turn: g.turn, mana: s.mana });
    drawCards(g, side, 1);
  }
  function drawCards(g, side, n) {
    var s = g[side], i, id, c;
    for (i = 0; i < n; i++) {
      if (!s.deck.length) { s.fatigue += 1; s.hp -= s.fatigue; log(g, 'fatigue', { side: side, n: s.fatigue, hp: s.hp }); continue; }
      id = s.deck.pop(); c = inst(g, id);
      if (s.hand.length >= HAND_MAX) { log(g, 'burn', { side: side, id: id, uid: c.uid }); continue; }
      s.hand.push(c); log(g, 'draw', { side: side, id: id, uid: c.uid });
    }
    if (s.hp <= 0) checkEnd(g);
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    if (e.target === 'none') return t ? err('bad-target') : ok({ target: null });
    if (!t || !g[t.side]) return err('need-target');
    var friendly = t.side === side, hero = t.kind === 'hero', u = hero ? null : unitOnBoard(g, t.side, t.uid);
    if (!hero && !u) return err('bad-target');
    var tv = { side: t.side, kind: t.kind, uid: u ? u.uid : null };
    if (e.target === 'any') return ok({ target: tv });
    if (e.target === 'friendly') return friendly ? ok({ target: tv }) : err('bad-target');
    if (e.target === 'friendly-unit') return (friendly && !hero) ? ok({ target: tv }) : err('bad-target');
    return err('bad-target');
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var s = g[side], i = handIndex(s, uid); if (i < 0) return err('not-in-hand');
    var c = s.hand[i];
    if (c.cost > s.mana) return err('no-mana');
    if (c.type === 'unit') { if (s.board.length >= BOARD_MAX) return err('board-full'); return ok({ index: i, target: null }); }
    return validTarget(g, side, c.effect, t);
  }
  function summon(g, side, c, sleeping) {
    c.side = side; c.sleeping = !!sleeping; c.attacksLeft = sleeping ? 0 : 1; c.dead = false;
    g[side].board.push(c);
    log(g, 'summon', { side: side, uid: c.uid, id: c.id });
  }
  function play(g, side, uid, t) {
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    var s = g[side], i = handIndex(s, uid), c = s.hand[i], e = c.effect;
    s.hand.splice(i, 1); s.mana -= c.cost;
    log(g, 'play', { side: side, uid: c.uid, id: c.id, target: v.target });
    if (c.type === 'unit') { summon(g, side, c, !c.charge); return ok({ played: c.uid }); }
    var tv = v.target;
    if (e.kind === 'damage') { if (tv.kind === 'hero') dealDamage(g, tv.side, null, e.n); else dealDamage(g, tv.side, unitOnBoard(g, tv.side, tv.uid), e.n); processDeaths(g); }
    else if (e.kind === 'heal') {
      if (tv.kind === 'hero') { var hs = g[tv.side]; var before = hs.hp; hs.hp = Math.min(hs.maxHp, hs.hp + e.n); log(g, 'heal', { side: tv.side, n: hs.hp - before }); }
      else { var hu = unitOnBoard(g, tv.side, tv.uid); if (hu) { var b2 = hu.hp; hu.hp = Math.min(hu.maxHp, hu.hp + e.n); log(g, 'heal', { side: tv.side, uid: hu.uid, n: hu.hp - b2 }); } }
    }
    else if (e.kind === 'buff') { var bu = unitOnBoard(g, tv.side, tv.uid); if (bu) { bu.atk += e.atk; bu.hp += e.hp; bu.maxHp += e.hp; log(g, 'buff', { side: tv.side, uid: bu.uid, atk: bu.atk, hp: bu.hp }); } }
    else if (e.kind === 'draw') drawCards(g, side, e.n);
    checkEnd(g);
    return ok({ played: c.uid });
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var a = unitOnBoard(g, side, uid); if (!a) return err('not-on-board');
    if (a.sleeping) return err('sleeping');
    if (a.attacksLeft <= 0) return err('no-attacks');
    if (!t || !g[t.side] || t.side === side) return err('bad-target');
    var ts = taunts(g, t.side);
    if (t.kind === 'hero') { if (ts.length) return err('taunt'); return ok(); }
    var d = unitOnBoard(g, t.side, t.uid); if (!d) return err('bad-target');
    if (ts.length && !d.taunt) return err('taunt');
    return ok();
  }
  function attack(g, side, uid, t) {
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var a = unitOnBoard(g, side, uid); a.attacksLeft -= 1;
    log(g, 'attack', { side: side, uid: a.uid, target: t });
    if (t.kind === 'unit') { var d = unitOnBoard(g, t.side, t.uid); dealDamage(g, t.side, d, a.atk); dealDamage(g, side, a, d.atk); }
    else dealDamage(g, t.side, null, a.atk);
    processDeaths(g); checkEnd(g);
    return ok({ attacked: a.uid });
  }
  function dealDamage(g, side, u, n) {
    var s = g[side];
    if (!u) { s.hp -= n; log(g, 'hero-damage', { side: side, n: n, hp: s.hp }); return; }
    if (u.dead) return;
    u.hp -= n; log(g, 'damage', { side: side, uid: u.uid, n: n, hp: u.hp });
    if (u.hp <= 0) { u.dead = true; g.pending.push(u); }
  }
  function processDeaths(g) {
    var guard = 0, u, b, i;
    while (g.pending.length && guard++ < 60) {
      u = g.pending.shift(); b = g[u.side].board; i = b.indexOf(u); if (i >= 0) b.splice(i, 1);
      log(g, 'death', { side: u.side, uid: u.uid, id: u.id });
      if (u.onDeath) { log(g, 'onDeath', { side: u.side, uid: u.uid, kind: u.onDeath.kind }); applyOnDeath(g, u); }
    }
    g.pending.length = 0;
  }
  function applyOnDeath(g, u) {
    var enemy = other(u.side), eb, i;
    if (u.onDeath.kind === 'damage-enemy-units') { eb = g[enemy].board.slice(); for (i = 0; i < eb.length; i++) dealDamage(g, enemy, eb[i], u.onDeath.n); }
    else if (u.onDeath.kind === 'damage-enemy-hero') dealDamage(g, enemy, null, u.onDeath.n);
    else if (u.onDeath.kind === 'draw') drawCards(g, u.side, u.onDeath.n);
  }
  function checkEnd(g) {
    if (g.status !== 'playing') return;
    var p = g.player.hp <= 0, a = g.ai.hp <= 0;
    if (p && a) g.status = 'draw'; else if (a) g.status = 'won'; else if (p) g.status = 'lost';
    if (g.status !== 'playing') log(g, 'game-over', { status: g.status });
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + a.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function aiDecide(g) {
    var me = g.ai, foe = g.player, ts = taunts(g, 'player');
    var ready = me.board.filter(function (u) { return !u.sleeping && u.attacksLeft > 0; });
    var readyDmg = sum(ready, function (u) { return u.atk; });
    var dmgSpells = me.hand.filter(function (c) { return c.effect && c.effect.kind === 'damage' && c.cost <= me.mana; });
    var spellDmg = sum(dmgSpells, function (c) { return c.effect.n; });
    var charge = me.hand.filter(function (c) { return c.type === 'unit' && c.charge && c.cost <= me.mana && me.board.length < BOARD_MAX; });
    var chargeDmg = sum(charge, function (c) { return c.atk; });
    var i, f, k, trade = null, foes;
    // 1. lethal: enough damage to finish the hero this turn (only when no taunt is in the way)
    if (!ts.length && readyDmg + spellDmg + chargeDmg >= foe.hp) {
      if (charge.length) return { kind: 'play', uid: charge.sort(byCostDesc)[0].uid, target: null };
      if (readyDmg >= foe.hp) return { kind: 'attack', uid: ready.sort(byStatDesc)[0].uid, target: { side: 'player', kind: 'hero' } };
      if (dmgSpells.length) return { kind: 'play', uid: dmgSpells.sort(function (a, b) { return b.effect.n - a.effect.n; })[0].uid, target: { side: 'player', kind: 'hero' } };
    }
    // 2. play the most expensive affordable unit
    var units = me.hand.filter(function (c) { return c.type === 'unit' && c.cost <= me.mana; }).sort(byCostDesc);
    if (units.length && me.board.length < BOARD_MAX) return { kind: 'play', uid: units[0].uid, target: null };
    // 3. damage spell: kill something if possible, otherwise only a big spell (4) on the biggest unit
    if (dmgSpells.length && foe.board.length) {
      var sp = dmgSpells.slice().sort(function (a, b) { return a.effect.n - b.effect.n || a.uid - b.uid; })[0];
      var kills = foe.board.filter(function (u) { return u.hp <= sp.effect.n; }).sort(byStatDesc);
      if (kills.length) return { kind: 'play', uid: sp.uid, target: { side: 'player', kind: 'unit', uid: kills[0].uid } };
      if (sp.effect.n >= 4) return { kind: 'play', uid: sp.uid, target: { side: 'player', kind: 'unit', uid: foe.board.slice().sort(byStatDesc)[0].uid } };
    }
    // 4. heal the hero when hurt by at least 4
    var heal = me.hand.filter(function (c) { return c.effect && c.effect.kind === 'heal' && c.cost <= me.mana; }).sort(byCostDesc)[0];
    if (heal && me.hp <= me.maxHp - heal.effect.n) return { kind: 'play', uid: heal.uid, target: { side: 'ai', kind: 'hero' } };
    // 5. buff the best friendly unit
    var buff = me.hand.filter(function (c) { return c.effect && c.effect.kind === 'buff' && c.cost <= me.mana; }).sort(byCostDesc)[0];
    if (buff && me.board.length) return { kind: 'play', uid: buff.uid, target: { side: 'ai', kind: 'unit', uid: me.board.slice().sort(byStatDesc)[0].uid } };
    // 6. draw
    var draw = me.hand.filter(function (c) { return c.effect && c.effect.kind === 'draw' && c.cost <= me.mana; }).sort(byCostDesc)[0];
    if (draw) return { kind: 'play', uid: draw.uid, target: null };
    // 7. attacks
    if (ready.length) {
      if (ts.length) {
        var tt = ts.slice().sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; })[0];
        k = ready.filter(function (u) { return u.atk >= tt.hp; }).sort(function (a, b) { return a.atk - b.atk || a.uid - b.uid; })[0];
        return { kind: 'attack', uid: (k || ready.slice().sort(byStatDesc)[0]).uid, target: { side: 'player', kind: 'unit', uid: tt.uid } };
      }
      foes = foe.board.slice().sort(byStatDesc);
      for (i = 0; i < foes.length && !trade; i++) { f = foes[i]; k = ready.filter(function (u) { return u.atk >= f.hp && f.atk < u.hp; }).sort(function (a, b) { return a.atk - b.atk || a.uid - b.uid; })[0]; if (k) trade = { a: k, f: f }; }
      if (trade) return { kind: 'attack', uid: trade.a.uid, target: { side: 'player', kind: 'unit', uid: trade.f.uid } };
      return { kind: 'attack', uid: ready.slice().sort(byStatDesc)[0].uid, target: { side: 'player', kind: 'hero' } };
    }
    return null;
  }
  function aiTurn(g) {
    startTurn(g, 'ai');
    var guard = 0, a;
    while (g.status === 'playing' && guard++ < 40) {
      a = aiDecide(g); if (!a) break;
      if (a.kind === 'play') play(g, 'ai', a.uid, a.target); else attack(g, 'ai', a.uid, a.target);
    }
    endTurn(g, 'ai');
  }

  // ---- action entry point ----
  function act(g, action) {
    if (!action) return null;
    g.seq += 1;
    if (action.restart) return ok({ restarted: true });
    if (action.give) { var gs = g[action.give.to]; if (gs) { var gc = inst(g, action.give.id); if (gs.hand.length >= HAND_MAX) log(g, 'burn', { side: action.give.to, id: gc.id, uid: gc.uid }); else { gs.hand.push(gc); log(g, 'give', { side: action.give.to, id: gc.id, uid: gc.uid }); } return ok({ gave: gc.id }); } return err('bad-side'); }
    if (action.summon) { var ss = g[action.summon.to]; if (!ss) return err('bad-side'); if (ss.board.length >= BOARD_MAX) return err('board-full'); var su = inst(g, action.summon.id); if (!su) return err('bad-card'); summon(g, action.summon.to, su, !!action.summon.sleeping); if (!su.sleeping) su.attacksLeft = 1; return ok({ summoned: su.uid }); }
    if (action.set) { for (var side in action.set) { if (!g[side]) continue; var d = action.set[side], t = g[side]; if (typeof d.hp === 'number') t.hp = d.hp; if (typeof d.mana === 'number') t.mana = d.mana; if (typeof d.maxMana === 'number') t.maxMana = d.maxMana; if (typeof d.fatigue === 'number') t.fatigue = d.fatigue; if (d.clearHand) { t.hand = []; log(g, 'clear-hand', { side: side }); } if (d.clearBoard) { t.board = []; log(g, 'clear-board', { side: side }); } } checkEnd(g); return ok({}); }
    if (action.play) return play(g, 'player', action.play.uid, action.play.target);
    if (action.attack) return attack(g, 'player', action.attack.uid, action.attack.target);
    if (action.end) {
      if (g.status !== 'playing') return err('game-over');
      if (g.active !== 'player') return err('not-your-turn');
      endTurn(g, 'player'); aiTurn(g);
      if (g.status === 'playing') startTurn(g, 'player');
      return ok({ turn: g.turn, status: g.status });
    }
    return err('bad-action');
  }

  // ---- state ----
  function cardView(c) { return { uid: c.uid, id: c.id, name: c.name, type: c.type, cost: c.cost, atk: c.atk, hp: c.hp, maxHp: c.maxHp, taunt: c.taunt, charge: c.charge }; }
  function unitView(u) { var v = cardView(u); v.sleeping = u.sleeping; v.attacksLeft = u.attacksLeft; v.onDeath = u.onDeath ? u.onDeath.kind : null; return v; }
  function sideView(s) { return { hp: s.hp, maxHp: s.maxHp, mana: s.mana, maxMana: s.maxMana, fatigue: s.fatigue, deck: s.deck.length, hand: s.hand.map(cardView), board: s.board.map(unitView) }; }
  function state(g) { return { seq: g.seq, seed: g.seed, turn: g.turn, active: g.active, status: g.status, player: sideView(g.player), ai: sideView(g.ai), events: g.log.slice(-40) }; }

  return { HERO_HP: HERO_HP, HAND_MAX: HAND_MAX, BOARD_MAX: BOARD_MAX, MANA_MAX: MANA_MAX, START_HAND: START_HAND, CARDS: CARDS, DECK_LIST: DECK_LIST,
    createGame: createGame, act: act, state: state, play: play, attack: attack, canPlay: canPlay, canAttack: canAttack, aiDecide: aiDecide, other: other };
});
JS_DUEL_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
