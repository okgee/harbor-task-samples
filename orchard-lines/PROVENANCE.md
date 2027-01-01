# PROVENANCE — Orchard Lines (ClawHunt #9957)

Every line of code, every image and every number in this folder has a traceable origin. This file is the declaration the order's acceptance criterion 4 asks for; `ASSETS-LICENSE.md` is the per-file evidence.

## 1. Origin summary

| Part | Origin | Licence | Evidence |
|---|---|---|---|
| Original brief (`brief.md`) | **Written for this task** as a realistic client commission with two revision rounds (v1 → v2 → v3). The client is anonymous by design; no real company, product or person is referenced. | CC0-1.0 (text) | This file §3 |
| Input material (`assets/tiles/*.png`, `assets/ui/*.png`, `assets/preview.png`) | **Generated from code** in `tools/gen_assets.py` for this task. Not downloaded, not traced, not AI-image-generated. | CC0-1.0 | `ASSETS-LICENSE.md` table; `python tools/gen_assets.py --check` → exit 0 |
| Reference build (`environment/app/engine.js` oracle, `main.js`, `index.html`) | **Written for this task.** Canvas 2D, no libraries, no font files, no network. | Apache-2.0 | `LICENSE`; `grep -n "http" environment/app/*` → only the `www.w3.org` XML namespace |
| Starter (`environment/app/engine.js` as shipped) | The oracle with six functions replaced by documented stubs (`findMatches`, `legalMoves`, `dealBoard`, `shuffleBoard`, `resolveBoard`, `swap` body, `ensurePlayable`). Everything else is byte-identical to the oracle. | Apache-2.0 | diff `environment/app/engine.js` vs `solution/engine.oracle.js` |
| Verifier (`tests/test.sh`, `tests/test_browser.py`) | **Written for this task.** Match-3 rules are re-implemented in Python inside the verifier so the grader never trusts the solver's own `findMatches`. | Apache-2.0 | `v_find_matches` / `v_first` in `tests/test.sh` |
| Invariant tests (`tests/test-invariants.cjs`) | **Written for this task.** | Apache-2.0 | file |
| Dockerfile (`environment/Dockerfile`) | Derived from the author's own earlier Harbor task (`threejs-dungeon-run`, same public repository), with Pillow and Node added. | Apache-2.0 | file header comment |
| `task.toml`, `rubric.md`, `docs/playtest-rubric.md`, `README.md` | **Written for this task.** | CC0-1.0 (text) / Apache-2.0 (task definition) | files |

## 2. What is NOT in this folder

- No real production data, no credentials, no API keys, no personal data (no names, e-mails, addresses, phone numbers of any real person; the author contact in `task.toml` is the deliverer's own business address used for this order).
- No third-party art, fonts, audio, icons or code snippets. The PRNG (`mulberry32`) is a well-known public-domain algorithm (Bryc, 2010s, no licence restrictions); its 6-line implementation here is the standard integer-mixing form.
- No content copied from any existing match-3 game. The rule set (swap / match-3 / gravity / cascade / move limit / shuffle-when-stuck / idle hint) is the public-domain "match-3" genre convention, not a copy of any specific title's protected expression; the names, palette, layout and code are original.

## 3. Brief construction notes

The brief was written the way a producer writes one: background → delivery form → numbered rules → testability hooks → revision log → exclusions → QA's acceptance sentence. The two revision rounds are recorded as they would be in a real project (what the client said, what changed). Rule numbers R1–R18 and visual numbers V1–V4 are stable identifiers; `rubric.md`, `instruction.md` and the verifier's 18 checkpoints all cite them. R9 and R10 were dropped during v2 (they described a combo timer and a level-select screen that the client removed); the gap is intentional and mirrors real documents.

## 4. Numbers in README — how they were measured

All numbers in `README.md` are produced by commands in this folder, never typed from memory:

| Number | Command | Where it is read from |
|---|---|---|
| oracle 18/18 = 1.0 | `WS=<copy of environment/app with solve.sh applied> bash tests/test.sh` | `$LOGS/reward.txt` |
| NOP 0 | `WS=<untouched environment/app> bash tests/test.sh` | `$LOGS/reward.txt` (fail-closed line) |
| invariants 22/22 | `node tests/test-invariants.cjs` (against the oracle engine) | last line `ALL INVARIANT TESTS PASSED` |
| model attempts ×3 | see `attempts/README.md` | per-attempt `reward.txt` |

## 5. Rights statement

The author (deliverer of this order) created all content above and has the right to license it for **AI/ML training and evaluation and for rewriting / modification**. Code: Apache-2.0 (`LICENSE`). Art and documents: CC0 1.0 (`LICENSE-ART`). No NDA, no employer claim, no client-owned material is involved.
