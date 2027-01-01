# Three.js 方块堆叠

> Harbor 格式任务目录 `harbor-tasks/threejs-block-stacker` · 镜像 `python:3.12-slim` + playwright 1.49.1 + chromium · `no-network` · 离线可判分

在 three.js 场景里把五个立方体叠成一座塔：按序放置、位置/旋转/颜色精确，暴露运行时状态接口供验证器读取。

| 项 | 值 |
|---|---|
| `name` | `eastbridge/threejs-block-stacker` |
| 难度 / 类别 | easy / web-3d |
| 标签 | `three.js` `browser` `spatial` `runtime-state-interface` `playwright` |
| Agent 超时 | 600s · Verifier 120s |
| 判分项 | **9** 项，PASS / 总项 = reward |
| Oracle | **1.0** |
| NOP（不做） | 0 |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **3/3** |

## 目录结构

```
harbor-tasks/threejs-block-stacker/
├── task.toml            # Harbor 任务定义
├── instruction.md       # 给 agent 的题面（规则编号与检查点一一对应）
├── environment/
│   ├── Dockerfile       # 构建含数据的工作区镜像
│   └── app/            # 页面 + three.min.js + starter
├── solution/solve.sh    # 参考解（Oracle）
└── tests/test.sh        # 验证器：读 /workspace 输出 → /logs/verifier/reward.txt
```

three.js 题：`environment/app/` 含 `index.html` + `three.min.js`（r158 UMD，本地 vendored）+ starter 文件（agent 改写目标）；验证器 Playwright 真实 Chromium 加载 `file://` 页面判分。


## 检查点（与 `instruction.md` 规则对应）

| # | 检查点（`tests/test.sh` 原文标签，Oracle 全 PASS） |
|---|---|
| 1 | `interface contract: ok:true, exactly 5 objects, all five ids` |
| 2 | `red at (0, 0.5, 0), rotation 0, color matches` |
| 3 | `green at (0, 1.5, 0), rotation 0, color matches` |
| 4 | `blue at (0, 2.5, 0), rotation 0, color matches` |
| 5 | `yellow at (0, 3.5, 0), rotation 0, color matches` |
| 6 | `purple at (0, 4.5, 0), rotation 0, color matches` |
| 7 | `five heights form the 0.5/1.5/2.5/3.5/4.5 ladder` |
| 8 | `every cube at x=0 and z=0 (tower centred on origin)` |
| 9 | `tower footprint: base on ground (red y=0.5) and top at y=4.5 (purple)` |

## 前沿模型自测（FMA）

三次独立运行（temperature 0.7，全部 no-thinking）。完整原始记录见仓库根 `FMA.md` / `FMA-hard.md` / `run-evidence-*/`。

easy 定位；验证器 Playwright 真实 Chromium 加载页面并读 `__scene_state()`。starter 不预实现 `__scene_state`（01-01 修订，CI 实测 NOP 由 0.111 → 0）。

## 本地运行

```bash
# 需 Harbor CLI + Docker（本仓库 17 题已用 Harbor v0.32.0 实测 lint 零告警；5 道终端题另有 Docker 29 run 证据，3 道 three.js 题 Oracle 1.0 经 GitHub Actions 容器内实测）
harbor lint   harbor-tasks/threejs-block-stacker
harbor run    harbor-tasks/threejs-block-stacker --agent "mini-swe-agent" --model glm-5.4
# 或手动验证 Oracle / NOP：
docker build -t threejs_block_stacker harbor-tasks/threejs-block-stacker/environment
docker run --rm -v harbor-tasks/threejs-block-stacker/solution:/solution -v harbor-tasks/threejs-block-stacker/tests:/tests threejs_block_stacker bash -c "bash /solution/solve.sh && bash /tests/test.sh"
```
