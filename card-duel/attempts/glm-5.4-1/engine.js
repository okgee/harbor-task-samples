/* Garden Duel — deterministic 1v1 card battle core.
 * Rules R1–R24 implemented; card table / deck list / seeded RNG / act() / state() untouched. */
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
    var s = g[side], i;
    if (side === 'player') g.turn += 1;
    g.active = side;
    if (s.maxMana < MANA_MAX) s.maxMana += 1;
    s.mana = s.maxMana;
    for (i = 0; i < s.board.length; i++) { s.board[i].sleeping = false; s.board[i].attacksLeft = 1; }
    drawCards(g, side, 1);
    checkEnd(g);
  }
  function drawCards(g, side, n) {
    var s = g[side], i, c, burned;
    for (i = 0; i < n; i++) {
      if (s.deck.length === 0) {
        s.fatigue += 1;
        log(g, 'fatigue', { side: side, n: s.fatigue });
        dealDamage(g, side, null, s.fatigue);
        continue;
      }
      c = s.deck.shift();
      if (s.hand.length >= HAND_MAX) {
        burned = { uid: g.uid++, id: c };
        log(g, 'burn', { side: side, id: c, uid: burned.uid });
      } else {
        var inst2 = inst(g, c);
        s.hand.push(inst2);
        log(g, 'draw', { side: side, id: c, uid: inst2.uid });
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
    if (!t || (t.side !== 'player' && t.side !== 'ai')) return err('need-target');
    if (t.kind === 'hero') {
      if (t.uid !== null && typeof t.uid !== 'undefined' && t.uid !== null) return err('bad-target');
      if (mode === 'any' || mode === 'friendly') {
        if (mode === 'friendly' && t.side !== side) return err('bad-target');
        return ok({ target: { side: t.side, kind: 'hero', uid: null } });
      }
      return err('bad-target');
    }
    if (t.kind === 'unit') {
      var u = unitOnBoard(g, t.side, t.uid);
      if (!u || u.dead) return err('bad-target');
      if (mode === 'any') return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
      if (mode === 'friendly' || mode === 'friendly-unit') {
        if (t.side !== side) return err('bad-target');
        return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
      }
      return err('bad-target');
    }
    return err('bad-target');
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
      return ok({ index: idx, target: null });
    }
    var v = validTarget(g, side, c.effect, t);
    if (!v.ok) return v;
    return ok({ index: idx, target: v.target });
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
    var s = g[side];
    var c = s.hand.splice(v.index, 1)[0];
    s.mana -= c.cost;
    log(g, 'play', { side: side, uid: c.uid, id: c.id });
    if (c.type === 'unit') {
      summon(g, side, c, !c.charge);
    } else {
      var e = c.effect, tg = v.target, u, en;
      if (e.kind === 'damage') {
        if (tg.kind === 'hero') dealDamage(g, tg.side, null, e.n);
        else { u = unitOnBoard(g, tg.side, tg.uid); if (u) dealDamage(g, tg.side, u, e.n); }
        processDeaths(g);
      } else if (e.kind === 'heal') {
        if (tg.kind === 'hero') { en = g[tg.side]; en.hp = Math.min(en.maxHp, en.hp + e.n); log(g, 'heal', { side: tg.side, kind: 'hero', n: e.n }); }
        else { u = unitOnBoard(g, tg.side, tg.uid); if (u) { u.hp = Math.min(u.maxHp, u.hp + e.n); log(g, 'heal', { side: tg.side, kind: 'unit', uid: u.uid, n: e.n }); } }
      } else if (e.kind === 'buff') {
        u = unitOnBoard(g, tg.side, tg.uid);
        if (u) { u.atk += e.atk; u.hp += e.hp; u.maxHp += e.hp; log(g, 'buff', { side: tg.side, uid: u.uid, atk: e.atk, hp: e.hp }); }
      } else if (e.kind === 'draw') {
        drawCards(g, side, e.n);
      }
    }
    checkEnd(g);
    return ok({ played: uid });
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var u = unitOnBoard(g, side, uid);
    if (!u || u.dead) return err('not-on-board');
    if (u.sleeping) return err('sleeping');
    if (u.attacksLeft <= 0) return err('no-attacks');
    if (!t || (t.side !== 'player' && t.side !== 'ai') || (t.kind !== 'hero' && t.kind !== 'unit')) return err('bad-target');
    if (t.side === side) return err('bad-target');
    if (t.kind === 'unit') {
      var d = unitOnBoard(g, t.side, t.uid);
      if (!d || d.dead) return err('bad-target');
    }
    var ts = taunts(g, other(side));
    if (ts.length > 0) {
      var isTaunt = t.kind === 'unit' && (function () { for (var i = 0; i < ts.length; i++) if (ts[i].uid === t.uid) return true; return false; })();
      if (!isTaunt) return err('taunt');
    }
    return ok();
  }
  function attack(g, side, uid, t) {
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var a = unitOnBoard(g, side, uid);
    a.attacksLeft -= 1;
    log(g, 'attack', { side: side, uid: uid, tside: t.side, tkind: t.kind, tuid: t.kind === 'unit' ? t.uid : null });
    if (t.kind === 'hero') {
      dealDamage(g, t.side, null, a.atk);
    } else {
      var d = unitOnBoard(g, t.side, t.uid);
      if (d) {
        var dAtk = d.atk, dHp = d.hp;
        dealDamage(g, t.side, d, a.atk);
        // simultaneous: attacker still takes the defender's hit even if defender died
        dealDamage(g, side, a, dAtk);
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ attacked: uid });
  }
  function dealDamage(g, side, u, n) {
    if (typeof n !== 'number' || n <= 0) return;
    if (u === null) {
      var s = g[side];
      s.hp -= n;
      log(g, 'hero-damage', { side: side, n: n, hp: s.hp });
    } else {
      if (u.dead) return;
      u.hp -= n;
      log(g, 'damage', { side: side, uid: u.uid, n: n, hp: u.hp });
      if (u.hp <= 0 && !u.dead) { u.dead = true; g.pending.push(u); }
    }
  }
  function processDeaths(g) {
    var u, b, i;
    while (g.pending.length > 0) {
      u = g.pending.shift();
      b = g[u.side].board;
      i = b.indexOf(u);
      if (i >= 0) b.splice(i, 1);
      log(g, 'death', { side: u.side, uid: u.uid, id: u.id });
      if (u.onDeath) {
        log(g, 'onDeath', { side: u.side, uid: u.uid, kind: u.onDeath.kind });
        applyOnDeath(g, u);
      }
    }
  }
  function applyOnDeath(g, u) {
    var od = u.onDeath, en = other(u.side), targets, i;
    if (od.kind === 'damage-enemy-units') {
      targets = g[en].board.slice();
      for (i = 0; i < targets.length; i++) dealDamage(g, en, targets[i], od.n);
    } else if (od.kind === 'damage-enemy-hero') {
      dealDamage(g, en, null, od.n);
    } else if (od.kind === 'draw') {
      drawCards(g, u.side, od.n);
    }
  }
  function checkEnd(g) {
    if (g.status !== 'playing') return;
    var pd = g.player.hp <= 0, ad = g.ai.hp <= 0;
    if (!pd && !ad) return;
    g.status = pd && ad ? 'draw' : (ad ? 'won' : 'lost');
    log(g, 'game-over', { status: g.status });
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + b.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function aiDecide(g) {
    if (g.status !== 'playing' || g.active !== 'ai') return null;
    var s = g.ai, i, c, actn;
    var hand = s.hand.slice().sort(byCostDesc);
    for (i = 0; i < hand.length; i++) {
      c = hand[i];
      if (c.cost > s.mana) continue;
      if (c.type === 'unit') {
        if (s.board.length >= BOARD_MAX) continue;
        actn = { kind: 'play', uid: c.uid };
        if (canPlay(g, 'ai', c.uid, null).ok) return actn;
        continue;
      }
      var e = c.effect, mode = e.target, cands = [], p, pl;
      if (mode === 'none') {
        if (canPlay(g, 'ai', c.uid, null).ok) return { kind: 'play', uid: c.uid };
        continue;
      }
      if (mode === 'any' || mode === 'friendly' || mode === 'friendly-unit') {
        // enemy units (for damage), own hero/units (heal/buff), enemy hero
        var enemyBoard = g.player.board.slice().sort(byStatDesc);
        var ownBoard = s.board.slice().sort(function (a, b) { return a.uid - b.uid; });
        if (e.kind === 'damage') {
          for (p = 0; p < enemyBoard.length; p++) if (enemyBoard[p].hp <= e.n) cands.push({ side: 'player', kind: 'unit', uid: enemyBoard[p].uid });
          for (p = 0; p < enemyBoard.length; p++) cands.push({ side: 'player', kind: 'unit', uid: enemyBoard[p].uid });
          cands.push({ side: 'player', kind: 'hero', uid: null });
        } else if (e.kind === 'heal') {
          if (s.hp < s.maxHp) cands.push({ side: 'ai', kind: 'hero', uid: null });
          for (p = 0; p < ownBoard.length; p++) if (ownBoard[p].hp < ownBoard[p].maxHp) cands.push({ side: 'ai', kind: 'unit', uid: ownBoard[p].uid });
        } else if (e.kind === 'buff') {
          for (p = 0; p < ownBoard.length; p++) cands.push({ side: 'ai', kind: 'unit', uid: ownBoard[p].uid });
        }
        for (pl = 0; pl < cands.length; pl++) {
          if (canPlay(g, 'ai', c.uid, cands[pl]).ok) return { kind: 'play', uid: c.uid, target: cands[pl] };
        }
      }
    }
    // attacks
    var board = s.board.slice().sort(function (a, b) { return a.uid - b.uid; });
    var ts = taunts(g, 'player').sort(function (a, b) { return a.uid - b.uid; });
    for (i = 0; i < board.length; i++) {
      var u = board[i];
      if (u.sleeping || u.attacksLeft <= 0 || u.atk <= 0) continue;
      var targets = [];
      for (p = 0; p < ts.length; p++) targets.push({ side: 'player', kind: 'unit', uid: ts[p].uid });
      if (ts.length === 0) targets.push({ side: 'player', kind: 'hero', uid: null });
      for (p = 0; p < targets.length; p++) {
        if (canAttack(g, 'ai', u.uid, targets[p]).ok) return { kind: 'attack', uid: u.uid, target: targets[p] };
      }
    }
    return null;
  }
  function aiTurn(g) {
    startTurn(g, 'ai');
    var guard = 0;
    while (g.status === 'playing' && guard < 100) {
      var a = aiDecide(g);
      if (!a) break;
      if (a.kind === 'play') play(g, 'ai', a.uid, a.target);
      else if (a.kind === 'attack') attack(g, 'ai', a.uid, a.target);
      else break;
      guard++;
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
