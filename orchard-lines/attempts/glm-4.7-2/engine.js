/* Orchard Lines — deterministic match-3 core (COMPLETE).
 * Pure logic: no DOM, no canvas, no timers. Every random draw must come from the seeded
 * generator so the same seed + the same swap script always produces the same state.
 *
 * Coordinates: row 0 is the top, col 0 is the left. Kinds are integers 0..KINDS-1.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OrchardEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 8;           // board is SIZE x SIZE
  var KINDS = 6;          // six fruit kinds, ids 0..5
  var STEP = 1 / 60;      // fixed step in seconds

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

  // R1: horizontal and vertical runs of >= 3 equal kinds. Return an array of {r, c}
  // for every cell that is part of such a run, row-major order. An empty cell (undefined) is
  // never part of a match.
  function findMatches(board) {
    var hit = {};
    var r, c, k;
    // horizontal runs
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        k = board[r][c];
        if (k === undefined || k === null) { c++; continue; }
        var end = c + 1;
        while (end < SIZE && board[r][end] === k) end++;
        if (end - c >= 3) {
          for (var i = c; i < end; i++) hit[r * SIZE + i] = true;
        }
        c = end;
      }
    }
    // vertical runs
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        k = board[r][c];
        if (k === undefined || k === null) { r++; continue; }
        var end2 = r + 1;
        while (end2 < SIZE && board[end2][c] === k) end2++;
        if (end2 - r >= 3) {
          for (var j = r; j < end2; j++) hit[j * SIZE + c] = true;
        }
        r = end2;
      }
    }
    var out = [];
    for (r = 0; r < SIZE; r++) {
      for (c = 0; c < SIZE; c++) {
        if (hit[r * SIZE + c]) out.push({ r: r, c: c });
      }
    }
    return out;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // R11: every adjacent swap (right neighbour first, then down neighbour, row-major)
  // that produces at least one match. Returns [{ r1, c1, r2, c2 }, ...] in that deterministic order.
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

  // R2, R11: fill the board from `rng` so that it has NO match and at least one legal move.
  // Consumes rng draws in a fixed order (row-major) so a given seed always yields the same board.
  function dealBoard(rng) {
    for (;;) {
      var b = emptyBoard();
      for (var r = 0; r < SIZE; r++) {
        for (var c = 0; c < SIZE; c++) {
          var k;
          do {
            k = Math.floor(rng() * KINDS) % KINDS;
          } while (
            (c >= 2 && b[r][c - 1] === k && b[r][c - 2] === k) ||
            (r >= 2 && b[r - 1][c] === k && b[r - 2][c] === k)
          );
          b[r][c] = k;
        }
      }
      if (legalMoves(b).length > 0) return b;
    }
  }

  // R11: shuffle `board` until it has no match and at least one legal move, keeping the
  // multiset of kinds (same tiles, rearranged). Consumes rng. Returns the new board.
  function shuffleBoard(board, rng) {
    var flat = [];
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) flat.push(board[r][c]);
    for (;;) {
      for (var i = flat.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var t = flat[i]; flat[i] = flat[j]; flat[j] = t;
      }
      var b = emptyBoard();
      var n = 0;
      for (r = 0; r < SIZE; r++) for (c = 0; c < SIZE; c++) b[r][c] = flat[n++];
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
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
      pending: []                               // resolution events of the last swap: [{cells, chain, gained}]
    };

    function legal() { return legalMoves(g.board); }

    // R7: chain multiplier table — complete. Do not change; the verifier checks it.
    function chainMultiplier(chain) { return chain >= 4 ? 4 : chain >= 3 ? 3 : chain >= 2 ? 2 : 1; }

    // R5–R8: resolve the current board until no match is left. Each round: find matches,
    // score them (cells x 60 x chainMultiplier(chain)), clear them, let tiles fall (gravity,
    // nothing moves horizontally) and refill from the top using rng, chain++.
    function resolveBoard() {
      var chain = 0, gained = 0;
      var events = [];
      for (;;) {
        var cells = findMatches(g.board);
        if (cells.length === 0) break;
        chain++;
        var mult = chainMultiplier(chain);
        var roundGain = cells.length * 60 * mult;
        gained += roundGain;
        events.push({ cells: cells.map(function (p) { return { r: p.r, c: p.c }; }), chain: chain, gained: roundGain });
        // clear matched cells
        for (var i = 0; i < cells.length; i++) g.board[cells[i].r][cells[i].c] = undefined;
        // gravity: within each column, tiles fall down, refill from top with rng
        for (var c = 0; c < SIZE; c++) {
          var write = SIZE - 1;
          for (var r = SIZE - 1; r >= 0; r--) {
            if (g.board[r][c] !== undefined) {
              g.board[write][c] = g.board[r][c];
              write--;
            }
          }
          while (write >= 0) {
            g.board[write][c] = Math.floor(rng() * KINDS) % KINDS;
            write--;
          }
        }
      }
      return { chain: chain, gained: gained, events: events };
    }

    // R11: if the board has no legal move (or still has matches), shuffle it and count it.
    // Returns true when a shuffle happened.
    function ensurePlayable() {
      if (findMatches(g.board).length === 0 && legalMoves(g.board).length > 0) return false;
      g.board = shuffleBoard(g.board, rng);
      g.shuffles++;
      return true;
    }

    // R15/R16: level end — complete.
    function endIfFinished() {
      if (g.status !== 'playing') return;
      if (g.score >= g.target) { g.status = 'clear'; g.lastEvent = { type: 'clear', score: g.score, movesLeft: g.movesLeft }; return; }
      if (g.movesLeft <= 0) { g.status = 'fail'; g.lastEvent = { type: 'fail', score: g.score, target: g.target }; return; }
      ensurePlayable();
    }

    // R3, R4, R12: swap two adjacent tiles. Refuse when the level is over (reason 'not-playing'),
    // out of bounds ('out-of-bounds') or not adjacent ('not-adjacent'). A swap that produces no match
    // is reverted, costs no move and resets idle/hint.
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      var tmp = g.board[r1][c1];
      g.board[r1][c1] = g.board[r2][c2];
      g.board[r2][c2] = tmp;
      if (findMatches(g.board).length === 0) {
        // revert
        g.board[r2][c2] = g.board[r1][c1];
        g.board[r1][c1] = tmp;
        g.idle = 0;
        g.hint = null;
        return { ok: false, reason: 'no-match', reverted: true };
      }
      var res = resolveBoard();
      g.movesLeft--;
      g.score += res.gained;
      g.chains = res.chain;
      g.pending = res.events;
      g.lastEvent = { type: 'match', chain: res.chain, gained: res.gained, events: res.events };
      g.idle = 0;
      g.hint = null;
      endIfFinished();
      return {
        ok: true, chain: res.chain, gained: res.gained, score: g.score,
        movesLeft: g.movesLeft, status: g.status, events: res.events
      };
    }

    // Fixed-step clock (R14): a hint appears after 5 s of idle time — complete.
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

    // state() contract — complete. Do not change field names; the verifier reads them.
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
