# Garden Duel — 1v1 卡牌对战网页游戏（Visual Coding · 卡牌类 · 中等）

一个零依赖的 Canvas 2D 卡牌对战：14 张卡（8 单位 + 6 法术）、30 张牌库、嘲讽 / 冲锋 / 亡语三种关键词、四类法术目标、法力阶梯、疲劳递增、手牌上限、确定性优先级 AI（会算斩杀、解大件、治疗、遵守嘲讽）。引擎是同步动作驱动，暴露 `window.__act(action)` / `__game_state()` 让验证器按脚本复现整局，并提供 `give` / `summon` / `set` QA 钩子把指定的牌塞进手、把指定的单位摆上场——亡语级联与嘲讽测试不靠洗牌运气。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/card-duel` |
| 难度 / 类别 | **medium**（订单档位）/ browser-game |
| 判分项 | **35** 项，PASS / 35 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **35/35 = 1.0**（确定性 `__act` 驱动，约 9 秒） |
| **starter（什么都不做）** | **0**（门：初始状态 + 给一张 1 费单位能打上场——starter 的 `startTurn` / `drawCards` 是空的） |
| 不变量测试 | **19/19**（60 种子 × 随机合法动作全程不变量、60 种子确定性、30 种子 AI 被动局、200 种子牌库组成、法力阶梯、表形状） |
| 前沿模型 3 次 | glm-5.4 **2/3**（第 3 次 drawCards 未实例化卡片 → 页面崩溃 fail-closed）· glm-5.3 **2/3**（第 3 次冲锋单位 attacksLeft 漏设 → 08 失败 0.971）· glm-4.7 **3/3** — 见 `attempts/README.md`。两次失败均为真实实现错误（非规格歧义），同一检查点在其余 7 次通过 — 见 `attempts/README.md` |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R24 / V1–V4（含卡牌表）→ 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话。**只写玩家 / QA 能看到的现象，不写实现** |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `cards/*.png` 14 张、`heroes/*.png` 2 张、`tiles/felt.png`、`preview.png` 整局预览。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 35 条 / 定量 5 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 38 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate）
instruction.md         给 solver 的任务说明（R1–R24 要点表 + 35 检查点表 + 难度在哪）
brief.md               原始需求（客户视角，两轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                18 张 PNG（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright + Chromium（验证器镜像）
  app/                 starter（engine.js 十四处 TODO；main.js / index.html 与 app/ 相同）
solution/
  engine.oracle.js     app/engine.js 的 ORACLE 头版本（sync_oracle.py 派生，Node 可 require）
  solve.sh             把 oracle 写进 /workspace/app/engine.js
tests/
  test.sh              Harbor 入口：内嵌 Python 验证器，读 $WS / $LOGS，写 reward.txt
  test_browser.py      同一份验证器（本机调试；--oracle 验 app/）
  test-invariants.cjs  Node 不变量（无需浏览器）
tools/
  gen_assets.py        生成 assets/（--check 校验 SHA-256）
  sync_oracle.py       从 app/engine.js 派生 oracle + solve.sh（--check 校验三份一致 + CARDS 表逐行一致）
  smoke_node.cjs       引擎冒烟（52 项）
  fma_duel.py          前沿模型 3×3（--replay 重建 attempts/README.md）
attempts/              FMA 原始响应 + 判分
docs/playtest-rubric.md
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080     # 然后打开 http://localhost:8080/?seed=20260102

# Harbor：agent 在 /workspace/app/engine.js 里实现十四处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt

# oracle 1.0：直接判参考成品
python tests/test_browser.py --oracle    # → 35/35, reward 1.0

# 不变量 19/19（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs

# 不变量对 starter 应 FAIL（6 项）
ENGINE=environment/app/engine.js node tests/test-invariants.cjs

# 三份引擎副本一致 + 素材可复现
python tools/sync_oracle.py --check && python tools/gen_assets.py --check
```

## 验证器怎么判（35 项）

无头 Chromium 真实加载 `index.html`（`file://`，无网络），**只用 `__act(action)`** 驱动。每个检查点的期望值都由验证器**自己的**卡表 `V_CARDS` 算（费用 / 攻 / 血 / 法术效果），从不读引擎。QA 钩子用来摆出精确局面：

| 段 | 检查点 | 怎么判 |
|---|---|---|
| 门 | — | 无报错、钩子齐全、无外部 URL、初始 30/30、5 张对 4 张、1/1 对 0/0、`turn 1`；**给 Sprout + 10 法力后必须打上场并 sleeping**（starter 0 分） |
| 召唤 / 回合 | 02–04 | sleeping → `sleeping`；过回合（AI 清手牌）后醒、`attacksLeft 1`、2/2、AI 走了 1 回合 |
| 战斗 | 05–12 | 打英雄扣攻 / 一次攻击 `no-attacks` / 不打自己；冲锋；**同时结算**（1/2 撞 2/3 双伤、蜜蜂撞嘲讽双死）；嘲讽三条 |
| 拒绝码 | 13–16 | `board-full` / `no-mana` / `not-in-hand` / `need-target`（每个前 `clearHand` + `set mana`，避开手牌上限与法力污染） |
| 法术 | 17–25 | 伤害（杀 3 血 / 打脸）、治疗（拒敌 / 20→24）、增益（+2/+2 / 拒英雄）、抽牌（拒目标 / 抽 1 / 抽 2） |
| 亡语 | 26–28 | Seed Pod 炸全场 + 级联、Wisp Mother 抽牌、Rose Knight 打脸（先 Spark 不死再 Lightning 杀死） |
| 终局 / 上限 / 疲劳 | 29–31 | `won` + 拒 end；第 11 张 burn；疲劳 1,2,3 |
| 确定性 / 真实输入 / 像素 | 32–35 | 同 seed 同动作相同；**真实鼠标**点 End turn（按 `getBoundingClientRect` 缩放）+ **真实按键** R；截图像素（英雄面板绿 / 毡布绿 / 手牌非背景） |

## 难度在哪

中等（订单档位）。每条规则都不难，难点在**顺序与一致性**：伤害要同时结算——attacker 先死就不还手是错的（09 / 12）；亡语走队列且不能重复触发（26 / 27）；嘲讽判定在目标存在之后、攻击次数之前（10 / 11 / 16 错误码优先级各不相同）；召唤失调要与 `attacksLeft` 对齐（`summon` 钩子摆的 ready 单位在 09 / 10 要能动）；法力 / 疲劳 / 手牌 burn 三者依赖精确的回合开始顺序（04 / 30 / 31）；AI 必须确定性且经同一套 `play()` / `attack()`（32 / 04）。

**这些细节 brief / instruction 里只有现象描述**（「1 血蜜蜂撞 2 攻单位两边都死」「有嘲讽就不能打脸」「Seed Pod 炸死 Wisp Mother 对面要抽牌」），实现要 solver 自己推。

## 素材与代码来源

全部 PNG 由 `tools/gen_assets.py` 用纯 Python PNG 编码器生成（无 Pillow、无下载），色值与 `app/main.js` 的调色板同源；逐文件 SHA-256 在 `ASSETS-LICENSE.md`，`--check` 逐字节复现。卡牌数字用 5×7 像素字体，不依赖系统字体。代码 Apache-2.0，素材 CC0，无第三方字体 / 音频 / 库。详见 `PROVENANCE.md`。

## 实测（本机，2026-01-02）

| 量 | 值 |
|---|---|
| oracle（`solution/solve.sh` 后） | 35 / 35，reward 1.0，约 9 s |
| starter（未改） | fail-closed，reward 0；invariants 13 passed / 6 failed |
| invariants（oracle） | 19 / 19 |
| 素材审计 | 18/18：像素探针确认背景 `#1b2430` / 毡布绿 / 英雄面板绿红 / 手牌非背景；视觉读回 14 张费用宝石（1,2,2,3,2,3,4 / 5,1,3,2,2,1,3）与 8 张单位攻/命（1/2、2/3、3/1、2/5、0/3、2/2、4/4、4/6）**全部与卡表一致**；preview 布局 / 4 单位 / 5 手牌 / 红按钮均正确；两张辨识度差的卡（Thornling / Rose Knight）重绘后复读通过 |
| 前沿模型 ×3 | glm-5.4 **2/3** · glm-5.3 **2/3** · glm-4.7 **3/3**（9 次：7 次 1.0、1 次 0.971、1 次 fail-closed；失败归因见 `attempts/README.md`） |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53197248373，2027-01-01T20:56Z；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |
