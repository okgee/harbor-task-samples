"""Core primitives for tinyaead.

Everything here is pure Python and follows the RFC test vectors that the public
suite checks (RFC 5869 for HKDF, RFC 8439 for ChaCha20 and Poly1305).  The
``KeyVault`` at the bottom is the stateful layer that tracks a key generation
counter so that a nonce is never reused under the same key.
"""

from __future__ import annotations

import hashlib
import hmac
import struct

__all__ = [
    "HkdfError",
    "InvalidTagError",
    "NonceReuseError",
    "KeyVault",
    "chacha20_block",
    "hkdf_expand",
    "hkdf_extract",
    "poly1305_mac",
    "xchacha20poly1305_decrypt",
    "xchacha20poly1305_encrypt",
]


# --------------------------------------------------------------------------- #
# HKDF-SHA256 (RFC 5869)
# --------------------------------------------------------------------------- #

class HkdfError(ValueError):
    """Raised when HKDF is asked for an impossible output length."""


def hkdf_extract(salt: bytes, ikm: bytes) -> bytes:
    """RFC 5869 section 2.2: ``PRK = HMAC-Hash(salt, IKM)``."""
    if not isinstance(salt, (bytes, bytearray)):
        raise TypeError("salt must be bytes")
    if not isinstance(ikm, (bytes, bytearray)):
        raise TypeError("ikm must be bytes")
    if len(salt) == 0:
        salt = b"\x00" * hashlib.sha256().digest_size
    return hmac.new(salt, bytes(ikm), hashlib.sha256).digest()


def hkdf_expand(prk: bytes, info: bytes, length: int) -> bytes:
    """RFC 5869 section 2.3: expand ``prk`` into ``length`` bytes."""
    if not isinstance(prk, (bytes, bytearray)) or len(prk) < 32:
        raise HkdfError("prk must be at least 32 bytes")
    if length < 0 or length > 255 * 32:
        raise HkdfError("length must be in [0, 8160]")
    out = b""
    t = b""
    i = 1
    while len(out) < length:
        t = hmac.new(prk, t + bytes(info) + bytes([i]), hashlib.sha256).digest()
        out += t
        i += 1
    return out[:length]


# --------------------------------------------------------------------------- #
# ChaCha20 (RFC 8439)
# --------------------------------------------------------------------------- #

_CHACHA_CONSTANTS = (0x61707865, 0x3320646E, 0x79622D32, 0x6B206574)


def _quarter_round(s, a, b, c, d):
    s[a] = (s[a] + s[b]) & 0xFFFFFFFF
    s[d] ^= s[a]
    s[d] = ((s[d] << 16) | (s[d] >> 16)) & 0xFFFFFFFF
    s[c] = (s[c] + s[d]) & 0xFFFFFFFF
    s[b] ^= s[c]
    s[b] = ((s[b] << 12) | (s[b] >> 20)) & 0xFFFFFFFF
    s[a] = (s[a] + s[b]) & 0xFFFFFFFF
    s[d] ^= s[a]
    s[d] = ((s[d] << 8) | (s[d] >> 24)) & 0xFFFFFFFF
    s[c] = (s[c] + s[d]) & 0xFFFFFFFF
    s[b] ^= s[c]
    s[b] = ((s[b] << 7) | (s[b] >> 25)) & 0xFFFFFFFF


def chacha20_block(key: bytes, counter: int, nonce: bytes) -> bytes:
    """RFC 8439 section 2.3: one 64-byte keystream block."""
    if len(key) != 32:
        raise ValueError("key must be 32 bytes")
    if len(nonce) != 12:
        raise ValueError("nonce must be 12 bytes")
    if not 0 <= counter <= 0xFFFFFFFF:
        raise ValueError("counter must fit in 32 bits")
    st = list(_CHACHA_CONSTANTS) + list(struct.unpack("<8I", key))
    st += [counter] + list(struct.unpack("<3I", nonce))
    w = st[:]
    for _ in range(10):
        _quarter_round(w, 0, 4, 8, 12)
        _quarter_round(w, 1, 5, 9, 13)
        _quarter_round(w, 2, 6, 10, 14)
        _quarter_round(w, 3, 7, 11, 15)
        _quarter_round(w, 0, 5, 10, 15)
        _quarter_round(w, 1, 6, 11, 12)
        _quarter_round(w, 2, 7, 8, 13)
        _quarter_round(w, 3, 4, 9, 14)
    return struct.pack("<16I", *[(w[i] + st[i]) & 0xFFFFFFFF for i in range(16)])


def _chacha20_xor(key: bytes, counter: int, nonce: bytes, data: bytes) -> bytes:
    out = bytearray(len(data))
    off = 0
    while off < len(data):
        ks = chacha20_block(key, counter, nonce)
        n = min(64, len(data) - off)
        for i in range(n):
            out[off + i] = data[off + i] ^ ks[i]
        off += n
        counter += 1
    return bytes(out)


# --------------------------------------------------------------------------- #
# Poly1305 (RFC 8439 section 2.5)
# --------------------------------------------------------------------------- #

_P = (1 << 130) - 5
_CLAMP = 0x0FFFFFFC0FFFFFFC0FFFFFFC0FFFFFFF


def poly1305_mac(key: bytes, msg: bytes) -> bytes:
    """RFC 8439 section 2.5.2: 16-byte one-time authenticator."""
    if len(key) != 32:
        raise ValueError("poly1305 key must be 32 bytes")
    r = int.from_bytes(key[:16], "little") & _CLAMP
    s = int.from_bytes(key[16:], "little")
    acc = 0
    for i in range(0, len(msg), 16):
        block = msg[i:i + 16]
        n = int.from_bytes(block + b"\x01", "little")
        acc = (acc + n) * r % _P
    return ((acc + s) & ((1 << 128) - 1)).to_bytes(16, "little")


# --------------------------------------------------------------------------- #
# XChaCha20-Poly1305 (draft-irtf-cfrg-xchacha)
# --------------------------------------------------------------------------- #

def _hchacha20(key: bytes, nonce16: bytes) -> bytes:
    """HChaCha20 subkey derivation from a 16-byte nonce."""
    if len(nonce16) != 16:
        raise ValueError("hchacha nonce must be 16 bytes")
    st = list(_CHACHA_CONSTANTS) + list(struct.unpack("<8I", key))
    st += list(struct.unpack("<4I", nonce16))
    w = st[:]
    for _ in range(10):
        _quarter_round(w, 0, 4, 8, 12)
        _quarter_round(w, 1, 5, 9, 13)
        _quarter_round(w, 2, 6, 10, 14)
        _quarter_round(w, 3, 7, 11, 15)
        _quarter_round(w, 0, 5, 10, 15)
        _quarter_round(w, 1, 6, 11, 12)
        _quarter_round(w, 2, 7, 8, 13)
        _quarter_round(w, 3, 4, 9, 14)
    return struct.pack("<8I", *(w[0:4] + w[12:16]))


def _poly_key(key: bytes, nonce: bytes) -> bytes:
    return chacha20_block(key, 0, nonce)[:32]


def _pad16(n: int) -> bytes:
    return b"\x00" * ((16 - n % 16) % 16)


def _ct_equal(a: bytes, b: bytes) -> bool:
    if len(a) != len(b):
        return False
    diff = 0
    for x, y in zip(a, b):
        diff |= x ^ y
    return diff == 0


def xchacha20poly1305_encrypt(key: bytes, nonce: bytes, plaintext: bytes, aad: bytes = b"") -> bytes:
    """Return ``ciphertext || tag`` (tag is the last 16 bytes)."""
    if len(key) != 32:
        raise ValueError("key must be 32 bytes")
    if len(nonce) != 24:
        raise ValueError("nonce must be 24 bytes")
    subkey = _hchacha20(key, nonce[:16])
    c = _chacha20_xor(subkey, 1, b"\x00\x00\x00\x00" + nonce[16:], plaintext)
    pk = _poly_key(subkey, b"\x00\x00\x00\x00" + nonce[16:])
    mac_data = bytes(aad) + _pad16(len(aad)) + c + _pad16(len(c))
    mac_data += struct.pack("<QQ", len(aad), len(c))
    return c + poly1305_mac(pk, mac_data)


def xchacha20poly1305_decrypt(key: bytes, nonce: bytes, ciphertext: bytes, aad: bytes = b"") -> bytes:
    """Verify and decrypt; raise ``InvalidTagError`` on any mismatch."""
    if len(key) != 32:
        raise ValueError("key must be 32 bytes")
    if len(nonce) != 24:
        raise ValueError("nonce must be 24 bytes")
    if len(ciphertext) < 16:
        raise InvalidTagError("ciphertext too short")
    c, tag = ciphertext[:-16], ciphertext[-16:]
    subkey = _hchacha20(key, nonce[:16])
    pk = _poly_key(subkey, b"\x00\x00\x00\x00" + nonce[16:])
    mac_data = bytes(aad) + _pad16(len(aad)) + c + _pad16(len(c))
    mac_data += struct.pack("<QQ", len(aad), len(c))
    expect = poly1305_mac(pk, mac_data)
    if not _ct_equal(expect, tag):
        raise InvalidTagError("authentication failed")
    return _chacha20_xor(subkey, 1, b"\x00\x00\x00\x00" + nonce[16:], c)


# --------------------------------------------------------------------------- #
# KeyVault: generation-tracked sealing
# --------------------------------------------------------------------------- #

class NonceReuseError(Exception):
    """Raised when a nonce is presented twice under the same key generation."""


class InvalidTagError(Exception):
    """Raised when authentication fails or a key generation is unavailable."""


class KeyVault:
    """Seal/open messages under a root key with explicit key rotation.

    A vault holds a root key and a *generation* counter.  ``rotate()`` derives a
    fresh generation key from the root and bumps the generation counter; old
    generation keys are forgotten so previously sealed blobs can no longer be
    opened.  Every ``seal()`` consumes one nonce and the vault refuses to seal
    with a nonce it has already used in the current generation.
    """

    MAX_NONCE = 1 << 64

    def __init__(self, root_key: bytes, *, info: bytes = b"tinyaead/v1"):
        if len(root_key) != 32:
            raise ValueError("root_key must be 32 bytes")
        self._root = bytes(root_key)
        self._info = bytes(info)
        self._generation = 0
        self._keys = {0: self._derive(0)}
        self._used: set[int] = set()
        self._counter = 0

    # -- key schedule ----------------------------------------------------- #

    def _derive(self, generation: int) -> bytes:
        prk = hkdf_extract(self._root, self._info)
        return hkdf_expand(prk, b"gen" + struct.pack("<Q", generation), 32)

    @property
    def generation(self) -> int:
        return self._generation

    @property
    def counter(self) -> int:
        return self._counter

    def rotate(self) -> int:
        """Advance to the next key generation.  Returns the new generation."""
        self._generation += 1
        self._keys = {self._generation: self._derive(self._generation)}
        self._counter = 0
        return self._generation

    # -- nonce bookkeeping ------------------------------------------------ #

    def _nonce_guard(self, nonce: bytes) -> int:
        if len(nonce) != 24:
            raise ValueError("nonce must be 24 bytes")
        n = int.from_bytes(nonce, "big")
        if n in self._used:
            raise NonceReuseError(f"nonce {n} already used in generation {self._generation}")
        self._used.add(n)
        return n

    def _next_nonce(self) -> bytes:
        """Return a fresh sequential nonce derived from the generation counter."""
        if self._counter >= self.MAX_NONCE:
            raise RuntimeError("nonce space exhausted")
        self._counter += 1
        nonce = b"\x00" * 16 + struct.pack(">Q", self._counter)
        self._nonce_guard(nonce)
        return nonce

    # -- sealing ---------------------------------------------------------- #

    def seal(self, plaintext: bytes, *, nonce: bytes | None = None, aad: bytes = b"") -> bytes:
        """Encrypt ``plaintext``; caller may supply a 24-byte ``nonce``."""
        key = self._keys[self._generation]
        if nonce is None:
            nonce = self._next_nonce()
        else:
            self._nonce_guard(nonce)
        return xchacha20poly1305_encrypt(key, nonce, bytes(plaintext), bytes(aad))

    def seal_many(self, plaintexts, *, aad: bytes = b"") -> list[bytes]:
        """Seal a sequence of plaintexts under sequential nonces."""
        return [self.seal(p, aad=aad) for p in plaintexts]

    def open(self, nonce: bytes, blob: bytes, *, aad: bytes = b"") -> bytes:
        """Decrypt a blob that was sealed in the current generation."""
        key = self._keys[self._generation]
        return xchacha20poly1305_decrypt(key, bytes(nonce), bytes(blob), bytes(aad))

    def open_at(self, generation: int, nonce: bytes, blob: bytes, *, aad: bytes = b"") -> bytes:
        """Decrypt a blob sealed under an explicit historical generation."""
        if generation not in self._keys:
            raise InvalidTagError(f"generation {generation} key was discarded")
        return xchacha20poly1305_decrypt(self._keys[generation], bytes(nonce), bytes(blob), bytes(aad))

    # -- replay tracking -------------------------------------------------- #

    def seen(self, nonce: bytes) -> bool:
        """True when ``nonce`` was consumed by ``seal()`` in this generation."""
        return int.from_bytes(nonce, "big") in self._used
