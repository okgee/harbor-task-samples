# Three.js 房间布局编辑器

> Harbor 格式任务目录 `harbor-tasks/threejs-room-layout` · 镜像 `python:3.12-slim` + playwright 1.49.1 + chromium · `no-network` · 离线可判分

按 5 条有序自然语言指令摆放家具：贴墙几何、邻近定位、朝向，AABB 冲突时跳过该条；暴露状态接口。

| 项 | 值 |
|---|---|
| `name` | `eastbridge/threejs-room-layout` |
| 难度 / 类别 | medium / web-3d |
| 标签 | `three.js` `browser` `spatial-reasoning` `collision` `instruction-following` `playwright` |
| Agent 超时 | 900s · Verifier 120s |
| 判分项 | **12** 项，PASS / 总项 = reward |
| Oracle | **1.0** |
| NOP（不做） | 0.167 |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **2/3** · glm-4.7 **1/3** |

## 目录结构

```
harbor-tasks/threejs-room-layout/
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
| 1 | `interface contract: ok:true, objects is a list, skipped is a list` |
| 2 | `fixed furniture contract: 3 present, untouched, rotation 0, no page errors` |
| 3 | `desk at expected position, rotation.y per face table, size matches` |
| 4 | `chair at expected position/rotation/size` |
| 5 | `shelf at expected position/rotation/size` |
| 6 | `sofa at expected position/rotation/size` |
| 7 | `skipped == ["i4"]` |
| 8 | `no extra objects (ids exactly fixed+placed)` |
| 9 | `all placed objects pairwise non-overlapping` |
| 10 | `all placed objects inside the room (exactly 4 placed)` |
| 11 | `every object y == h/2 (resting on floor)` |
| 12 | `all rotations are x=0,z=0 (upright)` |

## 前沿模型自测（FMA）

三次独立运行（temperature 0.7，全部 no-thinking）。完整原始记录见仓库根 `FMA.md` / `FMA-hard.md` / `run-evidence-*/`。

指令含「跳过」分支，考察 instruction-following 与几何推理并重。

## 本地运行

```bash
# 需 Harbor CLI + Docker（本仓库 17 题已用 Harbor v0.32.0 实测 lint 零告警；5 道终端题另有 Docker 29 run 证据，3 道 three.js 题 Oracle 1.0 经 GitHub Actions 容器内实测）
harbor lint   harbor-tasks/threejs-room-layout
harbor run    harbor-tasks/threejs-room-layout --agent "mini-swe-agent" --model glm-5.4
# 或手动验证 Oracle / NOP：
docker build -t threejs_room_layout harbor-tasks/threejs-room-layout/environment
docker run --rm -v harbor-tasks/threejs-room-layout/solution:/solution -v harbor-tasks/threejs-room-layout/tests:/tests threejs_room_layout bash -c "bash /solution/solve.sh && bash /tests/test.sh"
```
