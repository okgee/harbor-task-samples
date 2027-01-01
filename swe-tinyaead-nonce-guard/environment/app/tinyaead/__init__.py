"""tinyaead: a small, dependency-free AEAD key-vault built on HKDF-SHA256 and
ChaCha20-Poly1305.  Public API: ``KeyVault``, ``hkdf_extract``, ``hkdf_expand``,
``chacha20_block``, ``poly1305_mac``, plus the exception hierarchy.
"""

from ._core import (
    HkdfError,
    InvalidTagError,
    NonceReuseError,
    KeyVault,
    chacha20_block,
    hkdf_expand,
    hkdf_extract,
    poly1305_mac,
    xchacha20poly1305_encrypt,
    xchacha20poly1305_decrypt,
)

__all__ = [
    "HkdfError",
    "InvalidTagError",
    "NonceReuseError",
    "KeyVault",
    "chacha20_block",
    "hkdf_expand",
    "hkdf_extract",
    "poly1305_mac",
    "xchacha20poly1305_encrypt",
    "xchacha20poly1305_decrypt",
]

__version__ = "0.3.1"
