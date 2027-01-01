#!/bin/bash
# Verifier: runs the hidden module against the agent's patched tinystore.
# Reward = fraction of the 15 fail-to-pass cases that pass, gated on the public
# suite staying green.  The 8 regression-net cases pass before and after; a
# patch that drops the frame table or the heap identity check fails them and is
# capped at 0.5.
set -e
mkdir -p /logs/verifier
cd /workspace/app
export PYTHONPATH=/workspace/app
python3 -m pytest test/test_public.py -q -p no:cacheprovider -p no:cov > /logs/verifier/public.log 2>&1 || true
HID_SRC=/verifier/tests/test_hidden.py; [ -f "$HID_SRC" ] || HID_SRC=/tests/test_hidden.py
cp "$HID_SRC" /workspace/app/test/_hidden_test_store.py
python3 -m pytest /workspace/app/test/_hidden_test_store.py -q -p no:cacheprovider -p no:cov -rA > /logs/verifier/hidden.log 2>&1 || true
python3 - <<'PY'
import re
ftp = [
    ("TestCheckpointAfterEvict", "test_checkpoint_after_manual_evict"),
    ("TestCheckpointAfterEvict", "test_close_after_manual_evict"),
    ("TestCheckpointAfterEvict", "test_checkpoint_after_n_evictions[1]"),
    ("TestCheckpointAfterEvict", "test_checkpoint_after_n_evictions[2]"),
    ("TestCheckpointAfterEvict", "test_checkpoint_after_n_evictions[3]"),
    ("TestCheckpointAfterEvict", "test_checkpoint_after_n_evictions_then_reread"),
    ("TestCheckpointAfterEvict", "test_read_after_evict_then_checkpoint"),
    ("TestFrameTableConsistency", "test_no_duplicate_page_after_reread"),
    ("TestFrameTableConsistency", "test_table_size_equals_lru_after_evict"),
    ("TestFrameTableConsistency", "test_table_size_equals_lru_after_reread"),
    ("TestFrameTableConsistency", "test_table_size_after_n_evictions[1]"),
    ("TestFrameTableConsistency", "test_table_size_after_n_evictions[2]"),
    ("TestFrameTableConsistency", "test_table_size_after_n_evictions[3]"),
    ("TestFrameTableConsistency", "test_table_pages_subset_of_lru_after_evict"),
    ("TestFrameTableConsistency", "test_evicted_page_absent_from_table"),
]
regression = [
    ("TestRegressionNets", "test_evict_order_unchanged"),
    ("TestRegressionNets", "test_evict_skips_pinned_unchanged"),
    ("TestRegressionNets", "test_double_free_still_detected"),
    ("TestRegressionNets", "test_stale_frame_check_still_raises"),
    ("TestRegressionNets", "test_pin_leak_at_close_still_detected"),
    ("TestRegressionNets", "test_dirty_evict_still_logs_to_wal"),
    ("TestRegressionNets", "test_capacity_evict_keeps_table_consistent"),
    ("TestRegressionNets", "test_capacity_evict_then_close"),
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
if fails_public:
    print(f"  GATE FAIL public suite has {fails_public} failure(s)/error(s) -> reward 0")
    reward = 0.0
else:
    print("  GATE PASS public suite has no failures")
    base = len(ok) / len(ftp)
    if len(reg_ok) < len(regression):
        print(f"  REG FAIL {len(regression) - len(reg_ok)} regression net(s) failed -> capped at 0.5")
        base = min(base, 0.5)
    reward = round(base, 3)
open('/logs/verifier/reward.txt', 'w').write(str(reward))
print('reward', reward, 'public_failures', fails_public, 'f2p', f'{len(ok)}/{len(ftp)}', 'reg', f'{len(reg_ok)}/{len(regression)}')
PY
