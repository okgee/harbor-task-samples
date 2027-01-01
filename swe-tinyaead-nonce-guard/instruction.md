# tinyaead: nonce-reuse guard compares against the wrong key generation

## Background

`tinyaead` is a small, dependency-free AEAD key-vault (HKDF-SHA256 + XChaCha20-Poly1305).
A `KeyVault` holds a 32-byte root key and a *generation* counter. `rotate()` derives a
fresh generation key and forgets every older key, so blobs sealed before the rotation
can no longer be opened. `seal()` either takes an explicit 24-byte nonce or mints a
sequential one from a per-generation counter, and the vault refuses any nonce that has
already been consumed **in the current generation** — a nonce must never be reused
under the same key.

The public suite (`test/test_public.py`, 51 cases) is green on the shipped code. It
covers the RFC 5869 / RFC 8439 vectors, AEAD round trips, tag failures, and basic
rotation semantics. It does **not** exercise what happens to the nonce bookkeeping
across a rotation boundary.

## The report

A downstream service rotates its vault every 10 000 seals and then immediately seals
a batch. It crashes on the first seal after every rotation:

```
$ python -c "
from tinyaead import KeyVault
v = KeyVault(bytes(range(32)))
v.seal(b'last-of-old-generation')
v.rotate()
v.seal(b'first-of-new-generation')            # <- NonceReuseError
"
Traceback (most recent call last):
  File "<string>", line 5, in <module>
tinyaead._core.NonceReuseError: nonce 1 already used in generation 1
```

Nothing has been sealed in generation 1 yet. Two related reports followed:

* `vault.seen(nonce)` keeps returning `True` for nonces that were only ever used
  before the last rotation, so the monitoring dashboard shows the new generation
  as already "consuming" nonces it never touched.
* A caller that deliberately reuses a pre-rotation nonce after rotating (which is
  the documented reason to rotate — the old nonce is safe under a new key) is
  rejected with `NonceReuseError`.

## Your task

Find the root cause in `tinyaead/_core.py` and fix it with the smallest change that
makes the nonce bookkeeping generation-scoped. You must:

1. Make the first automatic `seal()` after `rotate()` succeed and decrypt correctly
   with nonce `1` (16 zero bytes + big-endian `1`).
2. Make `seen()` reflect only the current generation.
3. Allow a nonce consumed before a rotation to be reused after it.
4. **Keep** the guard strict inside a single generation: the same nonce twice without
   an intervening rotation must still raise `NonceReuseError`, and the counter
   exhaustion cap (`MAX_NONCE`) must still raise `RuntimeError`.
5. Keep the public suite green.

Do not change any public signature, the exception types, the nonce layout, or the
ciphertext format. Do not edit anything under `test/`.

## How it is verified

The verifier runs the public suite as a gate (any failure → reward 0) and then a
hidden module of 19 cases: 17 fail-to-pass cases across the three symptoms plus
the post-rotation guard check, and 2 regression nets (intra-generation rejection,
counter cap). Score = fraction of the 17 fail-to-pass cases that pass. A patch that
deletes the guard to "fix" the crash fails the regression nets and is capped at 0.5;
in practice it also breaks the public suite and scores 0.

Reference difficulty: the bug is one missing statement in `rotate()`. Finding it
from the transcript takes a careful read of how `_used`, `_counter` and
`_generation` relate; the hidden cases are what stop a symptom-only patch.
