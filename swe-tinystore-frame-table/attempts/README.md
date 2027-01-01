# Model try-out log

Acceptance item 3 ("at least one mainstream strong model has been run on the task")
is evidenced here. Each row is one `solve.sh` produced by the named model, run
against a pristine copy of `environment/app/`, scored by `tests/test.sh`.

Status: **pending** — runs are executed at delivery time in the Harbor container.
The table is filled from `/logs/verifier/reward.txt` of each run; nothing is
hand-entered.

| Model | Attempt | Patch summary (one line from the agent's diff) | Public gate | F2P | REG | Reward |
|---|---|---|---|---|---|---|
| _model A_ | 1 | | | | | |
| _model A_ | 2 | | | | | |
| _model A_ | 3 | | | | | |
| _model B_ | 1 | | | | | |
| _model B_ | 2 | | | | | |
| _model B_ | 3 | | | | | |
| _model C_ | 1 | | | | | |
| _model C_ | 2 | | | | | |
| _model C_ | 3 | | | | | |

## What the runs are expected to show

* A model that reads `rotate()` carefully adds one line and scores 1.000.
* A model that only bypasses the guard for automatic nonces scores 0.471 (S2 and S3
  stay red).
* A model that deletes the guard scores 0.000 (public gate fails).

The spread across three models × three attempts is the discrimination evidence the
rubric asks for.
