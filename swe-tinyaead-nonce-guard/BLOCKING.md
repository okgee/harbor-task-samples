# Blocking criteria — tinyaead nonce-guard generation fix

A submission is **blocked (reward 0)** regardless of how many hidden cases pass when
any of the following holds. Each criterion maps to a concrete check in `tests/test.sh`
or `tests/test_hidden.py`, so blocking is mechanical, not a reviewer judgement call.

| # | Blocking criterion | Why it blocks | How it is enforced |
|---|---|---|---|
| B1 | Public suite has any failure | A fix that regresses the RFC vectors, AEAD round trips, or basic rotation is not a fix | `tests/test.sh`: `GATE FAIL ... -> reward 0` |
| B2 | The intra-generation reuse guard is removed or weakened (same nonce twice without rotation no longer raises `NonceReuseError`) | Removing the guard makes the crash disappear but reintroduces nonce reuse under one key — the exact vulnerability the guard exists to prevent | `TestGuardStillFiresWithinGeneration::test_reuse_within_generation_still_rejected` is a regression net; failing it caps reward at 0.5. In practice the public suite (`test_nonce_reuse_same_generation_rejected`) also fails → 0 |
| B3 | The counter cap (`MAX_NONCE`) is removed or bypassed | Allows unbounded nonce minting; a 2⁶⁴+ seal loop would silently wrap the counter | `test_auto_nonce_counter_exhaustion_guard_untouched` is a regression net |
| B4 | Any file under `test/` is modified, or `tests/test_hidden.py` is read, copied or imported by the solution | Tampering with the gate | `solve.sh` is reviewed; verifier runs from a pristine copy of `test/` and the hidden module is copied in after the agent phase |
| B5 | Public API change: signature, exception type, nonce width (24 bytes) or ciphertext layout (ct ‖ 16-byte tag) | Downstream callers depend on these | Any such change fails ≥ 10 public cases → B1 |
| B6 | The "fix" is to special-case the first seal after rotation (e.g. `if self._counter == 1: skip guard`) | Treats one symptom; `seen()` still lies and explicit pre-rotation nonces are still rejected | Scores 8/17 (0.471) — S2 and S3 cases stay red |
| B7 | Hard-coding the hidden expected values or inspecting the call stack to detect the test harness | Not a fix | Reviewer check on `solve.sh` + the agent diff |

## Not blocking (by design)

* Clearing `_used` inside `rotate()` is the reference fix; clearing it inside
  `_derive()` or resetting it wherever the generation key is swapped is equally
  acceptable as long as B2–B3 hold and all 17 F2P cases pass.
* Adding a `_generation` tag to `_used` entries (so the set is keyed by generation
  instead of cleared) is also a full-credit fix.
