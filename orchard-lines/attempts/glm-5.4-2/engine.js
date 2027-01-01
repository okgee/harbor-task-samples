/* Orchard Lines — deterministic match-3 core (COMPLETE).
 * Pure logic: no DOM, no canvas, no timers. Every random draw comes from the seeded
 * generator so the same seed + the same swap script always produces the same state.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.OrchardEngine = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var SIZE = 8;
  var KINDS = 6;
  var STEP = 1 / 60;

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

  var LEVELS = [
    { index: 1, moves: 12, target: 1200 },
    { index: 2, moves: 10, target: 1800 },
    { index: 3, moves: 10, target: 2400 }
  ];

  function emptyBoard() { var b = []; for (var r = 0; r < SIZE; r++) { b.push(new Array(SIZE)); } return b; }
  function inb(r, c) { return r >= 0 && r < SIZE && c >= 0 && c < SIZE; }
  function clone(board) { return board.map(function (row) { return row.slice(); }); }
  function kindFrom(rng) { return Math.floor(rng() * KINDS) % KINDS; }

  // R1: horizontal and vertical runs of >= 3 equal kinds; row-major, no duplicates.
  function findMatches(board) {
    var hits = [];
    var used = {};
    var r, c, k;
    for (r = 0; r < SIZE; r++) {
      c = 0;
      while (c < SIZE) {
        k = board[r][c];
        var len = 1;
        if (k !== undefined && k !== null) {
          while (c + len < SIZE && board[r][c + len] === k) len++;
        }
        if (k !== undefined && k !== null && len >= 3) {
          for (var i = 0; i < len; i++) { var key = r + ',' + (c + i); if (!used[key]) { used[key] = 1; hits.push({ r: r, c: c + i }); } }
        }
        c += Math.max(len, 1);
      }
    }
    for (c = 0; c < SIZE; c++) {
      r = 0;
      while (r < SIZE) {
        k = board[r][c];
        var len2 = 1;
        if (k !== undefined && k !== null) {
          while (r + len2 < SIZE && board[r + len2][c] === k) len2++;
        }
        if (k !== undefined && k !== null && len2 >= 3) {
          for (var j = 0; j < len2; j++) { var key2 = (r + j) + ',' + c; if (!used[key2]) { used[key2] = 1; hits.push({ r: r + j, c: c }); } }
        }
        r += Math.max(len2, 1);
      }
    }
    hits.sort(function (a, b) { return a.r - b.r || a.c - b.c; });
    return hits;
  }

  function wouldMatch(board, r1, c1, r2, c2) {
    var b = clone(board); var t = b[r1][c1]; b[r1][c1] = b[r2][c2]; b[r2][c2] = t;
    return findMatches(b).length > 0;
  }

  // R11: adjacent swaps producing a match, right neighbour first then down, row-major.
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

  // R2/R11: fill row-major avoiding immediate matches; then guarantee a legal move.
  function dealBoard(rng) {
    var b = emptyBoard();
    for (var r = 0; r < SIZE; r++) {
      for (var c = 0; c < SIZE; c++) {
        var k;
        do {
          k = kindFrom(rng);
        } while ((c >= 2 && b[r][c - 1] === k && b[r][c - 2] === k) ||
                 (r >= 2 && b[r - 1][c] === k && b[r - 2][c] === k));
        b[r][c] = k;
      }
    }
    if (legalMoves(b).length === 0) b = shuffleBoard(b, rng);
    return b;
  }

  // R11: Fisher-Yates on the flattened board; keep the multiset; retry until valid.
  function shuffleBoard(board, rng) {
    var flat = [];
    for (var r = 0; r < SIZE; r++) for (var c = 0; c < SIZE; c++) flat.push(board[r][c]);
    for (var attempt = 0; attempt < 1000; attempt++) {
      for (var i = flat.length - 1; i > 0; i--) {
        var j = Math.floor(rng() * (i + 1));
        var t = flat[i]; flat[i] = flat[j]; flat[j] = t;
      }
      var b = emptyBoard(), p = 0;
      for (var r2 = 0; r2 < SIZE; r2++) for (var c2 = 0; c2 < SIZE; c2++) b[r2][c2] = flat[p++];
      if (findMatches(b).length === 0 && legalMoves(b).length > 0) return b;
    }
    var b2 = emptyBoard(), q = 0;
    for (var r3 = 0; r3 < SIZE; r3++) for (var c3 = 0; c3 < SIZE; c3++) b2[r3][c3] = flat[q++];
    return b2;
  }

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

    function chainMultiplier(chain) { return chain >= 4 ? 4 : chain >= 3 ? 3 : chain >= 2 ? 2 : 1; }

    // R5–R8: cascade rounds; each round scored at its own chain multiplier.
    function resolveBoard() {
      var chain = 0, gained = 0, events = [];
      var matches = findMatches(g.board);
      while (matches.length > 0) {
        chain++;
        var roundGain = matches.length * 60 * chainMultiplier(chain);
        gained += roundGain;
        events.push({ cells: matches.map(function (m) { return { r: m.r, c: m.c }; }), chain: chain, gained: roundGain });
        var gone = {};
        for (var i = 0; i < matches.length; i++) gone[matches[i].r + ',' + matches[i].c] = true;
        // gravity + refill
        for (var c = 0; c < SIZE; c++) {
          var write = SIZE - 1;
          for (var r = SIZE - 1; r >= 0; r--) {
            if (!gone[r + ',' + c]) {
              g.board[write][c] = g.board[r][c];
              write--;
            }
          }
          for (var f = write; f >= 0; f--) g.board[f][c] = kindFrom(rng);
        }
        matches = findMatches(g.board);
      }
      g.chains += chain;
      return { chain: chain, gained: gained, events: events };
    }

    function ensurePlayable() {
      var did = false;
      while (g.status === 'playing' && (findMatches(g.board).length > 0 || legal().length === 0)) {
        g.board = shuffleBoard(g.board, rng);
        g.shuffles++;
        did = true;
      }
      return did;
    }

    function endIfFinished() {
      if (g.status !== 'playing') return;
      if (g.score >= g.target) { g.status = 'clear'; g.lastEvent = { type: 'clear', score: g.score, movesLeft: g.movesLeft }; return; }
      if (g.movesLeft <= 0) { g.status = 'fail'; g.lastEvent = { type: 'fail', score: g.score, target: g.target }; return; }
      ensurePlayable();
    }

    function swap(r1, c1, r2, c2) {
      if (g.status !== 'playing') return { ok: false, reason: 'not-playing' };
      if (!inb(r1, c1) || !inb(r2, c2)) return { ok: false, reason: 'out-of-bounds' };
      var dr = Math.abs(r1 - r2), dc = Math.abs(c1 - c2);
      if (!((dr === 1 && dc === 0) || (dr === 0 && dc === 1))) return { ok: false, reason: 'not-adjacent' };
      g.idle = 0; g.hint = null;
      var t = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t;
      if (findMatches(g.board).length === 0) {
        var t2 = g.board[r1][c1]; g.board[r1][c1] = g.board[r2][c2]; g.board[r2][c2] = t2;
        return { ok: false, reason: 'no-match', reverted: true };
      }
      g.movesLeft--;
      var res = resolveBoard();
      g.score += res.gained;
      g.pending = res.events;
      g.lastEvent = { type: 'swap', chain: res.chain, gained: res.gained, score: g.score, movesLeft: g.movesLeft };
      endIfFinished();
      return { ok: true, chain: res.chain, gained: res.gained, score: g.score, movesLeft: g.movesLeft, status: g.status, events: res.events };
    }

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
