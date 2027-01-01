# Lantern Maze — 种子化提灯迷宫网页游戏（Visual Coding · 迷宫类 · 困难）

一个零依赖的 Canvas 2D 迷宫游戏：三关（Cellar 4×4 seed 11 / Vaults 6×6 seed 23 / Catacombs 8×8 seed 37）由 **32 位 LCG + 递归回溯**长出完美迷宫，出口 / 门 / 钥匙 / 锤子 / 裂缝全部由整数算术的 BFS 放置确定——**生成器本身是规格**，验证器用自己写的 Python 生成器逐字节对照。移动是 **8 tick 的逐格滑动**（不是瞬移），钥匙 / 锤子在**提交时**消耗，能量**只在走路 tick 上扣**（每 24 个 = 3 格），`lost` 判定**先于落地**，提灯半径每砸一道裂缝 −1（最低 2）——抄近路的代价是视野。引擎是**固定步长 1/60 s** 的确定性模拟，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器把玩家摆到任意格、摆能量 / 锤子 / 钥匙、读 hint。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/lantern-maze` |
| 难度 / 类别 | **hard**（订单档位）/ browser-game |
| 判分项 | **47** 项，PASS / 47 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **47/47 = 1.0**（确定性 `__step` 驱动，约 20 秒） |
| **starter（什么都不做）** | **0**（门：normal 整座迷宫必须与验证器自己的生成器逐字节一致 + hint → 一步 8 tick 落 (2,1)——starter 的 `carve` 是「全开」占位） |
| 不变量测试 | **25/25**（生成器结构 7 项 + 规则级 + 30 种子确定性 + 40 种子 × 400 随机动作全程不变量） |
| 前沿模型 3 次（patch 模式，已给代码不可改写 = 原地编辑的 agent） | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **0/3**（0.979 / 0.915 / 0.957：开门 / 砸墙后目标格没变地板；空转 tick 不计数）— 见 `attempts/NOTES.md`。**诚实说明**：首轮 whole-file 模式 0/9 的根因是 **starter 缺陷**（已给的 `buildLevel` 与 oracle 不一致，裂缝位置不同），不是模型；starter 现由 `sync_oracle.py` 从 oracle 派生 |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions ubuntu-latest + docker，run **53216384296**，2027-01-01T23:28Z）。首轮 run 53215417707 oracle 0.979——检查点 43 玩家盘单像素探针在容器缩放下落在 `#fff8e1` 高光上（r−b 32 < 40），改为 11×11 窗口最「黄」像素后在 7 种视口下稳定 (254,212,78)；CI 仓库 `okgee/harbor-office-automation` 为 private，原始 `container-results.json` 可按需提供 |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R12（含 LCG 定义、放置算法五步、三关真值表）→ 可测性接口 → **三轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话。**只写玩家 / QA 能看到的现象——但迷宫的每条通道、每件道具的位置都算现象** |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — 17 张 32×32 tile（墙 / 地板 / 出口 / 裂缝 / 起点 / 提灯环、钥匙 a–d、门 A–D、锤子、玩家、能量格）+ contact sheet + `title.png` / `preview.png`（oracle **真实截图**）。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 40 条 / 定量 6 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 32 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来 + 生成器四轮设计史）+ **`ASSETS-LICENSE.md`**（文件 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（difficulty = hard）
instruction.md         给 solver 的任务说明（R1–R12 要点表 + 47 检查点表 + 难度在哪）
brief.md               原始需求（客户视角，三轮演进）
rubric.md              验收 rubric
README.md              本文件
PROVENANCE.md          来源说明 + 生成器设计史
ASSETS-LICENSE.md      素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
app/                   参考成品（engine.js 完整版 + main.js + index.html）
assets/                17 tile + contact sheet + 2 张真实截图（代码生成）
environment/
  Dockerfile           python:3.12-slim + Playwright 1.49.1 + Chromium + nodejs（验证器镜像）
  app/                 starter（engine.js 七处 TODO；main.js / index.html 与 app/ 相同）
solution/
  engine.oracle.js     app/engine.js 的 ORACLE 头版本（sync_oracle.py 派生，Node 可 require）
  solve.sh             把 oracle 写进 /workspace/app/engine.js
tests/
  test.sh              Harbor 入口：内嵌 Python 验证器，读 $WS / $LOGS，写 reward.txt
  test_browser.py      同一份验证器（本机调试；--oracle 验 app/）
  test-invariants.cjs  Node 不变量（无需浏览器）
tools/
  gen_assets.py        生成 assets/（--check 校验 SHA-256；Playwright 截 title / preview）
  audit_assets.py      像素探针审计（33 项）+ --sheet 生成视觉读回图（tests/_out/）
  build_test_sh.py     从 tests/test_browser.py 重建 tests/test.sh（改验证器后必跑；--check 校验一致）
  fma_maze.py          前沿模型 3×3（--patch 只拼七个函数；--replay 重建 README.md）
  sync_oracle.py       从 app/engine.js 派生 oracle + solve.sh + **starter**（--check 校验三份一致 + 表逐行一致）
attempts/              FMA whole-file 模式（首轮，在缺陷 starter 上）+ NOTES.md（归因、starter 缺陷、验证器修正）
attempts-patch/        FMA patch 模式（只返回七个 TODO 函数拼回 starter = 原地编辑的 agent）— 主结果
docs/playtest-rubric.md
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080     # 然后打开 http://localhost:8080/?level=hard

# Harbor：agent 在 /workspace/app/engine.js 里实现七处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt

# oracle 1.0：直接判参考成品
python tests/test_browser.py --oracle    # → 47/47, reward 1.0

# 不变量 25/25（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs

# 不变量对 starter 应 FAIL（16 项）
ENGINE=environment/app/engine.js node tests/test-invariants.cjs

# 三份引擎副本一致 + 素材可复现 + 素材像素审计 + test.sh 与验证器一致
python tools/sync_oracle.py --check && python tools/gen_assets.py --check && python tools/audit_assets.py && python tools/build_test_sh.py --check
```

（Git Bash on Windows：`test.sh` 前先 `export PATH="/f/creation/money/.local/_cd_shim:$PATH"`，因为 `python3` 是 Store 别名。）

## 验证器怎么判（47 项）

无头 Chromium 真实加载 `index.html`（`file://`，无网络），**只用 `__step(dt, inputs)`** 驱动。每个检查点的期望值都由验证器**自己的**表 `V_*` 算，**迷宫由验证器自己的 Python 生成器重算**（`lcg` / `carve` / `reach` / `build_level` 含门 / 钥匙 / 锤子 / 裂缝全部规则），从不读引擎。`set` 钩子用来摆位置 / 能量 / 道具：

| 段 | 检查点 | 怎么判 |
|---|---|---|
| 门 | 00–03 | 无报错、四个钩子齐全、无外部 URL、初始 `ready` / normal / (1,1) / 能量 60 / 提灯 4 / 13×13；**normal 整座迷宫逐字节匹配**；道具与出口位置；hint → 一步 8 tick 落 (2,1)（starter 0 分） |
| 生成 | 04–06 | easy / hard 逐字节匹配（hard 含 2 裂缝在期望格）；两次加载确定性 |
| 拒绝 / 移动 | 07–14 | `wall` 不计 tick / `bad-dir` / `moving`；8 tick 前 7 不动第 8 落地；`step(0.5)` = 30 tick；`locked` / `cracked` / `not-playing` |
| 道具 | 15–22 | 拾取 / 已持有不拾 / 开门**提交时**消耗 / 砸墙**提交时**变地板 + 提灯 4→3 / 提灯最低 2 / 到出口 `won` |
| 能量 | 23–29 | 3 格 59、6 格 58 / 撞墙 + 空转不扣 / **能量 1 第 3 格第 8 tick → `lost` 不是赢** / `lost` 后不响应 |
| 视野 | 29–32 | 自己格可见且全部 ≤ 切比雪夫提灯 / 提灯 1 更少 / 提灯 8 更多且有视线遮挡 / `"x,y"` 契约 |
| 流程 | 33–35 | 暂停冻结 / restart 裂缝恢复 / 选 easy 逐字节匹配 |
| hint | 36–40 | hard 开局 → `h` 且 `len` = BFS 距离 / 方向能走 / 持 a 后不指 a、门锁时不指 `exit` / 全钥匙 → `exit` / easy 跟 hint 26 步赢 |
| 真实输入 / 像素 | 41–45 | 确定性 / **真实键盘** Enter + ArrowRight / 标题 + 能量条 + 玩家黄 + 邻格亮 / 远格暗 / 无报错 |

## 难度在哪

困难（订单档位）。**生成器是规格**：LCG 取位用 `>>> 15`（`>>` 对 ≥ 2³¹ 的值得负索引）、候选方向北东南西的顺序、回溯栈序——差一处整座迷宫就不同（02 / 04 是门）。`buildLevel` 已给，但它假设 `carve` 返回**完美迷宫**（树）——加了环门就不再是桥，钥匙会落到门后面。移动不是瞬移（10 / 42），`moving` 期间再按是 `moving`（09）。消耗在提交不在落地（17 / 19）。能量只在走路 tick 上扣（23–25），`lost` 判定先于落地（27 / 28：能量 1 走第 3 格的第 8 tick 既是第 24 个走路 tick 又是落地 tick，必须输）。`visible` 的墙可见规则 + 插值位置让移动中视野变化（29–32）。`hint` 要两遍 BFS：出口不可达时距离 2 的锤子会把出口层剪掉（36–39）。**已给的函数一个字都不能改**——`buildLevel` 里 `Rf` 必须在雕刻后的干净网格上算，用带门的网格算会得出不同的裂缝位置。

**这些细节 brief / instruction 里只有现象描述**，实现要 solver 自己推。glm-4.7 在 patch 模式下三次都掉在其中两处：开门 / 砸墙后目标格没变地板（17–20）、空转 tick 不计数（11）。

## 素材与代码来源

全部 PNG 由 `tools/gen_assets.py` 生成（Pillow 画 17 张 tile + contact sheet；Playwright 对 oracle 构建截 `title.png` / `preview.png`，注入 CSS 让画布 1:1 渲染后**元素截图**），色值与 `app/main.js` 调色板同源；逐文件 SHA-256 在 `ASSETS-LICENSE.md`，`--check` 逐字节复现；`tools/audit_assets.py` 33 项像素探针 0 fail。代码 Apache-2.0，素材 CC0，无第三方字体 / 音频 / 库（Web Audio 合成 click 仅作输出）。详见 `PROVENANCE.md`。

## 实测（本机，2027-01-02）

| 量 | 值 |
|---|---|
| oracle（`solution/solve.sh` 后） | 47 / 47，reward 1.0，约 20 s（本机 10 次：9 次 1.0、1 次 0.979 = 检查点 43 像素探针缩放偶发，已修） |
| starter（未改） | fail-closed，reward 0；invariants 9 passed / 16 failed；诊断 `60 cell(s) differ` |
| invariants（oracle） | 25 / 25 |
| 素材审计 | 33/33 像素探针 0 fail；视觉读回（GLM）确认遮罩带 / 标题 / `steps 6` / 玩家亮点 + 箭头 / 迷雾 / 无遮罩。审计过程中发现并修正了**截图器**的两个问题：整页截图受 `max-height: 82vh` 缩放导致 HUD 坐标偏 33 px → 改为注入 CSS 后元素截图；探针初稿把 65% 黑遮罩当成「变亮」→ 改为「变暗」 |
| 前沿模型 ×3（patch 模式） | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **0/3**（0.979 / 0.915 / 0.957）— 见 `attempts/NOTES.md`。首轮 whole-file 模式（`attempts/`）0/9：根因是 starter 的已给 `buildLevel` 用了带门的网格算 `Rf`（与 oracle 不一致，裂缝位置不同），六个有效响应的 `carve` 全部正确；修复 = starter 改由 `sync_oracle.py` 从 oracle 派生 + `--check` 拒绝 stale |
| 容器 CI | _待回填_ |
