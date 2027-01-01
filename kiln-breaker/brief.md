# Kiln Breaker — 原始需求（Original Brief）

> 真实委托形态的需求文档。客户：一家做休闲网页小游戏的发行商（匿名）。本文件是制作人视角的原始需求，含两轮演进；每条规则带编号 **R#**，参考成品与验收 rubric 用同一套编号对账。
> Language: bilingual (中文为主，关键术语附英文)。Difficulty: 专家 — 复杂度来自子步积分 + 挡板 english + 砖块侧向判定 + 6 种道具的计时器语义 + 速度阶梯的耦合，不来自长度。

---

## 0. 委托背景

客户要在网页上做一款**打砖块**（breakout / arkanoid），用于一个「街机合集」页面。要求零依赖、打开即玩、可嵌入 iframe。客户明确说：「别做一个只有一种砖、球速度永远不变的 demo。砖要分种类——多次击打、打不穿的、会炸的、会掉道具的；道具至少六种而且真的不一样；球速要随进度加快；挡板要能『切球』，打在边上球会斜着飞。还有，我们要能用脚本自动测，所以整局必须可复现。」

## 1. 交付形态

| 项 | 要求 |
|---|---|
| 平台 | 现代桌面 / 平板浏览器（Chrome / Edge / Safari / Firefox 近两年版本） |
| 技术 | **HTML + CSS + 原生 JavaScript，Canvas 2D**；不得引入任何第三方库、字体文件、CDN 或网络请求 |
| 启动 | 双击 `index.html`（`file://`）即可运行；无构建步骤、无服务器依赖 |
| 素材 | 6 种砖、6 种道具胶囊、挡板（普通 / 加宽）、球（普通 / 火球）、激光、HUD 条、第 1 关整图 — 见 `assets/`（参考草图）；成品用代码绘制即可 |
| 可测性 | 核心逻辑与渲染分离；提供确定性驱动接口（见 R20），让自动化脚本可以按固定输入复现整局；**验证器要能把挡板交给引擎自动驾驶**（见 R17） |

## 2. 游戏规则（编号 R1–R20）

### 场地与砖

- **R1 场地**：画布 **640×480** px。砖场 **13 列 × 8 行**，每格 48×24，砖块本身 44×20（四周各留 2 px）。砖场左上角在 `(PAD=20, TOP=60)`。墙：左 `x=20`、右 `x=620`、上 `y=40`（即 `TOP−20`，给 HUD 留一条）。挡板 `y = H − 36 = 444`，高 12，宽 80（加宽 130）。
- **R2 砖型**（表已给，不得改）：

| 类型 | 代码 | hp | 分 | 特殊 |
|---|---|---|---|---|
| normal | `n` | 1 | 10 | — |
| two | `t` | 2 | 20 | 第一次击打 chip，第二次破 |
| three | `T` | 3 | 30 | 两次 chip 后破 |
| armour | `a` | ∞ | 0 | **永不破坏**，球 / 激光都会反弹；不计入 `bricksTotal` |
| bomb | `b` | 1 | 50 | 破时炸掉 3×3 内所有非 armour 砖（每块计分计数） |
| drop | `d` | 1 | 15 | 破时按掉落表掷一个道具 |

  五关布局 `LEVELS`（13 字符 × 8 行的字符串数组）已给。第 1 关 52 块全可破（13 two + 34 normal + 5 drop）；第 2 关起出现 armour 和 bomb。

### 球与物理

- **R3 发球**：`serve` 状态下一个 stuck 球贴在挡板上。`launch()` 对每个 stuck 球给速度 `ballSpeed(g)`、方向角 `(−70 + 40 × rng)°`（即 −70°…−30°，向上），标记 `stuck=false`；若有发射且状态为 `serve` → `playing`。返回发射数。
- **R4 积分**：每个飞行球每步先把速度向量**归一**到当前 `ballSpeed(g)`（这样阶梯 / 减速即时生效且不漂移），然后按**子步 ≤ 4 px** 积分（`moves = ceil(speed × dt / 4)`）。不做子步会穿透 20 px 的砖。
- **R5 墙**：左 / 右 / 上三面。球越墙 → 推回墙内并翻转对应分量。
- **R6 挡板 english**：只在球**下降**（`vy > 0`）且与挡板矩形相交时判定。`hit = (球x − 挡板中心x) / (挡板半宽)`，夹到 `[−1, 1]`；反弹角 `= −90° + hit × 60°`；速度大小 = `ballSpeed(g)`；球被放到挡板上方。中心命中垂直向上，边缘命中 ±60°。
- **R7 砖块侧向**：球心与砖块矩形相交时，比较两轴穿透量 `overX = (r + w/2) − |球x − 砖中心x|`、`overY` 同理，**翻较小的那一轴**。每个子步最多处理一块砖（fireball 除外）。
- **R10 速度阶梯**：每破 **8** 块可破砖 `speedRamps += 1`（上限 16）；`ballSpeed = min(420, 260 + 10 × speedRamps)`；slow 生效时再 **× 0.6**。

### 砖块伤害

- **R8 `damageBrick(g, b, byLaser)`**：armour → 记 `clank` 事件，返回。否则 `hp −= 1`；`hp > 0` → chip（记事件，不加分）；`hp ≤ 0` → `alive = false`、`bricksBroken += 1`、`score += pts`、记 `break`；然后检查 R10 的阶梯。
- **R9 特殊砖**：bomb 破时遍历所有活砖，`|Δr| ≤ 1 且 |Δc| ≤ 1` 的非 armour 砖一并 `alive = false`、计数、加分（记 `break` 事件带 `by:'blast'`），并推一个 `boom` 特效。drop 砖破时 `rollDrop(g, 'drop')`：用 `g.rng()` 按 `DROP_TABLE.drop = wide .30 / multi .20 / slow .15 / laser .15 / fire .10 / life .10` 掷一个，推一个下落道具（`vy = 90`，从砖中心出发）。

### 道具

- **R11 六种道具**（表已给）：

| 道具 | 持续 | 效果 |
|---|---|---|
| wide | 12 s | 挡板宽 130（`clampPaddle`） |
| multi | — | 每个**飞行**球裂成 3：原球 + 两份 ±25° 同速副本（继承 `fire`） |
| slow | 8 s | 球速 × 0.6（通过 `ballSpeed` 实现） |
| laser | 10 s | 每 **0.25 s** 从挡板两端各发一枚激光（`LASER_RATE = 4`） |
| fire | 8 s | 所有球 `fire = true`：碰砖不反弹、一个子步可连续破多块 |
| life | — | `lives += 1` |

- **R12 `activate(g, kind)`**：实现 R11。计时器写 `effectsOn[kind] = time + dur`；**总是** `g.caught.push(kind)`。到期复位由 `stepPaddle` 完成（wide 到期 → 挡板回 80；fire 到期 → 所有球 `fire=false`；laser 由 `time < effectsOn.laser` 判定）。
- **R13 激光**：以 500 px/s 上升，`l.x` 在某活砖矩形 x 范围内且 `l.y` 在其 y 范围内 → `damageBrick(g, br, true)` 并移除该激光；`l.y < TOP − 20` → 移除。
- 道具下落：90 px/s；与挡板（±8 px 宽容）相交 → `activate` 并移除；出底 → 移除（已实现）。

### 状态与结束

- **R14 丢球与生命**：球**完全**离开画布底部（`y − r > H`）→ 移除。当场上没有球且状态是 `playing` / `serve`：`lives −= 1`；`lives ≤ 0` → `over`；否则 → `serve`，`effectsOn` 清零、挡板回 80、新 stuck 球。开局 **3** 命。
- **R15 过关**：`bricksBroken ≥ bricksTotal`（armour 不计入）→ `clear`。`nextLevel()` 只在 `clear` 时有效，`level+1`、重置效果 / 挡板 / 球 / 道具 / 激光，进入 `serve`；第 5 关后 `last-level`。
- **R16 终态**：`clear` / `over` 时 `step()` 直接返回（`time` 不动）；`launch` 只发射 stuck 球，`over` 时返回 0。
- **R17 autopilot**（QA 要求）：`g.autopilot = true` 时挡板由引擎控制——追**y 最大的下降球**，目标位置 = 球 x − 挡板半宽 **+ 45% 挡板宽 × 方向**（球在右半场向左偏、反之向右偏），这样反弹总带角度，不会垂直弹到死循环；只有 stuck 球时回中；`serve` 状态 0.5 s 后自动 `launch`。手动模式：左右键 420 px/s。
- **R18 时钟**：全部以 `STEP = 1/120` 固定步长推进。`step()` 内顺序 `stepPaddle → stepBalls → stepLasers → stepPowerups`，不得改。
- **R19 确定性**：同 seed + 同操作脚本 → `state()` 逐字节相同。随机只来自 `g.rng`（mulberry32），不用 `Math.random`。
- **R20 输入**：鼠标移动 / 左右键控挡板；**点击 / Space** 发球；过关后 **Space / 点击** 进下一关；**R** 重开。所有操作最终都经 `__step(dt, inputs)` 可复现。

### 视觉（V1–V4）

- **V1 六种砖一眼可辨**：normal 黄 `#f5c542`、two 橙 `#f2915a`、three 红 `#e5484d`、armour 灰蓝 `#6b7a8f`、bomb 紫 `#9a5bd6` 中央白点、drop 绿 `#7cc243` 白色「?」。two / three 底部的深色小点数 = `hp − 1`（chip 后少一个）。
- **V2 球与挡板**：白球（fire 时橙 `#ff7043`），挡板浅灰 `#e9ecef`（wide 生效时蓝 `#4f7bde`）中央深灰握把。
- **V3 场地**：背景深蓝 `#1b2430`，砖场边框 `#3b4a5c` 4 px。道具胶囊 24×20 圆角，颜色同 `POWERUPS` 表，上写两个字母缩写。
- **V4 HUD**：顶部显示 Kiln / Score / Lives / Speed；`serve` 时提示「Click or press Space to launch」；`clear` / `over` 时叠深色遮罩显示大标题和分数。

## 3. 可测性接口（R20 的另一半，客户 QA 要求）

参考成品必须暴露：

```js
window.__game_state()          // → 可 JSON 序列化的完整状态（见下）
window.__step(dt, inputs)      // 以固定步长推进 dt 秒；inputs = { left, right } | { paddle_x } | { launch:true } | { next_level:true } | { restart:true } | { powerup:'wide'|'multi'|'slow'|'laser'|'fire'|'life' } | { autopilot:bool } | null
window.__AUTOPILOT             // 验证器置 true 后，requestAnimationFrame 循环不再推进模拟（渲染继续），只由 __step 推进
window.__ENGINE                // → { COLS, ROWS, CELL_W, CELL_H, W, H, STEP, PAD, TOP, BRICKS, POWERUPS, LEVELS, BALL_SPEED, PADDLE_W, PADDLE_WIDE, PADDLE_Y }（只读表，供验证器核对）
```

`__game_state()` 字段：`time`（秒，3 位小数）、`tick`、`level`（1–5）、`lives`、`score`、`status ∈ {"serve","playing","clear","over"}`、`paddle{x,w,y}`、`balls[]`（`x, y, vx, vy, stuck, fire`，坐标 2 位小数）、`bricks[]`（`id, r, c, type, hp, alive`；armour 的 hp 输出 **−1**）、`powerups[]`（`kind, x, y`）、`lasers`（数量）、`effectsOn{wide,slow,laser,fire}`（剩余秒数，1 位小数）、`bricksBroken`、`bricksTotal`、`ballsLost`、`caught[]`、`speedRamps`。

URL 参数 `?seed=20260102&level=1` 固定种子与起始关，用于复现。

## 4. 演进记录（两轮）

**v1（初稿）**：一种砖、固定球速、没有道具。客户反馈「这不是 2020 年代的打砖块，这是 1976 年的。砖要分种类，要有道具，球速要变。」

**v2（第一轮修订）**：六种砖（含 armour / bomb / drop）、六种道具、速度阶梯、挡板 english、五关布局。客户反馈「QA 说没法自动化——挡板要人操作，球一丢就没法复现。给我一个引擎自己接管的模式，还要能把整局用脚本跑出来。」

**v3（第二轮修订 → 本版）**：autopilot（R17）、`__step` / `__AUTOPILOT` / `__ENGINE` 确定性接口、`?level=N` 跳关。客户确认此版为交付版。

## 5. 明确不做（客户确认的排除项）

关卡编辑器、局外分数、音频、移动端触控专属手势、多人对战、任何第三方库或字体。

## 6. 验收（客户 QA 原话）

「挡板打在边上球要斜着飞，角度得是算出来的不是随机的。砖被擦到边要往对的方向弹。道具计时器要能从外面读到还剩几秒。球速加快要能从状态里看出是第几级。autopilot 模式下一关要真能打完——别给我一个球在上面垂直弹到天荒地老的。」→ 见 `rubric.md`。
