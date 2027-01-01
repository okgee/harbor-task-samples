# Orchard Lines — 8×8 三消网页游戏（Visual Coding · 消除解谜 · 中等）

> 一道完整的「Visual Coding 网页游戏 · 消除解谜 · 中等」题：**原始需求 / 输入素材 / 参考成品 / 验收 rubric** 四部分齐全，Harbor 格式，可离线自动判分。
> 作者 Zhengshou Zhou · 代码 Apache-2.0 · 美术与文档 CC0-1.0 · 无第三方素材、无库、无字体、无网络。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/orchard-lines` |
| 难度 / 类别 | **medium** / browser-game |
| 判分项 | **18** 项，PASS / 18 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **18/18 = 1.0** |
| **starter（什么都不做）** | **0**（门：初始棋盘不是合法发牌） |
| 不变量测试 | **22/22**（10,000 次发牌、2,000 次洗牌、种子确定性） |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-4.7 **3/3** · glm-5.3 **1/3**（另两次 0.833 / 0.556）— 见 `attempts/README.md` |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 委托背景 → 交付形态 → 编号规则 R1–R18 / V1–V4 → 可测性接口 → **两轮演进记录**（v1→v2→v3）→ 排除项 → QA 验收原话 |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `tiles/*.png` 六张水果草图（各自不同轮廓 + 色相）、`ui/*.png` 选中框 / 提示光晕 / 棋盘框 / HUD、`preview.png` 整屏 mock。全部由 `tools/gen_assets.py` 生成，`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版的 oracle 在 `solution/solve.sh`（把同一引擎写入 starter） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 15 条 / 定量 5 条 / 合规 3 条，每条是/否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 23 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
orchard-lines/
├── task.toml                     Harbor 任务定义（medium / browser-game / no-network）
├── instruction.md                给 agent 的题面（规则要点 + 接口 + 18 检查点表）
├── brief.md                      ① 原始需求
├── assets/                       ② 输入素材（11 张 PNG，代码生成）
├── rubric.md                     ④ 验收 rubric
├── docs/playtest-rubric.md       agent 试玩 rubric
├── app/                          ③ 参考成品（完整，双击即玩）
│   ├── index.html  engine.js  main.js
├── environment/
│   ├── Dockerfile                python:3.12-slim + playwright 1.49.1 + chromium + pillow（离线）
│   └── app/                      starter：同一页面，engine.js 六处 TODO
├── solution/
│   ├── solve.sh                  oracle：把完整 engine.js 写入 /workspace/app/
│   └── engine.oracle.js
├── tests/
│   ├── test.sh                   Harbor 验证器入口 → $LOGS/reward.txt
│   ├── test_browser.py           同一验证器的本机版（python tests/test_browser.py）
│   └── test-invariants.cjs       引擎不变量（Node，无浏览器）
├── tools/
│   ├── gen_assets.py             素材生成器（--check 复现哈希）
│   └── fma_orchard.py            前沿模型自测 runner
└── attempts/                     前沿模型 3×3 的原始响应、写出的 engine.js、验证器输出
```

## 构建与运行

**玩参考成品**：直接打开 `app/index.html`。URL 参数 `?seed=20260101&level=1`（1–3）固定发牌与起始关。

**Harbor 容器**：
```bash
docker build -t orchard-lines environment/      # 构建含 starter 的工作区镜像（ verifier 镜像按 Harbor 配置另行构建 ）
# agent 在 /workspace/app/engine.js 里实现六处 TODO，然后 Harbor 跑 tests/test.sh → /logs/verifier/reward.txt
```

**本机复现三个数字**（需要 python 3 + playwright 1.49.1 + chromium + pillow；node 可选）：
```bash
# oracle 1.0：把 oracle 写进一份 starter 副本再判
cp -r environment/app /tmp/ws_orchard/app && WS=/tmp/ws_orchard bash solution/solve.sh
WS=/tmp/ws_orchard LOGS=/tmp/logs_orchard bash tests/test.sh      # → 18/18  reward=1.0
# NOP 0：未动的 starter
cp -r environment/app /tmp/ws_nop/app && WS=/tmp/ws_nop bash tests/test.sh   # → FAIL-CLOSED  reward=0
# 不变量 22/22
node tests/test-invariants.cjs                                           # → ALL INVARIANT TESTS PASSED
# 素材可复现
python tools/gen_assets.py --check                                       # → 11 OK, exit 0
```

## 验证器怎么判（18 项）

真实 Chromium 加载 `file://` 页面（无网络）。**门**（任一不满足 → 0 分）：页面可加载、`__game_state` / `__step` 存在、无文件引用外链、**初始棋盘是合法发牌**——这一条由验证器**自己的 Python 三消规则**判定，不看 solver 的 `findMatches`，所以 starter 的空棋盘必得 0。

| # | 检查 | 对应 |
|---|---|---|
| 1 | 接口契约：playing / level 1 / score 0 / 12 步 / 8×8 / 无报错 | R13, 接口 |
| 2 | 初始无匹配（验证器判 + solver `findMatches` 判）且 `legalMoves ≥ 1` | R2, R11 |
| 3 | 同 seed 两次加载棋盘相同 | 确定性 |
| 4 | **真实鼠标**点击两格交换：12→11 步，score > 0 | R18 |
| 5 | 无效交换回退、不扣步、棋盘不变 | R4 |
| 6 | `gained ≥ 180` 且 `% 60 == 0` | R6 |
| 7 | 有效交换恰好 −1 步 | R12 |
| 8 | `chainMultiplier(1..6) == [1,2,3,4,4,4]` | R7 |
| 9 | 出现 chain ≥ 2 且该次 `gained ≥ 360` | R7, R8 |
| 10 | 多次交换后棋盘仍是完整合法 8×8 | R5 |
| 11 | 4 s 无提示，5.5 s 有提示 | R14 |
| 12 | 提示指向的交换确实能匹配（验证器判） | R14 |
| 13 | 交换后 `hint === null`、`idle < 0.1` | R14 |
| 14 | 结束：`clear ⇔ score ≥ target`，`movesLeft ≥ 0` | R15, R16 |
| 15 | 结束后 swap → `not-playing` | R3 |
| 16 | 结束遮罩已绘制（截图像素） | V4 |
| 17 | `{restart:true}` 回到首次发牌 | R17 |
| 18 | 六种 kind 六种不同填充色（截图像素） | V1 |

检查 4 后设 `window.__AUTOPILOT = true`，rAF 不再推进模拟，之后全部由 `__step` 确定性驱动；像素读取走 `page.screenshot()`（headless chromium 下 `getImageData` 对 GPU 帧返回 0，不能用）。

## 前沿模型自测（FMA）

3 模型 × 3 次独立运行，同一 `instruction.md` + 同一 starter，temperature 0.7 / no thinking / max_tokens 12000，输出整份 `engine.js` 后用 `tests/test.sh` 判分：

| 模型 | 3 次 reward | 满分数 |
|---|---|---|
| glm-5.4 | 1.0 / 1.0 / 1.0 | **3/3** |
| glm-4.7 | 1.0 / 1.0 / 1.0 | **3/3** |
| glm-5.3 | 1.0 / 0.833 / 0.556 | **1/3** |

glm-5.3 的两次失分是真实缺陷，不是验证器噪声：attempt 2 重写了已给好的 `step()`，hint 不按 5 s 出（检查 11–13）；attempt 3 的 `swap()` 返回值不完整且棋盘未补齐（检查 5–7、9–10、11–13）。原始响应、写出的 `engine.js`、验证器输出全部保留在 `attempts/<model>-<n>/`，汇总表 `attempts/README.md`，可用 `python tools/fma_orchard.py --replay` 从保存的响应重建。

## 已知差异与设计取舍

- 成品六种水果轮廓统一为圆盘（识别靠色相，V1 的要求）；`assets/tiles/*.png` 里六种不同轮廓是设计稿阶段的探索，brief 明确成品不要求复现。
- 规则编号跳过 R9 / R10：v2 时客户删掉了「连击计时」和「选关界面」，编号不重排以保持 rubric 引用稳定——真实文档常见形态。
- 本机 Git Bash 无 `python3` 别名，`tests/test.sh` 在 Windows 本机验证时需 `PATH` 里有 `python3`（容器内 Debian 自带）；`tools/fma_orchard.py` 会自动注入临时别名。
