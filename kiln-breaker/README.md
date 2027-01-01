# Kiln Breaker — 打砖块网页游戏（Visual Coding · 打砖块 · 专家）

一个零依赖的 Canvas 2D 打砖块：13×8 砖场、6 种砖（多次击打 / 不可破 / 炸弹 / 掉道具）、6 种道具（加宽 / 多球 / 减速 / 激光 / 火球 / 加命）、挡板切球（english）、速度阶梯、5 关布局、可赢可输。核心以固定步长推进，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器按脚本复现整局；引擎自带 autopilot 模式让验证器能在 30 秒内自动打完一关。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/kiln-breaker` |
| 难度 / 类别 | **hard**（订单档位：专家）/ browser-game |
| 判分项 | **26** 项，PASS / 26 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **26/26 = 1.0**（autopilot 批量推进，约 30 秒） |
| **starter（什么都不做）** | **0**（门：第一次 launch 球不向上 / 速度不是 260） |
| 不变量测试 | **31/31**（100 种子 × 20 s 确定性、30 种子 autopilot 确定性、挡板 english 三点、chip / 破 / armour / 爆炸、六道具、生命 / 过关、速度阶梯、autopilot 5 关不卡死） |
| 前沿模型 3 次 | glm-5.4 **2/3**（第 3 次 0.885：挡板 english 偏 8°）· glm-5.3 **3/3** · glm-4.7 **2/3**（第 2 次输出截断 ERR）— 见 `attempts/README.md` |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R20 / V1–V4（含砖型表 / 道具表）→ 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话 |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `bricks/*.png` 七张（6 砖型 + chip 态）、`powerups/*.png` 六胶囊、`paddle/*.png` 两挡板、`ball/*.png` 两球、`ui/*.png` 激光 + HUD、`preview.png` 第 1 关整图。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 15 条 / 定量 5 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 20 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate）
instruction.md         给 solver 的任务说明（R1–R20 要点表 + 26 检查点表）
brief.md               原始需求（客户视角，两轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                20 张 PNG（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright 1.49.1 + Chromium（验证器镜像）
  app/                 starter（engine.js 七处 TODO；main.js / index.html 与 app/ 相同）
solution/
  solve.sh             oracle：把 engine.oracle.js 写入 $WS/app/
  engine.oracle.js     UMD 包装（由 tools/sync_oracle.py 从 app/engine.js 派生）
tests/
  test.sh              Harbor 入口（内嵌 Python 验证器，读 $WS / $LOGS）
  test_browser.py      同一验证器的本机版（--oracle / WS=...）
  test-invariants.cjs  Node 不变量测试（无浏览器）
tools/
  gen_assets.py        素材生成器（纯 Python PNG 编码）
  sync_oracle.py       app/engine.js → solution/engine.oracle.js + solve.sh（防三份副本漂移）
  fma_kiln.py          前沿模型 3×3 跑批 + attempts/README.md 汇总
  smoke_node.cjs       引擎 Node 冒烟（starter 骨架可加载 + 常量表）
  smoke_oracle.cjs     oracle autopilot 104 s 打完第 1 关
docs/playtest-rubric.md
attempts/              9 次前沿模型尝试（response / engine.js / verifier 输出）
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080      # 然后打开 http://localhost:8080/?level=1

# Harbor：agent 在 /workspace/app/engine.js 里实现七处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt
bash tests/test.sh                     # WS 默认 /workspace，LOGS 默认 /logs/verifier

# oracle 1.0：把 oracle 写进一份 starter 副本再判
mkdir -p /tmp/ws && cp -r environment/app /tmp/ws/ && WS=/tmp/ws bash solution/solve.sh
WS=/tmp/ws LOGS=/tmp/logs bash tests/test.sh        # → 26/26 checkpoints passed  reward 1.0

# NOP 0：未动的 starter
WS=$PWD/environment LOGS=/tmp/logs bash tests/test.sh   # → FAIL-CLOSED: launch did not produce an upward ball at 260

# 不变量 31/31（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs
# 不变量对 starter 应 FAIL（22 项）
node tests/test-invariants.cjs

# 三份引擎副本一致 + 素材可复现
python tools/sync_oracle.py --check     # → OK engine.oracle.js / solve.sh / LEVELS 40 rows
python tools/gen_assets.py --check      # → 20 files, all match
```

## 验证器怎么判（26 项）

| # | 检查 | 对应 |
|---|---|---|
| 门 | 页面加载 / 无外部 URL / 钩子齐全 / 第 1 关 52 块 / **第一次 launch 球向上且 = 260 px/s**（验证器自己的常量） | R2, R3 |
| 01–02 | launch → playing；同 seed 两次 launch 向量相同 | R3, R19 |
| 03 | autopilot 飞 2 s 速度恒 260 | R4, R10 |
| 04 | 左墙反弹 | R5 |
| 05–06 | 挡板 english：中心 −90°、右缘 −30° | R6 |
| 07–08b | autopilot 打 1 关破 ≥10 块、`score` = 破砖分之和；chip 态存在；已破砖 hp = 0 | R7–R9 |
| 09 | armour 全活 | R2, R8 |
| 10–15 | wide 130 / life 4 / multi 3 球 / slow 156 / 计时器倒计时 / wide 12 s 复位 | R11, R12 |
| 16–17 | laser ≥2 发；fireball 不反弹 | R11, R13 |
| 18–20 | 丢球 → serve；三丢 → over；over 后 launch 0 | R14, R16 |
| 21–22 | restart 复位；`?level=3` 4 块 armour | R16, R20 |
| 23 | 速度阶梯 `260 + 10 × ramps` | R10 |
| 24 | 像素：row 4 橙 / row 5 黄 / 空行深色 / 挡板浅色 | V3 |
| 25 | **真实鼠标**点击发球 | R20 |

像素读数用 `page.screenshot()` + PIL，不用 `getImageData`（headless Chromium 对刚绘制的 GPU 帧返回全 0）。验证器把挡板交给引擎 autopilot 并按 `__step(0.5)` 批量推进——每步一次 `evaluate` 的 IPC 开销会让一局跑 5 分钟以上。

## 难度在哪

专家。难点不在规则数量而在**几何与时序**：球以 260–420 px/s 飞、砖只有 20 px 高，不做子步就会穿透；挡板反弹角必须由**命中位置**算出来而不是简单 `vy = −vy`；砖块反弹要选**穿透较小**的轴，否则擦边翻错方向让「速度恒定」和「破砖数」检查失败；`activate` 要把计时器写进 `effectsOn` 而不是直接改状态，否则倒计时和到期复位对不上；丢球要在球**完全**离开画布之后、多球时只在最后一球丢才扣命；autopilot 的挡板要**故意偏一侧**接球，否则中心命中让球垂直上下弹到死循环。验证器的 05–07、13、17、23 专门盯这几处。

## 素材与代码来源

全部由 `tools/gen_assets.py` 代码生成（纯 Python PNG 编码，无 Pillow、无下载），`--check` 逐字节复现。调色板与 `engine.js` 的砖 / 道具表相同；胶囊上的两个字母用代码画的 5×7 像素字，不依赖系统字体。运行时零库；Playwright 1.49.1 只在验证器镜像里。代码 Apache-2.0，美术 CC0 1.0。详见 `PROVENANCE.md` / `ASSETS-LICENSE.md`。

## 实测（本机，2026-01-02）

| 构建 | 验证器 | 不变量 |
|---|---|---|
| oracle | **26/26 → 1.0** | **31/31** |
| starter | **fail-closed → 0** | 22 FAIL（预期） |
| 素材 | `--check` 20/20 OK | — |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，`environment/Dockerfile` 构建 → `solve.sh` → `test.sh` as root → gate，run 53197248373，2027-01-01T20:56Z；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `ci/container-results.json` 可按需提供） |

前沿模型 3×3：glm-5.4 1.0/1.0/0.885 · glm-5.3 1.0/1.0/1.0 · glm-4.7 1.0/ERR/1.0。真实区分点：glm-5.4 第 3 次在检查 05/06 挡板 english 偏 8°（中心 −98°、右缘 −38°）且 04 左墙反弹未采到——正是 R6「反弹角由命中位置算出」；glm-4.7 第 2 次输出在 12000 token 处截断（`START_LIVES: ` 后中断 → 语法错误，ERR）。
