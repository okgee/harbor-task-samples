# Rhythm Pulse — 验收 Rubric

> 与 `brief.md` 的 R1–R12 同一套编号对账。视觉 V1–V4 由人工截图核对；功能 F 由 `tests/test.sh`（Playwright，42 检查点）自动判定；定量 Q 由 `tests/test-invariants.cjs`（Node）与验证器常量共同判定；合规 D 由仓库文件核对。**参考成品必须全部达标；starter 必须 fail-closed 得 0。**

## A. 视觉（V1–V4）

| # | 项 | 达标标准 | 验证方法 | 权重 |
|---|---|---|---|---|
| V1 | 场面配色 | 画布背景 `#101418`；四轨底色白色 2%（按下的轨 8%）；轨分线白 6%；节拍线白 5%（每 4 拍 14%，2 px）；判定线白 85%（y = 560） | 打开 `app/index.html` 对照 `brief.md` §1 素材表与 `assets/preview.png` | 20 |
| V2 | 音符可辨 | tap：80×32 圆角块，轨色 `#ef5350` / `#ffb74d` / `#66bb6a` / `#42a5f5`，顶部白色 25% 高光；hold：头同 tap，条体轨色 55%（断后 25%）宽 36，端帽轨色 12 px | 对照 `assets/notes/*.png`（12 张） | — |
| V3 | 接收器与判定 | 接收器 80×60 圆角、轨色 22% 填充（按下 35%）、描边轨色 60%（按下 100%）、下方白色键名 D F J K；判定弹出：Perfect 金 `#ffd54f` / Great 蓝 `#4fc3f7` / Good 绿 `#81c784` / Break 红 `#ef5350`，0.6 s 淡出 | 对照 `assets/receptors/*.png`（4 张）、`assets/judges/*.png`（4 张） | — |
| V4 | HUD 与遮罩 | 左上分数（7 位）、右上 combo（≥ 10 金色）、曲名 · BPM · 乘数、offset 行、HP 条 `#263238` 底 + `#66bb6a` 填充（hp ≤ 30 变 `#ef5350`；y 74，宽 120）；ready 遮罩「RHYTHM PULSE」+ 操作提示；clear 遮罩金「CLEAR」/ over 遮罩红「FAILED」+ 分数 · 最大 combo · R to retry；pause 遮罩「PAUSED」 | 打开页面按 Enter 开局 | — |

## B. 功能（R1–R12）

| # | 规则 | 达标（是 / 否） | 验证方法 | 检查点 |
|---|---|---|---|---|
| ★ | 页面加载 | 无报错、无外部 URL、四个钩子存在、初始 `ready` / normal 128 / t −2 / hp 100 / offset 0 / 38 颗 | 验证器 fail-closed 门（用验证器自己的表） | 门 |
| ★ | 判定骨架 | 在 t = 0 精确时刻按 lane 0 → perfect、score 300、combo 1 | 验证器 fail-closed 门（starter 得 0） | 门 / 02 |
| R2 | 窗口 | +0 perfect / +40 great / −100 good | 检查点 03 / 04 / 05 | 03–05 |
| R2 / R8 | 窗外 | +120：miss（hp −8）+ ghost；+115 无 tick → ghost、hp 不动 | 检查点 06 / 06b | 06, 06b |
| R2 / R4 | 边界 | 25 ms perfect、30.5 ms great | 检查点 07 | 07 |
| R2 / R3 | 分数 | −40 great；perfect 300；great 200 | 检查点 08 / 09 / 09b | 08, 09, 09b |
| R9 | offset | +50 → 在 +50 按 perfect delta 0；−30；snap 5 ms（12.3→10）与 clamp ±150；+150 后在 0 按 → ghost | 检查点 10–13 | 10–13 |
| R5 | 最近音符 | lane 0 在 1.1 s 按 → nid 5 good（不是已过的 nid 0） | 检查点 14 | 14 |
| R5 | 拒绝码 | `already-down`（松开再按可以）/ `not-down` / `bad-lane` | 检查点 15 / 16 | 15, 16 |
| R5 | 同拍双押 | b2 D + J 各自 perfect | 检查点 17 | 17 |
| R6 / R3 | combo 乘数 | 8 颗 → 2400 mult 1.0；两条 hold 后 combo 12 → mult 1.1，2400 + 300 + 3×330；第 13 颗 330 | 检查点 18–20 | 18–20 |
| R6 / R8 | miss 罚 | 7 颗 miss → combo 0、mult 1.0、hp = 50 + 13 − 56 = 7 | 检查点 21 | 21 |
| R7 | hold 完整 | 头 perfect +300 combo +1；按到尾松 → 尾 perfect | 检查点 22 | 22 |
| R7 | hold 断 | 半程松 → break、combo 0、hp −5（相对）、无尾分 | 检查点 23 | 23 |
| R7 | hold 过尾 | 不松 → 自动尾 perfect、lane 释放 | 检查点 24 | 24 |
| R7 / R8 | hold 没按 | 头尾都 miss、`counts.miss` +1、hp −8 | 检查点 25 | 25 |
| R7 | hold 尾窗 | 尾前 100 ms 松 → 尾 good | 检查点 26 | 26 |
| R7 / R8 | hold 致命 | hp 3 时 break → hp 0 → over | 检查点 27 | 27 |
| R7 / R9 | hold + offset | offset +50：尾 +50 松 → perfect | 检查点 28 | 28 |
| R8 | HP 0 | 13 次 miss → over，之后不判 | 检查点 29 | 29 |
| R8 | 回血 | perfect 97 → 98；封顶 100 | 检查点 30 | 30 |
| R10 | clear | easy 全打：最后尾 + 2 s → clear、分数保留、0 miss | 检查点 31 | 31 |
| R10 | pause / restart | pause 冻结、resume 继续；restart → ready、同谱、0 分、t −2 | 检查点 32 / 33 | 32, 33 |
| R1 / R10 | 选谱 | hard 150 BPM、b0 仍 perfect | 检查点 34 | 34 |
| R11 | 确定性 | 同脚本 → `state()` 相同 | 检查点 35 | 35 |
| R4 / R5 | 真实输入 | **真实键盘** Enter 开始 + D 在 t=0 → perfect；**真实按键** `[` `]` 改 offset ∓5 ms | 检查点 36 / 37 | 36, 37 |
| V1 / V3 | 像素 | 判定线亮、四接收器红 / 琥珀 / 绿 / 蓝、标题遮罩 | 检查点 38 | 38 |
| V4 | 像素 | HP 条绿、分数已绘 | 检查点 39 | 39 |
| ★ | 全程 | 42 个检查点期间无页面报错 | 检查点 40 | 40 |

## C. 定量（脚本必须算出的数字）

| # | 量 | 值 | 来源 |
|---|---|---|---|
| Q1 | 判定窗口 | perfect 0.025 / great 0.060 / good 0.110 s（半宽）；25 ms = 6 tick（整数） | R2 / R4，`JUDGE` |
| Q2 | combo 乘数 | `mult(c) = min(2.0, 1.0 + 0.1 × floor(c / 10))`；第 10 颗按 1.1 算 | R6，`COMBO_STEP` / `MULT_*` |
| Q3 | HP | start 100 · miss −8 · break −5 · perfect +1 · 上限 100 · 13 次 miss 必 over | R8，`HP_*` |
| Q4 | offset | 范围 ±0.150 · 步进 0.005 · 判定真值 `t + offset`（头尾同） | R9，`OFFSET_*` |
| Q5 | 谱面 | easy 100 BPM 24 颗（20 + 4）/ normal 128 38（32 + 6）/ hard 150 58（45 + 13）；全部 16 分对齐；chartLength = 最后尾（9.6 / 9.375 / 8.0 s） | R1，`CHARTS` |
| Q6 | 随机不变量 | 40 种子 × 120 s 随机脚本 × 3 谱，每次 `step` 后：hp ∈ [0, 100]、score ≥ 0 整数、combo ≤ 已判数、mult ∈ [1, 2]、offset ∈ ±0.15、`holding ⇒ lane down`、tap 无尾判、`over ⇒ hp 0`、`clear / over` 后状态不再变 | R11，`tests/test-invariants.cjs` |

## D. 合规

| # | 项 | 达标 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256）+ `PROVENANCE.md` + `LICENSE`（Apache-2.0）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 量 | 值 |
|---|---|
| Oracle（`solution/solve.sh` 后） | 42 / 42，reward 1.0 |
| Starter（未改） | fail-closed，reward 0 |
| 不变量（`tests/test-invariants.cjs`） | 18 / 18（含 40 种子 × 随机脚本全程不变量、30 种子确定性、规则级 13 项） |
| 前沿模型 ×3 | glm-5.4 **3/3** · glm-5.3 **0/3**（全部输出截断）· glm-4.7 **0/3**（0.976 / 0.976 / 0.881）— 见 `attempts/NOTES.md` |
