#!/bin/bash
# Verifier: runs the hidden module against the agent's patched tinyaead.
# Reward = fraction of the 17 fail-to-pass cases that pass, gated on the public
# suite staying green.  The 2 regression-net cases pass before and after; a
# patch that deletes the reuse guard fails them (and is capped at 0.5).
set -e
mkdir -p /logs/verifier
cd /workspace/app
export PYTHONPATH=/workspace/app
python3 -m pytest test/test_public.py -q -p no:cacheprovider -p no:cov > /logs/verifier/public.log 2>&1 || true
# Hidden module is copied in by the verifier environment (tests/ dir of this task).
HID_SRC=/verifier/tests/test_hidden.py; [ -f "$HID_SRC" ] || HID_SRC=/tests/test_hidden.py
cp "$HID_SRC" /workspace/app/test/_hidden_test_aead.py
python3 -m pytest /workspace/app/test/_hidden_test_aead.py -q -p no:cacheprovider -p no:cov -rA > /logs/verifier/hidden.log 2>&1 || true
python3 - <<'PY'
import re
# (class, case-id) pairs that must flip from FAIL to PASS on the oracle patch.
# Exactly the 16 cases that fail on the shipped bug and pass after rotate()
# clears the used-set.  The 2 regression-net cases are deliberately absent.
ftp = [
    ("TestAutoNonceAfterRotate", "test_first_auto_seal_after_rotate_succeeds"),
    ("TestAutoNonceAfterRotate", "test_counter_restarts_at_one_after_rotate"),
    ("TestAutoNonceAfterRotate", "test_sequence_of_rotations_each_allows_auto_seal[0]"),
    ("TestAutoNonceAfterRotate", "test_sequence_of_rotations_each_allows_auto_seal[1]"),
    ("TestAutoNonceAfterRotate", "test_sequence_of_rotations_each_allows_auto_seal[2]"),
    ("TestAutoNonceAfterRotate", "test_sequence_of_rotations_each_allows_auto_seal[3]"),
    ("TestAutoNonceAfterRotate", "test_auto_seal_after_rotate_with_prior_explicit_nonce"),
    ("TestAutoNonceAfterRotate", "test_seal_many_after_rotate"),
    ("TestSeenAfterRotate", "test_seen_is_false_for_old_generation_nonce"),
    ("TestSeenAfterRotate", "test_seen_tracks_new_generation_independently"),
    ("TestSeenAfterRotate", "test_seen_for_auto_nonce_resets_after_rotate"),
    ("TestExplicitNonceReuseAcrossGenerations", "test_pre_rotation_nonce_accepted_after_rotate[1]"),
    ("TestExplicitNonceReuseAcrossGenerations", "test_pre_rotation_nonce_accepted_after_rotate[2]"),
    ("TestExplicitNonceReuseAcrossGenerations", "test_pre_rotation_nonce_accepted_after_rotate[100]"),
    ("TestExplicitNonceReuseAcrossGenerations", "test_pre_rotation_nonce_accepted_after_rotate[18446744073709551615]"),
    ("TestExplicitNonceReuseAcrossGenerations", "test_same_nonce_across_generations_yields_distinct_keys"),
    ("TestGuardStillFiresWithinGeneration", "test_reuse_after_rotate_still_rejected_in_new_generation"),
]
regression = [
    ("TestGuardStillFiresWithinGeneration", "test_reuse_within_generation_still_rejected"),
    ("TestGuardStillFiresWithinGeneration", "test_auto_nonce_counter_exhaustion_guard_untouched"),
]
log = open('/logs/verifier/hidden.log', encoding='utf-8', errors='replace').read()
passed = set(re.findall(r'PASSED \S+?::(\w+)::(\S+)', log))
public_log = open('/logs/verifier/public.log', encoding='utf-8', errors='replace').read()
# Any FAILED or ERROR line (including collection errors) fails the gate.
fails_public = len(re.findall(r'^(FAILED|ERROR)\b', public_log, re.M))
ok = [x for x in ftp if x in passed]
reg_ok = [x for x in regression if x in passed]
for c, i in ftp: print(f"  {'PASS' if (c, i) in passed else 'FAIL'} F2P {c}::{i}")
for c, i in regression: print(f"  {'PASS' if (c, i) in passed else 'FAIL'} REG {c}::{i}")
# Public suite green is a gate, not a scoring item: any regression -> 0.
# Regression nets are a floor: dropping the guard caps reward below 1.0.
if fails_public:
    print(f"  GATE FAIL public suite has {fails_public} failure(s)/error(s) -> reward 0")
    reward = 0.0
else:
    print("  GATE PASS public suite has no failures")
    base = len(ok) / len(ftp)
    if len(reg_ok) < len(regression):
        print(f"  REG FAIL {len(regression) - len(reg_ok)} guard regression net(s) failed -> capped at 0.5")
        base = min(base, 0.5)
    reward = round(base, 3)
open('/logs/verifier/reward.txt', 'w').write(str(reward))
print('reward', reward, 'public_failures', fails_public, 'f2p', f'{len(ok)}/{len(ftp)}', 'reg', f'{len(reg_ok)}/{len(regression)}')
PY
