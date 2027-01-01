/* Orchard Lines — deterministic match-3 core.
 * Pure logic: no DOM, no canvas, no timers. Every random draw comes from the seeded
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

  // R1: horizontal and vertical runs of >= 3 equal kinds. Returns array of {r, c},
  // row-major order, each cell listed once. Empty cells never match.
  function findMatches(board) {
    var marked = [];
    for (var r = 0; r < SIZE; r++) marked.push(new Array(SIZE).fill(false));
    var r, c, k;
    // horizontal runs
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        k = board[r][c];
        if (k === undefined || k === null) { c++; continue; }
        var end = c;
        while (end + 1 < SIZE && board[r][end + 1] === k) end++;
        if (end - c + 1 >= 3) {
          for (var x = c; x <= end; x++) marked[r][x] = true;
        }
        c = end + 1;
      }
    }
    // vertical runs
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        k = board[r][c];
        if (k === undefined || k === null) { r++; continue; }
        var end2 = r;
        while (end2 + 1 < SIZE && board[end2 + 1][c] === k) end2++;
        if (end2 - r + 1 >= 3) {
          for (var y = r; y <= end2; y++) marked[y][c] = true;
        }
        r = end2 + 1;
      }
    }
    var out = [];
    for (r = 0; r < SIZE; r++) {
      for (c = 0; c < SIZE; c++) {
        if (marked[r][c]) out.push({ r: r, c: c });
      }
    }
    return out;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // R11: every adjacent swap (right neighbour first, then down neighbour, row-major)
  // that produces at least one match.
  function legalMoves(board) {
    var moves = [];
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        if (c + 1 < SIZE && wouldMatch(board, r, c, r, c + 1)) {
          moves.push({ r1: r, c1: c, r2: r, c2: c + 1 });
        }
        if (r + 1 < SIZE && wouldMatch(board, r, c, r + 1, c)) {
          moves.push({ r1: r, c1: c, r2: r + 1, c2: c });
        }
      }
    }
    return moves;
  }

  // R2, R11: fill the board row-major from rng, avoiding immediate matches.
  function dealBoard(rng) {
    var board = emptyBoard();
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var k;
        do {
          k = Math.floor(rng() * KINDS) % KINDS;
        } while ((c >= 2 && board[r][c - 1] === k && board[r][c - 2] === k) ||
                 (r >= 2 && board[r - 1][c] === k && board[r - 2][c] === k));
        board[r][c] = k;
      }
    }
    // ensure at least one legal move; retry deterministically if not
    var guard = 0;
    while (legalMoves(board).length === 0 && guard++ < 100) {
      board = shuffleBoard(board, rng);
    }
    return board;
  }

  // R11: shuffle keeping the multiset of kinds until playable (no match, >= 1 legal move).
  function shuffleBoard(board, rng) {
    var tiles = [];
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) tiles.push(board[r][c]);
    }
    for (var attempt = 0; attempt < 1000; attempt++) {
      // Fisher-Yates
      for (var i = tiles.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var t = tiles[i]; tiles[i] = tiles[j]; tiles[j] = t;
      }
      var b = emptyBoard();
      var idx = 0;
      for (var rr = 0; rr < SIZE; rr++) {
        for (var cc = 0; cc < SIZE; cc++) b[rr][cc] = tiles[idx++];
      }
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
    // last resort: return last shuffle even if imperfect (practically unreachable)
    var out = emptyBoard();
    idx = 0;
    for (rr = 0; rr < SIZE; rr++) for (cc = 0; cc < SIZE; cc++) out[rr][cc] = tiles[idx++];
    return out;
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

    // R5–R8: resolve cascades. Each round: match, score, clear, fall, refill from rng.
    function resolveBoard() {
      var events = [];
      var gained = 0;
      var chain = 0;
      for (;;) {
        var cells = findMatches(g.board);
        if (cells.length === 0) break;
        chain++;
        var pts = cells.length * 60 * chainMultiplier(chain);
        gained += pts;
        events.push({ cells: cells, chain: chain, gained: pts });
        var r, c;
        for (var i = 0; i < cells.length; i++) {
          g.board[cells[i].r][cells[i].c] = undefined;
        }
        // gravity: tiles fall within their column; refill top from rng
        for (c = 0; c < SIZE; c++) {
          var write = SIZE - 1;
          for (r = SIZE - 1; r >= 0; r--) {
            if (g.board[r][c] !== undefined) {
              g.board[write][c] = g.board[r][c];
              if (write !== r) g.board[r][c] = undefined;
              write--;
            }
          }
          for (r = write; r >= 0; r--) {
            g.board[r][c] = Math.floor(rng() * KINDS) % KINDS;
          }
        }
      }
      return { chain: chain, gained: gained, events: events };
    }

    // R11: shuffle when no legal move or leftover matches; count it.
    function ensurePlayable() {
      if (g.status !== 'playing') return false;
      var bad = legalMoves(g.board).length === 0 || findMatches(g.board).length > 0;
      if (!bad) return false;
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

    // R3, R4, R12: swap two adjacent tiles.
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      var t = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t;
      if (findMatches(g.board).length === 0) {
        // revert, no move cost, reset idle & hint
        t = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t;
        g.idle = 0;
        g.hint = null;
        return { ok: false, reason: 'no-match', reverted: true };
      }
      g.movesLeft--;
      g.idle = 0;
      g.hint = null;
      var res = resolveBoard();
      g.score += res.gained;
      g.chains += res.chain;
      g.pending = res.events;
      g.lastEvent = { type: 'resolve', chain: res.chain, gained: res.gained, score: g.score };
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
