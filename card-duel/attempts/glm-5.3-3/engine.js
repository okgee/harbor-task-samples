/* Garden Duel — deterministic 1v1 card battle core.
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
    if (side === 'player') g.turn += 1;
    g.active = side;
    var s = g[side];
    if (s.maxMana < MANA_MAX) s.maxMana += 1;
    s.mana = s.maxMana;
    var i, b = s.board;
    for (i = 0; i < b.length; i++) { b[i].sleeping = false; b[i].attacksLeft = 1; b[i].dead = false; }
    drawCards(g, side, 1);
  }
  function drawCards(g, side, n) {
    var s = g[side], i, id, card;
    for (i = 0; i < n; i++) {
      if (s.deck.length === 0) {
        s.fatigue += 1;
        dealDamage(g, side, null, s.fatigue);
        log(g, 'fatigue', { side: side, n: s.fatigue, hp: s.hp });
        checkEnd(g);
        continue;
      }
      id = s.deck.pop();
      card = inst(g, id);
      if (s.hand.length >= HAND_MAX) {
        log(g, 'burn', { side: side, id: id, uid: card.uid });
      } else {
        s.hand.push(card);
        log(g, 'draw', { side: side, id: id, uid: card.uid });
      }
    }
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    var mode = e && e.target ? e.target : 'none';
    if (mode === 'none') {
      if (t) return err('bad-target');
      return ok({ target: null });
    }
    if (!t || !t.side || (t.kind !== 'hero' && t.kind !== 'unit')) return err('need-target');
    if (t.side !== 'player' && t.side !== 'ai') return err('bad-target');
    if (mode === 'friendly' && t.side !== side) return err('bad-target');
    if (t.kind === 'hero') {
      if (mode === 'friendly-unit') return err('bad-target');
      return ok({ target: { side: t.side, kind: 'hero', uid: null } });
    }
    if (t.kind !== 'unit') return err('bad-target');
    var u = unitOnBoard(g, t.side, t.uid);
    if (!u) return err('bad-target');
    if (mode === 'friendly-unit' && t.side !== side) return err('bad-target');
    return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var s = g[side];
    var idx = handIndex(s, uid);
    if (idx < 0) return err('not-in-hand');
    var c = s.hand[idx];
    if (s.mana < c.cost) return err('no-mana');
    if (c.type === 'unit') {
      if (s.board.length >= BOARD_MAX) return err('board-full');
      if (t) return err('bad-target');
      return ok({ index: idx, target: null });
    }
    var v = validTarget(g, side, c.effect, t);
    if (!v.ok) return v;
    return ok({ index: idx, target: v.target });
  }
  function summon(g, side, c, sleeping) {
    c.side = side;
    c.sleeping = !!sleeping;
    c.attacksLeft = 0;
    c.dead = false;
    g[side].board.push(c);
    log(g, 'summon', { side: side, uid: c.uid, id: c.id });
  }
  function play(g, side, uid, t) {
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    var s = g[side];
    var c = s.hand[v.index];
    s.hand.splice(v.index, 1);
    s.mana -= c.cost;
    log(g, 'play', { side: side, uid: c.uid, id: c.id, cost: c.cost });
    if (c.type === 'unit') {
      summon(g, side, c, !c.charge);
      if (!c.charge) c.attacksLeft = 0;
    } else {
      var e = c.effect, tg = v.target;
      if (e.kind === 'damage') {
        if (tg.kind === 'hero') dealDamage(g, tg.side, null, e.n);
        else dealDamage(g, tg.side, unitOnBoard(g, tg.side, tg.uid), e.n);
        processDeaths(g);
      } else if (e.kind === 'heal') {
        if (tg.kind === 'hero') {
          var hs = g[tg.side];
          hs.hp = Math.min(hs.maxHp, hs.hp + e.n);
          log(g, 'heal', { side: tg.side, kind: 'hero', n: e.n, hp: hs.hp });
        } else {
          var hu = unitOnBoard(g, tg.side, tg.uid);
          if (hu) { hu.hp = Math.min(hu.maxHp, hu.hp + e.n); log(g, 'heal', { side: tg.side, uid: hu.uid, n: e.n, hp: hu.hp }); }
        }
      } else if (e.kind === 'buff') {
        var bu = unitOnBoard(g, tg.side, tg.uid);
        if (bu) {
          bu.atk += e.atk; bu.maxHp += e.hp; bu.hp += e.hp;
          log(g, 'buff', { side: tg.side, uid: bu.uid, atk: bu.atk, hp: bu.hp });
        }
      } else if (e.kind === 'draw') {
        drawCards(g, side, e.n);
      }
      processDeaths(g);
    }
    checkEnd(g);
    return ok({ played: uid });
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var u = unitOnBoard(g, side, uid);
    if (!u) return err('not-on-board');
    if (u.sleeping) return err('sleeping');
    if (u.attacksLeft <= 0) return err('no-attacks');
    if (!t || !t.side || (t.kind !== 'hero' && t.kind !== 'unit')) return err('bad-target');
    if (t.side === side) return err('bad-target');
    if (t.kind === 'hero') {
      if (taunts(g, t.side).length > 0) return err('taunt');
      return ok();
    }
    var d = unitOnBoard(g, t.side, t.uid);
    if (!d) return err('bad-target');
    if (taunts(g, t.side).length > 0 && !d.taunt) return err('taunt');
    return ok();
  }
  function attack(g, side, uid, t) {
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var u = unitOnBoard(g, side, uid);
    u.attacksLeft -= 1;
    log(g, 'attack', { side: side, uid: uid, target: { side: t.side, kind: t.kind, uid: t.uid || null } });
    if (t.kind === 'hero') {
      dealDamage(g, t.side, null, u.atk);
    } else {
      var d = unitOnBoard(g, t.side, t.uid);
      var counter = d ? d.atk : 0;
      // simultaneous: snapshot both attack values, apply both
      dealDamage(g, t.side, d, u.atk);
      if (counter > 0 && !u.dead) dealDamage(g, side, u, counter);
      processDeaths(g);
    }
    checkEnd(g);
    return ok({ attacked: uid });
  }
  function dealDamage(g, side, u, n) {
    if (u == null) {
      g[side].hp -= n;
      log(g, 'hero-damage', { side: side, n: n, hp: g[side].hp });
      return;
    }
    u.hp -= n;
    log(g, 'damage', { side: side, uid: u.uid, n: n, hp: u.hp });
    if (u.hp <= 0 && !u.dead) { u.dead = true; g.pending.push(u); }
  }
  function processDeaths(g) {
    var guard = 0;
    while (g.pending.length > 0 && guard < 200) {
      guard++;
      var u = g.pending.shift();
      if (!u || !u.dead) continue;
      u.dead = false;
      var b = g[u.side] && g[u.side].board;
      if (b) {
        for (var i = 0; i < b.length; i++) if (b[i] === u) { b.splice(i, 1); break; }
      }
      log(g, 'death', { side: u.side, uid: u.uid, id: u.id });
      if (u.onDeath) {
        log(g, 'onDeath', { side: u.side, uid: u.uid, id: u.id, kind: u.onDeath.kind, n: u.onDeath.n || null });
        applyOnDeath(g, u);
      }
    }
  }
  function applyOnDeath(g, u) {
    var e = u.onDeath; if (!e) return;
    var enemy = other(u.side);
    if (e.kind === 'damage-enemy-units') {
      var list = g[enemy].board.slice();
      for (var i = 0; i < list.length; i++) dealDamage(g, enemy, list[i], e.n);
    } else if (e.kind === 'damage-enemy-hero') {
      dealDamage(g, enemy, null, e.n);
    } else if (e.kind === 'draw') {
      drawCards(g, u.side, e.n);
    }
  }
  function checkEnd(g) {
    if (g.status !== 'playing') return;
    var pd = g.player.hp <= 0, ad = g.ai.hp <= 0;
    if (!pd && !ad) return;
    if (pd && ad) g.status = 'draw';
    else if (ad) g.status = 'won';
    else g.status = 'lost';
    log(g, 'game-over', { status: g.status });
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + a.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function aiPickTarget(g, card) {
    var e = card.effect; if (!e) return null;
    var mode = e.target;
    if (mode === 'none') return undefined;
    if (e.kind === 'damage') {
      var enemy = other('ai');
      var ts = taunts(g, enemy);
      // prefer killing a low-hp enemy unit if the damage is enough, else the enemy hero
      var b = g[enemy].board.slice().sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; });
      for (var i = 0; i < b.length; i++) if (b[i].hp <= e.n) return { side: enemy, kind: 'unit', uid: b[i].uid };
      if (ts.length > 0) return { side: enemy, kind: 'unit', uid: ts[0].uid };
      return { side: enemy, kind: 'hero', uid: null };
    }
    if (e.kind === 'heal') {
      if (g.ai.hp < g.ai.maxHp) return { side: 'ai', kind: 'hero', uid: null };
      var hb = g.ai.board.slice().sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; });
      if (hb.length > 0) return { side: 'ai', kind: 'unit', uid: hb[0].uid };
      return null;
    }
    if (e.kind === 'buff') {
      var bb = g.ai.board.slice().sort(byStatDesc);
      if (bb.length > 0) return { side: 'ai', kind: 'unit', uid: bb[0].uid };
      return null;
    }
    return undefined;
  }
  function aiDecide(g) {
    // 1) play the most expensive playable card
    var hand = g.ai.hand.slice().sort(byCostDesc);
    for (var i = 0; i < hand.length; i++) {
      var c = hand[i];
      if (c.cost > g.ai.mana) continue;
      if (c.type === 'unit' && g.ai.board.length >= BOARD_MAX) continue;
      var t = aiPickTarget(g, c);
      if (t === null) continue; // no legal target available
      var v = canPlay(g, 'ai', c.uid, t === undefined ? null : t);
      if (v.ok) return { kind: 'play', uid: c.uid, target: t === undefined ? null : t };
    }
    // 2) attack with each ready unit (hero first, taunts when forced)
    var units = g.ai.board.slice().sort(function (a, b) { return a.uid - b.uid; });
    for (var j = 0; j < units.length; j++) {
      var u = units[j];
      if (u.sleeping || u.attacksLeft <= 0 || u.atk <= 0) continue;
      var enemy = other('ai');
      var ts = taunts(g, enemy);
      var target;
      if (ts.length > 0) {
        var best = ts.slice().sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; })[0];
        target = { side: enemy, kind: 'unit', uid: best.uid };
      } else {
        target = { side: enemy, kind: 'hero', uid: null };
      }
      if (canAttack(g, 'ai', u.uid, target).ok) return { kind: 'attack', uid: u.uid, target: target };
    }
    return null;
  }
  function aiTurn(g) {
    startTurn(g, 'ai');
    var guard = 0;
    while (g.status === 'playing' && guard < 200) {
      guard++;
      var a = aiDecide(g);
      if (!a) break;
      if (a.kind === 'play') play(g, 'ai', a.uid, a.target);
      else attack(g, 'ai', a.uid, a.target);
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
