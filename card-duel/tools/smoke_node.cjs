// Engine smoke test for garden-duel (Node, no browser).  usage: ENGINE=solution/engine.oracle.js node tools/smoke_node.cjs
// Mirrors the verifier's rules with the verifier's OWN numbers; must pass on the oracle and fail on the starter.
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const E = require(process.env.ENGINE || path.join(ROOT, 'solution/engine.oracle.js'));

let n = 0, fails = [];
function t(name, cond, detail) { n++; if (cond) console.log('PASS', name); else { fails.push(name); console.log('FAIL', name, JSON.stringify(detail === undefined ? '' : detail).slice(0, 240)); } }
function fresh(seed) { return E.createGame({ seed: seed === undefined ? 20260102 : seed }); }
function S(g) { return E.state(g); }
function give(g, side, id) { return E.act(g, { give: { to: side, id } }); }

// ---- setup ----
t('deck list has 30 cards', E.DECK_LIST.length === 30, E.DECK_LIST.length);
t('every deck entry is a defined card', E.DECK_LIST.every(id => E.CARDS[id]), E.DECK_LIST.filter(id => !E.CARDS[id]));
let g = fresh(), s = S(g);
t('start: player 5 cards (4 + turn draw), mana 1/1, turn 1, active player', s.player.hand.length === 5 && s.player.mana === 1 && s.player.maxMana === 1 && s.turn === 1 && s.active === 'player', s.player);
t('start: ai 4 cards, mana 0/0', s.ai.hand.length === 4 && s.ai.mana === 0 && s.ai.maxMana === 0, s.ai);
t('decks 25 / 26 after opening hands', s.player.deck === 25 && s.ai.deck === 26, [s.player.deck, s.ai.deck]);
t('heroes 30 hp', s.player.hp === 30 && s.ai.hp === 30);
t('deterministic opening', JSON.stringify(S(fresh())) === JSON.stringify(S(fresh())));
let seeds = {}; for (let k = 1; k <= 50; k++) { let x = S(fresh(k)); seeds[x.player.hand.map(c => c.id).join()] = 1; }
t('50 seeds -> many distinct openings', Object.keys(seeds).length >= 40, Object.keys(seeds).length);

// ---- play / summoning sickness / charge ----
g = fresh(); E.act(g, { set: { player: { mana: 10, maxMana: 10 } } }); give(g, 'player', 'sprout'); s = S(g);
let spr = s.player.hand.find(c => c.id === 'sprout');
let r = E.act(g, { play: { uid: spr.uid, target: null } }); s = S(g);
t('play sprout: hand -1, mana -1, on board and sleeping', r.ok && s.player.board.length === 1 && s.player.board[0].sleeping === true && s.player.board[0].attacksLeft === 0, [r, s.player.board]);
r = E.act(g, { attack: { uid: s.player.board[0].uid, target: { side: 'ai', kind: 'hero' } } });
t('sleeping unit cannot attack', !r.ok && r.error === 'sleeping', r);
E.act(g, { set: { player: { mana: 0 } } }); r = E.act(g, { play: { uid: s.player.hand[0].uid, target: null } });
t('unaffordable card rejected', !r.ok && r.error === 'no-mana', r);
E.act(g, { set: { player: { mana: 10 } } }); give(g, 'player', 'bumblebee'); s = S(g); let bee = s.player.hand.find(c => c.id === 'bumblebee');
r = E.act(g, { play: { uid: bee.uid, target: null } }); s = S(g); bee = s.player.board.find(u => u.id === 'bumblebee');
t('charge unit arrives awake with 1 attack', r.ok && bee && bee.sleeping === false && bee.attacksLeft === 1, bee);
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'ai', kind: 'hero' } } }); s = S(g);
t('charge hits the hero the same turn: 30 -> 27', r.ok && s.ai.hp === 27, [r, s.ai.hp]);
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'ai', kind: 'hero' } } });
t('second attack in the same turn rejected', !r.ok && r.error === 'no-attacks', r);
r = E.act(g, { attack: { uid: 999, target: { side: 'ai', kind: 'hero' } } });
t('unknown attacker rejected', !r.ok && r.error === 'not-on-board', r);
r = E.act(g, { play: { uid: 999, target: null } });
t('unknown card rejected', !r.ok && r.error === 'not-in-hand', r);

// ---- taunt + simultaneous combat ----
g = fresh(); E.act(g, { set: { player: { mana: 10 } } }); give(g, 'player', 'bumblebee'); s = S(g);
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'bumblebee').uid, target: null } }); s = S(g); bee = s.player.board[0];
E.act(g, { summon: { to: 'ai', id: 'hedge-guardian', sleeping: true } }); E.act(g, { summon: { to: 'ai', id: 'thornling', sleeping: true } }); s = S(g);
let gd = s.ai.board.find(u => u.id === 'hedge-guardian'), th = s.ai.board.find(u => u.id === 'thornling');
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'ai', kind: 'hero' } } });
t('taunt blocks a hero attack', !r.ok && r.error === 'taunt', r);
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'ai', kind: 'unit', uid: th.uid } } });
t('taunt blocks a non-taunt unit', !r.ok && r.error === 'taunt', r);
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'player', kind: 'hero' } } });
t('cannot attack own side', !r.ok && r.error === 'bad-target', r);
r = E.act(g, { attack: { uid: bee.uid, target: { side: 'ai', kind: 'unit', uid: gd.uid } } }); s = S(g);
t('simultaneous damage: guardian 5 -> 2, bumblebee (1 hp) dies', r.ok && s.ai.board.find(u => u.id === 'hedge-guardian').hp === 2 && !s.player.board.find(u => u.id === 'bumblebee'), [r, s.ai.board, s.player.board]);
t('attack event logged with attacker and target', s.events.some(e => e.type === 'attack' && e.uid === bee.uid), s.events.slice(-6));

// ---- spells ----
function spellGame(ids) { const x = fresh(); E.act(x, { set: { player: { mana: 10, clearHand: true } } }); ids.forEach(id => give(x, 'player', id)); return x; }
g = spellGame(['lightning', 'spark', 'dew', 'fertilizer', 'prune', 'harvest']); E.act(g, { summon: { to: 'ai', id: 'thornling', sleeping: true } }); E.act(g, { summon: { to: 'player', id: 'sprout', sleeping: true } }); s = S(g); th = s.ai.board[0];
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'lightning').uid, target: null } });
t('damage spell needs a target', !r.ok && r.error === 'need-target', r);
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'lightning').uid, target: { side: 'ai', kind: 'unit', uid: th.uid } } }); s = S(g);
t('lightning (4) kills thornling (3 hp)', r.ok && !s.ai.board.find(u => u.id === 'thornling'), r);
let h0 = s.ai.hp;
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'spark').uid, target: { side: 'ai', kind: 'hero' } } }); s = S(g);
t('spark (2) on the enemy hero', r.ok && s.ai.hp === h0 - 2, [r, s.ai.hp]);
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'dew').uid, target: { side: 'ai', kind: 'hero' } } });
t('heal cannot target the enemy', !r.ok && r.error === 'bad-target', r);
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'dew').uid, target: { side: 'player', kind: 'hero' } } }); s = S(g);
t('dew on a full-health hero is clamped to 30', r.ok && s.player.hp === 30, [r, s.player.hp]);
E.act(g, { set: { player: { hp: 20 } } }); give(g, 'player', 'dew'); r = E.act(g, { play: { uid: S(g).player.hand.find(c => c.id === 'dew').uid, target: { side: 'player', kind: 'hero' } } }); s = S(g);
t('dew heals a hurt hero 20 -> 24', r.ok && s.player.hp === 24, [r, s.player.hp]);
let sp = s.player.board.find(u => u.id === 'sprout'), a0 = sp.atk, hp0 = sp.hp;
E.act(g, { set: { player: { mana: 10 } } });
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'fertilizer').uid, target: { side: 'player', kind: 'unit', uid: sp.uid } } }); s = S(g);
t('fertilizer +2/+2 on a friendly unit', r.ok && s.player.board.find(u => u.id === 'sprout').atk === a0 + 2 && s.player.board.find(u => u.id === 'sprout').hp === hp0 + 2, r);
E.act(g, { set: { player: { mana: 10 } } }); r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'prune').uid, target: { side: 'player', kind: 'unit', uid: sp.uid } } });
t('draw spell rejects a unit target', !r.ok && r.error === 'bad-target', r);
E.act(g, { set: { player: { mana: 10 } } }); let hl = s.player.hand.length; r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'prune').uid, target: null } }); s = S(g);
t('prune draws 1 (play 1, draw 1: hand unchanged, deck -1)', r.ok && s.player.hand.length === hl && s.player.deck === 24, [r, hl, s.player.hand.length, s.player.deck]);
E.act(g, { set: { player: { mana: 10 } } }); hl = s.player.hand.length; r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'harvest').uid, target: null } }); s = S(g);
t('harvest draws 2 (play 1, draw 2: hand net +1, deck -2)', r.ok && s.player.hand.length === hl + 1 && s.player.deck === 22, [r, hl, s.player.hand.length, s.player.deck]);

// ---- on-death cascade ----
g = fresh(); E.act(g, { set: { player: { mana: 10 } } });
E.act(g, { summon: { to: 'ai', id: 'seed-pod', sleeping: true } }); E.act(g, { summon: { to: 'ai', id: 'wisp-mother', sleeping: true } });
E.act(g, { summon: { to: 'player', id: 'sprout', sleeping: true } }); E.act(g, { summon: { to: 'player', id: 'thornling', sleeping: true } });
give(g, 'player', 'lightning'); s = S(g);
let pod = s.ai.board.find(u => u.id === 'seed-pod');
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'lightning').uid, target: { side: 'ai', kind: 'unit', uid: pod.uid } } }); s = S(g);
let types = s.events.map(e => e.type);
let spAfter = s.player.board.find(u => u.id === 'sprout'), thAfter = s.player.board.find(u => u.id === 'thornling');
t('seed-pod death fires onDeath and is removed', r.ok && types.includes('onDeath') && types.includes('death') && !s.ai.board.find(u => u.id === 'seed-pod'), [r, types]);
t('a unit reduced to exactly 0 hp dies (sprout 2 hp - 2)', !spAfter, s.player.board);
t('a surviving unit keeps its remaining hp (thornling 3 -> 1)', thAfter && thAfter.hp === 1, thAfter);
t('wisp-mother survives (same side as the pod)', s.ai.board.find(u => u.id === 'wisp-mother'), s.ai.board);
// wisp-mother dies -> ai draws 1
let aiHand = s.ai.hand.length;
E.act(g, { set: { player: { mana: 10 } } }); give(g, 'player', 'lightning'); s = S(g);
let wm = s.ai.board.find(u => u.id === 'wisp-mother');
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'lightning').uid, target: { side: 'ai', kind: 'unit', uid: wm.uid } } }); s = S(g);
t('wisp-mother death draws 1 for the ai', r.ok && s.ai.hand.length === aiHand + 1, [r, aiHand, s.ai.hand.length]);
// rose-knight death -> 2 to enemy hero
E.act(g, { set: { player: { mana: 10 } } }); E.act(g, { summon: { to: 'ai', id: 'rose-knight', sleeping: true } }); give(g, 'player', 'lightning'); give(g, 'player', 'lightning'); s = S(g);
h0 = s.player.hp;
let rk = s.ai.board.find(u => u.id === 'rose-knight');
let l1 = s.player.hand.filter(c => c.id === 'lightning');
E.act(g, { play: { uid: l1[0].uid, target: { side: 'ai', kind: 'unit', uid: rk.uid } } }); s = S(g);
t('rose-knight (4 hp) survives one lightning at exactly 0? no — 4 - 4 = 0 kills', !s.ai.board.find(u => u.id === 'rose-knight'), s.ai.board);
E.act(g, { summon: { to: 'ai', id: 'rose-knight', sleeping: true } }); s = S(g); rk = s.ai.board.find(u => u.id === 'rose-knight'); h0 = s.player.hp;
give(g, 'player', 'spark'); s = S(g);
E.act(g, { play: { uid: s.player.hand.filter(c => c.id === 'spark')[0].uid, target: { side: 'ai', kind: 'unit', uid: rk.uid } } }); s = S(g);
t('rose-knight (4 hp) survives spark (2) at 2 hp', s.ai.board.find(u => u.id === 'rose-knight') && s.ai.board.find(u => u.id === 'rose-knight').hp === 2, s.ai.board);
E.act(g, { play: { uid: s.player.hand.filter(c => c.id === 'lightning')[0].uid, target: { side: 'ai', kind: 'unit', uid: rk.uid } } }); s = S(g);
t('rose-knight death deals 2 to the player hero', s.player.hp === h0 - 2, [h0, s.player.hp]);

// ---- turn flow / mana ramp / hand limit / fatigue / game over ----
g = fresh(); E.act(g, { set: { player: { hp: 999 }, ai: { hp: 999 } } }); s = S(g);
r = E.act(g, { end: true }); s = S(g);
t('end turn: ai played, back to the player on turn 2 with mana 2/2', r.ok && s.turn === 2 && s.active === 'player' && s.player.mana <= 2 && s.player.maxMana === 2 && s.ai.maxMana === 1, [r, s.turn, s.player.mana, s.ai.maxMana]);
t('ai used some mana on its turn (ai hand <= 4 + 1 - played)', s.ai.hand.length <= 5, s.ai.hand.length);
t('player units wake up with 1 attack', s.player.board.length === 0 || s.player.board.every(u => !u.sleeping && u.attacksLeft === 1), s.player.board);
for (let k = 0; k < 9; k++) E.act(g, { end: true }); s = S(g);
t('mana ramps to 10/10 by turn 10 and stays', s.turn === 11 && s.player.maxMana === 10 && s.player.mana <= 10, [s.turn, s.player.maxMana]);
g = fresh(); E.act(g, { set: { player: { mana: 10 } } }); for (let k = 0; k < 7; k++) give(g, 'player', 'spark'); s = S(g);
let hl2 = s.player.hand.length; let burns = s.events.filter(e => e.type === 'burn').length;
r = E.act(g, { give: { to: 'player', id: 'spark' } }); s = S(g);
t('hand limit 10: extra cards are burned, not held', s.player.hand.length === 10 && s.events.filter(e => e.type === 'burn').length === burns + (hl2 >= 10 ? 1 : 0), [hl2, s.player.hand.length]);
g = fresh(); E.act(g, { set: { player: { hp: 999, fatigue: 0 }, ai: { hp: 999 } } });
let ends = 0; while (S(g).player.deck > 0 && ends < 40) { E.act(g, { end: true }); ends++; }
s = S(g); t('deck runs out after enough turns', s.player.deck === 0 && s.turn >= 26, [s.turn, s.player.deck]);
let php = s.player.hp; E.act(g, { end: true }); s = S(g);
t('fatigue: first empty draw deals 1 (fatigue event n=1)', s.player.fatigue === 1 && s.events.filter(e => e.type === 'fatigue' && e.side === 'player').length === 1 && s.events.find(e => e.type === 'fatigue' && e.side === 'player').n === 1, s.events.filter(e => e.type === 'fatigue'));
let f1 = s.player.hp;
E.act(g, { end: true }); s = S(g);
t('fatigue escalates: second empty draw deals 2 (fatigue events n=1,2)', s.player.fatigue === 2 && s.events.filter(e => e.type === 'fatigue' && e.side === 'player').map(e => e.n).join() === '1,2', s.events.filter(e => e.type === 'fatigue'));
g = fresh(); E.act(g, { set: { ai: { hp: 2 } } }); E.act(g, { set: { player: { mana: 10 } } }); give(g, 'player', 'spark'); s = S(g);
r = E.act(g, { play: { uid: s.player.hand.find(c => c.id === 'spark').uid, target: { side: 'ai', kind: 'hero' } } }); s = S(g);
t('lethal -> status won and further actions rejected', r.ok && s.status === 'won', [r, s.status]);
r = E.act(g, { end: true }); t('end turn after game over rejected', !r.ok && r.error === 'game-over', r);
g = fresh(); E.act(g, { set: { player: { hp: 1 } } }); r = E.act(g, { summon: { to: 'ai', id: 'thornling' } }); s = S(g);
r = E.act(g, { attack: { uid: s.ai.board[0].uid, target: { side: 'player', kind: 'hero' } } });
t('player cannot attack with an ai unit (not-on-board for the player side)', !r.ok && r.error === 'not-on-board', r);

// ---- full-game determinism via the AI ----
function run(seed) { const x = fresh(seed); for (let i = 0; i < 80; i++) { const st = S(x); if (st.status !== 'playing') break; const u = st.player.board.filter(u => u.attacksLeft > 0 && !u.sleeping).sort((a, b) => b.atk - a.atk)[0]; if (u) E.act(x, { attack: { uid: u.uid, target: { side: 'ai', kind: 'hero' } } }); const c = st.player.hand.filter(c => c.cost <= st.player.mana && c.type === 'unit').sort((a, b) => b.cost - a.cost)[0]; if (c) E.act(x, { play: { uid: c.uid, target: null } }); E.act(x, { end: true }); } return JSON.stringify(S(x)); }
const A = run(7), B = run(7), C = run(8);
t('full game deterministic (seed 7 twice identical)', A === B);
t('different seed -> different game', A !== C);
let fin = JSON.parse(A); console.log('   seed 7: status', fin.status, 'turn', fin.turn, 'player hp', fin.player.hp, 'ai hp', fin.ai.hp);
let games = {}; for (let k = 1; k <= 30; k++) { let x = JSON.parse(run(k)); games[x.status] = (games[x.status] || 0) + 1; }
console.log('   30 seeds vs AI (always face):', JSON.stringify(games));

console.log(`\n${n - fails.length}/${n} passed` + (fails.length ? ' — FAILED: ' + fails.join(' | ') : ''));
process.exit(fails.length ? 1 : 0);
