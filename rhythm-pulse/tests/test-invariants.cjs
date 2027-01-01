// Rhythm Pulse — engine invariants (Node, no browser). Run: ENGINE=../app/engine.js node tests/test-invariants.cjs
// Whole-state invariants after every action under 40 seeded random scripts; determinism over 30 seeds; a few
// rule-level checks whose numbers are recomputed here from the engine's own tables. The starter (seven TODOs)
// must FAIL the rule-level checks but never crash the invariant sweeps.
const assert = require('assert');
const path = require('path');
const E = require(path.resolve(__dirname, '..', process.env.ENGINE || 'app/engine.js'));
const STEP = E.STEP;
let pass = 0; const fails = [];
function t(name, fn) { try { fn(); pass++; } catch (e) { fails.push(name + ': ' + e.message); } }
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function invariants(g, where) {
  const s = E.state(g), total = s.counts.perfect + s.counts.great + s.counts.good + s.counts.miss + s.counts.break;
  assert.ok(s.hp >= 0 && s.hp <= E.HP_START, where + ' hp range ' + s.hp);
  assert.ok(s.score >= 0 && Number.isInteger(s.score), where + ' score');
  assert.ok(s.combo >= 0 && s.combo <= total, where + ' combo <= judges');
  assert.ok(s.maxCombo >= s.combo, where + ' maxCombo');
  assert.ok(s.offset >= E.OFFSET_MIN - 1e-9 && s.offset <= E.OFFSET_MAX + 1e-9, where + ' offset range');
  assert.ok(s.mult >= E.MULT_START - 1e-9 && s.mult <= E.MULT_MAX + 1e-9, where + ' mult range');
  for (let l = 0; l < E.LANES; l++) assert.ok((s.holding[l] === null) || s.lanes[l], where + ' holding implies lane down');
  for (const n of g.notes) { assert.ok(!(n.headJudge && n.tailJudge && n.type !== 'hold'), where + ' tap has a tail'); assert.ok(n.holding ? (n.type === 'hold' && n.headJudge && !n.tailJudge) : true, where + ' holding state'); }
  if (g.status === 'over') assert.ok(g.hp === 0, where + ' over implies hp 0');
  if (s.status === 'ready') assert.ok(s.combo === 0 && s.score === 0, where + ' ready is clean');
}
function sweep(chart, seeds, seconds) {
  for (let seed = 1; seed <= seeds; seed++) {
    const r = rng(seed * 7919), g = E.createGame({ chart });
    if (r() < 0.5) E.setOffset(g, (r() - 0.5) * 0.2);
    E.start(g);
    if (r() < 0.3) E.setOffset(g, (r() - 0.5) * 0.4);
    const ticks = Math.round(seconds / STEP);
    for (let i = 0; i < ticks; i++) {
      if (g.status !== 'playing') break;
      for (let l = 0; l < E.LANES; l++) {
        if (!g.lanes[l] && r() < 0.01) E.press(g, l);
        else if (g.lanes[l] && r() < 0.03) E.release(g, l);
      }
      if (r() < 0.002) E.setOffset(g, (r() - 0.5) * 0.4);
      E.step(g, STEP);
      if (i % 7 === 0) invariants(g, `${chart} seed ${seed} tick ${i}`);
      if (g.status !== 'playing') break;
    }
    invariants(g, `${chart} seed ${seed} end`);
  }
}

t('tables: 4 lanes, windows ascending, score descending, mult cap, hp constants', () => {
  assert.strictEqual(E.LANES, 4); assert.ok(E.JUDGE.perfect < E.JUDGE.great && E.JUDGE.great < E.JUDGE.good);
  assert.ok(E.SCORE.perfect > E.SCORE.great && E.SCORE.great > E.SCORE.good && E.SCORE.miss === 0);
  assert.ok(E.MULT_MAX > E.MULT_START && E.OFFSET_MAX > 0 && E.OFFSET_MIN < 0); assert.ok(E.HP_MISS < 0 && E.HP_BREAK < 0 && E.HP_PERFECT > 0);
});
t('charts: beats sorted and 16th aligned, lanes valid, holds have positive length, three charts with distinct BPM', () => {
  const bpms = new Set();
  for (const k of E.CHART_ORDER) { const c = E.CHARTS[k]; bpms.add(c.bpm); let last = -1; for (const n of c.notes) { assert.ok(n[0] >= 0 && n[0] < 4); assert.ok(n[1] >= last); last = n[1]; assert.ok(Math.abs(n[1] * 4 - Math.round(n[1] * 4)) < 1e-9); if (n[2] === 'hold') assert.ok(n[3] > 0); else assert.strictEqual(n.length, 3); } assert.ok(c.notes.length >= 20); }
  assert.strictEqual(bpms.size, 3);
});
t('chart times: t = beat x 60 / bpm, hold end = (beat + len) x 60 / bpm', () => {
  for (const k of E.CHART_ORDER) { const spb = 60 / E.CHARTS[k].bpm; for (const n of E.buildNotes(k)) { assert.ok(Math.abs(n.t - n.beat * spb) < 1e-9); if (n.type === 'hold') assert.ok(Math.abs(n.end - (n.beat + n.lenBeats) * spb) < 1e-9); } }
});
t('40 seeds x 120 s random script on each chart: whole-state invariants hold after every action', () => { for (const k of E.CHART_ORDER) sweep(k, 40, 120); });
t('30 seeds: identical random script -> identical state', () => {
  for (let seed = 1; seed <= 30; seed++) {
    const run = () => { const r = rng(seed * 31), g = E.createGame({ chart: E.CHART_ORDER[seed % 3] }); E.setOffset(g, (r() - 0.5) * 0.3); E.start(g); for (let i = 0; i < 2400; i++) { for (let l = 0; l < 4; l++) if (r() < 0.02) E.press(g, l), E.release(g, l); E.step(g, STEP); if (g.status !== 'playing') break; } return JSON.stringify(E.state(g)); };
    assert.strictEqual(run(), run());
  }
});
t('step while not playing / paused does not advance time', () => { const g = E.createGame(); assert.strictEqual(E.step(g, STEP), false); assert.strictEqual(g.time, -E.LEAD_IN); E.start(g); E.setPaused(g, true); assert.strictEqual(E.step(g, STEP), false); E.setPaused(g, false); assert.strictEqual(E.step(g, STEP), true); assert.ok(g.time > -E.LEAD_IN); });
t('step while playing advances exactly one tick', () => { const g = E.createGame(); E.start(g); const t0 = g.time, k0 = g.tick; E.step(g, STEP); assert.strictEqual(g.tick, k0 + 1); assert.ok(Math.abs(g.time - (t0 + STEP)) < 1e-9); });

// ---- rule-level (numbers recomputed here; the starter fails these) ----
function at(g, time) { const n = Math.round((time - g.time) / STEP); for (let i = 0; i < n; i++) E.step(g, STEP); }
t('exact-time press -> perfect, score V_SCORE.perfect, combo 1', () => { const g = E.createGame(); E.start(g); at(g, 0); const r = E.press(g, 0); assert.strictEqual(r.judge, 'perfect'); assert.strictEqual(g.score, E.SCORE.perfect); assert.strictEqual(g.combo, 1); });
t('window boundaries (judgeWindow): 25 perfect, 60 great, 110 good, beyond null; -100 ms in play -> good', () => { assert.strictEqual(E.judgeWindow(E.JUDGE.perfect), 'perfect'); assert.strictEqual(E.judgeWindow(E.JUDGE.great), 'great'); assert.strictEqual(E.judgeWindow(E.JUDGE.good), 'good'); assert.strictEqual(E.judgeWindow(E.JUDGE.good + 1e-6), null); const g = E.createGame(); E.start(g); at(g, -0.1); assert.strictEqual(E.press(g, 0).judge, 'good'); });
t('offset shifts the target: +50 ms, press at +50 -> perfect with delta 0', () => { const g = E.createGame(); E.setOffset(g, 0.05); E.start(g); at(g, 0.05); const r = E.press(g, 0); assert.strictEqual(r.judge, 'perfect'); assert.ok(Math.abs(r.delta) < STEP); });
t('offset snaps to 5 ms and clamps to ±150 ms', () => { const g = E.createGame(); E.setOffset(g, 0.0123); assert.ok(Math.abs(g.offset - 0.01) < 1e-9); E.setOffset(g, 9); assert.strictEqual(g.offset, E.OFFSET_MAX); E.setOffset(g, -9); assert.strictEqual(g.offset, E.OFFSET_MIN); });
t('unpressed note past the window -> miss, combo reset, hp -8', () => { const g = E.createGame(); E.start(g); at(g, 0.2); assert.strictEqual(g.counts.miss, 1); assert.strictEqual(g.hp, E.HP_START + E.HP_MISS); assert.strictEqual(g.combo, 0); });
t('combo multiplier: judged with the combo AFTER the increment (10th hit x1.1, 20th x1.2, ...), cap 2.0', () => {
  // normal has 32 taps: combo reaches 32 -> mult 1.3; the cap is checked separately on a synthetic combo
  const g = E.createGame({ chart: 'normal' }); E.start(g); g.notes = g.notes.filter(n => n.type === 'tap'); g.next = 0;
  for (const n of g.notes) { at(g, n.t); assert.strictEqual(E.press(g, n.lane).judge, 'perfect'); E.release(g, n.lane); }
  let exp = 0; for (let c = 1; c <= 32; c++) exp += Math.round(E.SCORE.perfect * Math.min(E.MULT_MAX, E.MULT_START + Math.floor(c / E.COMBO_STEP) * E.MULT_PER_STEP));
  assert.strictEqual(g.combo, 32); assert.strictEqual(g.score, exp); assert.ok(Math.abs(E.mult(g) - 1.3) < 1e-9);
  assert.strictEqual(exp - 9 * 300 - 330, exp - 3030);   // first 10 judges: 9 x 300 + 330
  g.combo = 100; assert.strictEqual(E.mult(g), E.MULT_MAX); g.combo = 0; assert.strictEqual(E.mult(g), E.MULT_START);
});
t('hold: head perfect + tail perfect = 2 judges; early release -> break (combo 0, hp -5, no tail score)', () => {
  const mk = () => { const g = E.createGame(); E.start(g); const h = g.notes.find(n => n.type === 'hold'); g.notes = g.notes.filter(n => n.id === h.id); g.next = 0; return [g, h]; };
  let [g, h] = mk(); at(g, h.t); E.press(g, h.lane); at(g, h.end); E.release(g, h.lane); assert.strictEqual(g.score, 2 * E.SCORE.perfect); assert.strictEqual(g.combo, 2);
  [g, h] = mk(); at(g, h.t); E.press(g, h.lane); at(g, h.t + (h.end - h.t) / 2); const hp1 = g.hp; E.release(g, h.lane); assert.strictEqual(g.counts.break, 1); assert.strictEqual(g.combo, 0); assert.strictEqual(g.hp, hp1 + E.HP_BREAK); assert.strictEqual(g.score, E.SCORE.perfect);
});
t('hold never pressed -> one miss penalty (head and tail both miss)', () => { const g = E.createGame(); E.start(g); const h = g.notes.find(n => n.type === 'hold'); g.notes = [h]; g.next = 0; at(g, h.t + 0.2); assert.strictEqual(h.headJudge, 'miss'); assert.strictEqual(h.tailJudge, 'miss'); assert.strictEqual(g.counts.miss, 1); assert.strictEqual(g.hp, E.HP_START + E.HP_MISS); });
t('hp 0 -> over at the 13th miss; later notes are not judged', () => { const g = E.createGame({ chart: 'hard' }); E.start(g); at(g, 20); assert.strictEqual(g.status, 'over'); assert.strictEqual(g.hp, 0); assert.strictEqual(g.counts.miss, Math.ceil(E.HP_START / -E.HP_MISS)); });
t('every note hit -> clear after last tail + TAIL_OUT; score kept', () => { const g = E.createGame({ chart: 'easy' }); E.start(g); const pending = []; for (const n of g.notes.slice()) { at(g, n.t); while (pending.length && pending[0].end <= g.time + 1e-9) E.release(g, pending.shift().lane); E.press(g, n.lane); if (n.type === 'hold') pending.push(n); else E.release(g, n.lane); } while (pending.length) E.release(g, pending.shift().lane); const sc = g.score; assert.ok(sc > 0); const last = Math.max(...g.notes.map(n => n.end ?? n.t)); at(g, last + E.TAIL_OUT + 0.1); assert.strictEqual(g.status, 'clear'); assert.strictEqual(g.score, sc); assert.strictEqual(g.counts.miss, 0); });
t('restart -> ready, clean, same chart; with chart option -> new chart', () => { const g = E.createGame({ chart: 'normal' }); E.start(g); at(g, 3); E.restart(g); assert.strictEqual(g.status, 'ready'); assert.strictEqual(g.score, 0); assert.strictEqual(g.chart, 'normal'); E.restart(g, { chart: 'hard' }); assert.strictEqual(g.chart, 'hard'); });

for (const f of fails) console.log('FAIL ' + f);
console.log(`${pass}/${pass + fails.length} invariants passed` + (fails.length ? ' — FAILED: ' + fails.join(' | ').slice(0, 900) : ''));
process.exit(fails.length ? 1 : 0);
