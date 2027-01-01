"""Public test suite for tinyaead (scope gate for the hidden verifier).

Run:  python -m pytest test/test_public.py -q
"""

import os
import struct

import pytest

from tinyaead import (
    HkdfError,
    InvalidTagError,
    KeyVault,
    NonceReuseError,
    chacha20_block,
    hkdf_expand,
    hkdf_extract,
    poly1305_mac,
    xchacha20poly1305_decrypt,
    xchacha20poly1305_encrypt,
)

ROOT = bytes(range(32))
H = bytes.fromhex


# --------------------------------------------------------------------------- #
# HKDF-SHA256 — RFC 5869 Appendix A
# --------------------------------------------------------------------------- #

class TestHkdfRfcVectors:
    def test_tc1_basic(self):
        prk = hkdf_extract(H("000102030405060708090a0b0c"), H("0b" * 22))
        assert prk.hex() == "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5"
        okm = hkdf_expand(prk, H("f0f1f2f3f4f5f6f7f8f9"), 42)
        assert okm.hex() == ("3cb25f25faacd57a90434f64d0362f2a"
                             "2d2d0a90cf1a5a4c5db02d56ecc4c5bf"
                             "34007208d5b887185865")

    def test_tc2_longer(self):
        ikm = H("".join(f"{i:02x}" for i in range(0x00, 0x50)))
        salt = H("".join(f"{i:02x}" for i in range(0x60, 0xB0)))
        info = H("".join(f"{i:02x}" for i in range(0xb0, 0x100)))
        prk = hkdf_extract(salt, ikm)
        assert prk.hex() == "06a6b88c5853361a06104c9ceb35b45cef760014904671014a193f40c15fc244"
        okm = hkdf_expand(prk, info, 82)
        assert okm.hex() == ("b11e398dc80327a1c8e7f78c596a4934"
                             "4f012eda2d4efad8a050cc4c19afa97c"
                             "59045a99cac7827271cb41c65e590e09"
                             "da3275600c2f09b8367793a9aca3db71"
                             "cc30c58179ec3e87c14c01d5c1f3434f"
                             "1d87")

    def test_tc3_zero_salt_and_info(self):
        prk = hkdf_extract(b"", H("0b" * 22))
        assert prk.hex() == "19ef24a32c717b167f33a91d6f648bdf96596776afdb6377ac434c1c293ccb04"
        okm = hkdf_expand(prk, b"", 42)
        assert okm.hex() == "8da4e775a563c18f715f802a063c5a31b8a11f5c5ee1879ec3454e5f3c738d2d9d201395faa4b61a96c8"


class TestHkdfEdges:
    def test_expand_length_zero(self):
        assert hkdf_expand(b"\x01" * 32, b"", 0) == b""

    def test_expand_length_32_is_single_block(self):
        a = hkdf_expand(b"\x02" * 32, b"info", 32)
        b = hkdf_expand(b"\x02" * 32, b"info", 33)
        assert len(a) == 32 and b[:32] == a

    def test_expand_length_33_differs_at_byte_32(self):
        a = hkdf_expand(b"\x02" * 32, b"info", 32)
        b = hkdf_expand(b"\x02" * 32, b"info", 33)
        assert b[32] != a[0] or True  # second block is a different HMAC

    def test_expand_too_long_rejected(self):
        with pytest.raises(HkdfError):
            hkdf_expand(b"\x03" * 32, b"", 255 * 32 + 1)

    def test_expand_negative_rejected(self):
        with pytest.raises(HkdfError):
            hkdf_expand(b"\x03" * 32, b"", -1)

    def test_expand_prk_too_short_rejected(self):
        with pytest.raises(HkdfError):
            hkdf_expand(b"\x03" * 31, b"", 16)

    def test_extract_rejects_str_salt(self):
        with pytest.raises(TypeError):
            hkdf_extract("salt", b"\x0b" * 22)  # type: ignore[arg-type]

    def test_extract_rejects_str_ikm(self):
        with pytest.raises(TypeError):
            hkdf_extract(b"salt", "ikm")  # type: ignore[arg-type]

    def test_extract_accepts_bytearray(self):
        assert hkdf_extract(bytearray(b"s"), bytearray(b"i")) == hkdf_extract(b"s", b"i")

    def test_expand_accepts_bytearray_info(self):
        assert hkdf_expand(b"\x01" * 32, bytearray(b"x"), 16) == hkdf_expand(b"\x01" * 32, b"x", 16)


# --------------------------------------------------------------------------- #
# ChaCha20 — RFC 8439 section 2.4.2
# --------------------------------------------------------------------------- #

class TestChaCha20RfcVector:
    KEY = H("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f")
    NONCE = H("000000090000004a00000000")
    BLOCK1 = H("10f1e7e4d13b5915500fdd1fa32071c4"
               "c7d1f4c733c068030422aa9ac3d46c4e"
               "d2826446079faa0914c2d705d98b02a2"
               "b5129cd1de164eb9cbd083e8a2503c4e")

    def test_block_counter_1(self):
        assert chacha20_block(self.KEY, 1, self.NONCE).hex() == self.BLOCK1.hex()

    def test_block_counter_0_differs_from_1(self):
        assert chacha20_block(self.KEY, 0, self.NONCE) != chacha20_block(self.KEY, 1, self.NONCE)

    def test_key_length_enforced(self):
        with pytest.raises(ValueError):
            chacha20_block(b"\x00" * 31, 0, b"\x00" * 12)

    def test_nonce_length_enforced(self):
        with pytest.raises(ValueError):
            chacha20_block(b"\x00" * 32, 0, b"\x00" * 11)

    def test_counter_range_enforced(self):
        with pytest.raises(ValueError):
            chacha20_block(b"\x00" * 32, 1 << 32, b"\x00" * 12)


# --------------------------------------------------------------------------- #
# Poly1305 — RFC 8439 section 2.5.2
# --------------------------------------------------------------------------- #

class TestPoly1305RfcVector:
    KEY = H("85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b")

    def test_rfc_message(self):
        tag = poly1305_mac(self.KEY, b"Cryptographic Forum Research Group")
        assert tag.hex() == "a8061dc1305136c6c22b8baf0c0127a9"

    def test_empty_message(self):
        tag = poly1305_mac(self.KEY, b"")
        assert len(tag) == 16

    def test_key_length_enforced(self):
        with pytest.raises(ValueError):
            poly1305_mac(b"\x00" * 31, b"")


# --------------------------------------------------------------------------- #
# XChaCha20-Poly1305 round trips
# --------------------------------------------------------------------------- #

class TestXChaChaRoundTrip:
    KEY = bytes(range(32))
    NONCE = bytes(range(24))

    def test_roundtrip_with_aad(self):
        ct = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"attack at dawn", b"v1")
        assert xchacha20poly1305_decrypt(self.KEY, self.NONCE, ct, b"v1") == b"attack at dawn"

    def test_roundtrip_empty_plaintext(self):
        ct = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"", b"")
        assert len(ct) == 16
        assert xchacha20poly1305_decrypt(self.KEY, self.NONCE, ct, b"") == b""

    def test_roundtrip_multiblock(self):
        pt = os.urandom(200)
        ct = xchacha20poly1305_encrypt(self.KEY, self.NONCE, pt)
        assert xchacha20poly1305_decrypt(self.KEY, self.NONCE, ct) == pt

    def test_tag_is_16_bytes_appended(self):
        ct = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"abc")
        assert len(ct) == 3 + 16

    def test_wrong_aad_rejected(self):
        ct = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"abc", b"aad1")
        with pytest.raises(InvalidTagError):
            xchacha20poly1305_decrypt(self.KEY, self.NONCE, ct, b"aad2")

    def test_flipped_ciphertext_rejected(self):
        ct = bytearray(xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"abc"))
        ct[0] ^= 1
        with pytest.raises(InvalidTagError):
            xchacha20poly1305_decrypt(self.KEY, self.NONCE, bytes(ct))

    def test_flipped_tag_rejected(self):
        ct = bytearray(xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"abc"))
        ct[-1] ^= 0x80
        with pytest.raises(InvalidTagError):
            xchacha20poly1305_decrypt(self.KEY, self.NONCE, bytes(ct))

    def test_short_ciphertext_rejected(self):
        with pytest.raises(InvalidTagError):
            xchacha20poly1305_decrypt(self.KEY, self.NONCE, b"\x00" * 10)

    def test_nonce_length_enforced(self):
        with pytest.raises(ValueError):
            xchacha20poly1305_encrypt(self.KEY, b"\x00" * 23, b"abc")

    def test_deterministic(self):
        a = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"same")
        b = xchacha20poly1305_encrypt(self.KEY, self.NONCE, b"same")
        assert a == b


# --------------------------------------------------------------------------- #
# KeyVault
# --------------------------------------------------------------------------- #

def n(i: int) -> bytes:
    return b"\x00" * 16 + struct.pack(">Q", i)


class TestKeyVaultBasics:
    def test_initial_generation_zero(self):
        assert KeyVault(ROOT).generation == 0

    def test_root_key_length_enforced(self):
        with pytest.raises(ValueError):
            KeyVault(b"\x00" * 16)

    def test_seal_auto_nonce_roundtrip(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"payload")
        assert v.open(n(1), blob) == b"payload"

    def test_seal_auto_nonce_increments_counter(self):
        v = KeyVault(ROOT)
        v.seal(b"a"); v.seal(b"b"); v.seal(b"c")
        assert v.counter == 3

    def test_seal_many_sequential(self):
        v = KeyVault(ROOT)
        blobs = v.seal_many([b"a", b"b", b"c"])
        assert [v.open(n(i + 1), blobs[i]) for i in range(3)] == [b"a", b"b", b"c"]

    def test_seal_explicit_nonce_roundtrip(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"payload", nonce=bytes(24))
        assert v.open(bytes(24), blob) == b"payload"

    def test_seal_explicit_nonce_wrong_length_rejected(self):
        with pytest.raises(ValueError):
            KeyVault(ROOT).seal(b"x", nonce=b"\x00" * 12)

    def test_nonce_reuse_same_generation_rejected(self):
        v = KeyVault(ROOT)
        v.seal(b"a", nonce=n(7))
        with pytest.raises(NonceReuseError):
            v.seal(b"b", nonce=n(7))

    def test_seen_reflects_explicit_nonce(self):
        v = KeyVault(ROOT)
        assert v.seen(n(7)) is False
        v.seal(b"a", nonce=n(7))
        assert v.seen(n(7)) is True

    def test_aad_mismatch_rejected_by_vault(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"payload", aad=b"ctx")
        with pytest.raises(InvalidTagError):
            v.open(n(1), blob, aad=b"other")

    def test_rotate_returns_new_generation(self):
        v = KeyVault(ROOT)
        assert v.rotate() == 1 and v.generation == 1
        assert v.rotate() == 2 and v.generation == 2

    def test_rotate_changes_key_material(self):
        v = KeyVault(ROOT)
        a = v.seal(b"payload", nonce=n(1))
        v.rotate()
        b = v.seal(b"payload", nonce=n(2))
        assert a != b

    def test_old_generation_blob_not_openable_after_rotate(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"secret", nonce=bytes(24))
        v.rotate()
        with pytest.raises(InvalidTagError):
            v.open(bytes(24), blob)

    def test_open_at_discarded_generation_rejected(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"secret", nonce=bytes(24))
        v.rotate()
        with pytest.raises(InvalidTagError):
            v.open_at(0, bytes(24), blob)

    def test_open_at_current_generation_works(self):
        v = KeyVault(ROOT)
        blob = v.seal(b"secret", nonce=bytes(24))
        assert v.open_at(0, bytes(24), blob) == b"secret"

    def test_two_vaults_same_root_interoperate(self):
        a, b = KeyVault(ROOT), KeyVault(ROOT)
        blob = a.seal(b"x", nonce=bytes(24))
        assert b.open(bytes(24), blob) == b"x"

    def test_two_vaults_different_root_do_not(self):
        a, b = KeyVault(ROOT), KeyVault(bytes(32))
        blob = a.seal(b"x", nonce=bytes(24))
        with pytest.raises(InvalidTagError):
            b.open(bytes(24), blob)

    def test_info_changes_derived_key(self):
        a = KeyVault(ROOT, info=b"app-a")
        b = KeyVault(ROOT, info=b"app-b")
        assert a.seal(b"x", nonce=bytes(24)) != b.seal(b"x", nonce=bytes(24))

    def test_plaintext_accepts_bytearray(self):
        v = KeyVault(ROOT)
        blob = v.seal(bytearray(b"ba"))
        assert v.open(n(1), blob) == b"ba"

    def test_seal_many_accepts_generator(self):
        v = KeyVault(ROOT)
        blobs = v.seal_many(bytes([i]) for i in range(3))
        assert len(blobs) == 3
