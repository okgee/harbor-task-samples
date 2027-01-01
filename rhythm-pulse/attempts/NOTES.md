# Frontier-model attempts — notes (rhythm-pulse)

Final numbers after the verifier fixes described below (same 9 responses, re-graded with `python tools/fma_rhythm.py --replay`):

| model | attempt 1 | attempt 2 | attempt 3 | at 1.0 |
|---|---|---|---|---|
| glm-5.4 | 1.0 | 1.0 | 1.0 | **3/3** |
| glm-5.3 | ERR | ERR | ERR | **0/3** |
| glm-4.7 | 0.976 (41/42) | 0.976 (41/42) | 0.881 (37/42) | **0/3** |

temperature 0.7, no thinking, max_tokens 12000. Each run received `instruction.md` + the starter `environment/app/engine.js` and returned the complete file; the file was written into a scratch copy of the starter and graded by `tests/test.sh`.

## What the misses are

**glm-5.3 ×3 — output truncation, not correctness.** All three responses have `finish_reason: length` with 6 352 / 7 420 / 7 566 reasoning tokens (attempts 2 and 3 hit the full 12 000-token completion budget). Attempt 1 emitted tool-call text instead of a file (no `engine.js` in response); attempts 2 and 3 produced a file that did not expose the hooks in time (`Page.wait_for_function` timeout in the verifier). Same pattern as `starfall-vanguard`. Honest reading: at this budget glm-5.3 cannot emit a ~450-line engine in one shot; the task says nothing about glm-5.3's rule comprehension.

**glm-4.7-1 / -2 — checkpoint 29 (over must stop judging).** Hard chart, 20 s of ticks with no input: `counts.miss = 58` (every note in the chart) where the oracle stops at 13. `applyJudge` sets `status = 'over'` when hp reaches 0, but `stepNotes` keeps iterating and judging later notes. R8 says "HP ≤ 0 → `over`, after that no note is judged". Implementation error under an unambiguous rule.

**glm-4.7-3 — checkpoints 06 / 06b / 13 / 25 / 29.**
- 06 / 06b / 13: an out-of-window press returns `{ok: true, judge: null, nid: null, delta: null}` instead of `judge: 'ghost'`. The counts are right (`ghost: 1`), HP is right — it is the return shape that differs. `main.js` (read-only) relies on `r.judge !== 'ghost'` for popups, so the page still works, but the verifier compares the string. **The brief's §3 did not spell out the `ghost` return value**; after this pass §3 and the instruction were amended to state it (`press → {ok:true, judge:'perfect'|'great'|'good'|'ghost', nid, delta}`). That is a contract clarification, not a rule change, and it was made **after** the 9 runs — the table above reflects the original responses.
- 25: an untouched hold is penalised once, **deferred to the tail window** (`headJudge = 'miss'` without count / hp, then `applyJudge(tail, 'miss')` after the end + Good). In a plain tick run this lands (+2 miss, −16 hp for the b4 double hold, confirmed in Node). After a `set.time` long jump — the QA hook the verifier uses — the penalty is not applied at all (miss +0, hp unchanged). The `set.time` contract (brief §3: "jump the clock, reset the advance pointer, judge nothing; subsequent ticks judge what has passed") is not met by that implementation.
- 29: same as -1 / -2.

## Verifier fixes made during this pass (fixtures only, no rule text changed)

Each was found by reading a failing engine, confirmed against the brief, and fixed in `tests/test_browser.py`; the table above is the re-graded result.

1. **Checkpoint 22 / 28 — release timing at the tail.** The fixture ran `run_until(t1)` = `set.time` to the end **plus one tick**, then released. The oracle auto-tails a held hold only after `end + Good`; glm-5.4 auto-tails at `end` (one tick past). Both are consistent with R7 ("held past the end without release → auto tail Perfect"); **when** the auto-tail fires is not specified, so the fixture must not depend on the hold still being down one tick past the end. Fixed: `at(t1)` (exact instant, no tick) then release. The combo assertion became relative (`combo == combo_before + 1`) because the old absolute `combo == 1` only held thanks to an unrelated nid-9 miss that happened to land in the skipped interval.
2. **Checkpoint 25 — when the single penalty lands.** The fixture checked at `head + 0.2 s`, which is after the head window but **before** the tail window. glm-4.7-3 defers the penalty to the tail (a legal reading of "one penalty"); fixed: check after `end + Good + 0.05`. The fixture also read `head` / `tail` verdicts from `state().upcoming` — but R12 describes `upcoming` as unjudged notes, so a conforming engine that drops judged notes from `upcoming` fails that read for a non-reason. Fixed: counts + HP only (which is what R7 actually states).
3. **Checkpoint 25 — event field name.** An intermediate version asserted the `judge` event carries `result: 'miss'` (brief §3). Every model named the field `judge` (or logged no judge event at all). Counts and HP were right in all of them. Event field naming is a §3 contract detail, not a rule; the assertion was dropped. Noted here so the buyer sees the §3 field name was not followed by any of the three models — if `result` matters, the brief should say why.
4. **Checkpoint 14 — dead code** (`near_note` computed, never asserted) removed.

Before the fixes the same nine responses graded glm-5.4 0.929 ×3 (22 / 25 / 28), glm-4.7 0.905 / 0.905 / 0.881 — i.e. three checkpoints were measuring fixture assumptions rather than the brief.

## Container finding after the pass (checkpoint 38)

The first container run (GitHub Actions `ubuntu-latest` + docker, run 53206633155) graded the oracle **0.976**: every checkpoint passed except 38 — the hit-line pixel read `[44, 48, 52]` where the local run saw > 180. Cause: the probe sampled `(x = 0.5 W, y = HIT_Y)` — the 1 px lane-1 / lane-2 divider — and the hit line is only 4 px tall; after the canvas is scaled to `max-height: 82vh` (≈0.92 on the CI viewport) the `int()` rounding of the bounding box can land one row outside the line. Local scaling happened to land inside. Fixed in `tests/test_browser.py`: the line is sampled between the lane-1 and lane-2 receptors (no receptor fill on top) with a 5×5 brightest-pixel probe, and the background sample moved out of the ready-overlay band so `centre != bg` actually tests the overlay. No rule text touched; the starter still scores 0. Rerun 53207417074 (2027-01-01T22:19Z): **oracle 1.0 / NOP 0** in the container.

## Honest reading

- The task separates on glm-4.7: 0/3, two different real errors (judging after `over`; `set.time` compatibility for the deferred hold penalty) plus one return-shape gap that the brief has since closed.
- glm-5.4 3/3 after the fixture fixes — its "auto-tail at end" reading was legitimate.
- glm-5.3 0/3 is entirely output budget, as with the previous two samples; no claim about correctness either way.
