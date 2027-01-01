/* Orchard Lines — deterministic match-3 core (COMPLETE). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OrchardEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 8;
  var KINDS = 6;
  var STEP = 1 / 60;

  // ---------- seeded PRNG (mulberry32) — complete ----------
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

  // ---------- level table (R13) — complete ----------
  var LEVELS = [
    { index: 1, moves: 12, target: 1200 },
    { index: 2, moves: 10, target: 1800 },
    { index: 3, moves: 10, target: 2400 }
  ];

  // ---------- helpers — complete ----------
  function emptyBoard() { var b = []; for (var r = 0; r < SIZE; r++) { b.push(new Array(SIZE)); } return b; }
  function inb(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
  function clone(board) { return board.map(function (row) { return row.slice(); }); }

  // R1: all cells belonging to horizontal/vertical runs of >= 3 equal kinds, row-major.
  function findMatches(board) {
    var hit = {};
    var r, c, i;
    // horizontal runs
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        var v = board[r][c];
        if (v === undefined || v === null) { c++; continue; }
        var run = 1;
        while (c + run < SIZE && board[r][c + run] === v) run++;
        if (run >= 3) for (i = 0; i < run; i++) hit[(r) * SIZE + (c + i)] = true;
        c += run;
      }
    }
    // vertical runs
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        var v2 = board[r][c];
        if (v2 === undefined || v2 === null) { r++; continue; }
        var run2 = 1;
        while (r + run2 < SIZE && board[r + run2][c] === v2) run2++;
        if (run2 >= 3) for (i = 0; i < run2; i++) hit[(r + i) * SIZE + c] = true;
        r += run2;
      }
    }
    var out = [];
    for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) if (hit[r * SIZE + c]) out.push({ r: r, c: c });
    return out;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // R11: adjacent swaps (right first, then down, row-major) that produce a match.
  function legalMoves(board) {
    var out = [];
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (c + 1 < SIZE && wouldMatch(board, r, c, r, c + 1)) out.push({ r1: r, c1: c, r2: r, c2: c + 1 });
        if (r + 1 < SIZE && wouldMatch(board, r, c, r + 1, c)) out.push({ r1: r, c1: c, r2: r + 1, c2: c });
      }
    }
    return out;
  }

  // Greedy no-match fill using available kinds (counts array, may be null for unlimited).
  // Returns a board or null if it got stuck. Draws rng in row-major order.
  function greedyFill(counts, rng) {
    var b = emptyBoard();
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var bad = {};
        if (c >= 2 && b[r][c - 1] === b[r][c - 2] && b[r][c - 1] !== undefined) bad[b[r][c - 1]] = true;
        if (r >= 2 && b[r - 1][c] === b[r - 2][c] && b[r - 1][c] !== undefined) bad[b[r - 1][c]] = true;
        var candidates = [];
        for (var k = 0; k < KINDS; k++) {
          if (bad[k]) continue;
          if (counts && counts[k] <= 0) continue;
          candidates.push(k);
        }
        if (!candidates.length) return null;
        var pick = candidates[Math.floor(rng() * candidates.length) % candidates.length];
        b[r][c] = pick;
        if (counts) counts[pick]--;
      }
    }
    return b;
  }

  // Repair: search any tile-pair swap giving a no-match board with at least one legal move.
  function repairPlayable(board) {
    var b = clone(board);
    for (var r1 = 0; r1 < SIZE; r1++) for (var c1 = 0; c1 < SIZE; c1++) {
      for (var r2 = 0; r2 < SIZE; r2++) for (var c2 = 0; c2 < SIZE; c2++) {
        if (r1 === r2 && c1 === c2) continue;
        var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
        if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
        t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
      }
    }
    return b;
  }

  // R2: deal with no match and at least one legal move, row-major rng draws.
  function dealBoard(rng) {
    var b = greedyFill(null, rng) || emptyBoard();
    if (legalMoves(b).length === 0) b = repairPlayable(b);
    return b;
  }

  // R11: shuffle keeping the multiset, ending with no match and >= 1 legal move.
  function shuffleBoard(board, rng) {
    var counts = new Array(KINDS).fill(0);
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) {
      var v = board[r][c];
      if (v !== undefined && v !== null) counts[v]++;
    }
    var total = 0; for (var k = 0; k < KINDS; k++) total += counts[k];
    var best = null;
    for (var attempt = 0; attempt < 80; attempt++) {
      var c2 = counts.slice();
      var b = greedyFill(c2, rng);
      if (b) {
        best = b;
        if (legalMoves(b).length > 0) return b;
      }
    }
    if (!best) {
      // deterministic fallback: plain fisher-yates on the multiset, then clean matches
      var flat = [];
      for (var kk = 0; kk < KINDS; kk++) for (var n = 0; n < counts[kk]; n++) flat.push(kk);
      for (var i = flat.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var tmp = flat[i]; flat[i] = flat[j]; flat[j] = tmp;
      }
      best = emptyBoard();
      var idx = 0;
      for (var rr = 0; rr < SIZE; rr++) for (var cc = 0; cc < SIZE; cc++) best[rr][cc] = flat[idx++];
      // remove matches by swapping matched cells elsewhere (multiset preserved)
      var guard = 0;
      while (findMatches(best).length > 0 && guard++ < 500) {
        var m = findMatches(best)[0];
        var fr = Math.floor(rng() * SIZE), fc = Math.floor(rng() * SIZE);
        var t2 = best[m.r][m.c]; best[m.r][m.c] = best[fr][fc]; best[fr][fc] = t2;
      }
    }
    if (legalMoves(best).length === 0) best = repairPlayable(best);
    return best;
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
      score: 0, status: 'playing',
      board: board, time: 0, idle: 0, hint: null, shuffles: 0, chains: 0,
      lastEvent: null,
      pending: []
    };

    function legal() { return legalMoves(g.board); }

    // R7: chain multiplier table — complete. Do not change; the verifier checks it.
    function chainMultiplier(chain) { return chain >= 4 ? 4 : chain >= 3 ? 3 : chain >= 2 ? 2 : 1; }

    // R5–R8: cascade resolution.
    function resolveBoard() {
      var chain = 0, gained = 0, events = [];
      while (true) {
        var cells = findMatches(g.board);
        if (!cells.length) break;
        chain++;
        var roundGain = cells.length * 60 * chainMultiplier(chain);
        gained += roundGain;
        events.push({
          cells: cells.map(function (x) { return { r: x.r, c: x.c }; }),
          chain: chain, gained: roundGain
        });
        // clear
        for (var i = 0; i < cells.length; i++) g.board[cells[i].r][cells[i].c] = undefined;
        // gravity + refill from top with rng, per column
        for (var c = 0; c < SIZE; c++) {
          var stack = [];
          for (var r = SIZE - 1; r >= 0; r--) {
            if (g.board[r][c] !== undefined) stack.push(g.board[r][c]);
          }
          var w = SIZE - 1;
          for (var s = 0; s < stack.length; s++) g.board[w--][c] = stack[s];
          for (var r2 = w; r2 >= 0; r2--) g.board[r2][c] = Math.floor(rng() * KINDS) % KINDS;
        }
      }
      g.chains += chain;
      g.lastEvent = { type: 'resolve', chain: chain, gained: gained };
      g.pending = events;
      return { chain: chain, gained: gained, events: events };
    }

    // R11: shuffle when dead (or dirty).
    function ensurePlayable() {
      if (findMatches(g.board).length > 0 || legalMoves(g.board).length === 0) {
        g.board = shuffleBoard(g.board, rng);
        g.shuffles++;
        return true;
      }
      return false;
    }

    // R15/R16: level end — complete.
    function endIfFinished() {
      if (g.status !== 'playing') return;
      if (g.score >= g.target) { g.status = 'clear'; g.lastEvent = { type: 'clear', score: g.score, movesLeft: g.movesLeft }; return; }
      if (g.movesLeft <= 0) { g.status = 'fail'; g.lastEvent = { type: 'fail', score: g.score, target: g.target }; return; }
      ensurePlayable();
    }

    // R3, R4, R12
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      if (g.board[r1][c1] === undefined || g.board[r2][c2] === undefined) {
        return { ok: false, reason: 'no-match', reverted: true };
      }
      var t = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t;
      if (findMatches(g.board).length === 0) {
        // revert, no move consumed, reset timers
        t = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t;
        g.idle = 0; g.hint = null;
        return { ok: false, reason: 'no-match', reverted: true };
      }
      g.movesLeft--;
      g.idle = 0; g.hint = null;
      var res = resolveBoard();
      g.score += res.gained;
      endIfFinished();
      return {
        ok: true, chain: res.chain, gained: res.gained, score: g.score,
        movesLeft: g.movesLeft, status: g.status, events: res.events
      };
    }

    // Fixed-step clock (R14) — complete.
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

    // state() contract — complete.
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
