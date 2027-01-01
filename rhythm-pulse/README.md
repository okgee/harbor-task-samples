# Rhythm Pulse — 四轨下落式节奏游戏网页游戏（Visual Coding · 节奏类 · 中等）

一个零依赖的 Canvas 2D 节奏游戏：四轨 D F J K、三张谱（easy 100 / normal 128 / hard 150 BPM，24 / 38 / 58 颗音符，含长条与四押）、Perfect ±25 / Great ±60 / Good ±110 ms 判定窗口、hold 头 / 尾 / 断三态、combo 每 10 颗 +0.1 封顶 2.0 的乘数、HP 100 起的 Miss −8 / Break −5 / Perfect +1、±150 ms 步进 5 ms 的输入校准。引擎是**固定步长 1/240 s** 的确定性模拟，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器把时间直接摆到任意一刻、按任意时刻按键——窗口边界、hold 断点、combo 阶梯都不靠人手打、不靠音频时钟。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/rhythm-pulse` |
| 难度 / 类别 | **medium**（订单档位）/ browser-game |
| 判分项 | **42** 项，PASS / 42 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **42/42 = 1.0**（确定性 `__step` 驱动，约 20 秒） |
| **starter（什么都不做）** | **0**（门：初始状态 + 在精确时刻按第一颗必须是 Perfect 300——starter 的 `press` / `judgeWindow` / `applyJudge` 是空的） |
| 不变量测试 | **18/18**（40 种子 × 120 s 随机脚本 × 3 谱全程不变量、30 种子确定性、13 项规则级） |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **0/3**（三次全部 `finish_reason: length`，reasoning 6–7.5k 吃掉 12k 预算——输出截断非正确性）· glm-4.7 **0/3**（0.976 · 0.976 · 0.881：29 = over 后继续判音符；-3 另有 ghost 返回 `null` 而非 `'ghost'`、`set.time` 长跳后延迟罚的 hold 不罚）— 见 `attempts/NOTES.md`。验证器四处夹具修正（22/28 松开时机、25 检查时刻与 upcoming 依赖、14 死代码）均在 FMA 期间由失败引擎反推、对照 brief 后修正，规则文本未改；§3 补写了 press/release 返回形状（ghost 字符串） |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53207417074，2027-01-01T22:19Z；首轮 run 53206633155 检查点 38 像素探针因缩放取整落在 4 px 判定线外得 0.976，改为接收器间隙 5×5 最亮像素探针后重跑 1.0；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R12 / V1–V4（含三张谱面表）→ 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话。**只写玩家 / QA 能看到的现象，不写实现** |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `notes/*.png` 12 张（4 tap + 4 hold 条 + 4 端帽）、`receptors/*.png` 4 张、`judges/*.png` 4 张、`tiles/beats.png`、`preview.png` 整局预览。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 36 条 / 定量 6 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 36 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate）
instruction.md         给 solver 的任务说明（R1–R12 要点表 + 42 检查点表 + 难度在哪）
brief.md               原始需求（客户视角，两轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                22 张 PNG（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright + Chromium（验证器镜像）
  app/                 starter（engine.js 七处 TODO；main.js / index.html 与 app/ 相同）
solution/
  engine.oracle.js     app/engine.js 的 ORACLE 头版本（sync_oracle.py 派生，Node 可 require）
  solve.sh             把 oracle 写进 /workspace/app/engine.js
tests/
  test.sh              Harbor 入口：内嵌 Python 验证器，读 $WS / $LOGS，写 reward.txt
  test_browser.py      同一份验证器（本机调试；--oracle 验 app/）
  test-invariants.cjs  Node 不变量（无需浏览器）
tools/
  gen_assets.py        生成 assets/（--check 校验 SHA-256）
  audit_assets.py      像素探针审计 + 生成视觉读回用的 contact sheet（tests/_out/）
  sync_oracle.py       从 app/engine.js 派生 oracle + solve.sh（--check 校验三份一致 + 表逐行一致）
  build_test_sh.py     从 tests/test_browser.py 重建 tests/test.sh（改验证器后必跑；--check 校验一致）
  smoke_node.cjs       引擎冒烟（29 项）
  fma_rhythm.py        前沿模型 3×3（--replay 重建 attempts/README.md）
attempts/              FMA 原始响应 + 判分 + README.md（replay 生成）+ NOTES.md（归因与夹具修正记录）
docs/playtest-rubric.md
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080     # 然后打开 http://localhost:8080/?chart=hard

# Harbor：agent 在 /workspace/app/engine.js 里实现七处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt

# oracle 1.0：直接判参考成品
python tests/test_browser.py --oracle    # → 42/42, reward 1.0

# 不变量 18/18（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs

# 不变量对 starter 应 FAIL（9 项）
ENGINE=environment/app/engine.js node tests/test-invariants.cjs

# 三份引擎副本一致 + 素材可复现 + 素材像素审计
python tools/sync_oracle.py --check && python tools/gen_assets.py --check && python tools/audit_assets.py
```

## 验证器怎么判（42 项）

无头 Chromium 真实加载 `index.html`（`file://`，无网络），**只用 `__step(dt, inputs)`** 驱动。每个检查点的期望值都由验证器**自己的**表 `V_*` 算（窗口 / 分数 / HP / BPM / 谱面），从不读引擎。`set.time / set.hp / set.offset` 钩子用来摆出精确时刻：

| 段 | 检查点 | 怎么判 |
|---|---|---|
| 门 | 00–02 | 无报错、四个钩子齐全、无外部 URL、初始 `ready` / normal / t −2 / hp 100 / 38 颗；**t = 0 精确按 lane 0 必须 perfect + 300**（starter 0 分） |
| 窗口 | 03–09b | +0 / +40 / −100 → perfect / great / good；+120 先 miss 再 ghost；+115 无 tick → ghost；**边界 25 perfect · 30.5 great**；分数 300 / 200 |
| 校准 | 10–13 | +50 后在 +50 按 perfect delta 0；−30；snap 5 ms + clamp ±150；+150 后在 0 按 → ghost |
| 按键 | 14–17 | 最近未判定音符优先（nid 5）；`already-down` / `not-down` / `bad-lane`；同拍双押各自 perfect |
| combo | 18–21 | 8 颗 2400 ×1.0；两条 hold 后 combo 12 ×1.1 = 2400 + 300 + 3×330；第 13 颗 330；7 miss → combo 0、hp 50 + 13 − 56 = 7 |
| hold | 22–28 | 头尾 perfect / 半程 break（combo 0、hp −5 相对、无尾分）/ 过尾自动 perfect / 没按 → 头尾 miss 但 `counts.miss` +1 / 尾前 100 ms → good / hp 3 break → over / offset 偏移尾 |
| HP / 终局 | 29–31 | 13 miss → over 后不判；perfect 回血 97 → 98；easy 全打 → clear |
| 流程 | 32–35 | pause 冻结；restart；选 hard；确定性 |
| 真实输入 / 像素 | 36–40 | **真实键盘** Enter + D；**真实按键** `[` `]`；判定线 + 四接收器色相；HP 条绿 + 分数已绘；无报错 |

## 难度在哪

中等（订单档位）。每条规则都不难，难点在**固定步长下的边界与三态**：±25 ms 在 1/240 s 下是不是整数 tick（07）；`stepNotes` 推进 `next` 指针时若把「已过窗但未判」的音符也推过去，它就永远不会 miss（06 / 21）；hold 头 / 尾 / 断三个终态 + 「没按的 hold 只罚一次」（22–25）；乘数取判定**后**的 combo，第 10 颗本身按 ×1.1 算（19 / 20）；offset 同时作用于头与尾（10 / 28）；`set.time` 长跳后 `over` 状态不能再判（29）。

**这些细节 brief / instruction 里只有现象描述**（「+25 是 Perfect、+30.5 是 Great」「长条松在一半是 Break、combo 归零」「长条没按只算一次 miss」），实现要 solver 自己推。

## 素材与代码来源

全部 PNG 由 `tools/gen_assets.py` 用纯 Python PNG 编码器生成（无 Pillow、无下载），色值与 `app/main.js` 的调色板同源；逐文件 SHA-256 在 `ASSETS-LICENSE.md`，`--check` 逐字节复现；`tools/audit_assets.py` 像素探针 0 fail。代码 Apache-2.0，素材 CC0，无第三方字体 / 音频 / 库（Web Audio 合成 click 仅作输出）。详见 `PROVENANCE.md`。

## 实测（本机，2026-01-02）

| 量 | 值 |
|---|---|
| oracle（`solution/solve.sh` 后） | 42 / 42，reward 1.0，约 20 s |
| starter（未改） | fail-closed，reward 0；invariants 9 passed / 9 failed |
| invariants（oracle） | 18 / 18 |
| smoke（oracle） | 29 / 29 |
| 素材审计 | 22/22 像素探针 0 fail（RGBA / 尺寸 / 轨色 / 透明度 / 圆角 / preview 背景色·轨底色·接收器填充·判定线叠序·hold 头·端帽全部按 `main.js` 几何重算）；视觉读回：首轮发现 preview 时间 t=2.0 已过 beat 4 125 ms 导致「头已过线却画成按住」的不自洽 → 改为 t = beat 4 整拍重生成 → 复读确认头在判定线上、lane 3 同线双押、四轨等宽 100 px、22 张 tile 颜色顺序全对、无裁切 |
| 前沿模型 ×3 | glm-5.4 **3/3** · glm-5.3 **0/3**（三次全部 `finish_reason: length`，reasoning 6–7.5k 吃掉 12k 预算——输出截断非正确性）· glm-4.7 **0/3**（0.976 · 0.976 · 0.881：29 = over 后继续判音符；-3 另有 ghost 返回 `null` 而非 `'ghost'`、`set.time` 长跳后延迟罚的 hold 不罚）— 见 `attempts/NOTES.md`。验证器四处夹具修正（22/28 松开时机、25 检查时刻与 upcoming 依赖、14 死代码）均在 FMA 期间由失败引擎反推、对照 brief 后修正，规则文本未改；§3 补写了 press/release 返回形状（ghost 字符串） |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53207417074，2027-01-01T22:19Z；首轮 run 53206633155 检查点 38 像素探针因缩放取整落在 4 px 判定线外得 0.976，改为接收器间隙 5×5 最亮像素探针后重跑 1.0；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |
