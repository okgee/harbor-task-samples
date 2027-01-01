# Frontier-model attempts — lantern-maze (patch mode)

Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return ONLY the seven TODO functions in named blocks, which were spliced into the starter (given code stays byte-identical — mirrors an agent editing in place). The result was graded by `tests/test.sh` (47 checkpoints, partial credit, fail-closed).
temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.

| model | attempt | reward | verifier summary | model wall (s) |
|---|---|---|---|---|
| glm-5.4 | 1 | **1.0** | 47/47 checkpoints passed | — |
| glm-5.4 | 2 | **1.0** | 47/47 checkpoints passed | — |
| glm-5.4 | 3 | **1.0** | 47/47 checkpoints passed | — |
| glm-5.3 | 1 | **1.0** | 47/47 checkpoints passed | — |
| glm-5.3 | 2 | **1.0** | 47/47 checkpoints passed | — |
| glm-5.3 | 3 | **1.0** | 47/47 checkpoints passed | — |
| glm-4.7 | 1 | **0.979** | 46/47 checkpoints passed | — |
| glm-4.7 | 2 | **0.915** | 43/47 checkpoints passed | — |
| glm-4.7 | 3 | **0.957** | 45/47 checkpoints passed | — |

Per model: glm-5.4 1.0/1.0/1.0 · glm-5.3 1.0/1.0/1.0 · glm-4.7 0.979/0.915/0.957
