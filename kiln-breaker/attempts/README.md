# Frontier-model attempts — kiln-breaker

Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return the complete file. The file was written into a scratch copy of the starter and graded by `tests/test.sh` (26 checkpoints, partial credit, fail-closed).
temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.

| model | attempt | reward | verifier summary | model wall (s) |
|---|---|---|---|---|
| glm-5.4 | 1 | **1.0** | 26/26 checkpoints passed | — |
| glm-5.4 | 2 | **1.0** | 26/26 checkpoints passed | — |
| glm-5.4 | 3 | **0.885** | 23/26 checkpoints passed | — |
| glm-5.3 | 1 | **1.0** | 26/26 checkpoints passed | — |
| glm-5.3 | 2 | **1.0** | 26/26 checkpoints passed | — |
| glm-5.3 | 3 | **1.0** | 26/26 checkpoints passed | — |
| glm-4.7 | 1 | **1.0** | 26/26 checkpoints passed | — |
| glm-4.7 | 2 | **ERR** |     at UtilityScript.<anonymous> (<anonymous>:1:44) | — |
| glm-4.7 | 3 | **1.0** | 26/26 checkpoints passed | — |

Per model: glm-5.4 1.0/1.0/0.885 · glm-5.3 1.0/1.0/1.0 · glm-4.7 1.0/ERR/1.0
