#!/bin/bash
# Oracle for rhythm-pulse: complete engine.js (4-lane judge with perfect / great / good / miss windows and a
# calibrated input offset, nearest-note resolution, hold head / tail judges with early-release break, per-tick
# misses and auto-tail, HP, combo multiplier, clear / over, fixed-step step() and state()) written into $WS/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
[ -d "$WS/app" ] || { echo "no $WS/app directory"; exit 1; }
cat > "$WS/app/engine.js" <<'JS_RHYTHM_ORACLE'
/* Rhythm Pulse — 4-lane vertical-scrolling rhythm game core (ORACLE reference implementation, written by solve.sh).
 * Do not ship in environment/.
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
 * Exposed as window.RhythmEngine (UMD: node tests can require the same file). */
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
  function mult(g) { return Math.min(MULT_MAX, MULT_START + Math.floor(g.combo / COMBO_STEP) * MULT_PER_STEP); }
  function judgeWindow(absDelta) {
    if (absDelta <= JUDGE.perfect) return 'perfect';
    if (absDelta <= JUDGE.great) return 'great';
    if (absDelta <= JUDGE.good) return 'good';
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
  function applyJudge(g, n, which, result) {
    // which: 'head' | 'tail'
    n.judged = true; if (which === 'head') n.headJudge = result; else n.tailJudge = result;
    g.counts[result] += 1; g.lastJudge = { id: n.id, lane: n.lane, which: which, result: result };
    if (result === 'perfect') g.hp = Math.min(HP_START, g.hp + HP_PERFECT);
    if (result === 'miss') { g.hp += HP_MISS; g.combo = 0; }
    else { g.combo += 1; g.maxCombo = Math.max(g.maxCombo, g.combo); g.score += Math.round(SCORE[result] * mult(g)); }
    logEvent(g, 'judge', { nid: n.id, lane: n.lane, which: which, result: result, delta: g._lastDelta == null ? null : g._lastDelta, combo: g.combo, score: g.score });
    if (g.hp <= 0) { g.hp = 0; g.status = 'over'; logEvent(g, 'game-over', { at: n.id, which: which }); }
  }
  // nearest unjudged-head note in the lane, by |time - target|
  function findNote(g, lane, t) {
    var best = null, bd = Infinity;
    for (var i = g.next; i < g.notes.length; i++) {
      var n = g.notes[i]; if (n.lane !== lane || n.headJudge) continue;
      var d = Math.abs(t - noteTarget(g, n));
      if (d < bd) { bd = d; best = n; }
      if (noteTarget(g, n) > t + JUDGE.good + 1) break;   // charts are sorted by beat; nothing later can be closer
    }
    return best ? { note: best, delta: bd } : null;
  }
  function press(g, lane) {
    if (g.status !== 'playing' || g.paused) return { ok: false, why: 'not-playing' };
    if (!(lane >= 0 && lane < LANES)) return { ok: false, why: 'bad-lane' };
    if (g.lanes[lane]) return { ok: false, why: 'already-down' };
    g.lanes[lane] = true;
    var hit = findNote(g, lane, g.time), res;
    if (!hit || !judgeWindow(hit.delta)) {
      g.counts.ghost += 1; logEvent(g, 'ghost', { lane: lane, nid: hit ? hit.note.id : null, delta: hit ? hit.delta : null });
      return { ok: true, judge: 'ghost' };
    }
    var result = judgeWindow(hit.delta); g._lastDelta = Math.round((g.time - noteTarget(g, hit.note)) * 1000) / 1000;
    applyJudge(g, hit.note, 'head', result);
    if (hit.note.type === 'hold') { hit.note.holding = true; g.hold[lane] = hit.note; hit.note.holdStart = g.time; }
    return { ok: true, judge: result, nid: hit.note.id, delta: g._lastDelta };
  }
  function release(g, lane) {
    if (g.status !== 'playing' || g.paused) return { ok: false, why: 'not-playing' };
    if (!(lane >= 0 && lane < LANES)) return { ok: false, why: 'bad-lane' };
    if (!g.lanes[lane]) return { ok: false, why: 'not-down' };
    g.lanes[lane] = false;
    var n = g.hold[lane]; if (!n) return { ok: true, judge: null };
    g.hold[lane] = null;
    var endT = noteEndTarget(g, n), d = Math.abs(g.time - endT);
    if (g.time < endT - JUDGE.good) {
      // let go too early: break (combo resets, head judge already counted, no tail score)
      n.holding = false; n.broken = true; n.judged = true; n.tailJudge = 'break';
      g.counts.break += 1; g.combo = 0; g.hp += HP_BREAK; g.lastJudge = { id: n.id, lane: n.lane, which: 'tail', result: 'break' };
      logEvent(g, 'break', { nid: n.id, lane: lane, held: Math.round(((g.time - n.holdStart) / (n.end - n.t)) * 100) / 100 });
      if (g.hp <= 0) { g.hp = 0; g.status = 'over'; logEvent(g, 'game-over', { at: n.id, which: 'tail' }); }
      return { ok: true, judge: 'break', nid: n.id };
    }
    var result = judgeWindow(d); if (!result) result = 'miss';
    g._lastDelta = Math.round((g.time - endT) * 1000) / 1000;
    n.holding = false; applyJudge(g, n, 'tail', result);
    return { ok: true, judge: result, nid: n.id, delta: g._lastDelta };
  }

  // ---- per-tick misses and hold ticks ----
  function stepNotes(g) {
    // 1. advance the window pointer only past notes that are fully done (judged head, and for holds: not still holding);
    //    a skipped unjudged note would never miss
    while (g.next < g.notes.length) { var f0 = g.notes[g.next]; if (f0.headJudge && !(f0.type === 'hold' && f0.holding && !f0.tailJudge) && noteTarget(g, f0) < g.time - JUDGE.good - 2) g.next += 1; else break; }
    for (var i = g.next; i < g.notes.length; i++) {
      if (g.status !== 'playing') break;   // a miss that emptied the HP ends the run; nothing after it is judged
      var n = g.notes[i], tgt = noteTarget(g, n);
      if (tgt > g.time + JUDGE.good + 1) break;
      if (!n.headJudge && g.time - tgt > JUDGE.good) {
        applyJudge(g, n, 'head', 'miss'); if (n.type === 'hold') { n.broken = true; n.tailJudge = 'miss'; }
      }
      if (n.type === 'hold' && n.holding && !n.tailJudge) {
        if (g.time > noteEndTarget(g, n) + JUDGE.good) {
          // held past the tail without releasing: auto-tail at the end target (delta 0 → perfect)
          n.holding = false; g.hold[n.lane] = null; g.lanes[n.lane] = false; g._lastDelta = 0;
          applyJudge(g, n, 'tail', 'perfect');
        } else if (g.time > n.t + g.offset) {
          n.heldTicks += 1;
        }
      }
    }
  }

  function step(g, dt) {
    if (g.status !== 'playing' || g.paused) return false;
    g.time += dt; g.tick += 1;
    stepNotes(g);
    var len = chartLength(g.chart) + g.offset;
    if (g.status === 'playing' && g.time > len + TAIL_OUT) { g.status = 'clear'; logEvent(g, 'clear', { score: g.score, maxCombo: g.maxCombo }); }
    return true;
  }

  function state(g) {
    var r = function (x) { return Math.round(x * 1000) / 1000; };
    var upcoming = [];
    for (var i = g.next; i < g.notes.length && upcoming.length < 24; i++) {
      var n = g.notes[i]; upcoming.push({ id: n.id, lane: n.lane, type: n.type, beat: n.beat, t: r(n.t), end: n.end == null ? null : r(n.end),
        head: n.headJudge, tail: n.tailJudge, holding: n.holding, broken: n.broken });
    }
    return { chart: g.chart, bpm: g.bpm, time: r(g.time), tick: g.tick, status: g.status, paused: g.paused, offset: g.offset,
      hp: r(g.hp), combo: g.combo, maxCombo: g.maxCombo, score: g.score, mult: r(mult(g)), counts: Object.assign({}, g.counts),
      lanes: g.lanes.slice(), holding: g.hold.map(function (n) { return n ? n.id : null; }), next: g.next, total: g.notes.length,
      lastJudge: g.lastJudge, events: g.events.slice(-60), upcoming: upcoming };
  }

  return { W: W, H: H, STEP: STEP, LANES: LANES, HIT_Y: HIT_Y, JUDGE: JUDGE, SCORE: SCORE, COMBO_STEP: COMBO_STEP, MULT_START: MULT_START, MULT_PER_STEP: MULT_PER_STEP, MULT_MAX: MULT_MAX,
    HP_START: HP_START, HP_MISS: HP_MISS, HP_BREAK: HP_BREAK, HP_PERFECT: HP_PERFECT, OFFSET_MIN: OFFSET_MIN, OFFSET_MAX: OFFSET_MAX, OFFSET_STEP: OFFSET_STEP,
    LEAD_IN: LEAD_IN, TAIL_OUT: TAIL_OUT, SCROLL: SCROLL, CHARTS: CHARTS, CHART_ORDER: CHART_ORDER,
    createGame: createGame, buildNotes: buildNotes, chartLength: chartLength, start: start, setPaused: setPaused, setOffset: setOffset, restart: restart,
    press: press, release: release, step: step, state: state, judgeWindow: judgeWindow, mult: mult };
});
JS_RHYTHM_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
