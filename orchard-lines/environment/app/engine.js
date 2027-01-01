/* Orchard Lines — deterministic match-3 core (STARTER).
 * Pure logic: no DOM, no canvas, no timers. Every random draw must come from the seeded
 * generator so the same seed + the same swap script always produces the same state.
 *
 * Six functions below are left for you (search for TODO). Everything else — the PRNG, the
 * level table, the fixed-step clock, the state() contract — is complete and must keep working.
 * brief.md / instruction.md list the rules R1–R18; the verifier scores 18 checkpoints.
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

  // TODO (R1): horizontal and vertical runs of >= 3 equal kinds. Return an array of {r, c}
  // for every cell that is part of such a run, row-major order. An empty cell (undefined) is
  // never part of a match.
  function findMatches(board) {
    return [];
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // TODO (R11): every adjacent swap (right neighbour first, then down neighbour, row-major)
  // that produces at least one match. Returns [{ r1, c1, r2, c2 }, ...] in that deterministic order.
  function legalMoves(board) {
    return [];
  }

  // TODO (R2, R11): fill the board from `rng` so that it has NO match and at least one legal move.
  // Must consume rng draws in a fixed order (row-major) so a given seed always yields the same board.
  function dealBoard(rng) {
    return emptyBoard();
  }

  // TODO (R11): shuffle `board` until it has no match and at least one legal move, keeping the
  // multiset of kinds (same tiles, rearranged). Consumes rng. Returns the new board.
  function shuffleBoard(board, rng) {
    return clone(board);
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

    // TODO (R5–R8): resolve the current board until no match is left. Each round: find matches,
    // score them (cells x 60 x chainMultiplier(chain)), clear them, let tiles fall (gravity,
    // nothing moves horizontally) and refill from the top using rng, chain++. Returns
    // { chain: <rounds>, gained: <total>, events: [{ cells, chain, gained }, ...] }.
    function resolveBoard() {
      return { chain: 0, gained: 0, events: [] };
    }

    // TODO (R11): if the board has no legal move (or still has matches), shuffle it and count it.
    // Returns true when a shuffle happened.
    function ensurePlayable() {
      return false;
    }

    // R15/R16: level end — complete.
    function endIfFinished() {
      if (g.status !== 'playing') return;
      if (g.score >= g.target) { g.status = 'clear'; g.lastEvent = { type: 'clear', score: g.score, movesLeft: g.movesLeft }; return; }
      if (g.movesLeft <= 0) { g.status = 'fail'; g.lastEvent = { type: 'fail', score: g.score, target: g.target }; return; }
      ensurePlayable();
    }

    // TODO (R3, R4, R12): swap two adjacent tiles. Refuse when the level is over (reason 'not-playing'),
    // out of bounds ('out-of-bounds') or not adjacent ('not-adjacent'). A swap that produces no match
    // is reverted, costs no move and resets idle/hint; return { ok: false, reason: 'no-match', reverted: true }.
    // A matching swap costs exactly one move, resolves cascades, adds the gain to the score and ends
    // the level if needed. Return { ok: true, chain, gained, score, movesLeft, status, events }.
    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      return { ok: false, reason: 'no-match', reverted: true };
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
