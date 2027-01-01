// Invariant tests for the Orchard Lines engine (run: node tests/test-invariants.cjs)
// No browser needed: the engine is pure logic and exports itself for CommonJS.
// Target resolution: $ENGINE (path to an engine.js) > app/engine.js (reference build) > environment/app/engine.js (starter).
// Against the starter the "no initial matches / at least one legal move" checks fail by design (the stubs return empty).
'use strict';
const fs = require('fs'), path = require('path');
const candidates = [process.env.ENGINE, path.join(__dirname, '..', 'app', 'engine.js'), path.join(__dirname, '..', 'environment', 'app', 'engine.js')].filter(Boolean);
const target = candidates.find(p => fs.existsSync(p));
if (!target) { console.error('no engine.js found (set ENGINE=<path>)'); process.exit(2); }
console.log('engine:', path.relative(process.cwd(), target));
const E = require(path.resolve(target));

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== undefined ? '  (' + detail + ')' : ''}`);
  if (!ok) failures++;
}

// ---- 1. board invariants over 10,000 deals ----
{
  const N = 10000;
  let badMatches = 0, badMoves = 0, badSize = 0, badKind = 0;
  for (let s = 1; s <= N; s++) {
    const g = E.createGame({ seed: s * 7919, level: 1 });
    const st = g.state();
    if (st.board.length !== E.SIZE || st.board.some(r => r.length !== E.SIZE)) badSize++;
    if (E.findMatches(st.board).length !== 0) badMatches++;
    if (st.legalMoves < 1) badMoves++;
    if (st.board.some(r => r.some(k => !(Number.isInteger(k) && k >= 0 && k < E.KINDS)))) badKind++;
  }
  check(`10,000 deals: every board is ${E.SIZE}x${E.SIZE}`, badSize === 0, `bad=${badSize}`);
  check('10,000 deals: no initial matches (R2)', badMatches === 0, `bad=${badMatches}`);
  check('10,000 deals: at least one legal move (R11)', badMoves === 0, `bad=${badMoves}`);
  check(`10,000 deals: every cell is an integer kind in [0,${E.KINDS})`, badKind === 0, `bad=${badKind}`);
}

// ---- 2. seeded determinism ----
{
  const script = (g) => {
    const out = [];
    const m = g.legalMoves();
    for (let i = 0; i < 6 && g.state().status === 'playing'; i++) {
      const mv = g.legalMoves()[i % Math.max(1, g.legalMoves().length)];
      if (!mv) break;
      out.push(g.swap(mv.r1, mv.c1, mv.r2, mv.c2));
    }
    return JSON.stringify(out) + JSON.stringify(g.state());
  };
  const a = script(E.createGame({ seed: 424242, level: 2 }));
  const b = script(E.createGame({ seed: 424242, level: 2 }));
  const c = script(E.createGame({ seed: 424243, level: 2 }));
  check('same seed + same swaps => identical transcript and state', a === b);
  check('different seed => different transcript', a !== c);
}

// ---- 3. swap rules ----
{
  const g = E.createGame({ seed: 99, level: 1 });
  const r1 = g.swap(0, 0, 3, 3);
  check('non-adjacent swap refused (R3)', r1.ok === false && r1.reason === 'not-adjacent');
  const r2 = g.swap(-1, 0, 0, 0);
  check('out-of-bounds swap refused', r2.ok === false && r2.reason === 'out-of-bounds');
  const before = g.state();
  // find a swap that does NOT match: try every adjacent pair
  let reverted = null;
  for (let r = 0; r < E.SIZE && !reverted; r++) for (let c = 0; c < E.SIZE && !reverted; c++) {
    if (c + 1 < E.SIZE) { const x = g.swap(r, c, r, c + 1); if (!x.ok && x.reverted) reverted = { x, r, c }; }
  }
  const after = g.state();
  check('a no-match swap is reverted and costs no move (R4)',
    reverted !== null && after.movesLeft === before.movesLeft && JSON.stringify(after.board) === JSON.stringify(before.board));
}

// ---- 4. scoring + chain multiplier table (R7) ----
{
  check('chain multiplier table: 1,2,3,4,4,4', [1, 2, 3, 4, 4, 4].every((m, i) => E.createGame({ seed: 1 }).chainMultiplier(i + 1) === m));
  // construct a board with a known 3-match and resolve it
  const g = E.createGame({ seed: 5, level: 1 });
  // monkey-access: build a board via dealBoard then force a horizontal match at bottom row
  const rng = E.makeRng(7);
  const b = E.dealBoard(rng);
  b[7][0] = 0; b[7][1] = 0; b[7][2] = 0;
  const cells = E.findMatches(b);
  check('findMatches reports a planted 3-run as 3 cells', cells.length === 3, `cells=${cells.length}`);
  // scoring: 60 per cell x multiplier; a single 3-match scores 180
  const g2 = E.createGame({ seed: 5, level: 1 });
  const st0 = g2.state();
  // find the first legal move and check the gain is a multiple of 60 and >= 180
  const mv = g2.legalMoves()[0];
  const res = g2.swap(mv.r1, mv.c1, mv.r2, mv.c2);
  check('a matching swap gains >= 180 and a multiple of 60 (R6)', res.ok && res.gained >= 180 && res.gained % 60 === 0, `gained=${res.gained}`);
  check('a matching swap consumes exactly one move (R12)', g2.state().movesLeft === st0.movesLeft - 1);
}

// ---- 5. level end: fail when moves exhausted under target, clear at target ----
{
  // fail path: level 1 target 1200 with 12 moves; burn moves with real legal moves until status changes
  const g = E.createGame({ seed: 31337, level: 1 });
  let guard = 0;
  while (g.state().status === 'playing' && guard++ < 100) {
    const m = g.legalMoves()[0];
    if (!m) break;
    g.swap(m.r1, m.c1, m.r2, m.c2);
  }
  const st = g.state();
  check('level ends in clear or fail once moves are spent (R15/R16)', st.status === 'clear' || st.status === 'fail', `status=${st.status} score=${st.score}`);
  check('fail => score < target; clear => score >= target', (st.status === 'fail') === (st.score < st.target));
  check('moves never go below 0', st.movesLeft >= 0);
  // clear path: force a clear by playing with a seed that reaches target
  let cleared = null;
  for (let s = 1; s <= 400 && !cleared; s++) {
    const h = E.createGame({ seed: s, level: 1 }); let gg = 0;
    while (h.state().status === 'playing' && gg++ < 100) { const m = h.legalMoves()[0]; if (!m) break; h.swap(m.r1, m.c1, m.r2, m.c2); }
    if (h.state().status === 'clear') cleared = s;
  }
  check('some seed among 400 reaches level clear with the greedy-first-move policy', cleared !== null, cleared !== null ? `seed=${cleared}` : 'none');
  // after end, swaps are refused
  if (cleared !== null) {
    const h = E.createGame({ seed: cleared, level: 1 }); let gg = 0;
    while (h.state().status === 'playing' && gg++ < 100) { const m = h.legalMoves()[0]; if (!m) break; h.swap(m.r1, m.c1, m.r2, m.c2); }
    const x = h.swap(0, 0, 0, 1);
    check('swap after the level ended is refused', x.ok === false && x.reason === 'not-playing');
  }
}

// ---- 6. hint after 5 s idle (R14) ----
{
  const g = E.createGame({ seed: 1234, level: 1 });
  for (let i = 0; i < 60 * 4; i++) g.step(E.STEP);
  check('no hint before 5 s idle', g.state().hint === null);
  for (let i = 0; i < 60 * 2; i++) g.step(E.STEP);
  const h = g.state().hint;
  check('hint appears after 5 s idle and names a legal move (R14)', h !== null && g.legalMoves().some(m => m.r1 === h.r1 && m.c1 === h.c1 && m.r2 === h.r2 && m.c2 === h.c2));
  const m = g.legalMoves()[0]; g.swap(m.r1, m.c1, m.r2, m.c2);
  check('a swap clears the hint and resets idle', g.state().hint === null && g.state().idle < E.STEP * 2);
}

// ---- 7. shuffle keeps the multiset and yields a playable board ----
{
  let ok = true, bad = 0;
  for (let s = 0; s < 2000; s++) {
    const rng = E.makeRng(s + 1);
    const b = E.dealBoard(rng);
    const sorted = (x) => x.flat().slice().sort().join(',');
    const before = sorted(b);
    const b2 = E.shuffleBoard(b, rng);
    const after = sorted(b2);
    if (before !== after || E.findMatches(b2).length !== 0 || E.legalMoves(b2).length === 0) { bad++; ok = false; }
  }
  check('2,000 shuffles keep the tile multiset, leave no matches and at least one legal move (R11)', ok, `bad=${bad}`);
}

console.log(failures === 0 ? '\nALL INVARIANT TESTS PASSED' : `\n${failures} INVARIANT TEST(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
