# Kiln Breaker — 验收 Rubric

> 每条是**是 / 否**判定，带要命中的数字和验证方法。「检查点」列对应 `tests/test.sh` 的 26 个检查点编号（部分分）；标 ★ 的是 fail-closed 门。
> 评分方可用 `bash tests/test.sh` 复现全部功能与定量条目；视觉条目用 `tests/test_browser.py` 的像素读数或肉眼对照 `app/` 成品。

## A. 视觉（V1–V4）

| # | 条件 | 达标 | 验证方法 | 检查点 |
|---|---|---|---|---|
| V1 | 六种砖外观可辨 | normal 黄 / two 橙 / three 红 / armour 灰蓝 / bomb 紫带白点 / drop 绿带「?」；two / three 底部点数 = hp − 1 | 打开 `app/index.html?level=5` 对照 `brief.md` V1 色值 | — |
| V2 | 球与挡板 | 白球、浅灰挡板带握把；wide 生效时挡板蓝；fire 时球橙 | 接到 wide / fire 后截图 | — |
| V3 | 场地配色 | 背景深蓝 `#1b2430`；第 4 行砖橙（two）、第 5 行砖黄（normal）；空行（0–3）为背景色 | 截图像素：row 4 R>200 且 G<170；row 5 R>200 且 G>170；row 0 与背景同色；挡板处亮度 > 450 | 24 |
| V4 | HUD 四字段 + 提示 + 结束遮罩 | Kiln / Score / Lives / Speed 实时；`serve` 提示「Click or press Space to launch」；`clear` / `over` 遮罩 | 打开页面操作一轮；结束时截图 | — |

## B. 功能（R1–R20）

| # | 规则 | 达标（是 / 否） | 验证方法 | 检查点 |
|---|---|---|---|---|
| ★ | 页面加载 | 无报错、无外部 URL、`__game_state` / `__step` 存在、第 1 关 52 块砖 | 验证器 fail-closed 门 | 门 |
| ★ | 第一次发球 | `launch` → `playing`，球 `vy < 0` 且速度 = 260（验证器自己的常量） | 验证器 fail-closed 门（starter 得 0） | 门 |
| R3 | 发球方向与确定性 | 同 seed 两次 launch 的 `(vx, vy)` 相同（±0.01）；角度 −70°…−30° | 检查点 01、02 | 01, 02 |
| R4 / R10 | 速度恒定 | autopilot 飞 2 s，每 0.1 s 采样速度全部 = 260（±0.5） | 检查点 03 | 03 |
| R5 | 墙反弹 | 左墙：`vx` 由负变正且球在墙内 | 检查点 04 | 04 |
| R6 | 挡板 english | 中心 → −90°；右缘 → −30°（各 ±3°） | 检查点 05、06（合成球落在挡板指定偏移） | 05, 06 |
| R7–R9 | 破砖与计分 | autopilot 打 1 关 ≥ 10 块；`score` = 每块已破砖 `pts` 之和（验证器自己按表算）；two / three 有 chip 记录；已破砖 hp = 0 | 检查点 07、08、08b | 07, 08, 08b |
| R2 | armour | 第 1 关无 armour；打到第 3 关后 4 块 armour 全部 `alive` | 检查点 09、22 | 09, 22 |
| R11 / R12 | wide / life / multi | wide → `paddle.w = 130`；life → 4；multi → 3 球 | 检查点 10、11、12 | 10, 11, 12 |
| R10 / R12 | slow 与计时器 | slow 后所有球 156（±0.5）；`effectsOn.wide > 11`、`slow > 7`；wide 12 s 后回 80 | 检查点 13、14、15 | 13, 14, 15 |
| R13 | 激光 | 激活后 0.25 s 内 ≥ 2 发在场 | 检查点 16 | 16 |
| R9 | fireball | 激活后球穿过第一块砖不反弹（vy 不变号） | 检查点 17 | 17 |
| R14 | 丢球 / 生命 / 结束 | 丢一球 → lives 2 + serve + 新 stuck 球；三丢 → `over`、lives 0；over 后 launch 返回 0 | 检查点 18、19、20 | 18, 19, 20 |
| R16 / R20 | restart | → serve / 3 命 / 0 分 / 52 块全活 | 检查点 21 | 21 |
| R10 | 速度阶梯 | autopilot 破 ≥ 8 块后 `speed == 260 + 10 × speedRamps`（验证器自己算） | 检查点 23 | 23 |
| R20 | 真实输入 | 真实鼠标点击发球 → `playing` | 检查点 25（一次真实 `mouse.click`） | 25 |

## C. 定量（脚本必须算出的数字）

| # | 量 | 值 | 来源 |
|---|---|---|---|
| Q1 | 第 1 关砖数 | 52（13 two + 34 normal + 5 drop），全可破 | R2，`LEVELS[0]` |
| Q2 | 挡板反弹角 | `−90° + hit × 60°`：中心 −90°、边缘 −30° / −150° | R6，`ENGLISH_MAX = 60°` |
| Q3 | 球速 | 260 基础；每 8 块 +10，上限 420；slow × 0.6 → 156 | R10 |
| Q4 | 子步数 | `ceil(speed × dt / 4)`：以 `STEP = 1/120` 计，260 px/s 位移 2.17 px、420 px/s 位移 3.5 px，均为 1 子步；子步上限保证即便以更大 dt 调用也不穿透 20 px 砖 | R4 |
| Q5 | 掉落表 | drop 砖：wide .30 / multi .20 / slow .15 / laser .15 / fire .10 / life .10，和 = 1.0 | R9，`DROP_TABLE` |

## D. 合规

| # | 条件 | 达标 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256）+ `PROVENANCE.md` + `LICENSE`（Apache-2.0）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 量 | 值 |
|---|---|
| Oracle（`solution/solve.sh` 后） | 26 / 26，reward 1.0 |
| Starter（未改） | fail-closed，reward 0 |
| 不变量（`tests/test-invariants.cjs`） | 31 / 31（含 100 种子确定性、30 种子 autopilot 确定性、5 关砖型统计） |
| 前沿模型 ×3 | glm-5.4 1.0/1.0/0.885 · glm-5.3 1.0/1.0/1.0 · glm-4.7 1.0/ERR/1.0（见 `attempts/README.md`） |
