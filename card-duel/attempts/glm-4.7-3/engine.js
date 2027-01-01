/* Garden Duel — deterministic 1v1 card battle core. */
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
    g.active = side;
    if (side === 'player') g.turn += 1;
    var s = g[side];
    if (s.maxMana < MANA_MAX) s.maxMana += 1;
    s.mana = s.maxMana;
    for (var i = 0; i < s.board.length; i++) { var u = s.board[i]; u.sleeping = false; u.attacksLeft = 1; }
    drawCards(g, side, 1);
    checkEnd(g);
  }
  function drawCards(g, side, n) {
    var s = g[side];
    for (var i = 0; i < n; i++) {
      if (s.deck.length === 0) {
        s.fatigue += 1;
        log(g, 'fatigue', { side: side, n: s.fatigue });
        s.hp -= s.fatigue;
        checkEnd(g);
        continue;
      }
      var c = s.deck.pop();
      if (s.hand.length >= HAND_MAX) { log(g, 'burn', { side: side, id: c, uid: null }); continue; }
      var instc = inst(g, c);
      s.hand.push(instc);
      log(g, 'draw', { side: side, id: c, uid: instc.uid });
    }
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    var scope = e && e.target ? e.target : 'none';
    if (scope === 'none') return t ? err('bad-target') : ok({ target: null });
    if (!t) return err('need-target');
    if (t.side !== 'player' && t.side !== 'ai') return err('bad-target');
    if (t.kind === 'hero') {
      if (scope === 'friendly-unit') return err('bad-target');
      if ((scope === 'friendly' || scope === 'friendly-unit') && t.side !== side) return err('bad-target');
      return ok({ target: { side: t.side, kind: 'hero', uid: null } });
    }
    if (t.kind !== 'unit') return err('bad-target');
    var u = unitOnBoard(g, t.side, t.uid);
    if (!u || u.dead) return err('bad-target');
    if (scope !== 'any' && t.side !== side) return err('bad-target');
    return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var s = g[side], idx = handIndex(s, uid);
    if (idx < 0) return err('not-in-hand');
    var c = s.hand[idx];
    if (c.cost > s.mana) return err('no-mana');
    if (c.type === 'unit' && s.board.length >= BOARD_MAX) return err('board-full');
    if (c.type === 'spell' && c.effect) {
      var v = validTarget(g, side, c.effect, t);
      if (!v.ok) return v;
      return ok({ index: idx, target: v.target });
    }
    return ok({ index: idx, target: null });
  }
  function summon(g, side, c, sleeping) {
    c.side = side;
    c.sleeping = !!sleeping;
    c.attacksLeft = c.sleeping ? 0 : 1;
    c.dead = false;
    g[side].board.push(c);
    log(g, 'summon', { side: side, uid: c.uid, id: c.id });
  }
  function play(g, side, uid, t) {
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    var s = g[side], idx = v.index, c = s.hand[idx];
    s.hand.splice(idx, 1);
    s.mana -= c.cost;
    log(g, 'play', { side: side, uid: c.uid, id: c.id, cost: c.cost, target: v.target || null });
    if (c.type === 'unit') {
      summon(g, side, c, !c.charge);
    } else if (c.effect) {
      var e = c.effect, tgt = v.target;
      if (e.kind === 'damage') {
        if (tgt.kind === 'hero') dealDamage(g, tgt.side, null, e.n);
        else { var u = unitOnBoard(g, tgt.side, tgt.uid); if (u) dealDamage(g, tgt.side, u, e.n); }
      } else if (e.kind === 'heal') {
        if (tgt.kind === 'hero') {
          var hs = g[tgt.side]; hs.hp = Math.min(hs.maxHp, hs.hp + e.n);
          log(g, 'heal', { side: tgt.side, uid: null, n: e.n });
        } else {
          var u2 = unitOnBoard(g, tgt.side, tgt.uid);
          if (u2) { u2.hp = Math.min(u2.maxHp, u2.hp + e.n); log(g, 'heal', { side: tgt.side, uid: u2.uid, n: e.n }); }
        }
      } else if (e.kind === 'buff') {
        var u3 = unitOnBoard(g, tgt.side, tgt.uid);
        if (u3) { u3.atk += (e.atk || 0); u3.maxHp += (e.hp || 0); u3.hp += (e.hp || 0); log(g, 'buff', { side: tgt.side, uid: u3.uid, atk: e.atk || 0, hp: e.hp || 0 }); }
      } else if (e.kind === 'draw') {
        drawCards(g, side, e.n);
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ played: c.uid });
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var a = unitOnBoard(g, side, uid);
    if (!a) return err('not-on-board');
    if (a.sleeping) return err('sleeping');
    if (a.attacksLeft <= 0) return err('no-attacks');
    if (!t || (t.side !== 'player' && t.side !== 'ai')) return err('bad-target');
    if (t.side === side) return err('bad-target');
    if (t.kind === 'hero') { if (t.uid) return err('bad-target'); }
    else if (t.kind === 'unit') { if (!unitOnBoard(g, t.side, t.uid)) return err('bad-target'); }
    else return err('bad-target');
    var ts = taunts(g, other(side));
    if (ts.length > 0) {
      var isTauntTarget = t.kind === 'unit' && ts.some(function (u) { return u.uid === t.uid; });
      if (!isTauntTarget) return err('taunt');
    }
    return ok();
  }
  function attack(g, side, uid, t) {
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var a = unitOnBoard(g, side, uid);
    a.attacksLeft -= 1;
    log(g, 'attack', { side: side, uid: a.uid, target: { side: t.side, kind: t.kind, uid: t.kind === 'hero' ? null : t.uid } });
    if (t.kind === 'hero') {
      dealDamage(g, t.side, null, a.atk);
    } else {
      var d = unitOnBoard(g, t.side, t.uid);
      if (d) {
        dealDamage(g, t.side, d, a.atk);   // defender takes damage first
        if (!a.dead) dealDamage(g, side, a, d.atk);  // simultaneous counterdamage
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ attacked: a.uid });
  }
  function dealDamage(g, side, u, n) {
    if (u === null || u === undefined) {
      g[side].hp -= n;
      log(g, 'hero-damage', { side: side, n: n, hp: g[side].hp });
      return;
    }
    u.hp -= n;
    log(g, 'damage', { side: side, uid: u.uid, id: u.id, n: n, hp: u.hp });
    if (u.hp <= 0 && !u.dead) { u.dead = true; g.pending.push(u); }
  }
  function processDeaths(g) {
    var guard = 0;
    while (g.pending.length > 0 && guard < 200) {
      guard += 1;
      var u = g.pending.shift();
      var b = g[u.side].board, i = b.indexOf(u);
      if (i >= 0) b.splice(i, 1);
      log(g, 'death', { side: u.side, uid: u.uid, id: u.id });
      applyOnDeath(g, u);
    }
    g.pending.length = 0;
  }
  function applyOnDeath(g, u) {
    if (!u.onDeath) return;
    var od = u.onDeath, enemy = other(u.side);
    log(g, 'onDeath', { side: u.side, uid: u.uid, id: u.id, kind: od.kind, n: od.n });
    if (od.kind === 'damage-enemy-units') {
      var list = g[enemy].board.slice();
      for (var i = 0; i < list.length; i++) { var t = list[i]; if (!t.dead) dealDamage(g, enemy, t, od.n); }
    } else if (od.kind === 'damage-enemy-hero') {
      dealDamage(g, enemy, null, od.n);
    } else if (od.kind === 'draw') {
      drawCards(g, u.side, od.n);
    }
  }
  function checkEnd(g) {
    if (g.status !== 'playing') return;
    var p = g.player.hp <= 0, a = g.ai.hp <= 0;
    if (!p && !a) return;
    g.status = p && a ? 'draw' : (p ? 'lost' : 'won');
    log(g, 'game-over', { result: g.status });
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + a.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function aiPickTarget(g, c) {
    var e = c.effect;
    if (!e) return null;
    if (e.kind === 'damage') return { side: 'player', kind: 'hero', uid: null };
    if (e.kind === 'heal') return { side: 'ai', kind: 'hero', uid: null };
    if (e.kind === 'buff') {
      var b = g.ai.board;
      if (b.length === 0) return null;
      var best = b[0];
      for (var i = 1; i < b.length; i++) if (b[i].uid < best.uid) best = b[i];
      return { side: 'ai', kind: 'unit', uid: best.uid };
    }
    return null; // draw spells need no target
  }
  function aiDecide(g) {
    if (g.status !== 'playing' || g.active !== 'ai') return null;
    var s = g.ai, i, j;
    // attack first: ready units, strongest first
    var ready = s.board.filter(function (u) { return !u.sleeping && u.attacksLeft > 0; }).sort(byStatDesc);
    for (i = 0; i < ready.length; i++) {
      var u = ready[i];
      var ts = taunts(g, 'player');
      if (ts.length > 0) {
        ts.sort(function (a, b) { return a.uid - b.uid; });
        return { kind: 'attack', uid: u.uid, target: { side: 'player', kind: 'unit', uid: ts[0].uid } };
      }
      return { kind: 'attack', uid: u.uid, target: { side: 'player', kind: 'hero', uid: null } };
    }
    // then play the most expensive affordable card
    var playable = s.hand.filter(function (c) {
      if (c.cost > s.mana) return false;
      if (c.type === 'unit') return s.board.length < BOARD_MAX;
      var tv = validTarget(g, 'ai', c.effect, aiPickTarget(g, c));
      return tv.ok;
    }).sort(byCostDesc);
    if (playable.length > 0) {
      var c = playable[0];
      return { kind: 'play', uid: c.uid, target: aiPickTarget(g, c) };
    }
    return null;
  }
  function aiTurn(g) {
    startTurn(g, 'ai');
    var guard = 0;
    while (g.status === 'playing' && guard < 100) {
      guard += 1;
      var d = aiDecide(g);
      if (!d) break;
      var r = d.kind === 'play' ? play(g, 'ai', d.uid, d.target) : attack(g, 'ai', d.uid, d.target);
      if (!r || !r.ok) break;
    }
    endTurn(g, 'ai');
  }

  // ---- action entry point ----
  function act(g, action) {
    if (!action) return null;
    g.seq += 1;
    if (action.restart) {
      var ng = createGame({ seed: g.seed });
      for (var k in g) if (g.hasOwnProperty(k)) delete g[k];
      for (var k2 in ng) if (ng.hasOwnProperty(k2)) g[k2] = ng[k2];
      return ok({ restarted: true });
    }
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
