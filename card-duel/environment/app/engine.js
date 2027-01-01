/* Garden Duel — deterministic 1v1 card battle core (STARTER).
 * Fourteen functions below are left for you (search for TODO). Everything else — the card table, the deck list,
 * the seeded generator, the action entry point act(), the state() contract — is complete and must keep working.
 * brief.md / instruction.md describe the rules R1–R24; the verifier scores 35 checkpoints and fails closed
 * (reward 0) when a given 1-cost unit cannot be played to the board.
 *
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
    // TODO (R4): per R4. g.turn counts player turns (increment it here when the player's turn starts).
    g.active = side;
  }
  function drawCards(g, side, n) {
    // TODO (R7, R8): per R7 (empty deck) and R8 (hand limit). Log 'draw' / 'fatigue' / 'burn' events.
  }
  function endTurn(g, side) { log(g, 'turn-end', { side: side }); }

  // ---- helpers ----
  function unitOnBoard(g, side, uid) { var b = g[side].board; for (var i = 0; i < b.length; i++) if (b[i].uid === uid) return b[i]; return null; }
  function handIndex(s, uid) { for (var i = 0; i < s.hand.length; i++) if (s.hand[i].uid === uid) return i; return -1; }
  function taunts(g, side) { return g[side].board.filter(function (u) { return u.taunt && !u.dead; }); }
  function validTarget(g, side, e, t) {
    // TODO (R11): decide whether target t is legal for effect e. Return ok({ target: {side, kind, uid} }) or
    // err('need-target') / err('bad-target'). uid is null for a hero target.
    return err('not-implemented');
  }

  // ---- playing cards ----
  function canPlay(g, side, uid, t) {
    // TODO (R9, R10): check the card can be played now. Error codes in order of precedence: game-over,
    // not-your-turn, not-in-hand, no-mana, board-full (units), then the target check. Return ok({ index, target }).
    return err('not-implemented');
  }
  function summon(g, side, c, sleeping) {
    // TODO (R5): put instance c onto the board of side. Set side / sleeping / attacksLeft / dead on it and
    // log 'summon'. Whether it may attack this turn follows from the sleeping flag.
    log(g, 'summon', { side: side, uid: c.uid, id: c.id });
  }
  function play(g, side, uid, t) {
    // TODO (R9–R13): play the card (unit or spell) per R9–R13. Pay the cost, log 'play', resolve the effect
    // (damage / heal / buff / draw) and check for the end of the game. Return ok({ played: uid }) or the error.
    var v = canPlay(g, side, uid, t); if (!v.ok) return v;
    return err('not-implemented');
  }

  // ---- combat ----
  function canAttack(g, side, uid, t) {
    // TODO (R14–R16): check the attack is legal. Error codes: game-over, not-your-turn, not-on-board, sleeping,
    // no-attacks, bad-target, taunt. Return ok() or err(code).
    return err('not-implemented');
  }
  function attack(g, side, uid, t) {
    // TODO (R17): resolve one attack per R17. Log 'attack', spend attacksLeft, resolve damage, process deaths,
    // check for the end of the game. Return ok({ attacked: uid }) or the error.
    var v = canAttack(g, side, uid, t); if (!v.ok) return v;
    return err('not-implemented');
  }
  function dealDamage(g, side, u, n) {
    // TODO (R17, R18): apply n damage to unit u (or to the hero of side when u is null). Log 'hero-damage' or
    // 'damage'; a unit that drops to 0 or below must be marked and queued so processDeaths can handle it.
  }
  function processDeaths(g) {
    // TODO (R19): drain the pending queue. Remove each unit from its board, log 'death', and fire its on-death
    // effect (log 'onDeath') — including for units killed by an on-death effect.
  }
  function applyOnDeath(g, u) {
    // TODO (R19): resolve the three on-death kinds in the card table (damage-enemy-units / damage-enemy-hero / draw).
  }
  function checkEnd(g) {
    // TODO (R20): set g.status to 'won' / 'lost' / 'draw' when a hero is at 0 or below and log 'game-over'.
  }

  // ---- AI (deterministic priority) ----
  function byCostDesc(a, b) { return b.cost - a.cost || a.uid - b.uid; }
  function byStatDesc(a, b) { return (b.atk + b.hp) - (a.atk + a.hp) || a.uid - b.uid; }
  function sum(arr, f) { var t = 0; for (var i = 0; i < arr.length; i++) t += f(arr[i]); return t; }
  function aiDecide(g) {
    // TODO (R21): return the AI's next action { kind: 'play' | 'attack', uid, target } or null when it has
    // nothing to do. It must depend only on the current state (deterministic) and respect the same rules as
    // the player (it goes through play() / attack()).
    return null;
  }
  function aiTurn(g) {
    // TODO (R22): run the AI's turn to completion: start of turn, repeated aiDecide() until it returns null,
    // end of turn.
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
