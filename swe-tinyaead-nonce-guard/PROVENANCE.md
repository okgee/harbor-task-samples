# Provenance — tinyaead nonce-guard generation fix

Every file in this package is first-party and was written for this task. No
third-party source code is included.

| File | Origin | Licence | Notes |
|---|---|---|---|
| `environment/app/tinyaead/_core.py` | Written for this task (2026-01-01) | MIT (`environment/app/LICENSE`) | Pure-Python HKDF-SHA256, ChaCha20, Poly1305, HChaCha20, XChaCha20-Poly1305 and `KeyVault`. Implements the algorithms as specified in RFC 5869 and RFC 8439; no code copied from `cryptography`, PyNaCl or any other library. The nonce-guard bug in `rotate()` is deliberate and is the subject of the task. |
| `environment/app/tinyaead/__init__.py` | Written for this task | MIT | Re-exports the public API. |
| `environment/app/test/test_public.py` | Written for this task | MIT | 51 cases. RFC test vectors (HKDF TC1–TC3, ChaCha20 §2.4.2 block, Poly1305 §2.5.2) are transcribed from RFC 5869 Appendix A and RFC 8439 §2.4.2 / §2.5.2; the RFC text is reproduced under the IETF Trust licence terms. Remaining cases are original. |
| `tests/test_hidden.py` | Written for this task | MIT | 19 cases (17 fail-to-pass + 2 regression nets). Original. |
| `tests/test.sh` | Written for this task, pattern after the Harbor SWE-bench template used in `datetimerange-contains-boundary` | MIT | Public gate → F2P fraction → regression-net cap. |
| `tests/local_harness.py` | Written for this task | MIT | Local replay of `test.sh` scoring across 4 patch scenarios (oracle / nop / public-only / delete-guard). Not shipped into the container. |
| `solution/solve.sh` | Written for this task | MIT | One-statement oracle patch + public suite + smoke asserts. |
| `instruction.md`, `Rubric.md`, `BLOCKING.md`, `README.md`, `task.toml`, `environment/Dockerfile` | Written for this task | MIT | — |
| Base image `python:3.12-slim@sha256:df5f432…` | Docker Official Image (Python Software Foundation licence) | Docker Official Image licence | Digest pinned; same digest as the 24-task Harbor portfolio so the build is reproducible. |
| `pytest==8.3.4` | pytest-dev (MIT) | MIT | Installed via pip at build time; no vendored copy. |

## Algorithm references (specifications, not code)

* RFC 5869 — HMAC-based Extract-and-Expand Key Derivation Function (HKDF)
* RFC 8439 — ChaCha20 and Poly1305 for IETF Protocols
* draft-irtf-cfrg-xchacha — XChaCha: eXtended-nonce ChaCha and AEAD_XChaCha20_Poly1305

## What is *not* included

No third-party test suites, no copied issue text from public repositories, no
customer data. The bug report in `instruction.md` is a fictional but realistic
transcript generated from the shipped code's actual behaviour.
