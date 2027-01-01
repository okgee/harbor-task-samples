# Frontier-model attempts — notes (lantern-maze)

3 models × 3 attempts each, temperature 0.7, no thinking, max_tokens 12000. Every run received `instruction.md` +
the starter `environment/app/engine.js`; the result was written into a scratch copy of the starter and graded by
`tests/test.sh` (47 checkpoints, fail-closed).

**Read this first.** The first whole-file pass scored 0 for every valid response, and the cause was **a defect in
the package, not in the models**: the hand-made starter's `buildLevel` (a *given* function, not a TODO) still
computed the crack-placement distance map `Rf` on the gridded maze (`reachFrom(grid, …)`) while the oracle had been
changed to use the carved copy (`reachFrom(carved, …)`) so that JS and the verifier's Python agreed. Every model
implemented the generator correctly and inherited the wrong crack position from the starter. The starter is now
**derived from the oracle by `tools/sync_oracle.py`** (the seven TODO functions swapped for stubs, everything else
byte-identical) and `--check` refuses a stale starter. The table below is the re-run on the fixed starter; the
first pass is kept under `attempts/` (whole-file) because it is what happened.

## Pass 2 — patch mode on the fixed starter (`attempts-patch/`, **the headline numbers**)

The model returns ONLY the seven TODO functions in named blocks; `tools/fma_maze.py --patch` splices them into the
starter, so the given code cannot be rewritten — this mirrors an agent that edits in place (Harbor's default).

| model | attempt 1 | attempt 2 | attempt 3 | at 1.0 |
|---|---|---|---|---|
| glm-5.4 | 1.0 | 1.0 | 1.0 | **3/3** |
| glm-5.3 | 1.0 | 1.0 | 1.0 | **3/3** |
| glm-4.7 | 0.979 (46/47) | 0.915 (43/47) | 0.957 (45/47) | **0/3** |

No truncation in this mode (seven functions fit the budget easily; the whole-file mode lost 3 of 9 runs to
`finish_reason: length`).

**glm-4.7 misses — all real, read from the written files:**
- -2 and -3, checkpoints 17 / 18 (and -2 also 19 / 20): `move()` consumes the key / hammer at commit time (correct)
  but **does not turn the door cell (or the crack cell in -2) into floor** — `g.keys[k] = false` without
  `g.grid[ty][tx] = FLOOR`. R4 says "opens: key false, that cell becomes floor". The player then stands on a cell that
  still reads `A`, which is what checkpoint 18 reports (`[3, 8]`).
- -1, checkpoint 11: `step(dt)` increments `g.tick` only inside `if (g.move)`, so idle ticks do not advance the clock;
  R6 says each tick advances (idle ticks simply change nothing else). `step(0.5)` must give 30 ticks regardless of
  whether a move is in progress.

Both are implementation slips under unambiguous rules; the verifier's 11 and 17–20 are aimed exactly at them.

## Pass 1 — whole-file mode (`attempts/`), run on the DEFECTIVE starter

The model had to return the **complete** `engine.js`.

| model | attempt 1 | attempt 2 | attempt 3 | at 1.0 |
|---|---|---|---|---|
| glm-5.4 | 0 | 0 | ERR (truncated) | 0/3 |
| glm-5.3 | 0 | ERR (truncated) | 0 | 0/3 |
| glm-4.7 | 0 | ERR (truncated) | 0 | 0/3 |

All six valid responses fail the same gate: `2 cell(s) differ, classes ['#%']` on `normal`, `4` on `hard` — the
carved maze, exit, doors, keys and hammers byte-identical to the oracle, only the cracked walls elsewhere. `carve`
(a TODO) was **correct six times out of six**; the crack position came from the starter's stale `buildLevel`. (The
first version of this file attributed the miss to the models "rewriting the given `buildLevel`"; that was wrong —
they reproduced it faithfully, which is exactly how the defect propagated.) Not re-run on the fixed starter: the
patch mode is the honest proxy for an in-place agent and the whole-file mode mostly measures output budget.

## Verifier fixes made during the passes (no rule or scoring change)

1. **Fail-closed diagnostics.** The gate message said "carve / placement not implemented", which was misleading
   (carve was right). It now reports the number of differing cells, the character classes (`'#%'` = a crack on a
   different wall; `'#.'` = a carved passage that differs) and the first four coordinates. The starter's message
   reads `60 cell(s) differ … classes ['#.', '%.', '.A', '.B', '.E', '.a', '.b']`.
2. **Checkpoint 43 pixel probe, scale-robust.** The first container run (GitHub Actions run 53215417707) graded the
   oracle **0.979**: the player-disc probe read `[255, 247, 223]` — the disc's `#fff8e1` highlight — so `r − b = 32`
   fell under the 40 threshold, while the local run happened to land on the glow tint (`r − b` 56–66). Probing the
   canvas through the CSS-scaled bounding box (`max-height: 82vh`) puts a single pixel on a different part of the
   19 px disc depending on the viewport. Fixed: the disc is sampled as the most "yellow" pixel (`max r − b`) in an
   11×11 window around the cell centre — the `#ffd54f` body is always inside the disc — and the neighbour cell as
   the brightest pixel in a 9×9 window, compared against the background with a +40 margin. Verified on seven
   viewport sizes from 375×667 to 1920×1080: disc `(254, 212, 78)` every time. The same flake had also produced one
   46/47 in ten local `solve.sh` runs. Rerun 53216384296 (2027-01-01T23:28Z): **oracle 1.0 / NOP 0** in the container.
3. `tools/sync_oracle.py` now derives the starter and `--check` fails on a stale copy (the root cause above).

## Instruction change made between the passes

One sentence was added to the last paragraph of `instruction.md`: edit the seven TODO functions in place rather than
re-emitting the whole file, and treat every variable choice inside a given function as part of the spec. It was
added while the first pass was (wrongly) believed to show models rewriting given code; it is kept because it is a
correct process instruction and harmless, but pass 2 ran on the earlier text for 5.4-1 / 5.3-1 only — the rest
of pass 2 saw it. It names no rule.

## Honest reading

- On the fixed starter the task separates glm-4.7 (0/3, two distinct real slips: door / crack cell not turned to
  floor; idle ticks not counted) from glm-5.4 and glm-5.3 (both 3/3).
- The package as first pushed to the CI repository had a defective starter; the container run caught it only
  indirectly (through the pixel probe). The buyer should know that the first CI run on this task was red for two
  separate reasons, both fixed before delivery.
