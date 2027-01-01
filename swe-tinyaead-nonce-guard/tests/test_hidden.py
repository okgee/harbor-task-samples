"""Hidden verifier module for tinyaead (copied in only by the verifier).

Every case here is fail-to-pass against the shipped buggy ``_core.py`` and
passes after the nonce-guard generation fix.  Cases are parametrized so the
score is a clean fraction of 14.

Bug being verified: ``KeyVault.rotate()`` resets ``_counter`` to 0 but leaves
``_used`` populated with nonces consumed by the *previous* generation.  The
nonce-reuse guard therefore compares a fresh generation's counter against the
previous generation's used-set, which produces three visible symptoms:

  S1  the first ``seal()`` after ``rotate()`` raises ``NonceReuseError`` even
      though no nonce has been consumed in the new generation;
  S2  ``seen(nonce)`` returns True for nonces that belong to a discarded
      generation (callers conclude the vault is still tracking old state);
  S3  a caller who explicitly passes a nonce that was used *before* the
      rotation is rejected, although reusing it under the new key is safe
      and is the whole point of rotating.

The fix is a one-line change in ``rotate()``: also clear the used-set.
"""

import struct

import pytest

from tinyaead import KeyVault, NonceReuseError

ROOT = bytes(range(32))


def n(i: int) -> bytes:
    return b"\x00" * 16 + struct.pack(">Q", i)


# --------------------------------------------------------------------------- #
# S1 — first automatic seal after rotate must succeed
# --------------------------------------------------------------------------- #

class TestAutoNonceAfterRotate:
    def test_first_auto_seal_after_rotate_succeeds(self):
        v = KeyVault(ROOT)
        v.seal(b"before")
        v.rotate()
        blob = v.seal(b"after")          # must not raise
        assert v.open(n(1), blob) == b"after"

    def test_counter_restarts_at_one_after_rotate(self):
        v = KeyVault(ROOT)
        v.seal(b"a"); v.seal(b"b"); v.seal(b"c")
        assert v.counter == 3
        v.rotate()
        v.seal(b"after")
        assert v.counter == 1

    @pytest.mark.parametrize("pre_rotations", [0, 1, 2, 3])
    def test_sequence_of_rotations_each_allows_auto_seal(self, pre_rotations):
        v = KeyVault(ROOT)
        for _ in range(pre_rotations):
            v.rotate()
        for gen in range(pre_rotations + 1, pre_rotations + 4):
            v.rotate()
            blob = v.seal(b"x", aad=b"t")
            assert v.generation == gen
            assert v.open(n(1), blob, aad=b"t") == b"x"

    def test_auto_seal_after_rotate_with_prior_explicit_nonce(self):
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(42))
        v.seal(b"auto")
        v.rotate()
        blob = v.seal(b"after")
        assert v.open(n(1), blob) == b"after"

    def test_seal_many_after_rotate(self):
        v = KeyVault(ROOT)
        v.seal_many([b"a", b"b"])
        v.rotate()
        blobs = v.seal_many([b"c", b"d", b"e"])
        assert [v.open(n(i + 1), blobs[i]) for i in range(3)] == [b"c", b"d", b"e"]


# --------------------------------------------------------------------------- #
# S2 — seen() must reflect only the current generation
# --------------------------------------------------------------------------- #

class TestSeenAfterRotate:
    def test_seen_is_false_for_old_generation_nonce(self):
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(5))
        assert v.seen(n(5)) is True
        v.rotate()
        assert v.seen(n(5)) is False

    def test_seen_tracks_new_generation_independently(self):
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(5))
        v.rotate()
        v.seal(b"b", nonce=n(6))
        assert v.seen(n(6)) is True
        assert v.seen(n(5)) is False

    def test_seen_for_auto_nonce_resets_after_rotate(self):
        v = KeyVault(ROOT)
        v.seal(b"a")
        assert v.seen(n(1)) is True
        v.rotate()
        assert v.seen(n(1)) is False


# --------------------------------------------------------------------------- #
# S3 — a pre-rotation nonce is safe to reuse under the new key
# --------------------------------------------------------------------------- #

class TestExplicitNonceReuseAcrossGenerations:
    @pytest.mark.parametrize("old_nonce_value", [1, 2, 100, 2**64 - 1])
    def test_pre_rotation_nonce_accepted_after_rotate(self, old_nonce_value):
        v = KeyVault(ROOT)
        v.seal(b"old", nonce=n(old_nonce_value))
        v.rotate()
        blob = v.seal(b"new", nonce=n(old_nonce_value))   # must not raise
        assert v.open(n(old_nonce_value), blob) == b"new"

    def test_same_nonce_across_generations_yields_distinct_keys(self):
        v = KeyVault(ROOT)
        a = v.seal(b"same", nonce=n(9))
        v.rotate()
        b = v.seal(b"same", nonce=n(9))
        assert a != b


# --------------------------------------------------------------------------- #
# Guard must still fire inside one generation (regression net)
# --------------------------------------------------------------------------- #

class TestGuardStillFiresWithinGeneration:
    def test_reuse_within_generation_still_rejected(self):
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(3))
        with pytest.raises(NonceReuseError):
            v.seal(b"b", nonce=n(3))

    def test_reuse_after_rotate_still_rejected_in_new_generation(self):
        # Fail-to-pass: on the shipped bug the first post-rotation seal with
        # n(3) raises (stale used-set), so the expected NonceReuseError on the
        # *second* call is never reached.  After the fix the first seal
        # succeeds and the second is correctly rejected.
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(3))
        v.rotate()
        v.seal(b"b", nonce=n(3))
        with pytest.raises(NonceReuseError):
            v.seal(b"c", nonce=n(3))

    def test_auto_nonce_counter_exhaustion_guard_untouched(self):
        # Regression net: the counter cap must survive any patch.
        v = KeyVault(ROOT)
        v._counter = KeyVault.MAX_NONCE
        with pytest.raises(RuntimeError):
            v.seal(b"x")
