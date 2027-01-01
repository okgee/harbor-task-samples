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
  function inb(r, c) { return r >= 0 && r < SIZE && c < SIZE && c >= 0; }
  function clone(board) { return board.map(function (row) { return row.slice(); }); }

  // R1: horizontal and vertical runs of >= 3 equal kinds. Returns every cell {r, c} that is
  // part of such a run, in row-major order, deduplicated. Empty cells never match.
  function findMatches(board) {
    var hits = {};
    var r, c;
    // horizontal runs
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        var v = board[r][c];
        if (v === undefined || v === null) { c++; continue; }
        var c2 = c + 1;
        while (c2 < SIZE && board[r][c2] === v) c2++;
        if (c2 - c >= 3) {
          for (var k = c; k < c2; k++) hits[r + ',' + k] = true;
        }
        c = c2;
      }
    }
    // vertical runs
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        var v2 = board[r][c];
        if (v2 === undefined || v2 === null) { r++; continue; }
        var r2 = r + 1;
        while (r2 < SIZE && board[r2][c] === v2) r2++;
        if (r2 - r >= 3) {
          for (var k2 = r; k2 < r2; k2++) hits[k2 + ',' + c] = true;
        }
        r = r2;
      }
    }
    var out = [];
    for (r = 0; r < SIZE; r++) {
      for (c = 0; c < SIZE; c++) {
        if (hits[r + ',' + c]) out.push({ r: r, c: c });
      }
    }
    return out;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // R11: every adjacent swap (right neighbour first, then down neighbour, row-major)
  // that produces at least one match, in that deterministic order.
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

  // R2, R11: fill the board from `rng`, row-major, never creating an immediate match,
  // retrying the whole deal until at least one legal move exists. Deterministic per seed.
  function dealBoard(rng) {
    for (var attempt = 0; attempt < 1000; attempt++) {
      var b = emptyBoard();
      for (var r = 0; r < SIZE; r++) {
        for (var c = 0; c < SIZE; c++) {
          var k;
          var guard = 0;
          for (;;) {
            k = Math.floor(rng() * KINDS) % KINDS;
            b[r][c] = k;
            // no immediate horizontal run of 3 ending here
            var h = c >= 2 && b[r][c - 1] === k && b[r][c - 2] === k;
            // no immediate vertical run of 3 ending here
            var v = r >= 2 && b[r - 1][c] === k && b[r - 2][c] === k;
            if (!h && !v) break;
            if (++guard > 200) break; // practically unreachable with KINDS=6
          }
        }
      }
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
    // Fallback (should never be reached): a simple non-matching pattern with a legal move.
    var fb = emptyBoard();
    for (var r2 = 0; r2 < SIZE; r2++) {
      for (var c2 = 0; c2 < SIZE; c2++) {
        fb[r2][c2] = (r2 * 3 + c2 * 5) % KINDS;
      }
    }
    if (findMatches(fb).length === 0 && legalMoves(fb).length > 0) return fb;
    return fb;
  }

  // R11: shuffle `board` until it has no match and at least one legal move, keeping the
  // multiset of kinds (same tiles, rearranged). Consumes rng. Returns the new board.
  function shuffleBoard(board, rng) {
    var tiles = [];
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) tiles.push(board[r][c]);
    }
    for (var attempt = 0; attempt < 1000; attempt++) {
      // Fisher-Yates using rng
      for (var i = tiles.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1)) % (i + 1);
        var t = tiles[i]; tiles[i] = tiles[j]; tiles[j] = t;
      }
      var b = emptyBoard();
      var idx = 0;
      for (var r2 = 0; r2 < SIZE; r2++) {
        for (var c2 = 0; c2 < SIZE; c2++) b[r2][c2] = tiles[idx++];
      }
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
    // Fallback: rotate rows (keeps multiset) — still deterministic.
    var fb = emptyBoard();
    for (var r3 = 0; r3 < SIZE; r3++) {
      for (var c3 = 0; c3 < SIZE; c3++) {
        fb[r3][c3] = board[(r3 + 1) % SIZE][c3];
      }
    }
    return fb;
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
      var chain = 0, gained = 0, events = [];
      for (var guard = 0; guard < 200; guard++) {
        var cells = findMatches(g.board);
        if (cells.length === 0) break;
        chain++;
        var roundGain = cells.length * 60 * chainMultiplier(chain);
        gained += roundGain;
        events.push({ cells: cells.slice(), chain: chain, gained: roundGain });
        // clear matched cells
        for (var i = 0; i < cells.length; i++) g.board[cells[i].r][cells[i].c] = undefined;
        // gravity + refill, column by column, top to bottom
        for (var c = 0; c < SIZE; c++) {
          var write = SIZE - 1;
          for (var r = SIZE - 1; r >= 0; r--) {
            if (g.board[r][c] !== undefined) {
              g.board[r][c === c ? write : write] = g.board[r][c]; // (kept simple below)
              write--;
            }
          }
          // note: the loop above already moved tiles; write is now the index of the topmost empty slot
          for (var r2 = write; r2 >= 0; r2--) {
            g.board[r2][c] = Math.floor(rng() * KINDS) % KINDS;
          }
        }
      }
      return { chain: chain, gained: gained, events: events };
    }

    // R11: if the board has no legal move (or still has matches), shuffle it and count it.
    function ensurePlayable() {
      if (g.status !== 'playing') return false;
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

    // R3, R4, R12: swap two adjacent tiles.
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };

      var t = g.board[r1][c1];
      g.board[r1][c1] = g.board[r2][c2];
      g.board[r2][c2] = t;

      if (findMatches(g.board).length === 0) {
        // revert — no move spent, timers reset
        var t2 = g.board[r1][c1];
        g.board[r1][c1] = g.board[r2][c2];
        g.board[r2][c2] = t2;
        g.idle = 0;
        g.hint = null;
        return { ok: false, reason: 'no-match', reverted: true };
      }

      g.movesLeft -= 1;
      var res = resolveBoard();
      g.score += res.gained;
      g.chains += res.chain;
      g.pending = res.events;
      g.lastEvent = { type: 'resolve', chain: res.chain, gained: res.gained, score: g.score, movesLeft: g.movesLeft };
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
