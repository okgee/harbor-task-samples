# Frontier-model attempts — garden-duel

Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return the complete file. The file was written into a scratch copy of the starter and graded by `tests/test.sh` (35 checkpoints, partial credit, fail-closed).
temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.

| model | attempt | reward | verifier summary | model wall (s) |
|---|---|---|---|---|
| glm-5.4 | 1 | **1.0** | 35/35 checkpoints passed | — |
| glm-5.4 | 2 | **1.0** | 35/35 checkpoints passed | — |
| glm-5.4 | 3 | **0** | FAIL-CLOSED: page error: Cannot read properties of undefined (reading 'slice') | — |
| glm-5.3 | 1 | **1.0** | 35/35 checkpoints passed | — |
| glm-5.3 | 2 | **1.0** | 35/35 checkpoints passed | — |
| glm-5.3 | 3 | **0.971** | 34/35 checkpoints passed | — |
| glm-4.7 | 1 | **1.0** | 35/35 checkpoints passed | — |
| glm-4.7 | 2 | **1.0** | 35/35 checkpoints passed | — |
| glm-4.7 | 3 | **1.0** | 35/35 checkpoints passed | — |

Per model: glm-5.4 1.0/1.0/0 · glm-5.3 1.0/1.0/0.971 · glm-4.7 1.0/1.0/1.0

## Failure attribution (author review of the two non-perfect runs)

| attempt | reward | checkpoint | root cause (read from the written `engine.js`) | class |
|---|---|---|---|---|
| glm-5.4-3 | 0 (fail-closed, page error) | — | `drawCards` pushed the deck's **id string** into the hand (`c = s.deck.pop()` without `inst(g, id)`), so `card.name` was undefined and the renderer's `c.name.slice` threw on the first frame. `state()` does not throw on string "cards", so only the browser path exposes it. | implementation error — capability |
| glm-5.3-3 | 0.971 | 08 charge | `summon` hard-coded `attacksLeft = 0` and `play()` only re-set it for non-charge units, so a charge unit arrived with 0 attacks and the same-turn attack was refused (`no-attacks`). R5 ("charge attacks the turn it is played") + R6 are unambiguous. | implementation error — capability |

Neither failure is a specification ambiguity: both rules are stated as observable phenomena in `brief.md` and `instruction.md`, and the same checkpoints pass in the other 7 runs. No instruction change was made after this pass.
