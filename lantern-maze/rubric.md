# Lantern Maze — 验收 Rubric

> 与 `brief.md` 的 R1–R12 同一套编号对账。视觉 V1–V4 由人工截图核对；功能 F 由 `tests/test.sh`（Playwright，47 检查点）自动判定；定量 Q 由 `tests/test-invariants.cjs`（Node）与验证器常量共同判定；合规 D 由仓库文件核对。**参考成品必须全部达标；starter 必须 fail-closed 得 0。**

## A. 视觉（V1–V4）

| # | 项 | 达标标准 | 验证方法 | 权重 |
|---|---|---|---|---|
| V1 | 场面配色 | 画布背景 `#0b0e12`；墙 `#3a4654` 面 + `#2a3340` 内缩 2 px；地板 `#151b22` + 顶 / 左 1 px 边 `#1d2530`；出口 `#4fc3f7` 20×20 板 + 深色「E」；裂缝 = 墙面色 24×24 + `#8d6e63` 折线；提灯外纯 `#0b0e12`（战争迷雾），可见格按距离渐暗（最低 25%） | 打开 `app/index.html` 对照 `brief.md` §1 素材表与 `assets/preview.png` | 20 |
| V2 | 道具可辨 | 钥匙 a 金 `#ffd54f` / b 蓝 `#4fc3f7` / c 绿 `#81c784` / d 粉 `#f48fb1`：圆环 + 横杆 + 齿；门同色 20×24 面板 + 深色字母（对应钥匙已持有时面板变 `#263238`）；锤子 `#b0bec5` 杆 + `#78909c` 头 | 对照 `assets/keys/*.png`（4）、`assets/doors/*.png`（4）、`assets/items/hammer.png` | — |
| V3 | 玩家与起点 | 玩家 `#ffd54f` 圆盘（径向光晕 `rgba(255,213,79,.35)` 半径 = 提灯 + 0.5 格）；起点 `#90a4ae` 60% 2 px 方框（6 px 内缩） | 对照 `assets/player/disc.png`、`assets/tiles/start.png`、`assets/tiles/lantern-ring.png` | — |
| V4 | HUD 与遮罩 | 左上关名（20 px 粗）、「II · seed 23 · steps N」、能量条 `#263238` 底 120×10 + `#66bb6a` 填充（>15 绿 / >5 橙 `#ffb74d` / 否则红 `#ef5350`）+「energy N」；右上「lantern N  hammer xN  keys AB」与「H hint」；ready 遮罩带（65% 黑，y 240–400）金「LANTERN MAZE」30 px + 关名提示 + 操作行；won「ESCAPED」/ lost 红「LOST IN THE DARK」+ 步数 · 砸墙数 · R to retry；pause「PAUSED」；拾取 / 砸墙 / 开门弹字 45 tick 淡出 | 打开页面按 Enter 开局 | — |

## B. 功能（R1–R12）

| # | 规则 | 达标（是 / 否） | 验证方法 | 检查点 |
|---|---|---|---|---|
| ★ | 页面加载 | 无报错、无外部 URL、四个钩子存在、初始 `ready` / normal seed 23 / (1,1) / 能量 60 / 提灯 4 / 13×13 | 验证器 fail-closed 门（用验证器自己的表） | 门 / 00–01 |
| ★ | **生成器** | **normal 整座迷宫与验证器自己的 Python 生成器逐字节一致**（墙 / 出口 / 钥匙 / 门 / 锤子 / 裂缝） | 验证器 fail-closed 门（starter 的 carve 是全开占位 → 0） | 门 / 02, 02b |
| ★ | 移动骨架 | hint → 一步 8 tick 落到 (2,1)、`steps 1` | 验证器 fail-closed 门 | 门 / 03 |
| R1 | easy / hard | 两关迷宫逐字节匹配（hard：2 裂缝在期望格、2 锤、3 钥匙、3 门） | 检查点 04 / 05 | 04, 05 |
| R1 / R12 | 生成确定性 | 两次加载 normal 网格与出口相同 | 检查点 06 | 06 |
| R3 / R4 | 撞墙 | `wall`、不 tick、不动、`rejected+1` | 检查点 07 | 07 |
| R4 | `bad-dir` | 名字与数字越界 | 检查点 08 | 08 |
| R4 | `moving` | 移动中再按 | 检查点 09 | 09 |
| R4 / R6 | 8 tick | 前 7 tick 位置不变、第 8 tick 落地、`steps 1` | 检查点 10 | 10 |
| R6 | 整 tick | `step(0.5)` = 30 tick | 检查点 11 | 11 |
| R3 / R7 | `locked` | 无钥匙开门什么都不变 | 检查点 12 | 12 |
| R3 / R8 | `cracked` | 无锤砸裂缝 | 检查点 13 | 13 |
| R4 / R6 | `not-playing` | 未开始 move 拒绝、step 不推进 | 检查点 14 | 14 |
| R5 / R7 | 拾取 | `keys.a`、格变地板、`picks 1` | 检查点 15 | 15 |
| R5 / R7 | 不重复拾取 | 已持有 → 留地上、`picks` 不变 | 检查点 16 | 16 |
| R4 / R7 | 开门消耗 | `opens 'A'`、钥匙 false、格变地板、`opened 1`、**提交时即生效** | 检查点 17 / 18 | 17, 18 |
| R4 / R8 | 砸墙消耗 | 锤 −1、`broken 1`、提灯 4→3、裂缝提交时变地板 | 检查点 19 / 20 | 19, 20 |
| R8 | 提灯下限 | 第三次砸仍 2 | 检查点 21 | 21 |
| R5 | `won` | 落地出口即赢、能量保留、`moving` 清空 | 检查点 22 | 22 |
| R10 | 能量扣减 | 3 格 → 59、`walkTicks 24`；6 格 → 58 | 检查点 23 / 24 | 23, 24 |
| R10 | 空转不扣 | 撞墙 + 空转 3 s 仍 58 | 检查点 25 | 25 |
| R10 | `lost` 时点 | 能量 1：第 3 格前 7 tick 仍在玩；**第 8 tick → `lost`**、能量 0、`moving` 清空 | 检查点 27 / 28 | 27, 28 |
| R4 | 终态 | `lost` 后 `not-playing` | 检查点 29 | 29 |
| R9 | 视野半径 | 自己格可见、全部 ≤ 切比雪夫提灯 | 检查点 29 | 29 |
| R9 | 半径缩放 | 提灯 1 更少且 ≤1；提灯 8 ≥ 提灯 4 且墙后有遮挡 | 检查点 30 / 31 | 30, 31 |
| R12 | 契约 | `visible` 是 `"x,y"` 字符串 | 检查点 32 | 32 |
| R6 | pause | 冻结 tick / moving、`not-playing`；恢复继续 | 检查点 33 | 33 |
| R12 | restart | ready、同关、裂缝恢复、锤 0、(1,1)、能量 60 | 检查点 34 | 34 |
| R1 | 选关 | easy 9×9 seed 11 逐字节匹配 | 检查点 35 | 35 |
| R11 | hint 目标 | hard 开局 → `h`、dir 0–3、`len` = BFS 距离 | 检查点 36 / 37 | 36, 37 |
| R11 | hint 退回 | 持 a 后不指 a；门锁着时不指 `exit` | 检查点 38 | 38 |
| R11 | hint 出口 | 全部钥匙 → `exit`、`len` = BFS 距离 | 检查点 39 | 39 |
| R11 | 可解 | easy 跟 hint 26 步 → `won`、拾 1 钥匙、开 A | 检查点 40 | 40 |
| R12 | 确定性 | 同 30 动作脚本 → 快照相同 | 检查点 41 | 41 |
| R4 | 真实输入 | **真实键盘** Enter 开始 + ArrowRight 是真实移动 | 检查点 42 | 42 |
| V4 / V1 / V3 | 像素 | 标题文字、能量条绿、(1,1) 玩家黄、相邻格亮 | 检查点 43 | 43 |
| V1 | 像素 | 远格暗 | 检查点 44 | 44 |
| ★ | 全程 | 47 检查点期间无页面报错 | 检查点 45 | 45 |

## C. 定量（脚本必须算出的数字）

| # | 量 | 值 | 来源 |
|---|---|---|---|
| Q1 | 生成器 | LCG `s = (imul(s, 1103515245) + 12345) >>> 0`，`rnd = (s >>> 15) % n`；完美迷宫地板数 = `w×h×2 − 1`（easy 31 / normal 71 / hard 127）；三关出口 (7,1) / (11,1) / (9,9)；路径格数 27 / 51 / 85 | R1，`LEVELS` + `tests/test_browser.py` 独立 Python 实现 |
| Q2 | 放置 | 门沿路径通道 `floor((k+1)·n/(doors+1))`；钥匙「前门开本门关」最远且不与门相邻；锤子全门关最近；裂缝 `gain ≥ 4`，每锤一道（normal 1 道 (4,1)，hard 2 道 (5,6) (7,4)） | R2，`buildLevel` |
| Q3 | 移动 | `MOVE_TICKS 8`、`STEP 1/60`；拒绝不计 tick；消耗在提交时 | R4 / R6，`DIRS` |
| Q4 | 能量 | start 60 · 每 24 走路 tick −1 · ≤0 → `lost` 先于落地 · 空转不扣 | R10，`DRAIN_EVERY` |
| Q5 | 提灯 | start 4 · 每砸 −1 · min 2 | R8，`LANTERN_*` |
| Q6 | 随机不变量 | 40 种子 × 400 随机动作：每次 `step` 后：`energy ∈ [0,60]`、`lantern ∈ [2,4]`、`hammers ≥ 0`、位置在非墙格、`moving ⇒ 0 < t ≤ 8`、`lost ⇒ energy 0`、`won / lost` 后状态不再变；另有 30 种子 × 200 动作同脚本 → 相同状态 | R12，`tests/test-invariants.cjs` |

## D. 合规

| # | 项 | 达标 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256）+ `PROVENANCE.md` + `LICENSE`（Apache-2.0）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成（预览图为 oracle 真实截图）；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 量 | 值 |
|---|---|
| Oracle（`solution/solve.sh` 后） | 47 / 47，reward 1.0 |
| Starter（未改） | fail-closed，reward 0 |
| 不变量（`tests/test-invariants.cjs`） | 25 / 25（生成器结构 10 + 规则镜像 + 30 种子确定性 + 40 种子 × 400 随机动作不变量） |
| 前沿模型 ×3（patch 模式） | glm-5.4 **3/3** · glm-5.3 **3/3** · glm-4.7 **0/3**（0.979 / 0.915 / 0.957）— 见 `attempts/NOTES.md`；首轮 whole-file 0/9 归因于 starter 缺陷（已修） |
| 容器 CI | oracle **1.0** / NOP **0**（run 53216384296） |
