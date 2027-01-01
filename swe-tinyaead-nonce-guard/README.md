# tinyaead — nonce-reuse guard compares against the wrong key generation

Harbor task package. Category `swe-bench`, difficulty `medium`. Pure Python, no
network, no third-party runtime dependencies (only `pytest` in the image).

## What the agent sees

`environment/app/` — a 322-line AEAD key-vault (`tinyaead/_core.py`) plus a 51-case
public suite (`test/test_public.py`) that is **green on the shipped code**.
`instruction.md` gives a 7-line failing transcript (first `seal()` after `rotate()`
raises `NonceReuseError: nonce 1 already used in generation 1`) and four numbered
requirements.

## The bug

`KeyVault.rotate()` resets the per-generation nonce `_counter` to 0 but does not clear
the `_used` set. The reuse guard then compares a fresh generation's counter against
nonces consumed by the *previous* generation. Three symptoms follow (S1 auto-seal
crashes after rotation, S2 `seen()` lies about old nonces, S3 pre-rotation nonces
cannot be reused). Root cause is one missing statement; the oracle adds
`self._used = set()` to `rotate()`.

## Verification

`tests/test.sh` runs the public suite as a gate, then a 19-case hidden module.

* **17 fail-to-pass** cases (S1 ×8, S2 ×3, S3 ×5, post-rotation guard ×1) decide the score.
* **2 regression nets** (`test_reuse_within_generation_still_rejected`,
  `test_auto_nonce_counter_exhaustion_guard_untouched`) pass before and after; failing
  them caps the reward at 0.5 so "delete the guard" cannot score 1.0.

Rewards measured locally with `tests/local_harness.py` (Python 3.12.9, pytest 8.3.4):

| Scenario | Public gate | F2P | REG | Reward |
|---|---|---|---|---|
| Oracle (`solution/solve.sh`) | green | 17/17 | 2/2 | **1.000** |
| Unmodified starter (NOP) | green | 0/17 | 2/2 | **0.000** |
| Bypass guard for auto-nonces only (symptom S1 only) | green | 8/17 | 2/2 | 0.471 |
| Delete the reuse guard | FAIL (`test_nonce_reuse_same_generation_rejected`) | 13/17 | 1/2 | 0.000 |

Hidden-module split on the shipped code was confirmed directly: exactly 17 FAILED +
2 PASSED.

## Layout

```
task.toml                      independent/tinyaead-nonce-guard-generation, medium, no-network
instruction.md                 bug report + 4 requirements + what is verified
Rubric.md                      4 acceptance items, each with file-level evidence
BLOCKING.md                    7 mechanical blocking criteria + 2 accepted alternatives
PROVENANCE.md                  per-file origin + licence
environment/Dockerfile         python:3.12-slim (digest-pinned), pytest 8.3.4, non-root `agent`
environment/app/tinyaead/      the library (buggy on purpose)
environment/app/test/          51-case public suite (green on shipped code)
solution/solve.sh              one-line oracle patch + public suite + smoke asserts
tests/test.sh                  verifier: gate → F2P → regression cap → reward.txt
tests/test_hidden.py           19 hidden cases
tests/local_harness.py         local 4-scenario replay (not shipped)
attempts/README.md             model try-out log (filled at delivery)
```

## Reproduce locally

```bash
# from the task root, with `python` on PATH (Python ≥ 3.10)
python tests/local_harness.py
```

Expected last line: `ALL HARNESS ASSERTIONS PASSED`.

To replay the oracle by hand (Git Bash on Windows: `python3` is the Store stub,
substitute `python`):

```bash
cp -r environment/app /tmp/app && cd /tmp/app
APP_DIR="$PWD" sed 's/python3 -/python -/' ../../solution/solve.sh | bash
PYTHONPATH=. python -m pytest test/test_public.py -q
```

## Known limitations

* The XChaCha20 construction follows the draft-irtf-cfrg-xchacha structure but is not
  constant-time and is not intended for production use; the task is about the
  bookkeeping bug, not about the primitives.
* `tests/local_harness.py` uses `tempfile` and `subprocess`; it is a development aid
  and is not executed inside the verifier container.
