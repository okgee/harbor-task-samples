#!/bin/bash
# Oracle for orchard-lines: complete engine.js (match detection, legal-move enumeration, no-match dealing,
# multiset-preserving shuffle, cascade resolution with chain multipliers, swap accounting) written into /workspace/app/.
# Everything else (main.js, index.html) is the starter's own renderer and is left untouched.
set -e
WS="${WS:-/workspace}"
cat > "$WS/app/engine.js" <<'JS_ORCHARD_ORACLE'
/* Orchard Lines — deterministic match-3 core (ORACLE reference implementation, written by solve.sh).
 * Do not ship this file in environment/.
 * Pure logic: no DOM, no canvas, no timers. Every random draw comes from the seeded
 * generator so the same seed + the same swap script always produces the same state.
 *
 * Rules (brief.md R1–R18). Coordinates: row 0 is the top, col 0 is the left.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OrchardEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 8;           // board is SIZE x SIZE
  var KINDS = 6;          // six fruit kinds, ids 0..5
  var STEP = 1 / 60;      // fixed step in seconds

  // ---------- seeded PRNG (mulberry32) ----------
  function makeRng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- level table (brief.md R13) ----------
  var LEVELS = [
    { index: 1, moves: 12, target: 1200, kindWeights: null },
    { index: 2, moves: 10, target: 1800, kindWeights: null },
    { index: 3, moves: 10, target: 2400, kindWeights: null }
  ];

  // ---------- helpers ----------
  function emptyBoard() { var b = []; for (var r = 0; r < SIZE; r++) { b.push(new Array(SIZE)); } return b; }
  function inb(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
  function clone(board) { return board.map(function (row) { return row.slice(); }); }

  // Horizontal runs of >= 3 equal kinds. Returns array of {r,c}.
  function findMatches(board) {
    var hit = emptyBoard(), i, r, c;
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        var k = board[r][c], run = 1;
        while (c + run < SIZE && board[r][c + run] === k) run++;
        if (k !== undefined && k !== null && run >= 3) for (i = 0; i < run; i++) hit[r][c + i] = true;
        c += run;
      }
    }
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        var k2 = board[r][c], run2 = 1;
        while (r + run2 < SIZE && board[r + run2][c] === k2) run2++;
        if (k2 !== undefined && k2 !== null && run2 >= 3) for (i = 0; i < run2; i++) hit[r + i][c] = true;
        r += run2;
      }
    }
    var out = [];
    for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) if (hit[r][c]) out.push({ r: r, c: c });
    return out;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // All adjacent swaps that produce a match. Deterministic order: row-major, right then down.
  function legalMoves(board) {
    var out = [], r, c;
    for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) {
      if (c + 1 < SIZE && board[r][c] !== board[r][c + 1] && wouldMatch(board, r, c, r, c + 1)) out.push({ r1: r, c1: c, r2: r, c2: c + 1 });
      if (r + 1 < SIZE && board[r][c] !== board[r + 1][c] && wouldMatch(board, r, c, r + 1, c)) out.push({ r1: r, c1: c, r2: r + 1, c2: c });
    }
    return out;
  }

  // Fill a board with no initial matches and at least one legal move (brief.md R2, R11).
  function dealBoard(rng) {
    for (var attempt = 0; attempt < 200; attempt++) {
      var b = emptyBoard(), r, c;
      for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) {
        var k;
        do { k = Math.floor(rng() * KINDS); } while (
          (c >= 2 && b[r][c - 1] === k && b[r][c - 2] === k) ||
          (r >= 2 && b[r - 1][c] === k && b[r - 2][c] === k));
        b[r][c] = k;
      }
      if (legalMoves(b).length > 0) return b;
    }
    // exhaustive fallback: should never be reached with KINDS=6; reshuffle until legal
    var b2 = emptyBoard();
    for (var rr = 0; rr < SIZE; rr++) for (var cc = 0; cc < SIZE; cc++) b2[rr][cc] = Math.floor(rng() * KINDS);
    return b2;
  }

  // Shuffle until no matches and at least one legal move (brief.md R11). Keeps the multiset of kinds.
  function shuffleBoard(board, rng) {
    var flat = [], r, c, i;
    for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) flat.push(board[r][c]);
    for (var attempt = 0; attempt < 500; attempt++) {
      for (i = flat.length - 1; i > 0; i--) { var j = Math.floor(rng() * (i + 1)); var t = flat[i]; flat[i] = flat[j]; flat[j] = t; }
      var b = emptyBoard(); var idx = 0;
      for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) b[r][c] = flat[idx++];
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
    return dealBoard(rng);
  }

  // ---------- game ----------
  function createGame(opts) {
    opts = opts || {};
    var seed = (opts.seed === undefined ? 20260101 : opts.seed) >>> 0;
    var rng = makeRng(seed);
    var levelIndex = (opts.level || 1) - 1;
    if (levelIndex < 0 || levelIndex >= LEVELS.length) levelIndex = 0;
    var L = LEVELS[levelIndex];
    var board = dealBoard(rng);
    var g = {
      seed: seed, level: L.index, movesLeft: L.moves, movesTotal: L.moves, target: L.target,
      score: 0, status: 'playing',            // playing | clear | fail
      board: board, time: 0, idle: 0, hint: null, shuffles: 0, chains: 0,
      lastEvent: null,                          // {type, ...} of the most recent resolution
      anim: null,                               // in-flight animation description for the renderer
      pending: []                               // resolution queue: [{cells, chain, gained}]
    };

    function legal() { return legalMoves(g.board); }
    function countMatches() { return findMatches(g.board).length; }

    // Resolve the current board: remove matches, apply gravity, refill, cascade (R5–R8).
    function resolveBoard() {
      var chain = 0, total = 0, events = [];
      for (;;) {
        var cells = findMatches(g.board);
        if (cells.length === 0) break;
        chain++;
        var mult = chainMultiplier(chain);
        var gained = cells.length * 60 * mult;
        total += gained;
        events.push({ cells: cells.map(function (x) { return { r: x.r, c: x.c }; }), chain: chain, gained: gained });
        cells.forEach(function (x) { g.board[x.r][x.c] = undefined; });
        // gravity: tiles fall, empty cells at the top refill from the rng
        for (var c = 0; c < SIZE; c++) {
          var write = SIZE - 1;
          for (var r = SIZE - 1; r >= 0; r--) {
            if (g.board[r][c] !== undefined) { g.board[write][c] = g.board[r][c]; if (write !== r) g.board[r][c] = undefined; write--; }
          }
          for (var rr = write; rr >= 0; rr--) g.board[rr][c] = Math.floor(rng() * KINDS);
        }
        if (chain > 50) break; // safety, unreachable in practice
      }
      return { chain: chain, gained: total, events: events };
    }

    // brief.md R7: chain multiplier table
    function chainMultiplier(chain) { return chain >= 4 ? 4 : chain >= 3 ? 3 : chain >= 2 ? 2 : 1; }

    function ensurePlayable() {
      if (countMatches() > 0 || legal().length === 0) {
        g.board = shuffleBoard(g.board, rng);
        g.shuffles++;
        g.lastEvent = { type: 'shuffle', count: g.shuffles };
        return true;
      }
      return false;
    }

    function endIfFinished() {
      if (g.status !== 'playing') return;
      if (g.score >= g.target) { g.status = 'clear'; g.lastEvent = { type: 'clear', score: g.score, movesLeft: g.movesLeft }; return; }
      if (g.movesLeft <= 0) { g.status = 'fail'; g.lastEvent = { type: 'fail', score: g.score, target: g.target }; return; }
      ensurePlayable();
    }

    // R3/R4: adjacent swap; a swap that makes no match is reverted and costs no move.
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      var b = g.board; var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
      if (findMatches(b).length === 0) { var t2 = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t2; g.idle = 0; g.hint = null;
        g.lastEvent = { type: 'swap-reverted', r1: r1, c1: c1, r2: r2, c2: c2 }; return { ok: false, reason: 'no-match', reverted: true }; }
      g.idle = 0; g.hint = null;
      g.movesLeft--;
      var res = resolveBoard();
      g.score += res.gained; g.chains += res.chain;
      g.lastEvent = { type: 'swap', r1: r1, c1: c1, r2: r2, c2: c2, chain: res.chain, gained: res.gained, score: g.score, movesLeft: g.movesLeft };
      g.pending = res.events;
      endIfFinished();
      return { ok: true, chain: res.chain, gained: res.gained, score: g.score, movesLeft: g.movesLeft, status: g.status, events: res.events };
    }

    // Fixed-step clock: R14 hint after 5 s idle. Returns nothing; read state() afterwards.
    function step(dt) {
      if (typeof dt !== 'number' || !(dt > 0)) return;
      g.time += dt;
      if (g.status === 'playing') {
        g.idle += dt;
        if (g.idle >= 5 && !g.hint) {
          var m = legal();
          g.hint = m.length ? { r1: m[0].r1, c1: m[0].c1, r2: m[0].r2, c2: m[0].c2 } : null;
        }
      }
    }

    function state() {
      return {
        status: g.status, level: g.level, seed: g.seed, score: g.score, target: g.target,
        movesLeft: g.movesLeft, movesTotal: g.movesTotal, time: g.time, idle: g.idle,
        hint: g.hint ? { r1: g.hint.r1, c1: g.hint.c1, r2: g.hint.r2, c2: g.hint.c2 } : null,
        shuffles: g.shuffles, chains: g.chains, lastEvent: g.lastEvent,
        board: clone(g.board), legalMoves: legal().length
      };
    }

    return { swap: swap, step: step, state: state, legalMoves: legal, chainMultiplier: chainMultiplier, resolveBoard: resolveBoard };
  }

  return {
    SIZE: SIZE, KINDS: KINDS, STEP: STEP, LEVELS: LEVELS,
    makeRng: makeRng, findMatches: findMatches, legalMoves: legalMoves, dealBoard: dealBoard,
    shuffleBoard: shuffleBoard, createGame: createGame
  };
});
JS_ORCHARD_ORACLE
echo "oracle engine.js written to $WS/app/engine.js"
