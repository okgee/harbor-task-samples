# Frontier-model attempts — orchard-lines

Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return the complete file. The file was written into a scratch copy of the starter and graded by `tests/test.sh` (18 checkpoints, partial credit, fail-closed).
temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.

| model | attempt | reward | verifier summary | model wall (s) |
|---|---|---|---|---|
| glm-5.4 | 1 | **1.0** | 18/18 checkpoints passed | — |
| glm-5.4 | 2 | **1.0** | 18/18 checkpoints passed | — |
| glm-5.4 | 3 | **1.0** | 18/18 checkpoints passed | — |
| glm-5.3 | 1 | **1.0** | 18/18 checkpoints passed | — |
| glm-5.3 | 2 | **0.833** | 15/18 checkpoints passed | — |
| glm-5.3 | 3 | **0.556** | 10/18 checkpoints passed | — |
| glm-4.7 | 1 | **1.0** | 18/18 checkpoints passed | — |
| glm-4.7 | 2 | **1.0** | 18/18 checkpoints passed | — |
| glm-4.7 | 3 | **1.0** | 18/18 checkpoints passed | — |

Per model: glm-5.4 1.0/1.0/1.0 · glm-5.3 1.0/0.833/0.556 · glm-4.7 1.0/1.0/1.0
