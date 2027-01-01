# Ridge Watch — 固定路径塔防网页游戏（Visual Coding · 塔防 · 专家）

一个零依赖的 Canvas 2D 塔防：16×10 蛇形车道（84 格）、4 种机制不同的塔、5 种敌人（含护甲）、12 波波次表、3 级升级 / 出售经济、暂停 / 倍速、可赢可输。核心以固定步长推进，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器按脚本复现整局。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/ridge-watch` |
| 难度 / 类别 | **hard**（订单档位：专家）/ browser-game |
| 判分项 | **22** 项，PASS / 22 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **22/22 = 1.0** |
| **starter（什么都不做）** | **0**（门：第一座塔建不起来） |
| 不变量测试 | **16/16**（200 种子 × 40 s 确定性、50 种子 × 12 波无软锁、护甲下限、赏金入账、漏出判负） |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **2/3**（第 3 次输出带 ```js 围栏未被提取 → 页面加载超时）· glm-4.7 **1/3**（两次 0.955：检查 11 刷怪时序——组首未在下一 tick 出现）— 见 `attempts/README.md` |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R20 / V1–V4（含波次表）→ 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话 |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `towers/*.png` 四塔 × 3 级、`enemies/*.png` 五敌、`tiles/*.png` 草地 / 车道 / 入口 / 出口、`ui/*.png` 子弹 / HUD / 射程环、`preview.png` 整场 mock。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版的 oracle 在 `solution/solve.sh`（把同一引擎以 UMD 形式写入 starter） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 17 条 / 定量 5 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 20 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate）
instruction.md         给 solver 的任务说明（R1–R20 要点表 + 22 检查点表）
brief.md               原始需求（客户视角，两轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                26 张 PNG（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright 1.49.1 + Chromium（验证器镜像）
  app/                 starter（engine.js 七处 TODO；main.js / index.html 与 app/ 相同）
solution/
  solve.sh             oracle：把 engine.oracle.js 写入 $WS/app/
  engine.oracle.js
tests/
  test.sh              Harbor 入口（内嵌 Python 验证器，读 $WS / $LOGS）
  test_browser.py      同一验证器的本机版（--oracle / WS=...）
  test-invariants.cjs  Node 不变量测试（无浏览器）
tools/
  gen_assets.py        素材生成器（纯 Python PNG 编码）
  fma_ridge.py         前沿模型 3×3 跑批 + attempts/README.md 汇总
docs/playtest-rubric.md
attempts/              9 次前沿模型尝试（response / engine.js / verifier 输出）
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080      # 然后打开 http://localhost:8080/?wave=1

# Harbor：agent 在 /workspace/app/engine.js 里实现七处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt
bash tests/test.sh                     # WS 默认 /workspace，LOGS 默认 /logs/verifier

# oracle 1.0：把 oracle 写进一份 starter 副本再判
mkdir -p /tmp/ws && cp -r environment/app /tmp/ws/ && cp solution/engine.oracle.js /tmp/ws/app/engine.js
WS=/tmp/ws LOGS=/tmp/logs bash tests/test.sh        # → 22/22 checkpoints passed  reward 1.0

# NOP 0：未动的 starter
WS=$PWD/environment LOGS=/tmp/logs bash tests/test.sh   # → FAIL-CLOSED: cannot build the first tower

# 不变量 16/16（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs
# 不变量对 starter 应 FAIL（7 项）
node tests/test-invariants.cjs

# 素材可复现
python tools/gen_assets.py --check     # → 26 files checked
```

## 验证器怎么判（22 项）

| # | 检查 | 对应 |
|---|---|---|
| 门 | 页面加载 / 无外部 URL / 初始 build·220·20 / 车道 84 格一致 / **第一座塔可建**（验证器自己的表） | R1, R2 |
| 1 | 建 gun 扣 50 | R2 |
| 2 | 拒绝：车道 / 已占用 / 越界（原因字符串精确） | R2 |
| 3 | 拒绝后金不变 | R2 |
| 4–6 | 升级 35 / 70、伤害 9.6 / 15.36、射程 2.8、满级 `max-level` | R11 |
| 7 | 出售退 93（投入 155 × 0.6） | R12 |
| 8 | 四塔各可建且伤害 / 射程与表一致；金不足 `no-gold` | R1 |
| 9–10 | `start_wave` → spawning；再按拒绝 | R16 |
| 11 | 第 1 波 t=1.7 s 恰好 3 只已出 | R3 |
| 12–14 | cannon+frost 清第 1 波 0 漏；金 = 波前 + 20 + 36；wave 计数 | R9, R14 |
| 15 | 同脚本两次状态逐字节相同 | R19 |
| 16–17 | ×2 速度；暂停冻结 | R17 |
| 18 | `?wave=12` → wave 11、金 880 | R13 |
| 19 | 无塔打第 12 波 → lost、命 0 | R5, R15 |
| 20 | 满配守住第 12 波 → won | R6–R10, R14 |
| 21 | 像素：入口绿 / 出口红 / 车道沙 / 草地绿 | V3 |
| 22 | **真实鼠标**点击 (7,7) 建成塔 | R20 |

像素读数用 `page.screenshot()` + PIL，不用 `getImageData`（headless Chromium 对刚绘制的 GPU 帧返回全 0）。

## 难度在哪

专家。难点不在单条规则而在**顺序与边界**：`step()` 里刷怪 → 移动 → 索敌开火 → 子弹飞行 的顺序决定了同 tick 内「刚刷出的敌人会不会被打」「漏出的敌人还能不能被击杀」；tesla 连锁按「离上一只最近」而非「离塔最近」；cannon 溅射以**落点**为圆心；减速判 `time < slowUntil` 而不是改速度值；升级费用按**当前等级**算。验证器的 11、13、19、20 专门盯这几处。

## 素材与代码来源

全部由 `tools/gen_assets.py` 代码生成（纯 Python PNG 编码，无 Pillow、无下载），`--check` 逐字节复现。调色板与 `main.js` 的绘制表相同。字体为系统 `system-ui`，无字体文件。运行时零库；Playwright 1.49.1 只在验证器镜像里。代码 Apache-2.0，美术 CC0 1.0。详见 `PROVENANCE.md` / `ASSETS-LICENSE.md`。

## 实测（本机，2026-01-02）

| 构建 | 验证器 | 不变量 |
|---|---|---|
| oracle | **22/22 → 1.0** | **16/16** |
| starter | **fail-closed → 0** | 7 FAIL（预期） |
| 素材 | `--check` 26/26 OK | — |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53197248373，2027-01-01T20:56Z；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |

前沿模型 3×3：glm-5.4 1.0/1.0/1.0 · glm-5.3 1.0/1.0/ERR · glm-4.7 1.0/0.955/0.955。真实区分点：检查 11（R3 组首下一 tick 出现）和输出格式（整份文件一个 js 块）。
