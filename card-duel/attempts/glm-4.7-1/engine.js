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
    if (side === 'player') g.turn += 1;
    var s = g[side], i;
    g.active = side;
    if (s.maxMana < MANA_MAX) s.maxMana += 1;
    s.mana = s.maxMana;
    for (i = 0; i < s.board.length; i++) {
      var u = s.board[i];
      if (!u.dead) { u.sleeping = false; u.attacksLeft = 1; }
    }
    drawCards(g, side, 1);
  }
  function drawCards(g, side, n) {
    var s = g[side], i, c;
    for (i = 0; i < n; i++) {
      if (g.status !== 'playing') return;
      if (s.deck.length === 0) {
        s.fatigue += 1;
        log(g, 'fatigue', { side: side, n: s.fatigue });
        s.hp -= s.fatigue;
        log(g, 'hero-damage', { side: side, n: s.fatigue, hp: s.hp, cause: 'fatigue' });
        checkEnd(g);
        continue;
      }
      c = s.deck.shift();
      if (s.hand.length >= HAND_MAX) { log(g, 'burn', { side: side, id: c, uid: null }); continue; }
      var u = inst(g, c);
      s.hand.push(u);
      log(g, 'draw', { side: side, id: c, uid: u.uid });
    }
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    var spec = e && e.effect ? e.effect.target : 'none';
    if (spec === 'none') {
      if (t) return err('bad-target');
      return ok({ target: null });
    }
    if (!t) return err('need-target');
    if (t.side !== 'player' && t.side !== 'ai') return err('bad-target');
    if (t.kind === 'hero') {
      if (t.uid != null) return err('bad-target');
    } else if (t.kind === 'unit') {
      if (t.uid == null || !unitOnBoard(g, t.side, t.uid)) return err('bad-target');
    } else return err('bad-target');
    if (spec === 'any') return ok({ target: { side: t.side, kind: t.kind, uid: t.kind === 'hero' ? null : t.uid } });
    if (spec === 'friendly') {
      if (t.side !== side) return err('bad-target');
      return ok({ target: { side: t.side, kind: t.kind, uid: t.kind === 'hero' ? null : t.uid } });
    }
    if (spec === 'friendly-unit') {
      if (t.side !== side || t.kind !== 'unit') return err('bad-target');
      return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
    }
    return err('bad-target');
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var s = g[side], i = handIndex(s, uid);
    if (i < 0) return err('not-in-hand');
    var c = s.hand[i];
    if (c.cost > s.mana) return err('no-mana');
    if (c.type === 'unit' && s.board.length >= BOARD_MAX) return err('board-full');
    if (c.type === 'spell') {
      var v = validTarget(g, side, c, t);
      if (!v.ok) return v;
      return ok({ index: i, target: v.target });
    }
    return ok({ index: i, target: null });
  }
  function summon(g, side, c, sleeping) {
    c.side = side;
    c.dead = false;
    c.sleeping = !!sleeping;
    c.attacksLeft = c.sleeping ? 0 : 1;
    g[side].board.push(c);
    log(g, 'summon', { side: side, uid: c.uid, id: c.id, sleeping: c.sleeping });
  }
  function play(g, side, uid, t) {
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    var s = g[side], c = s.hand[v.index];
    s.hand.splice(v.index, 1);
    s.mana -= c.cost;
    var target = v.target != null ? v.target : (t ? t : null);
    log(g, 'play', { side: side, uid: c.uid, id: c.id, cost: c.cost, target: target || undefined });
    if (c.type === 'unit') {
      summon(g, side, c, !c.charge);
    } else {
      var ef = c.effect;
      if (ef.kind === 'damage') {
        if (target.kind === 'hero') dealDamage(g, target.side, null, ef.n);
        else { var u = unitOnBoard(g, target.side, target.uid); if (u) dealDamage(g, target.side, u, ef.n); }
      } else if (ef.kind === 'heal') {
        if (target.kind === 'hero') {
          var hs = g[target.side];
          hs.hp = Math.min(hs.maxHp, hs.hp + ef.n);
          log(g, 'heal', { side: target.side, n: ef.n, hp: hs.hp });
        } else {
          var hu = unitOnBoard(g, target.side, target.uid);
          if (hu) { hu.hp = Math.min(hu.maxHp, hu.hp + ef.n); log(g, 'heal', { side: target.side, uid: hu.uid, n: ef.n, hp: hu.hp }); }
        }
      } else if (ef.kind === 'buff') {
        var bu = unitOnBoard(g, target.side, target.uid);
        if (bu) {
          bu.atk += (ef.atk || 0);
          bu.hp += (ef.hp || 0);
          bu.maxHp += (ef.hp || 0);
          log(g, 'buff', { side: target.side, uid: bu.uid, atk: bu.atk, hp: bu.hp, maxHp: bu.maxHp });
        }
      } else if (ef.kind === 'draw') {
        drawCards(g, side, ef.n);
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
    var u = unitOnBoard(g, side, uid);
    if (!u) return err('not-on-board');
    if (u.sleeping) return err('sleeping');
    if (u.attacksLeft <= 0) return err('no-attacks');
    if (!t || (t.side !== 'player' && t.side !== 'ai')) return err('bad-target');
    if (t.side === side) return err('bad-target');
    if (t.kind === 'hero') { if (t.uid != null) return err('bad-target'); }
    else if (t.kind === 'unit') { if (t.uid == null || !unitOnBoard(g, t.side, t.uid)) return err('bad-target'); }
    else return err('bad-target');
    var ts = taunts(g, other(side));
    if (ts.length > 0) {
      var isTaunt = t.kind === 'unit' && unitOnBoard(g, t.side, t.uid) && unitOnBoard(g, t.side, t.uid).taunt;
      if (!isTaunt) return err('taunt');
    }
    return ok({ attacker: u });
  }
  function attack(g, side, uid, t) {
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var u = v.attacker;
    u.attacksLeft -= 1;
    log(g, 'attack', { side: side, uid: uid, target: { side: t.side, kind: t.kind, uid: t.kind === 'hero' ? null : t.uid } });
    if (t.kind === 'hero') {
      dealDamage(g, t.side, null, u.atk);
    } else {
      var d = unitOnBoard(g, t.side, t.uid);
      if (d) {
        var counter = d.dead ? 0 : d.atk;
        dealDamage(g, t.side, d, u.atk);
        dealDamage(g, side, u, counter);
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ attacked: uid });
  }
  function dealDamage(g, side, u, n) {
    if (u == null) {
      var s = g[side];
      s.hp -= n;
      log(g, 'hero-damage', { side: side, n: n, hp: s.hp });
      return;
    }
    if (u.dead) return;
    u.hp -= n;
    log(g, 'damage', { side: side, uid: u.uid, id: u.id, n: n, hp: u.hp });
    if (u.hp <= 0) { u.dead = true; g.pending.push(u); }
  }
  function processDeaths(g) {
    var guard = 0;
    while (g.pending.length > 0 && guard < 200) {
      guard += 1;
      var u = g.pending.shift();
      var side = u.side;
      if (!side) continue;
      var b = g[side].board, idx = -1, i;
      for (i = 0; i < b.length; i++) if (b[i] === u) { idx = i; break; }
      if (idx < 0) continue;
      b.splice(idx, 1);
      log(g, 'death', { side: side, uid: u.uid, id: u.id });
      if (u.onDeath) applyOnDeath(g, u);
    }
    g.pending.length = 0;
  }
  function applyOnDeath(g, u) {
    var od = u.onDeath;
    log(g, 'onDeath', { side: u.side, uid: u.uid, id: u.id, kind: od.kind, n: od.n });
    if (od.kind === 'damage-enemy-units') {
      var enemies = g[other(u.side)].board.slice(), i;
      for (i = 0; i < enemies.length; i++) dealDamage(g, other(u.side), enemies[i], od.n);
    } else if (od.kind === 'damage-enemy-hero') {
      dealDamage(g, other(u.side), null, od.n);
    } else if (od.kind === 'draw') {
      drawCards(g, u.side, od.n);
    }
    processDeaths(g);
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
    var s = g.ai, e = g.player, ef = c.effect, i;
    if (ef.kind === 'damage') {
      var units = e.board.filter(function (u) { return !u.dead; }).sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; });
      for (i = 0; i < units.length; i++) if (units[i].hp <= ef.n) return { side: 'player', kind: 'unit', uid: units[i].uid };
      return { side: 'player', kind: 'hero', uid: null };
    }
    if (ef.kind === 'heal') {
      if (s.hp < s.maxHp) return { side: 'ai', kind: 'hero', uid: null };
      var hurt = s.board.filter(function (u) { return !u.dead && u.hp < u.maxHp; }).sort(byStatDesc);
      if (hurt.length > 0) return { side: 'ai', kind: 'unit', uid: hurt[0].uid };
      return null;
    }
    if (ef.kind === 'buff') {
      var cands = s.board.filter(function (u) { return !u.dead; }).sort(byStatDesc);
      if (cands.length > 0) return { side: 'ai', kind: 'unit', uid: cands[0].uid };
      return null;
    }
    return null;
  }
  function aiDecide(g) {
    if (g.status !== 'playing') return null;
    if (g.active !== 'ai') return null;
    var s = g.ai, i, j;
    var hand = s.hand.slice().sort(byCostDesc);
    for (i = 0; i < hand.length; i++) {
      var c = hand[i];
      if (c.cost > s.mana) continue;
      if (c.type === 'unit') {
        if (s.board.length < BOARD_MAX) return { kind: 'play', uid: c.uid, target: null };
      } else {
        var tgt = aiPickTarget(g, c);
        var v = validTarget(g, 'ai', c, tgt);
        if (v.ok) return { kind: 'play', uid: c.uid, target: v.target };
      }
    }
    var board = s.board.slice().sort(function (a, b) { return a.uid - b.uid; });
    for (j = 0; j < board.length; j++) {
      var u = board[j];
      if (u.sleeping || u.attacksLeft <= 0 || u.dead) continue;
      var ts = taunts(g, 'player');
      if (ts.length > 0) {
        var tsSorted = ts.slice().sort(function (a, b) { return a.hp - b.hp || a.uid - b.uid; });
        return { kind: 'attack', uid: u.uid, target: { side: 'player', kind: 'unit', uid: tsSorted[0].uid } };
      }
      return { kind: 'attack', uid: u.uid, target: { side: 'player', kind: 'hero', uid: null } };
    }
    return null;
  }
  function aiTurn(g) {
    startTurn(g, 'ai');
    var guard = 0;
    while (g.status === 'playing' && guard < 60) {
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
