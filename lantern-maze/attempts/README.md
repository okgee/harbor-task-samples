# Frontier-model attempts — lantern-maze

Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return the complete file. The file was written into a scratch copy of the starter and graded by `tests/test.sh` (47 checkpoints, partial credit, fail-closed).
temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.

| model | attempt | reward | verifier summary | model wall (s) |
|---|---|---|---|---|
| glm-5.4 | 1 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |
| glm-5.4 | 2 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |
| glm-5.4 | 3 | **ERR** | playwright._impl._errors.TimeoutError: Page.wait_for_function: Timeout 10000ms exceeded. | — |
| glm-5.3 | 1 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |
| glm-5.3 | 2 | **ERR** | playwright._impl._errors.TimeoutError: Page.wait_for_function: Timeout 10000ms exceeded. | — |
| glm-5.3 | 3 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |
| glm-4.7 | 1 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |
| glm-4.7 | 2 | **ERR** | playwright._impl._errors.TimeoutError: Page.wait_for_function: Timeout 10000ms exceeded. | — |
| glm-4.7 | 3 | **0** | FAIL-CLOSED: the seeded generator does not produce the expected 13x13 maze: 2 cell(s) differ, expected->got classes ['#%'], first [(4, 1, '%', '#'), (9, 2, '#', '%')] | — |

Per model: glm-5.4 0/0/ERR · glm-5.3 0/ERR/0 · glm-4.7 0/ERR/0
