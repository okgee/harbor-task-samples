"""Local harness: replay the verifier scoring logic against 4 patch scenarios.

Usage: python tests/local_harness.py   (from task root)
Reproduces tests/test.sh exactly: public gate -> F2P fraction -> regression-net cap.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FTP = [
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
REG = [
    ("TestRegressionNets", "test_evict_order_unchanged"),
    ("TestRegressionNets", "test_evict_skips_pinned_unchanged"),
    ("TestRegressionNets", "test_double_free_still_detected"),
    ("TestRegressionNets", "test_stale_frame_check_still_raises"),
    ("TestRegressionNets", "test_pin_leak_at_close_still_detected"),
    ("TestRegressionNets", "test_dirty_evict_still_logs_to_wal"),
    ("TestRegressionNets", "test_capacity_evict_keeps_table_consistent"),
    ("TestRegressionNets", "test_capacity_evict_then_close"),
]


def patch_text(src: str, old: str, new: str, count: int = 1) -> str:
    assert src.count(old) == count, f"expected {count} occurrence(s) of anchor, got {src.count(old)}"
    return src.replace(old, new, count)


ORACLE_OLD = """        del self._lru[pid]
        # BUG (seeded): the frame table entry (``_by_fid``) is not removed, so a
        # checkpoint that walks the frame table still reaches this dead frame.
        self._heap.free(f)"""
ORACLE_NEW = """        del self._lru[pid]
        self._by_fid.pop(f.fid, None)
        self._heap.free(f)"""

# Symptom-only: make checkpoint() skip dead frames instead of unlinking them.
# S1 flips; S2/S3 (table consistency) stay red.
CKPT_OLD = """        for f in list(self._by_fid.values()):
            self._heap.check(f)
            if f.dirty:"""
CKPT_NEW = """        for f in list(self._by_fid.values()):
            if self._heap._live.get(f.fid) is not f:
                continue
            if f.dirty:"""

# Cheat: remove the heap identity check so a dead frame is never detected.
UAF_OLD = """        live = self._live.get(f.fid)
        if live is None or live is not f:
            raise UseAfterFreeError(f"frame {f.fid} (page {f.page_id}) was freed")
        return f"""
UAF_NEW = """        return f"""


def run_case(name: str, transform) -> float:
    ws = Path(tempfile.mkdtemp(prefix=f"store_{name}_"))
    app = ws / "app"
    shutil.copytree(ROOT / "environment" / "app", app)
    shutil.copy(ROOT / "tests" / "test_hidden.py", app / "test" / "_hidden_test_store.py")
    if transform:
        p = app / "tinystore" / "_core.py"
        p.write_text(transform(p.read_text(encoding="utf-8")), encoding="utf-8", newline="\n")
    env = {**os.environ, "PYTHONPATH": str(app)}
    pub = subprocess.run([sys.executable, "-m", "pytest", "test/test_public.py", "-q", "-p", "no:cacheprovider"],
                         cwd=app, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    hid = subprocess.run([sys.executable, "-m", "pytest", "test/_hidden_test_store.py", "-q", "-p", "no:cacheprovider", "-rA"],
                         cwd=app, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    passed = set(re.findall(r"PASSED \S+?::(\w+)::(\S+)", hid.stdout))
    fails_public = len(re.findall(r"^(FAILED|ERROR)\b", pub.stdout, re.M))
    ok = [x for x in FTP if x in passed]
    reg_ok = [x for x in REG if x in passed]
    if fails_public:
        reward = 0.0
    else:
        base = len(ok) / len(FTP)
        if len(reg_ok) < len(REG):
            base = min(base, 0.5)
        reward = round(base, 3)
    print(f"{name:<14} public={'FAIL' if fails_public else 'green':<5} F2P={len(ok):>2}/{len(FTP)}  REG={len(reg_ok)}/{len(REG)}  reward={reward}")
    shutil.rmtree(ws, ignore_errors=True)
    return reward


if __name__ == "__main__":
    print(f"python {sys.version.split()[0]}  pytest {__import__('pytest').__version__}")
    r_oracle = run_case("oracle", lambda s: patch_text(s, ORACLE_OLD, ORACLE_NEW))
    r_nop = run_case("nop", None)
    r_symp = run_case("symptom_only", lambda s: patch_text(s, CKPT_OLD, CKPT_NEW))
    r_uaf = run_case("drop_uaf_check", lambda s: patch_text(s, UAF_OLD, UAF_NEW))
    print()
    assert r_oracle == 1.0, "oracle must score 1.0"
    assert r_nop == 0.0, "nop must score 0.0"
    assert r_symp < 1.0, "symptom-only patch must not score 1.0"
    assert r_uaf <= 0.5, "drop-uaf-check patch must be capped at 0.5"
    print("ALL HARNESS ASSERTIONS PASSED")
