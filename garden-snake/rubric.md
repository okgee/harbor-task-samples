# Garden Snake — 验收 Rubric

> 每条是**是 / 否**判定，带要命中的数字和验证方法。「检查点」列对应 `tests/test.sh` 的 22 个检查点编号（21 编号 + 03b，部分分）；标 ★ 的是 fail-closed 门。
> 评分方可用 `bash tests/test.sh` 复现全部功能与定量条目；视觉条目用 `tests/test_browser.py` 的像素读数或肉眼对照 `app/` 成品。

## A. 视觉（V1–V4）

| # | 条件 | 达标 | 验证方法 | 检查点 |
|---|---|---|---|---|
| V1 | 场地配色 | 地板浅绿 `#dfe8d0`，奇偶格叠 4% 黑成棋盘；墙灰蓝树篱 `#6b7a8f`；画布背景深蓝 `#1b2430` | 打开 `app/index.html?layout=2` 对照 `brief.md` V1 色值 | 20 |
| V2 | 蛇与 ghost 变体 | 头深绿 `#2e7d32` 带白眼、身体 `#43a047`、尾巴收尖；ghost 生效时整体换蓝 `#4f7bde` | 吃到 ghost 后截图 | — |
| V3 | 六种食物可辨 | apple 红 / golden 金 / slow 绿蜗牛环 / shrink 紫菱形 / ghost 蓝幽灵 / life 橙心形 | 用 `food` 钩子逐个摆到固定格后截图 | — |
| V4 | HUD 八字段 | 关卡名 / Score / Lives / Apples / Speed / Combo（含剩余秒）/ Length / Status 实时；生效中道具单独显示 | 打开页面操作一轮 | — |

## B. 功能（R1–R20）

| # | 规则 | 达标（是 / 否） | 验证方法 | 检查点 |
|---|---|---|---|---|
| ★ | 页面加载 | 无报错、无外部 URL、`__game_state` / `__step` 存在、初始 `ready / 3 命 / 长 4 / tickRate 8 / 头 (9,11)` | 验证器 fail-closed 门（用验证器自己的常量） | 门 |
| ★ | 第一秒节拍 | `start` 后推 1.000 s：`snakeTick == 8`、头 c = 19（验证器常量） | 验证器 fail-closed 门（starter 得 0） | 门 / 01 |
| R3 | 转向队列 | 一 tick 内 up + left 都接受，4 tick 后头 (8, 12) | 检查点 02 | 02 |
| R3 | 拒绝规则 | 朝左时按 right → `turned:false`；朝左（已排队）时按 down → `turned:true` | 检查点 03 / 03b | 03, 03b |
| R5 | 四边穿墙 | 向右 24 格回到 c = 11，lives 3 | 检查点 04 | 04 |
| R2 / R8 / R9 / R12 | 吃 apple | +10、combo 1、长 5、apples 1、新 apple 在空闲格 | 检查点 05 | 05 |
| R8 | 连击计时 | 4 s 内第二个 apple → 20 分（combo 2）、`comboLeft > 3`；4.5 s 后第三个 → 10 分（combo 1） | 检查点 06、07 | 06, 07 |
| R8 / R9 | 连击 × golden | combo 窗口内 golden → 100 分（50 × 2）、+3 节 | 检查点 08 | 08 |
| R2 / R10 | slow | tickRate 4、`effectsOn.slow > 4`；5.2 s 后回 8 | 检查点 09 | 09 |
| R10 | shrink | 长 −3（不低于 3） | 检查点 10 | 10 |
| R6 / R10 | ghost | 穿过自己身体不死，记 `ghost-pass` | 检查点 11 | 11 |
| R10 | life | lives 4、+30 | 检查点 12 | 12 |
| R11 | 速度阶梯 | 5 apples → tickRate 9；10 → 10（`speedUps 2`） | 检查点 13 | 13 |
| R6 / R13 | 自撞与重生 | `death:self`、lives 2、1 s 后 `respawn`、长 = ceil(死时长 / 2) 且 ≥ 3 | 检查点 14 | 14 |
| R6 / R13 | 撞墙与重生行 | layout 2 撞树篱：`death:wall`、lives 2、重生头所在行 c 8–15 无墙且前方一格无墙 | 检查点 15 | 15 |
| R13 / R14 | 第三死 | → `over`、lives 0；over 后 `step` 时间不动 | 检查点 16 | 16 |
| R16 | pause | 时间冻结，取消后恢复 | 检查点 17 | 17 |
| R15 | restart | → ready / 3 / 0 / 长 4 / 头 (9,11) | 检查点 18 | 18 |
| R19 | 确定性 | 同 20 s 输入脚本两次 `state()` 逐字节相同 | 检查点 19 | 19 |
| R18 | 真实输入 | 真实 `keyboard.down('ArrowUp')` 入队并在下一 tick 生效 | 检查点 21（一次真实键盘事件） | 21 |

## C. 定量（脚本必须算出的数字）

| # | 量 | 值 | 来源 |
|---|---|---|---|
| Q1 | tick 节拍 | 基准 8 tick/s → 1 s = 8 格；上限 16；slow 时 ×0.5 → 4 | R4，`TICK_RATE / TICK_RATE_MAX` |
| Q2 | 连击窗口 | 4 s、倍率 ×1–×4；`comboLeft = 4 − (time − lastEat)` | R8，`COMBO_WINDOW / COMBO_MAX` |
| Q3 | 速度阶梯 | `speedUps = min(8, floor(apples / 5))`；tickRate = `min(16, 8 + speedUps)` | R11，`SPEED_EVERY` |
| Q4 | 食物权重 | apple 50 / golden 15 / slow 12 / shrink 10 / ghost 8 / life 5，和 = 100 | R2，`FOODS[*].weight` |
| Q5 | 特殊槽 | 35% 概率、存活 8 s；apple 槽恒为 1 | R2，`FOOD_LIFE` |

## D. 合规

| # | 条件 | 达标 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256）+ `PROVENANCE.md` + `LICENSE`（Apache-2.0）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 量 | 值 |
|---|---|
| Oracle（`solution/solve.sh` 后） | 22 / 22，reward 1.0 |
| Starter（未改） | fail-closed，reward 0 |
| 不变量（`tests/test-invariants.cjs`） | 33 / 33（含 100 种子确定性、50 种子食物确定性、20 种子 × 20 s 食物不落在蛇身 / 墙） |
| 前沿模型 ×3 | glm-5.4 **3/3** · glm-5.3 **2/3**（第 3 次输出截断 ERR）· glm-4.7 **3/3**（见 `attempts/README.md`） |
