/* Garden Duel — deterministic 1v1 card battle core (COMPLETE).
 * World model: two sides ("player" / "ai"), each with a hero (30 hp), mana, a deck, a hand and a board (max 5
 * units). The active side plays cards and attacks; ending the player's turn runs the AI turn synchronously and
 * hands back to the player. Every random draw comes from the seeded generator, so the same seed + the same
 * action sequence always produces the same state.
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
    // R4: mana step-up + refill, wake own units (one attack each), draw 1. g.turn counts player turns.
    g.active = side;
    var s = g[side];
    if (side === 'player') g.turn += 1;
    s.maxMana = Math.min(MANA_MAX, s.maxMana + 1);
    s.mana = s.maxMana;
    for (var i = 0; i < s.board.length; i++) { s.board[i].sleeping = false; s.board[i].attacksLeft = 1; }
    drawCards(g, side, 1);
    checkEnd(g);
  }
  function drawCards(g, side, n) {
    // R7 (empty deck -> escalating hero damage, fatigue counter) and R8 (hand cap -> burn).
    var s = g[side];
    for (var i = 0; i < n; i++) {
      if (s.deck.length === 0) {
        s.fatigue += 1;
        log(g, 'fatigue', { side: side, n: s.fatigue });
        dealDamage(g, side, null, s.fatigue);
        continue;
      }
      var id = s.deck.shift();
      var c = inst(g, id);
      if (s.hand.length >= HAND_MAX) { log(g, 'burn', { side: side, id: id, uid: c.uid }); continue; }
      s.hand.push(c);
      log(g, 'draw', { side: side, id: id, uid: c.uid });
    }
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    // R11: legality of target t for effect e. Hero targets have uid null; unknown uids are bad-target.
    var spec = (e && e.target) ? e.target : 'none';
    var empty = !t || (!t.side && !t.kind);
    if (empty) {
      if (spec === 'none') return ok({ target: null });
      return err('need-target');
    }
    if (spec === 'none') return err('bad-target');
    if (t.side !== 'player' && t.side !== 'ai') return err('bad-target');
    if (t.kind === 'hero') {
      if (t.uid !== null && t.uid !== undefined) return err('bad-target');
      if (spec === 'friendly-unit') return err('bad-target');
      if (spec === 'friendly' && t.side !== side) return err('bad-target');
      return ok({ target: { side: t.side, kind: 'hero', uid: null } });
    }
    if (t.kind !== 'unit') return err('bad-target');
    var u = unitOnBoard(g, t.side, t.uid);
    if (!u) return err('bad-target');
    if ((spec === 'friendly' || spec === 'friendly-unit') && t.side !== side) return err('bad-target');
    return ok({ target: { side: t.side, kind: 'unit', uid: t.uid } });
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    // R9 / R10: precedence game-over, not-your-turn, not-in-hand, no-mana, board-full, then target check.
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var s = g[side], i = handIndex(s, uid);
    if (i < 0) return err('not-in-hand');
    var c = s.hand[i];
    if (s.mana < c.cost) return err('no-mana');
    if (c.type === 'unit') {
      if (s.board.length >= BOARD_MAX) return err('board-full');
      if (t) return err('bad-target');
      return ok({ index: i, target: null });
    }
    var v = validTarget(g, side, c.effect, t);
    if (!v.ok) return v;
    return ok({ index: i, target: v.target });
  }
  function summon(g, side, c, sleeping) {
    // R5: place instance on the board; a sleeping summon cannot attack this turn.
    c.side = side;
    c.sleeping = !!sleeping;
    c.attacksLeft = c.sleeping ? 0 : 1;
    c.dead = false;
    g[side].board.push(c);
    log(g, 'summon', { side: side, uid: c.uid, id: c.id });
  }
  function play(g, side, uid, t) {
    // R9–R13: validate, pay, log 'play', resolve the spell effect, deaths, end of game.
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    var s = g[side], c = s.hand[v.index];
    s.hand.splice(v.index, 1);
    s.mana -= c.cost;
    log(g, 'play', { side: side, uid: c.uid, id: c.id });
    if (c.type === 'unit') {
      summon(g, side, c, !c.charge);
    } else {
      var e = c.effect, tgt = v.target;
      if (e.kind === 'damage') {
        var du = tgt && tgt.kind === 'unit' ? unitOnBoard(g, tgt.side, tgt.uid) : null;
        dealDamage(g, tgt.side, du, e.n);
      } else if (e.kind === 'heal') {
        if (tgt.kind === 'hero') {
          var hs = g[tgt.side];
          hs.hp = Math.min(hs.maxHp, hs.hp + e.n);
          log(g, 'heal', { side: tgt.side, n: e.n });
        } else {
          var hu = unitOnBoard(g, tgt.side, tgt.uid);
          if (hu) { hu.hp = Math.min(hu.maxHp, hu.hp + e.n); log(g, 'heal', { uid: hu.uid, n: e.n }); }
        }
      } else if (e.kind === 'buff') {
        var bu = unitOnBoard(g, tgt.side, tgt.uid);
        if (bu) { bu.atk += e.atk; bu.hp += e.hp; bu.maxHp += e.hp; log(g, 'buff', { uid: bu.uid, atk: e.atk, hp: e.hp }); }
      } else if (e.kind === 'draw') {
        drawCards(g, side, e.n);
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ played: uid });
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    // R14–R16: precedence game-over, not-your-turn, not-on-board, sleeping, no-attacks, bad-target, taunt.
    if (g.status !== 'playing') return err('game-over');
    if (g.active !== side) return err('not-your-turn');
    var u = unitOnBoard(g, side, uid);
    if (!u) return err('not-on-board');
    if (u.sleeping) return err('sleeping');
    if (u.attacksLeft <= 0) return err('no-attacks');
    if (!t || (t.side !== 'player' && t.side !== 'ai')) return err('bad-target');
    if (t.side === side) return err('bad-target');
    var foe = other(side);
    if (t.kind === 'hero') {
      if (t.uid !== null && t.uid !== undefined) return err('bad-target');
      if (taunts(g, foe).length > 0) return err('taunt');
      return ok();
    }
    if (t.kind !== 'unit') return err('bad-target');
    var d = unitOnBoard(g, foe, t.uid);
    if (!d) return err('bad-target');
    if (!d.taunt && taunts(g, foe).length > 0) return err('taunt');
    return ok();
  }
  function attack(g, side, uid, t) {
    // R17: simultaneous combat damage; the attack is spent up front.
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    var a = unitOnBoard(g, side, uid);
    var foe = other(side);
    log(g, 'attack', { side: side, uid: uid, target: { side: t.side, kind: t.kind, uid: t.kind === 'hero' ? null : t.uid } });
    a.attacksLeft -= 1;
    if (t.kind === 'hero') {
      dealDamage(g, foe, null, a.atk);
    } else {
      var d = unitOnBoard(g, foe, t.uid);
      if (d) {
        var back = d.atk;  // read the retaliation before any damage lands (simultaneous resolution)
        dealDamage(g, foe, d, a.atk);
        dealDamage(g, side, a, back);
      }
    }
    processDeaths(g);
    checkEnd(g);
    return ok({ attacked: uid });
  }
  function dealDamage(g, side, u, n) {
    // R17 / R18: hero damage when u is null; units at <= 0 hp are queued for processDeaths.
    if (!(n > 0)) return;
    if (!u) {
      g[side].hp -= n;
      log(g, 'hero-damage', { side: side, n: n });
      checkEnd(g);
      return;
    }
    u.hp -= n;
    log(g, 'damage', { uid: u.uid, n: n });
    if (u.hp <= 0 && !u.dead) { u.dead = true; g.pending.push(u); }
  }
  function processDeaths(g) {
    // R19: drain the pending queue; deaths caused by on-death effects join the queue (cascades, no double fire).
    var guard = 0;
    while (g.pending.length > 0 && guard++ < 500) {
      var u = g.pending.shift();
      var s = g[u.side];
      var idx = s.board.indexOf(u);
      if (idx >= 0) s.board.splice(idx, 1);
      log(g, 'death', { side: u.side, uid: u.uid, id: u.id });
      applyOnDeath(g, u);
    }
  }
  function applyOnDeath(g, u) {
    // R19: three on-death kinds from the card table.
    var od = u.onDeath; if (!od) return;
    log(g, 'onDeath', { side: u.side, uid: u.uid, kind: od.kind, n: od.n });
    var foe = other(u.side);
    if (od.kind === 'damage-enemy-units') {
      var list = g[foe].board.slice();
      for (var i = 0; i < list.length; i++) dealDamage(g, foe, list[i], od.n);
    } else if (od.kind === 'damage-enemy-hero') {
      dealDamage(g, foe, null, od.n);
    } else if (od.kind === 'draw') {
      drawCards(g, u.side, od.n);
    }
  }
  function checkEnd(g) {
    // R20: won / lost / draw; only the first transition is logged.
    if (g.status !== 'playing') return;
    var pd = g.player.hp <= 0, ad = g.ai.hp <= 0;
    if (!pd && !ad) return;
    g.status = (pd && ad) ? 'draw' : (pd ? 'lost' : 'won');
    log(g, 'game-over', { status: g.status });
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + a.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function byUid(a, b) { return a.uid - b.uid; }
  function aiSpellTarget(g, c) {
    var e = c.effect, s = g.ai;
    if (e.kind === 'draw') return null;  // target spec 'none'
    if (e.kind === 'damage') {
      var enemy = g.player.board.slice().sort(byUid);
      for (var i = 0; i < enemy.length; i++) if (enemy[i].hp <= e.n) return { side: 'player', kind: 'unit', uid: enemy[i].uid };
      return { side: 'player', kind: 'hero', uid: null };
    }
    if (e.kind === 'heal') {
      if (s.hp < s.maxHp) return { side: 'ai', kind: 'hero', uid: null };
      var mine = s.board.slice().sort(byUid);
      if (mine.length) return { side: 'ai', kind: 'unit', uid: mine[0].uid };
      return undefined;
    }
    if (e.kind === 'buff') {
      var b = s.board.slice().sort(byStatDesc);
      if (b.length) return { side: 'ai', kind: 'unit', uid: b[0].uid };
      return undefined;
    }
    return undefined;
  }
  function aiDecide(g) {
    // R21: deterministic next action (plays by descending cost, then attacks), going through play()/attack().
    if (g.status !== 'playing' || g.active !== 'ai') return null;
    var s = g.ai, hand = s.hand.slice().sort(byCostDesc), i, c;
    for (i = 0; i < hand.length; i++) {
      c = hand[i];
      if (c.cost > s.mana) continue;
      if (c.type === 'unit') {
        if (s.board.length >= BOARD_MAX) continue;
        if (canPlay(g, 'ai', c.uid, null).ok) return { kind: 'play', uid: c.uid, target: null };
      } else {
        var tgt = aiSpellTarget(g, c);
        if (tgt === undefined) continue;
        if (canPlay(g, 'ai', c.uid, tgt).ok) return { kind: 'play', uid: c.uid, target: tgt };
      }
    }
    var units = s.board.slice().sort(byUid);
    for (i = 0; i < units.length; i++) {
      var u = units[i];
      if (u.sleeping || u.attacksLeft <= 0 || u.atk <= 0) continue;
      var ts = taunts(g, 'player').sort(byUid);
      var target;
      if (ts.length > 0) {
        target = { side: 'player', kind: 'unit', uid: ts[0].uid };
      } else {
        var enemy = g.player.board.slice().sort(byUid);
        var kill = null;
        for (var j = 0; j < enemy.length; j++) if (enemy[j].hp <= u.atk) { kill = enemy[j]; break; }
        target = kill ? { side: 'player', kind: 'unit', uid: kill.uid } : { side: 'player', kind: 'hero', uid: null };
      }
      if (canAttack(g, 'ai', u.uid, target).ok) return { kind: 'attack', uid: u.uid, target: target };
    }
    return null;
  }
  function aiTurn(g) {
    // R22: start of turn, decide until null, end of turn — all synchronous.
    startTurn(g, 'ai');
    var guard = 0;
    while (g.status === 'playing' && guard++ < 200) {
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
