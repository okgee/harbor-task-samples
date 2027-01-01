"""Local harness: replay the verifier scoring logic against 4 patch scenarios.

Usage: python tests/local_harness.py   (from task root)
Reproduces tests/test.sh exactly: public gate -> F2P fraction -> regression-net cap.
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

FTP = [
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
REG = [
    ("TestGuardStillFiresWithinGeneration", "test_reuse_within_generation_still_rejected"),
    ("TestGuardStillFiresWithinGeneration", "test_auto_nonce_counter_exhaustion_guard_untouched"),
]


def patch_text(src: str, old: str, new: str, count: int = 1) -> str:
    assert src.count(old) == count, f"expected {count} occurrence(s) of patch anchor, got {src.count(old)}"
    return src.replace(old, new, count)


ORACLE_OLD = """        self._generation += 1
        self._keys = {self._generation: self._derive(self._generation)}
        self._counter = 0
        return self._generation"""
ORACLE_NEW = ORACLE_OLD.replace("        return self._generation", "        self._used = set()\n        return self._generation")
PUBLIC_ONLY_OLD = "        self._nonce_guard(nonce)\n        return nonce"
PUBLIC_ONLY_NEW = "        return nonce"
DELETE_GUARD_OLD = ('        if n in self._used:\n'
                    '            raise NonceReuseError(f"nonce {n} already used in generation {self._generation}")\n')


def run_case(name: str, transform) -> float:
    ws = Path(tempfile.mkdtemp(prefix=f"aead_{name}_"))
    app = ws / "app"
    shutil.copytree(ROOT / "environment" / "app", app)
    shutil.copy(ROOT / "tests" / "test_hidden.py", app / "test" / "_hidden_test_aead.py")
    if transform:
        p = app / "tinyaead" / "_core.py"
        p.write_text(transform(p.read_text(encoding="utf-8")), encoding="utf-8", newline="\n")
    env = {"PYTHONPATH": str(app), "PATH": "", "SYSTEMROOT": __import__("os").environ.get("SYSTEMROOT", "")}
    import os
    env = {**os.environ, "PYTHONPATH": str(app)}
    pub = subprocess.run([sys.executable, "-m", "pytest", "test/test_public.py", "-q", "-p", "no:cacheprovider"],
                         cwd=app, env=env, capture_output=True, text=True, encoding="utf-8", errors="replace")
    hid = subprocess.run([sys.executable, "-m", "pytest", "test/_hidden_test_aead.py", "-q", "-p", "no:cacheprovider", "-rA"],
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
    r_pub = run_case("public_only", lambda s: patch_text(s, PUBLIC_ONLY_OLD, PUBLIC_ONLY_NEW))
    r_del = run_case("delete_guard", lambda s: patch_text(s, DELETE_GUARD_OLD, ""))
    print()
    assert r_oracle == 1.0, "oracle must score 1.0"
    assert r_nop == 0.0, "nop must score 0.0"
    assert r_pub < 1.0, "public-only patch must not score 1.0"
    assert r_del <= 0.5, "delete-guard patch must be capped at 0.5"
    print("ALL HARNESS ASSERTIONS PASSED")
