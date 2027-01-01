# harbor-task-samples

Public sample set of Harbor-format tasks (three.js browser-game environments) with container-verified oracles. 
Each folder is a complete task: `task.toml`, `instruction.md`, `environment/` (Dockerfile + offline web app), `solution/` (reference solve) and `tests/` (verifier that writes `/logs/verifier/reward.txt`).

## Why these are verifiable

All tasks run offline (`no-network`, vendored `three.min.js`) and are driven deterministically through `window.__step(dt, keys)` / `window.__game_state()`, 
so a headless Chromium (Playwright) can assert on plain JSON instead of pixels. The CI run that built every image and executed oracle vs. NOP is public: https://github.com/okgee/harbor-office-automation/actions/runs/53074648984

| Task | Difficulty / category | Checks | Oracle | NOP | Frontier models (3 runs) |
|---|---|---|---|---|---|
| `threejs-dungeon-run` | hard / browser-game | **16** 项，PASS / 总项 = reward | **1.0** | 0.25 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **2/3** |
| `threejs-block-stacker` | easy / web-3d | **9** 项，PASS / 总项 = reward | **1.0** | 0 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **3/3** |
| `threejs-room-layout` | medium / web-3d | **12** 项，PASS / 总项 = reward | **1.0** | 0.167 | glm-5.4 **3/3** · glm-5.3 **2/3** · glm-4.7 **1/3** |

`container-results.json` in this repo is the raw artifact from that CI run (`tasks.<name>.oracle` / `.nop`).

## Layout

```
threejs-dungeon-run
threejs-block-stacker
threejs-room-layout
container-results.json   # CI artifact: oracle / nop per task
README.md
```

## License

Task source in this repository is released under the Apache-2.0 license. `three.min.js` is MIT-licensed (three.js, r158) and vendored unchanged for offline execution.
