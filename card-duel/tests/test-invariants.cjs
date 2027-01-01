// Invariant / property tests for the garden-duel engine (no browser). Complements tools/smoke_node.cjs (rule-level
// checks) with whole-game invariants over many seeds. Run against the ORACLE by default:
//   ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs
//   ENGINE=environment/app/engine.js  node tests/test-invariants.cjs   -> starter, must FAIL
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const target = path.resolve(process.env.ENGINE || path.join(ROOT, 'solution/engine.oracle.js'));
const E = require(target);
console.log('engine under test:', path.relative(ROOT, target));

let pass = 0, fail = 0; const failed = [];
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; failed.push(name); console.log('FAIL', name, detail === undefined ? '' : JSON.stringify(detail).slice(0, 300)); } };
const fresh = (seed) => E.createGame({ seed });
const S = (g) => E.state(g);

// ---- tables (the brief's numbers) ----
{
  const C = E.CARDS, ids = Object.keys(C);
  ok('14 cards: 8 units + 6 spells', ids.length === 14 && ids.filter(k => C[k].type === 'unit').length === 8 && ids.filter(k => C[k].type === 'spell').length === 6, ids);
  ok('every card: id matches key, cost 1..5, name non-empty', ids.every(k => C[k].id === k && C[k].cost >= 1 && C[k].cost <= 5 && typeof C[k].name === 'string' && C[k].name.length > 0));
  ok('units have atk/hp >= 0 and hp >= 1; spells carry an effect', ids.every(k => C[k].type === 'unit' ? (C[k].atk >= 0 && C[k].hp >= 1 && !C[k].effect) : (C[k].effect && C[k].atk === undefined)));
  const fx = ids.filter(k => C[k].effect).map(k => C[k].effect);
  ok('spell effects use only the four kinds and four targets', fx.every(e => ['damage', 'heal', 'buff', 'draw'].includes(e.kind) && ['any', 'friendly', 'friendly-unit', 'none'].includes(e.target)), fx);
  ok('exactly 3 units have an on-death effect, 2 have taunt, 1 has charge', ids.filter(k => C[k].onDeath).length === 3 && ids.filter(k => C[k].taunt).length === 2 && ids.filter(k => C[k].charge).length === 1);
  const od = ids.filter(k => C[k].onDeath).map(k => C[k].onDeath.kind);
  ok('on-death kinds are the three documented ones', od.sort().join() === 'damage-enemy-hero,damage-enemy-units,draw', od);
  ok('DECK_LIST has 30 entries and every entry is a card', E.DECK_LIST.length === 30 && E.DECK_LIST.every(id => C[id]));
  const counts = {}; E.DECK_LIST.forEach(id => { counts[id] = (counts[id] || 0) + 1; });
  ok('deck list = every card x2 + one extra sprout + one extra spark (sprout / spark x3, the rest x2)', ids.every(k => counts[k] === (k === 'sprout' || k === 'spark' ? 3 : 2)), counts);
  ok('constants: 30 hp, hand 10, board 5, mana 10, start hand 4', E.HERO_HP === 30 && E.HAND_MAX === 10 && E.BOARD_MAX === 5 && E.MANA_MAX === 10 && E.START_HAND === 4);
}

// ---- invariants checked after EVERY action over many seeded games ----
const TYPES = new Set(['turn-start', 'turn-end', 'draw', 'fatigue', 'burn', 'give', 'summon', 'play', 'attack', 'damage', 'hero-damage', 'heal', 'buff', 'death', 'onDeath', 'game-over', 'clear-hand', 'clear-board']);
function invariants(s, tag) {
  const probs = [];
  for (const side of ['player', 'ai']) {
    const v = s[side];
    if (v.hp > v.maxHp) probs.push(tag + ' ' + side + ' hp>max');
    if (v.maxHp !== 30) probs.push(tag + ' ' + side + ' maxHp!=30');
    if (v.mana < 0 || v.mana > v.maxMana) probs.push(tag + ' ' + side + ' mana out of range ' + v.mana + '/' + v.maxMana);
    if (v.maxMana < 0 || v.maxMana > 10) probs.push(tag + ' ' + side + ' maxMana>10');
    if (v.fatigue < 0) probs.push(tag + ' ' + side + ' fatigue<0');
    if (v.hand.length > 10) probs.push(tag + ' ' + side + ' hand>10');
    if (v.board.length > 5) probs.push(tag + ' ' + side + ' board>5');
    if (v.deck < 0) probs.push(tag + ' ' + side + ' deck<0');
    if (v.deck + v.hand.length + v.board.length > 30) probs.push(tag + ' ' + side + ' cards>30');
    for (const u of v.board) {
      if (u.hp <= 0) probs.push(tag + ' ' + side + ' dead unit on board ' + u.id);
      if (u.hp > u.maxHp) probs.push(tag + ' ' + side + ' hp>maxHp ' + u.id);
      if (u.atk < 0) probs.push(tag + ' ' + side + ' atk<0');
      if (u.attacksLeft < 0 || u.attacksLeft > 1) probs.push(tag + ' ' + side + ' attacksLeft ' + u.attacksLeft);
      if (u.sleeping && u.attacksLeft > 0) probs.push(tag + ' ' + side + ' sleeping with attacks');
    }
    for (const c of v.hand) { if (c.type !== 'unit' && c.type !== 'spell') probs.push(tag + ' bad card type ' + c.type); if (c.cost < 0) probs.push(tag + ' negative cost'); }
  }
  const uids = [];
  for (const side of ['player', 'ai']) { for (const u of s[side].board) uids.push(u.uid); for (const c of s[side].hand) uids.push(c.uid); }
  if (new Set(uids).size !== uids.length) probs.push(tag + ' duplicate uid in play');
  if (s.status !== 'playing' && !(s.player.hp <= 0 || s.ai.hp <= 0)) probs.push(tag + ' status ended with both heroes alive');
  if (s.status === 'playing' && (s.player.hp <= 0 || s.ai.hp <= 0)) probs.push(tag + ' hero at <=0 but still playing');
  if (s.status === 'won' && !(s.ai.hp <= 0 && s.player.hp > 0)) probs.push(tag + 'won inconsistent');
  if (s.status === 'lost' && !(s.player.hp <= 0 && s.ai.hp > 0)) probs.push(tag + 'lost inconsistent');
  if (s.status === 'draw' && !(s.player.hp <= 0 && s.ai.hp <= 0)) probs.push(tag + 'draw inconsistent');
  for (const e of s.events) if (!TYPES.has(e.type)) probs.push(tag + ' unknown event type ' + e.type);
  return probs;
}
function randomPlay(g, rng) {
  // a cheap legal-ish action policy: play random affordable cards / attack with ready units / end turn
  const s = S(g), me = s.player, foe = s.ai;
  const acts = [];
  for (const c of me.hand) {
    if (c.cost > me.mana) continue;
    if (c.type === 'unit') acts.push({ play: { uid: c.uid, target: null } });
    else {
      const eff = E.CARDS[c.id].effect;
      if (eff.target === 'none') acts.push({ play: { uid: c.uid, target: null } });
      else if (eff.target === 'any') { if (foe.board.length) acts.push({ play: { uid: c.uid, target: { side: 'ai', kind: 'unit', uid: foe.board[rng() * foe.board.length | 0].uid } } }); acts.push({ play: { uid: c.uid, target: { side: 'ai', kind: 'hero' } } }); }
      else if (eff.target === 'friendly') acts.push({ play: { uid: c.uid, target: { side: 'player', kind: 'hero' } } });
      else if (eff.target === 'friendly-unit' && me.board.length) acts.push({ play: { uid: c.uid, target: { side: 'player', kind: 'unit', uid: me.board[rng() * me.board.length | 0].uid } } });
    }
  }
  for (const u of me.board) if (!u.sleeping && u.attacksLeft > 0) {
    const ts = foe.board.filter(x => x.taunt);
    const pool = ts.length ? ts : foe.board;
    if (pool.length && rng() < 0.5) acts.push({ attack: { uid: u.uid, target: { side: 'ai', kind: 'unit', uid: pool[rng() * pool.length | 0].uid } } });
    if (!ts.length || rng() < 0.2) acts.push({ attack: { uid: u.uid, target: { side: 'ai', kind: 'hero' } } });
  }
  if (!acts.length || rng() < 0.25) return { end: true };
  return acts[rng() * acts.length | 0];
}
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
{
  let probs = [], actions = 0, games = 0, turns = 0, ended = {};
  for (let seed = 1; seed <= 60; seed++) {
    const g = fresh(seed), rng = mulberry(seed * 7919 + 13);
    let guard = 0;
    probs.push(...invariants(S(g), 'seed' + seed + '/init'));
    while (g.status === 'playing' && guard++ < 400) {
      const a = randomPlay(g, rng); E.act(g, a); actions++;
      const s = S(g); probs.push(...invariants(s, 'seed' + seed + '/step' + guard));
      if (a.end) turns++;
    }
    games++; ended[S(g).status] = (ended[S(g).status] || 0) + 1;
    if (probs.length > 50) break;
  }
  ok('60 seeds x random legal-ish play: no invariant violation after any of ' + actions + ' actions', probs.length === 0, probs.slice(0, 8));
  ok('random play games terminate (statuses ' + JSON.stringify(ended) + ')', Object.values(ended).every(v => v > 0) && Object.keys(ended).every(k => k !== 'playing'), ended);
}

// ---- determinism ----
{
  const run = (seed, n) => { const g = fresh(seed), rng = mulberry(99); for (let i = 0; i < n && g.status === 'playing'; i++) E.act(g, randomPlay(g, rng)); return JSON.stringify(S(g)); };
  let same = 0; for (let seed = 1; seed <= 60; seed++) if (run(seed, 60) === run(seed, 60)) same++;
  ok('seeded determinism: 60 seeds x 60 scripted random actions replay identically', same === 60, { same });
  const vsAI = (seed) => { const g = fresh(seed); let guard = 0; while (g.status === 'playing' && guard++ < 200) E.act(g, { end: true }); return JSON.stringify(S(g)); };
  let sameAI = 0; for (let seed = 1; seed <= 30; seed++) if (vsAI(seed) === vsAI(seed)) sameAI++;
  ok('AI-only games (player passes every turn): 30 seeds replay identically', sameAI === 30, { sameAI });
  const st = {}; for (let seed = 1; seed <= 30; seed++) { const s = JSON.parse(vsAI(seed)); st[s.status] = (st[s.status] || 0) + 1; }
  ok('passing every turn loses every game to the AI within 200 turns', Object.keys(st).length === 1 && st.lost === 30, st);
  const lens = []; for (let seed = 1; seed <= 30; seed++) lens.push(JSON.parse(vsAI(seed)).turn);
  ok('AI wins a passed game in a plausible number of turns (5..60)', lens.every(t => t >= 5 && t <= 60), lens);
}

// ---- deck / hand / draw invariants over many seeds ----
{
  // deck composition is read from the live game object (the verifier-facing state() only exposes counts)
  let bad = 0, distinct = new Set(), orderDistinct = new Set();
  const want = Object.keys(E.CARDS).sort().map(id => id + ':' + E.DECK_LIST.filter(x => x === id).length);
  for (let seed = 1; seed <= 200; seed++) {
    const g = fresh(seed), s = S(g);
    for (const side of ['player', 'ai']) {
      const all = [...g[side].deck, ...g[side].hand.map(c => c.id)];
      const got = Object.keys(E.CARDS).sort().map(id => id + ':' + all.filter(x => x === id).length);
      if (got.join() !== want.join()) bad++;
    }
    if (g.player.deck.join() === g.ai.deck.join()) bad++;   // the two decks are shuffled independently
    orderDistinct.add(g.player.deck.join());
    distinct.add(s.player.hand.map(c => c.id).sort().join());
  }
  ok('200 seeds: each side\'s deck + opening hand is exactly the 30-card list (multiset), and the two decks are shuffled differently', bad === 0, { bad });
  ok('200 seeds: >= 150 distinct deck orders and >= 100 distinct opening hands', orderDistinct.size >= 150 && distinct.size >= 100, { orders: orderDistinct.size, hands: distinct.size });
}

// ---- mana ramp / turn counter over a long passive game ----
{
  const g = fresh(3); E.act(g, { set: { player: { hp: 999 }, ai: { hp: 999 } } });
  const maxes = [];
  for (let i = 0; i < 12 && g.status === 'playing'; i++) { E.act(g, { end: true }); maxes.push(S(g).player.maxMana); }
  ok('max mana ramps 2,3,...,10 then stays 10', maxes.slice(0, 9).join() === '2,3,4,5,6,7,8,9,10' && maxes.slice(9).every(m => m === 10), maxes);
  ok('mana refills to max at the start of each turn', S(g).player.mana === 10 && S(g).turn === 13, { mana: S(g).player.mana, turn: S(g).turn });
}

console.log(`\n${pass} passed, ${fail} failed` + (fail ? ' — FAILED: ' + failed.join(' | ') : ''));
process.exit(fail ? 1 : 0);
