```js
/* Rhythm Pulse — 4-lane vertical-scrolling rhythm game core (STARTER: seven functions are TODOs).
 *
 * World model: a chart is a list of notes {lane, beat, type, len?} over a BPM. Every note has an ideal time
 * (beat * 60 / BPM) and the player's calibrated input offset shifts what "on time" means for this device:
 * a hit is judged against (ideal + offset). Everything is stepped at a fixed STEP (1/240 s) so a judgement
 * window of ±25 ms is a whole number of ticks. Nothing in the simulation depends on audio; the renderer may
 * synthesise metronome ticks from g.time, but the judge never reads the audio clock.
 *
 * Four lanes (D F J K). Tap notes are judged by the nearest unjudged note in the pressed lane. Hold notes have
 * a head judge and a tail judge; releasing early breaks the hold (combo resets, partial credit). Missing a
 * note (time passes the window without a press) is a Miss and costs HP. HP 0 ends the run; the last tail + 2 s
 * clears it. Combo raises the score multiplier every 10 notes, capped at 2.0.
 *
 * Everything outside the TODOs (tables, chart builder, createGame, start / pause / offset / restart, state) is
 * complete and must not be changed. Exposed as window.RhythmEngine (UMD). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RhythmEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  var W = 480, H = 640, STEP = 1 / 240;
  var LANES = 4, HIT_Y = 560;                 // judgement line (px)
  var JUDGE = { perfect: 0.025, great: 0.060, good: 0.110 };   // half-windows in seconds
  var SCORE = { perfect: 300, great: 200, good: 100, miss: 0 };
  var COMBO_STEP = 10, MULT_START = 1.0, MULT_PER_STEP = 0.1, MULT_MAX = 2.0;
  var HP_START = 100, HP_MISS = -8, HP_BREAK = -5, HP_PERFECT = 1;
  var OFFSET_MIN = -0.150, OFFSET_MAX = 0.150, OFFSET_STEP = 0.005;
  var LEAD_IN = 2.0, TAIL_OUT = 2.0;          // seconds before the first beat / after the last tail
  var SCROLL = 420;                            // px per second (visual only; notes scroll by (t - note.t) * SCROLL)

  // ---- charts: bpm + notes [lane, beat, type, lenBeats?] — beats are 16th-note aligned multiples of 0.25 ----
  var CHARTS = {
    easy:   { name: 'Warm-up',   bpm: 100, notes: [
      [0, 0, 'tap'], [1, 1, 'tap'], [2, 2, 'tap'], [3, 3, 'tap'],
      [0, 4, 'tap'], [2, 4, 'tap'], [1, 5, 'tap'], [3, 5, 'tap'],
      [1, 6, 'hold', 2], [3, 6, 'hold', 2],
      [0, 8, 'tap'], [1, 8.5, 'tap'], [2, 9, 'tap'], [3, 9.5, 'tap'],
      [0, 10, 'tap'], [3, 10, 'tap'], [1, 11, 'tap'], [2, 11, 'tap'],
      [0, 12, 'hold', 3], [2, 12, 'hold', 3],
      [0, 16, 'tap'], [1, 16, 'tap'], [2, 16, 'tap'], [3, 16, 'tap']
    ] },
    normal: { name: 'Pulse',     bpm: 128, notes: [
      [0, 0, 'tap'], [1, 0.5, 'tap'], [2, 1, 'tap'], [3, 1.5, 'tap'],
      [0, 2, 'tap'], [0, 2.5, 'tap'], [2, 3, 'tap'], [2, 3.5, 'tap'],
      [1, 4, 'hold', 1.5], [3, 4, 'hold', 1.5],
      [0, 6, 'tap'], [2, 6, 'tap'], [1, 6.5, 'tap'], [3, 6.5, 'tap'],
      [0, 7, 'tap'], [1, 7, 'tap'], [2, 7, 'tap'], [3, 7, 'tap'],
      [1, 8, 'hold', 2], [3, 8, 'tap'], [0, 9, 'tap'],
      [2, 10, 'hold', 2], [0, 10, 'tap'], [1, 11, 'tap'],
      [0, 12, 'tap'], [1, 12.5, 'tap'], [2, 13, 'tap'], [3, 13.5, 'tap'],
      [0, 14, 'tap'], [2, 14, 'tap'], [1, 14.5, 'tap'], [3, 14.5, 'tap'],
      [0, 15, 'tap'], [1, 15, 'tap'], [2, 15, 'tap'], [3, 15, 'tap'],
      [0, 16, 'hold', 4], [3, 16, 'hold', 4]
    ] },
    hard:   { name: 'Overdrive', bpm: 150, notes: [
      [0, 0, 'tap'], [1, 0.25, 'tap'], [2, 0.5, 'tap'], [3, 0.75, 'tap'],
      [3, 1, 'tap'], [2, 1.25, 'tap'], [1, 1.5, 'tap'], [0, 1.75, 'tap'],
      [0, 2, 'hold', 1], [2, 2, 'hold', 1], [1, 3, 'tap'], [3, 3, 'tap'],
      [0, 3.5, 'tap'], [1, 3.5, 'tap'], [2, 3.5, 'tap'], [3, 3.5, 'tap'],
      [1, 4, 'hold', 2.5], [3, 4, 'tap'], [0, 4.5, 'tap'], [2, 4.5, 'tap'],
      [0, 5, 'tap'], [3, 5, 'tap'], [0, 5.25, 'tap'], [3, 5.25, 'tap'],
      [2, 6, 'hold', 1.5], [0, 6, 'hold', 1.5], [1, 7.5, 'tap'], [3, 7.5, 'tap'],
      [0, 8, 'tap'], [1, 8.25, 'tap'], [2, 8.5, 'tap'], [3, 8.75, 'tap'],
      [3, 9, 'tap'], [2, 9, 'tap'], [1, 9.5, 'tap'], [0, 9.5, 'tap'],
      [0, 10, 'hold', 2], [3, 10, 'hold', 2], [1, 11, 'tap'], [2, 11, 'tap'],
      [0, 12, 'tap'], [1, 12.25, 'tap'], [2, 12.5, 'tap'], [3, 12.75, 'tap'],
      [0, 13, 'tap'], [2, 13, 'tap'], [1, 13.5, 'tap'], [3, 13.5, 'tap'],
      [0, 14, 'hold', 1], [1, 14, 'hold', 1], [2, 14, 'hold', 1], [3, 14, 'hold', 1],
      [0, 15.5, 'tap'], [1, 15.5, 'tap'], [2, 15.5, 'tap'], [3, 15.5, 'tap'],
      [0, 16, 'hold', 4], [3, 16, 'hold', 4]
    ] }
  };
  var CHART_ORDER = ['easy', 'normal', 'hard'];

  // ---- build the runtime note list from a chart (keeps input order; adds id / t / end) ----
  function buildNotes(chartKey) {
    var c = CHARTS[chartKey]; if (!c) return null;
    var spb = 60 / c.bpm, out = [];
    for (var i = 0; i < c.notes.length; i++) {
      var n = c.notes[i];
      out.push({ id: i, lane: n[0], beat: n[1], type: n[2], t: n[1] * spb, end: n[2] === 'hold' ? (n[1] + n[3]) * spb : null,
                 lenBeats: n[2] === 'hold' ? n[3] : 0, judged: false, headJudge: null, tailJudge: null, holding: false, broken: false, heldTicks: 0 });
    }
    return out;
  }
  function chartLength(chartKey) {
    var ns = buildNotes(chartKey); if (!ns || !ns.length) return 0;
    var last = 0; for (var i = 0; i < ns.length; i++) last = Math.max(last, ns[i].end != null ? ns[i].end : ns[i].t);
    return last;
  }

  function createGame(opts) {
    opts = opts || {};
    var chart = opts.chart && CHARTS[opts.chart] ? opts.chart : 'normal';
    var notes = buildNotes(chart);
    var g = {
      chart: chart, bpm: CHARTS[chart].bpm, notes: notes, next: 0,
      time: -LEAD_IN, tick: 0, status: 'ready', paused: false,
      offset: 0, hp: HP_START, combo: 0, maxCombo: 0, score: 0,
      counts: { perfect: 0, great: 0, good: 0, miss: 0, break: 0, ghost: 0 },
      lanes: [false, false, false, false], hold: [null, null, null, null],
      events: [], _eid: 0, lastJudge: null
    };
    return g;
  }
  function logEvent(g, kind, data) {
    var row = Object.assign({}, data || {}); row.t = Math.round(g.time * 1000) / 1000; row.kind = kind; row.id = g._eid++;
    g.events.push(row); if (g.events.length > 400) g.events.splice(0, g.events.length - 400);
  }
  function mult(g) {
    // R6: multiplier from the *current* combo (callers apply it after updating combo), capped at MULT_MAX.
    var m = MULT_START + MULT_PER_STEP * Math.floor(g.combo / COMBO_STEP);
    return Math.min(MULT_MAX, m);
  }
  function judgeWindow(absDelta) {
    // R2: half-window classification by |press - (ideal + offset)|; outside every window -> null (ghost).
    var d = Math.abs(absDelta);
    if (d <= JUDGE.perfect) return 'perfect';
    if (d <= JUDGE.great) return 'great';
    if (d <= JUDGE.good) return 'good';
    return null;
  }
  function noteTarget(g, n) { return n.t + g.offset; }   // the player's "on time" for this note on this device
  function noteEndTarget(g, n) { return n.end + g.offset; }

  function start(g) {
    if (g.status !== 'ready') return false;
    g.status = 'playing'; logEvent(g, 'start', { chart: g.chart }); return true;
  }
  function setPaused(g, on) { if (g.status === 'playing') { g.paused = !!on; return true; } return false; }
  function setOffset(g, off) {
    if (typeof off !== 'number' || isNaN(off)) return false;
    // snap to OFFSET_STEP, clamp to the allowed range; allowed before and during a run (changing it mid-run re-aims every unjudged note)
    var v = Math.round(off / OFFSET_STEP) * OFFSET_STEP; v = Math.max(OFFSET_MIN, Math.min(OFFSET_MAX, v));
    g.offset = Math.round(v * 1000) / 1000; return true;
  }
  function restart(g, opts) {
    var ng = createGame(Object.assign({ chart: g.chart }, opts || {}));
    for (var k in ng) g[k] = ng[k]; return true;
  }

  // ---- judging ----
  function gameOver(g) {
    if (g.status === 'over') return;
    g.status = 'over';
    // drop any held holds without judging them; nothing is judged after 'over'
    for (var l = 0; l < LANES; l++) {
      var h = g.hold[l];
      if (h) { h.holding = false; g.hold[l] = null; }
    }
    logEvent(g, 'over', { score: g.score, maxCombo: g.maxCombo });
  }

  function applyJudge(g, n, which, result, opts) {
    // which: 'head' | 'tail'; result: 'perfect' | 'great' | 'good' | 'miss' | 'break'
    // opts.silent: record the outcome only (no combo / counts / hp / score) — used for the tail Miss
    // of a hold whose head was already missed, so an unplayed hold is penalised exactly once.
    opts = opts || {};
    var silent = !!opts.silent;
    var rnd = function (x) { return Math.round(x * 1000) / 1000; };
    if (which === 'head') {
      n.headJudge = result;
      if (n.type === 'tap') n.judged = true;
    } else {
      n.tailJudge = result;
      if (result === 'break') n.broken = true;
    }
    if (silent) {
      logEvent(g, 'judge', { nid: n.id, lane: n.lane, which: which, judge: result, silent: true });
      return;
    }
    g.lastJudge = { nid: n.id, lane: n.lane, which: which, judge: result, combo: 0, score: 0, time: rnd(g.time) };
    if (result === 'miss' || result === 'break') {
      g.combo = 0;
      if (result === 'miss') { g.counts.miss++; g.hp += HP_MISS; }
      else { g.counts.break++; g.hp += HP_BREAK; }
      if (g.hp < 0) g.hp = 0;
      g.lastJudge.combo = g.combo; g.lastJudge.score = g.score;
      logEvent(g, 'judge', { nid: n.id, lane: n.lane, which: which, judge: result, combo: g.combo, score: g.score, hp: g.hp });
      if (g.hp <= 0) gameOver(g);
      return;
    }
    // hit: combo first, then the multiplier uses the post-judge combo (R6)
    g.combo++;
    if (g.combo > g.maxCombo) g.maxCombo = g.combo;
    g.counts[result]++;
    var m = mult(g);
    g.score += Math.round(SCORE[result] * m);
    if (result === 'perfect') g.hp = Math.min(HP_START, g.hp + HP_PERFECT);
    g.lastJudge.combo = g.combo; g.lastJudge.score = g.score;
    logEvent(g, 'judge', { nid: n.id, lane: n.lane, which: which, judge: result, combo: g.combo, mult: rnd(m), score: g.score, hp: g.hp });
  }

  function findNote(g, lane, t) {
    // nearest note in this lane whose head is still unjudged (a passed-and-missed or played note is out)
    var best = null, bd = Infinity;
    for (var i = 0; i < g.notes.length; i++) {
      var n = g.notes[i];
      if (n.lane !== lane || n.headJudge) continue;
      var d = Math.abs(t - (n.t + g.offset));
      if (d < bd) { bd = d; best = n; }
    }
    return best;
  }

  function press(g, lane) {
    if (g.status !== 'playing') return { ok: false, why: 'not-playing' };
    if (typeof lane !== 'number' || !isFinite(lane) || lane < 0 || lane >= LANES || Math.floor(lane) !== lane) return { ok: false, why: 'bad-lane' };
    if (g.lanes[lane]) return { ok: false, why: 'already-down' };
    g.lanes[lane] = true;
    var n = findNote(g, lane, g.time);
    if (!n) {
      g.counts.ghost++;
      logEvent(g, 'ghost', { lane: lane, nid: null, delta: null });
      return { ok: true, judge: 'ghost', nid: null, delta: null };
    }
    var delta = g.time - (n.t + g.offset);
    var j = judgeWindow(delta);
    if (!j) {
      // outside every window: ghost — no combo, no HP change
      g.counts.ghost++;
      logEvent(g, 'ghost', { lane: lane, nid: n.id, delta: Math.round(delta * 1000) / 1000 });
      return { ok: true, judge: 'ghost', nid: n.id, delta: Math.round(delta * 1000) / 1000 };
    }
    applyJudge(g, n, 'head', j);
    if (n.type === 'hold') { n.holding = true; g.hold[lane] = n; }
    return { ok: true, judge: j, nid: n.id, delta: Math.round(delta * 1000) / 1000 };
  }

  function release(g, lane) {
    if (g.status !== 'playing') return { ok: false, why: 'not-playing' };
    if (typeof lane !== 'number' || !isFinite(lane) || lane < 0 || lane >= LANES || Math.floor(lane) !== lane) return { ok: false, why: 'bad-lane' };
    if (!g.lanes[lane]) return { ok: false, why: 'not-down' };
    g.lanes[lane] = false;
    var h = g.hold[lane];
    if (!h) return { ok: true, judge: null, nid: null, delta: null };
    g.hold[lane] = null; h.holding = false;
    var target = h.end + g.offset;             // tail truth is offset-shifted too (R9)
    var delta = g.time - target;
    var rd = Math.round(delta * 1000) / 1000;
    if (g.time >= target) {
      // at or past the tail: Perfect, same as the automatic tail completion
      applyJudge(g, h, 'tail', 'perfect');
      return { ok: true, judge: 'perfect', nid: h.id, delta: rd };
    }
    if (g.time < target - JUDGE.good) {
      // released earlier than (tail - Good): Break — combo reset, HP -5, no tail score
      applyJudge(g, h, 'tail', 'break
