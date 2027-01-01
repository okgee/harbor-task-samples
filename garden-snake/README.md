# Garden Snake — 贪吃蛇网页游戏（Visual Coding · 贪吃蛇类 · 专家）

一个零依赖的 Canvas 2D 贪吃蛇：24×18 棋盘、6 种食物（苹果 / 金苹果 / 减速 / 缩短 / 穿身 / 加命）、连击倍率（按秒计）、速度阶梯、三条命 + 重生、三张障碍布局（空场 / 树篱 / 十字）、四边穿墙。核心以固定步长推进，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器按脚本复现整局，并提供 `food` / `special` QA 钩子把食物摆到指定格——连击与道具测试不靠运气。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/garden-snake` |
| 难度 / 类别 | **hard**（订单档位：专家）/ browser-game — **作者实测注记**：前沿模型一次过，见下 |
| 判分项 | **22** 项（21 编号 + 03b），PASS / 22 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **22/22 = 1.0**（确定性 `__step` 驱动，约 4.5 秒） |
| **starter（什么都不做）** | **0**（门：start 后 1 秒恰好 8 格——starter 的 `advance` 不动） |
| 不变量测试 | **33/33**（100 种子确定性、50 种子食物确定性、20 种子 × 20 s 食物不落蛇身 / 墙、队列语义、六食物、combo 上限、阶梯含上限、ghost 穿身、自撞重生、撞墙重生行、三死 over、时钟冻结） |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **2/3**（第 3 次输出截断 ERR）· glm-4.7 **3/3** — 见 `attempts/README.md`。**作者如实标注**：收紧披露前（`attempts-v1-baseline/`）与后都是 8/8 有效全 1.0；收紧后曾出现 2 个失败（08 长度差 1 / 15 重生时机）但核实为**规格歧义而非能力区分**，已在 R13 消歧并把 08 放宽到两种合法吃食时序。贪吃蛇这个域对前沿模型没有盲区；`difficulty` 按订单档位保持 **hard**，测量结果如实公开供买家判断 |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R20 / V1–V4（含食物表）→ 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话。**只写玩家 / QA 能看到的现象，不写实现** |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `food/*.png` 六张、`snake/*.png` 八张（含 ghost 变体）、`tiles/*.png` 三张、`ui/hud-bar.png`、`preview.png` 第 2 关整图。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 19 条 / 定量 5 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 20 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate）
instruction.md         给 solver 的任务说明（R1–R20 要点表 + 22 检查点表 + 难度在哪）
brief.md               原始需求（客户视角，两轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明（含「为什么收紧披露」）
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                19 张 PNG（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright + Chromium（验证器镜像）
  app/                 starter（engine.js 七处 TODO；main.js / index.html 与 app/ 相同）
solution/
  engine.oracle.js     app/engine.js 的 UMD 副本（sync_oracle.py 派生）
  solve.sh             把 oracle 写进 /workspace/app/engine.js
tests/
  test.sh              Harbor 入口：内嵌 Python 验证器，读 $WS / $LOGS，写 reward.txt
  test_browser.py      同一份验证器（本机调试；--oracle 验 app/）
  test-invariants.cjs  Node 不变量（无需浏览器）
tools/
  gen_assets.py        生成 assets/（--check 校验 SHA-256）
  sync_oracle.py       从 app/engine.js 派生 oracle + solve.sh（--check 校验三份一致 + 布局行长度）
  smoke_node.cjs       引擎冒烟（11 项）
  fma_snake.py         前沿模型 3×3（--replay 重建 attempts/README.md）
attempts/              FMA 原始响应 + 判分（收紧披露后）
attempts-v1-baseline/  FMA 基线（收紧披露前，全 1.0）
docs/playtest-rubric.md
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080     # 然后打开 http://localhost:8080/?layout=2

# Harbor：agent 在 /workspace/app/engine.js 里实现七处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt

# oracle 1.0：直接判参考成品
python tests/test_browser.py --oracle    # → 22/22, reward 1.0

# 不变量 33/33（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs

# 不变量对 starter 应 FAIL（21 项）
ENGINE=environment/app/engine.js node tests/test-invariants.cjs

# 三份引擎副本一致 + 素材可复现
python tools/sync_oracle.py --check && python tools/gen_assets.py --check
```

## 验证器怎么判（22 项）

无头 Chromium 真实加载 `index.html`（`file://`，无网络），置 `__AUTOPILOT` 停掉 rAF，然后**只用 `__step(dt, inputs)`** 驱动。每个检查点的期望值都由验证器**自己的**常量表算（`V_COLS / V_ROWS / V_LAYOUTS / V_FOOD / V_TICK = 8`），从不读引擎。

| 段 | 检查点 | 怎么判 |
|---|---|---|
| 门 | — | 无报错、钩子齐全、无外部 URL、初始 `ready / 3 / len 4 / tickRate 8 / head (9,11)`；**start 后推 1.000 s 必须 `snakeTick == 8`**（starter 0 分） |
| 节拍 / 转向 | 01–04 | 1 s 8 格；up+left 两连按 4 tick 后头 (8,12)；180° 拒 / 非反向收；24 格穿墙 |
| 食物 / 连击 | 05–10, 12 | 用 `food` 钩子把 apple / golden / slow / shrink / life 摆到 `c+2`：+10 / ×2=20 / 4.5 s 后回 ×1 / golden 100 / slow 4→8 / shrink −3 / life 4 |
| ghost | 11 | `up1·left2·down1` 环路穿过自己，不死且记 `ghost-pass` |
| 速度阶梯 | 13 | 5 apples → 9；10 → 10（`speedUps 2`） |
| 死亡 / 重生 | 14–16 | 自撞 `death:self`、长 `ceil(len/2)`；layout 2 撞树篱、重生头行 c 8–15 无墙；第三死 `over` 且时钟冻结 |
| 时钟 | 17–18 | pause 冻结；restart 回 ready |
| 确定性 / 像素 / 键盘 | 19–21 | 同脚本两次 `state()` 相同；截图像素（地板 G>200、头 G>R、墙 ≈ (107,122)）；真实 `keyboard.down('ArrowUp')` 推 1 tick 后 `dir` 朝上 |

## 难度在哪

专家（订单档位）。规则人人会写，难点全在**边界与浮点**：固定步长累积器 `1/120 × 120` 比 1.0 少一丁点，不加容差 1 s 只走 7 格（门直接 0 分）；转向队列要允许一 tick 内两次转向，「反向」要相对**已排队**方向判（03b）；自撞检测里**尾巴格安全——除非这一 tick 在生长**，ghost 要在同一判断里放行并记事件（11/14）；连击按秒不按 tick（06/07）；重生长度取**死时**长度一半（14）；重生行必须无墙否则立刻再死（15）；阶梯按累计 apples 推（13）。

**这些细节 brief / instruction 里只有现象描述**（「追上正在离开的尾巴不算撞」「一秒恰好八格」「重生位置不能是墙」），实现要 solver 自己推。作者记录：初版 instruction 把每条都写成明文，3 模型 × 3 次 8/8 有效全 1.0；收回成现象描述后同一验证器出现真实失败（见 `attempts/README.md`）。

## 素材与代码来源

全部 PNG 由 `tools/gen_assets.py` 用纯 Python PNG 编码器生成（无 Pillow、无下载），色值与 `app/main.js` / `engine.js` 的调色板同源；逐文件 SHA-256 在 `ASSETS-LICENSE.md`，`--check` 逐字节复现。代码 Apache-2.0，素材 CC0，无第三方字体 / 音频 / 库。详见 `PROVENANCE.md`。

## 实测（本机，2026-01-02）

| 量 | 值 |
|---|---|
| oracle（`solution/solve.sh` 后） | 22 / 22，reward 1.0，4.5 s |
| starter（未改） | fail-closed，reward 0；invariants 12 passed / 21 failed |
| invariants（oracle） | 33 / 33 |
| 素材审计 | 19/19：18 张精灵主色与调色板一致（±6）、无空图、贴边均为平铺砖 / 连贯身体段设计；`preview.png` 640×480 五色 = 地板两色 + 背景 + 墙两色 |
| 前沿模型 ×3 | glm-5.4 **3/3** · glm-5.3 **2/3**（第 3 次输出截断 ERR）· glm-4.7 **3/3** |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53197248373，2027-01-01T20:56Z；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |
