# -*- coding: utf-8 -*-
"""Frontier-model attempts (FMA) for lantern-maze.

For each model x 3 attempts: give the model instruction.md + the starter engine.js, ask for the COMPLETE
engine.js with the seven TODOs implemented, write it into a scratch copy of environment/app, run tests/test.sh,
record reward. Mirrors what a solver agent sees in the Harbor container (same instruction, same starter,
same verifier), minus the 30-minute budget.

    python tools/fma_maze.py --models glm-5.4 glm-5.3 glm-4.7 --attempts 3
    python tools/fma_maze.py --replay          # rebuild attempts/README.md from saved responses without calling the API

Results: attempts/<model>-<n>/response.txt, engine.js, checks.json, reward.txt; attempts/README.md summary.
"""
import argparse, json, os, pathlib, re, shutil, subprocess, sys, tempfile, time

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT.parent.parent / ".local" / "fma"))
from llm import chat  # noqa: E402

PROMPT = """You are working in a Harbor task container at /workspace. Read the task instruction below and the starter
file /workspace/app/engine.js. Deliver the COMPLETE replacement for /workspace/app/engine.js with every TODO
implemented. Output the whole file in ONE ```js fenced block and nothing else outside the block (no prose).

=== instruction.md ===
{instruction}

=== /workspace/app/engine.js (starter) ===
'''js
{starter}
'''"""

# --patch mode: the model returns ONLY the seven TODO functions in named blocks; the script splices them into the
# starter, so the given code (buildLevel, tables, state ...) cannot be rewritten. This mirrors an agent that edits
# in place (Harbor's default) rather than one that re-emits the whole file.
PROMPT_PATCH = """You are working in a Harbor task container at /workspace. Read the task instruction below and the starter
file /workspace/app/engine.js. Implement ONLY the seven functions that carry a TODO: carve, probe, move, land, step,
visible, hint. Everything else in the file is given and must stay byte-identical, so do NOT re-emit it.
Output exactly seven blocks of the form

// >>> carve
function carve(w, h, seed) {
  ...
}
// <<< carve

in that order, inside ONE ```js fenced block, nothing else outside the block. Each function must keep the
signature shown in the starter.

=== instruction.md ===
{instruction}

=== /workspace/app/engine.js (starter) ===
'''js
{starter}
'''"""

FUNCS = ["carve", "probe", "move", "land", "step", "visible", "hint"]

def splice(starter, raw):
    """Replace each `function NAME(` ... first `\\n  }\\n` in the starter with the block from the response."""
    m = re.search(r"```(?:js|javascript)?\s*\n(.*?)```", raw, re.S)
    body = m.group(1) if m else raw
    out = starter
    for name in FUNCS:
        bm = re.search(r"// >>> %s\s*\n(.*?)// <<< %s" % (name, name), body, re.S)
        if not bm: return None, "missing block " + name
        new_fn = bm.group(1).rstrip() + "\n"
        if not re.search(r"function\s+%s\s*\(" % name, new_fn): return None, "block %s has no function" % name
        pm = re.search(r"(  function %s\([^)]*\) \{.*?\n  \}\n)" % name, out, re.S)
        if not pm: return None, "starter has no " + name
        out = out[:pm.start()] + new_fn + out[pm.end():]
    return out, None

def extract_js(raw):
    m = re.search(r"```(?:js|javascript)?\s*\n(.*?)```", raw, re.S)
    body = m.group(1) if m else raw
    # must look like the UMD engine
    if "MazeEngine" not in body and "module.exports" not in body:
        return None
    return body.strip() + "\n"

def run_verifier(engine_src, scratch):
    app = scratch / "app"
    if app.exists(): shutil.rmtree(app)
    shutil.copytree(ROOT / "environment" / "app", app)
    (app / "engine.js").write_text(engine_src, encoding="utf-8", newline="\n")
    logs = scratch / "logs"; logs.mkdir(exist_ok=True)
    env = dict(os.environ, WS=str(scratch), LOGS=str(logs))
    # git-bash on Windows lacks python3; provide an alias dir
    pybin = pathlib.Path(os.environ.get("TEMP", "/tmp")) / "maze_pybin"; pybin.mkdir(exist_ok=True)
    (pybin / "python3").write_text('#!/bin/bash\nexec python "$@"\n', newline="\n"); os.chmod(pybin / "python3", 0o755)
    env["PATH"] = str(pybin) + os.pathsep + env.get("PATH", "")
    t0 = time.time()
    r = subprocess.run(["bash", str(ROOT / "tests" / "test.sh")], env=env, capture_output=True, text=True, timeout=600)
    out = r.stdout + r.stderr
    reward = (logs / "reward.txt").read_text().strip() if (logs / "reward.txt").exists() else "ERR"
    m = re.search(r"(\d+)/(\d+) checkpoints passed", out)
    return reward, (m.group(0) if m else out.strip().splitlines()[-1] if out.strip() else ""), round(time.time() - t0, 1), out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--models", nargs="+", default=["glm-5.4", "glm-5.3", "glm-4.7"])
    ap.add_argument("--attempts", type=int, default=3)
    ap.add_argument("--replay", action="store_true")
    ap.add_argument("--patch", action="store_true", help="model returns only the seven TODO functions; they are spliced into the starter (results in attempts-patch/)")
    a = ap.parse_args()
    instruction = (ROOT / "instruction.md").read_text(encoding="utf-8")
    starter = (ROOT / "environment" / "app" / "engine.js").read_text(encoding="utf-8")
    prompt = (PROMPT_PATCH if a.patch else PROMPT).replace("{instruction}", instruction).replace("{starter}", starter)
    out_dir = ROOT / ("attempts-patch" if a.patch else "attempts"); out_dir.mkdir(exist_ok=True)
    rows = []
    for model in a.models:
        for n in range(1, a.attempts + 1):
            d = out_dir / f"{model}-{n}"; d.mkdir(exist_ok=True)
            resp_path = d / "response.txt"; meta_path = d / "meta.json"
            if a.replay and resp_path.exists():
                raw = resp_path.read_text(encoding="utf-8"); meta = json.loads(meta_path.read_text()) if meta_path.exists() else {}
            else:
                meta = {}
                try:
                    raw = chat(model, [{"role": "user", "content": prompt}], temperature=0.7, max_tokens=12000, thinking=False, meta=meta)
                except Exception as e:
                    raw = ""; meta = {"error": repr(e)}
                resp_path.write_text(raw, encoding="utf-8"); meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=1))
            if a.patch:
                src, why = splice(starter, raw)
                if src is None: reward, summary, secs, out = "ERR", "splice failed: " + str(why), 0, ""
            else:
                src = extract_js(raw); why = None
                if src is None: reward, summary, secs, out = "ERR", "no engine.js in response", 0, ""
            if src is not None:
                (d / "engine.js").write_text(src, encoding="utf-8", newline="\n")
                with tempfile.TemporaryDirectory() as tmp:
                    try:
                        reward, summary, secs, out = run_verifier(src, pathlib.Path(tmp))
                    except Exception as e:
                        reward, summary, secs, out = "ERR", f"verifier exception {e!r}", 0, ""
                (d / "checks.json").write_text(out[-4000:], encoding="utf-8")
            (d / "reward.txt").write_text(str(reward))
            row = {"model": model, "n": n, "reward": reward, "summary": summary, "secs": secs, "wall": meta.get("wall_sec"), "error": meta.get("error")}
            rows.append(row); print(json.dumps(row, ensure_ascii=False))
    # summary
    mode = ("Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return ONLY the seven TODO "
            "functions in named blocks, which were spliced into the starter (given code stays byte-identical — mirrors an agent editing in place). "
            "The result was graded by `tests/test.sh` (47 checkpoints, partial credit, fail-closed)." if a.patch else
            "Each row: one independent run. The model received `instruction.md` + the starter `environment/app/engine.js` and had to return the complete file. "
            "The file was written into a scratch copy of the starter and graded by `tests/test.sh` (47 checkpoints, partial credit, fail-closed).")
    lines = ["# Frontier-model attempts — lantern-maze" + (" (patch mode)" if a.patch else ""), "", mode,
             "temperature 0.7, no thinking, max_tokens 12000. Raw responses, the written `engine.js` and the verifier output are kept per attempt.", "",
             "| model | attempt | reward | verifier summary | model wall (s) |", "|---|---|---|---|---|"]
    for r in rows:
        lines.append(f"| {r['model']} | {r['n']} | **{r['reward']}** | {r['summary']} | {r['wall'] if r['wall'] is not None else '—'} |")
    by = {}
    for r in rows: by.setdefault(r["model"], []).append(r["reward"])
    lines += ["", "Per model: " + " · ".join(f"{m} {'/'.join(str(x) for x in v)}" for m, v in by.items()), ""]
    (out_dir / "README.md").write_text("\n".join(lines), encoding="utf-8", newline="\n")
    print("\n".join(lines[-3:]))

if __name__ == "__main__":
    main()
