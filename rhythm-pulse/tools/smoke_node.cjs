// Rhythm Pulse — engine smoke (Node, no browser). Run: node tools/smoke_node.cjs
// Every number here is recomputed from the engine's own tables, so this file checks internal consistency,
// not the rules (the rules are checked by tests/test_browser.py against its own tables).
const assert = require('assert');
const E = require(process.env.ENGINE || '../app/engine.js');
let pass = 0; const fails = [];
function t(name, fn) { try { fn(); pass++; } catch (e) { fails.push(name + ': ' + e.message); } }
function game(chart) { const g = E.createGame({ chart: chart || 'normal' }); return g; }
function runUntil(g, t) { const ticks = Math.round((t - g.time) / E.STEP); for (let i = 0; i < ticks; i++) E.step(g, E.STEP); }
function at(g, t) { runUntil(g, t); return g; }
function near(a, b, eps) { assert.ok(Math.abs(a - b) <= (eps == null ? 1e-6 : eps), `${a} != ${b}`); }
// smoke-only: shrink the chart to the given note ids so earlier notes cannot pollute a scenario (the verifier builds its own charts instead)
function solo(g, ids) { g.notes = g.notes.filter(n => ids.includes(n.id)); g.next = 0; return g; }
function firstHold(g) { return g.notes.find(n => n.type === 'hold'); }

// ---- tables ----
t('charts: three, sorted beats, 16th aligned, lanes 0-3', () => {
  assert.deepStrictEqual(E.CHART_ORDER, ['easy', 'normal', 'hard']);
  for (const k of E.CHART_ORDER) { const c = E.CHARTS[k]; let last = -1; for (const n of c.notes) { assert.ok(n[0] >= 0 && n[0] < 4); assert.ok(n[1] >= last, k + ' not sorted'); last = n[1]; assert.ok(Math.abs(n[1] * 4 - Math.round(n[1] * 4)) < 1e-9, 'beat not 16th'); if (n[2] === 'hold') assert.ok(n[3] > 0); } }
});
t('buildNotes: t = beat*60/bpm, hold end', () => { const ns = E.buildNotes('normal'); near(ns[0].t, 0); near(ns[1].t, 0.5 * 60 / 128); const h = ns.find(n => n.type === 'hold'); near(h.end, (h.beat + h.lenBeats) * 60 / 128); });
t('judgeWindow boundaries: 25ms perfect, 60 great, 110 good, 110.5 nothing', () => { assert.strictEqual(E.judgeWindow(0.025), 'perfect'); assert.strictEqual(E.judgeWindow(0.0251), 'great'); assert.strictEqual(E.judgeWindow(0.06), 'great'); assert.strictEqual(E.judgeWindow(0.0601), 'good'); assert.strictEqual(E.judgeWindow(0.11), 'good'); assert.strictEqual(E.judgeWindow(0.1101), null); });
t('multiplier: 1.0 at combo 0, +0.1 every 10, cap 2.0 at 50', () => { const g = game(); for (const [c, m] of [[0, 1], [9, 1], [10, 1.1], [19, 1.1], [20, 1.2], [49, 1.4], [50, 1.5], [99, 1.9], [100, 2], [500, 2]]) { g.combo = c; near(E.mult(g), m); } });

// ---- start / offset ----
t('ready -> start -> playing, time starts at -LEAD_IN', () => { const g = game(); assert.strictEqual(g.status, 'ready'); assert.strictEqual(E.start(g), true); assert.strictEqual(g.time, -E.LEAD_IN); assert.strictEqual(E.start(g), false); });
t('step does nothing before start or when paused', () => { const g = game(); assert.strictEqual(E.step(g, E.STEP), false); E.start(g); E.setPaused(g, true); assert.strictEqual(E.step(g, E.STEP), false); assert.strictEqual(g.time, -E.LEAD_IN); E.setPaused(g, false); assert.strictEqual(E.step(g, E.STEP), true); });
t('offset snaps to 5ms and clamps to ±150ms', () => { const g = game(); E.setOffset(g, 0.0123); near(g.offset, 0.01); E.setOffset(g, 0.2); near(g.offset, 0.15); E.setOffset(g, -0.2); near(g.offset, -0.15); assert.strictEqual(E.setOffset(g, 'x'), false); });

// ---- tap judging ----
t('perfect at exact target: score 300, combo 1, hp +1 capped', () => { const g = game(); E.start(g); at(g, 0); const r = E.press(g, 0); assert.deepStrictEqual([r.judge, r.nid], ['perfect', 0]); near(g.score, 300); assert.strictEqual(g.combo, 1); near(g.hp, 100); });
t('great at +40ms, good at +100ms; +120ms is outside (ghost)', () => { const g = game('easy'); E.start(g); at(g, 0.04); assert.strictEqual(E.press(g, 0).judge, 'great'); E.release(g, 0); at(g, 0.6 + 0.1); assert.strictEqual(E.press(g, 1).judge, 'good'); E.release(g, 1); at(g, 1.2 + 0.12); assert.strictEqual(E.press(g, 2).judge, 'ghost'); });
t('press with no note in window is a ghost (no combo, no hp, counted)', () => { const g = game('easy'); E.start(g); at(g, -1.0); const r = E.press(g, 3); assert.strictEqual(r.judge, 'ghost'); assert.strictEqual(g.combo, 0); near(g.hp, 100); assert.strictEqual(g.counts.ghost, 1); });
t('press when lane already down is rejected', () => { const g = game(); E.start(g); at(g, 0); E.press(g, 0); const r = E.press(g, 0); assert.strictEqual(r.ok, false); assert.strictEqual(r.why, 'already-down'); });
t('release without press rejected; bad lane rejected', () => { const g = game(); E.start(g); assert.strictEqual(E.release(g, 0).why, 'not-down'); assert.strictEqual(E.press(g, 4).why, 'bad-lane'); assert.strictEqual(E.press(g, -1).why, 'bad-lane'); });
t('unpressed tap past window is a miss: hp -8, combo reset', () => { const g = game(); E.start(g); at(g, 0.2); assert.strictEqual(g.counts.miss, 1); near(g.hp, 92); assert.strictEqual(g.combo, 0); });
t('nearest-note rule: press between two notes in the same lane picks the closer one', () => {
  // normal chart lane 0: beats 0, 2, 2.5 → t 0, 0.9375, 1.171875. Pressing at 1.05 is 0.1219 from #1 (> good) and 0.1219 from #2... use a cleaner pair: 0 at 2 and 2.5 → 0.9375 / 1.171875; press at 1.1 → d1=0.1625 (out), d2=0.0719 (good) → judges #2
  const g = game(); E.start(g); at(g, 1.1); const r = E.press(g, 0); assert.strictEqual(r.judge, 'good'); assert.strictEqual(r.nid, 5); });
t('offset shifts the target: with offset +50ms, pressing at t=0.05 is perfect', () => { const g = game(); E.setOffset(g, 0.05); E.start(g); at(g, 0.05); const r = E.press(g, 0); assert.strictEqual(r.judge, 'perfect'); near(r.delta, 0); });
t('combo multiplier applies to score: 10 taps → 9x300 + 330 = 3030, mult 1.1', () => { const g = game('normal'); E.start(g); const taps = g.notes.filter(n => n.type === 'tap').slice(0, 10).map(n => n.id); solo(g, taps); for (const n of g.notes) { at(g, n.t); assert.strictEqual(E.press(g, n.lane).judge, 'perfect'); E.release(g, n.lane); } near(g.score, 3030, 1); assert.strictEqual(g.combo, 10); near(E.mult(g), 1.1); });

// ---- holds ----
t('hold: head perfect, hold to end, release at end → tail perfect; score = 2 perfects', () => { const g = game(); E.start(g); solo(g, [firstHold(g).id]); const h = firstHold(g); at(g, h.t); assert.strictEqual(E.press(g, h.lane).judge, 'perfect'); assert.strictEqual(g.state_holding === undefined, true); at(g, h.end); assert.strictEqual(E.release(g, h.lane).judge, 'perfect'); near(g.score, 600); assert.strictEqual(g.combo, 2); });
t('hold: release early → break, combo 0, hp -5, tail judge break, no tail score', () => { const g = game(); E.start(g); solo(g, [firstHold(g).id]); const h = firstHold(g); at(g, h.t); E.press(g, h.lane); near(g.score, 300); at(g, h.t + (h.end - h.t) * 0.5); const r = E.release(g, h.lane); assert.strictEqual(r.judge, 'break'); near(g.score, 300); assert.strictEqual(g.combo, 0); near(g.hp, 95); assert.strictEqual(g.counts.break, 1); });
t('hold: held past end without release → auto-tail perfect, lane freed', () => { const g = game(); E.start(g); solo(g, [firstHold(g).id]); const h = firstHold(g); at(g, h.t); E.press(g, h.lane); at(g, h.end + 0.2); assert.strictEqual(g.notes.find(n => n.id === h.id).tailJudge, 'perfect'); assert.strictEqual(g.hold[h.lane], null); near(g.score, 600); });
t('hold: never pressed → head miss and tail miss, only one hp penalty', () => { const g = game(); E.start(g); solo(g, [firstHold(g).id]); const h = firstHold(g); at(g, h.t + 0.2); assert.strictEqual(h.headJudge, 'miss'); assert.strictEqual(h.tailJudge, 'miss'); near(g.hp, 92); assert.strictEqual(g.counts.miss, 1); });
t('hold: releasing within good window of end is judged (not break)', () => { const g = game(); E.start(g); solo(g, [firstHold(g).id]); const h = firstHold(g); at(g, h.t); E.press(g, h.lane); at(g, h.end - 0.1); const r = E.release(g, h.lane); assert.strictEqual(r.judge, 'good'); });

// ---- hp / end ----
t('hp 0 ends the run exactly at the 13th miss; later notes are not judged', () => { const g = game('hard'); E.start(g); runUntil(g, 20); assert.strictEqual(g.status, 'over'); near(g.hp, 0); assert.strictEqual(g.counts.miss, 13); assert.strictEqual(g.counts.perfect + g.counts.great + g.counts.good + g.counts.break, 0); });
t('clear: every note hit (simultaneous holds pressed together), after last tail + TAIL_OUT status is clear', () => { const g = game('easy'); E.start(g); const pending = []; for (const n of g.notes.slice()) { at(g, n.t); while (pending.length && pending[0].end <= g.time) { const q = pending.shift(); E.release(g, q.lane); } assert.strictEqual(E.press(g, n.lane).judge, 'perfect'); if (n.type === 'hold') pending.push(n); else E.release(g, n.lane); } while (pending.length) E.release(g, pending.shift().lane); const sc = g.score; runUntil(g, E.chartLength('easy') + E.TAIL_OUT + 0.5); assert.strictEqual(g.status, 'clear'); assert.strictEqual(g.score, sc); assert.strictEqual(g.counts.miss, 0); });
t('step after over / clear does nothing', () => { const g = game('easy'); E.start(g); runUntil(g, 30); const tt = g.time; E.step(g, 1); assert.strictEqual(g.time, tt); });
t('restart returns to ready with same chart, offset kept separately', () => { const g = game('normal'); E.setOffset(g, 0.03); E.start(g); runUntil(g, 5); E.restart(g); assert.strictEqual(g.status, 'ready'); assert.strictEqual(g.chart, 'normal'); assert.strictEqual(g.score, 0); near(g.offset, 0); });
t('restart with another chart', () => { const g = game('normal'); E.start(g); E.restart(g, { chart: 'hard' }); assert.strictEqual(g.chart, 'hard'); assert.strictEqual(g.bpm, 150); });

// ---- determinism / state ----
t('determinism: same script → identical state', () => { const script = () => { const g = game('hard'); E.start(g); for (const n of g.notes) { at(g, n.t + 0.02); E.press(g, n.lane); if (n.type === 'hold') { at(g, n.end); } E.release(g, n.lane); } return JSON.stringify(E.state(g)); }; assert.strictEqual(script(), script()); });
t('state exposes upcoming (<=24), counts, lanes, holding, mult', () => { const g = game(); E.start(g); at(g, 0.3); const s = E.state(g); assert.ok(s.upcoming.length <= 24); assert.deepStrictEqual(s.lanes, [false, false, false, false]); assert.strictEqual(s.total, g.notes.length); assert.strictEqual(typeof s.mult, 'number'); });
t('events carry kind and are capped', () => { const g = game('hard'); E.start(g); runUntil(g, 10); assert.ok(g.events.length <= 400); assert.ok(g.events.every(e => e.kind)); });

// ---- report ----
for (const f of fails) console.log('FAIL ' + f);
console.log(`${pass}/${pass + fails.length} passed`);
process.exit(fails.length ? 1 : 0);
