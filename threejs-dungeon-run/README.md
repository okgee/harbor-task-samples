# Three.js 地牢逃亡（浏览器游戏）

> Harbor 格式任务目录 `harbor-tasks/threejs-dungeon-run` · 镜像 `python:3.12-slim` + playwright 1.49.1 + chromium · `no-network` · 离线可判分

实现 2 关迷宫完整玩法：计时、轴分离 AABB 碰撞、金币/钥匙/锁门/尖刺/时间水晶、出口切关、重开；`__step(dt,keys)`/`__AUTOPILOT` 确定性驱动接口。

| 项 | 值 |
|---|---|
| `name` | `brix/threejs-dungeon-run` |
| 难度 / 类别 | hard / browser-game |
| 标签 | `three.js` `browser-game` `gameplay` `collision` `tile-grid` `state-machine` `runtime-state-interface` `playwright` |
| Agent 超时 | 1800s · Verifier 300s |
| 判分项 | **16** 项，PASS / 总项 = reward |
| Oracle | **1.0** |
| NOP（不做） | 0.25 |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **2/3** |

## 目录结构

```
harbor-tasks/threejs-dungeon-run/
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

| # | 规则 |
|---|---|
| 1 | 接口契约：字段/类型齐全，`status=playing`、`level=1`、`runs=0`，无页面报错 |
| 2 | 玩家出生在 `P` tile 中心，`coinsTotal` = 第 1 关金币数 |
| 3 | 按住真实方向键 0.35 s，玩家沿起点开放侧移动 > 0.3 |
| 4 | 真实 `KeyR`：回第 1 关起点、`runs+1` |
| 5 | `__AUTOPILOT` 后 400 ms 真实时间，`timeLeft` 不变 |
| 6 | 同时按 `KeyD`+`KeyS` 与只按一个键，相同时间内位移相同（斜向归一化，不是 √2 倍） |
| 7 | 朝墙推 1.5 s 不进入墙 tile，`insideWall=false` |
| 8 | 不拿钥匙沿通往出口的路线走：在门前被挡住（`doorsOpen=0`、`keys=0`、不在 E） |
| 9 | 走到 K：`keys=1` |
| 10 | 拿钥匙推向 D：`doorsOpen+1`、`keys=0` |
| 11 | 走到 C：`coins=1`、`score=10` |
| 12 | 计时递减；耗尽 → `lost/time_up` |
| 13 | 踩尖刺 → `lost/spike` |
| 14 | 完整通关第 1 关（钥匙→门→出口）进入第 2 关，`status` 仍为 `playing` |
| 15 | 通关第 2 关 → `won/complete`，`score>0` |
| 16 | 胜利后 `KeyR` → 第 1 关、`score=0`、`runs+1` |

## 前沿模型自测（FMA）

三次独立运行（temperature 0.7，全部 no-thinking）。完整原始记录见仓库根 `FMA.md` / `FMA-hard.md` / `run-evidence-*/`。

验证器真实键盘事件 + 自动试玩通关；v2 验证器补「斜向速度归一化」检查消除盲点。

## 本地运行

```bash
# 需 Harbor CLI + Docker（本仓库 17 题已用 Harbor v0.32.0 实测 lint 零告警；5 道终端题另有 Docker 29 run 证据，3 道 three.js 题 Oracle 1.0 经 GitHub Actions 容器内实测）
harbor lint   harbor-tasks/threejs-dungeon-run
harbor run    harbor-tasks/threejs-dungeon-run --agent "mini-swe-agent" --model glm-5.4
# 或手动验证 Oracle / NOP：
docker build -t threejs_dungeon_run harbor-tasks/threejs-dungeon-run/environment
docker run --rm -v harbor-tasks/threejs-dungeon-run/solution:/solution -v harbor-tasks/threejs-dungeon-run/tests:/tests threejs_dungeon_run bash -c "bash /solution/solve.sh && bash /tests/test.sh"
```
