# Garden Snake — 原始需求（Original Brief）

> 真实委托形态的需求文档。客户：一家做休闲网页小游戏的发行商（匿名）。本文件是制作人视角的原始需求，含两轮演进；每条规则带编号 **R#**，参考成品与验收 rubric 用同一套编号对账。
> Language: bilingual (中文为主，关键术语附英文)。Difficulty: 专家（订单档位）— 复杂度来自固定步长下的 tick 累积、转向队列、自撞 / 尾巴 / ghost 三者交织的碰撞判定、连击计时、重生位置，不来自长度。**本文件只描述玩家能看到的现象；怎么实现由承包方决定，验收只看行为。**

---

## 0. 委托背景

客户要在网页上做一款**贪吃蛇**，用于一个「街机合集」页面。要求零依赖、打开即玩、可嵌入 iframe。客户明确说：「别做一个只有苹果、速度永远不变的 demo。食物要分种类——加分的、缩短的、穿墙的、加命的；吃东西要能连击；蛇要随进度变快；撞死要能重生。还有，我们要能用脚本自动测，所以整局必须可复现，而且测试要能把食物摆在指定格子上。」

## 1. 交付形态

| 项 | 要求 |
|---|---|
| 平台 | 现代桌面 / 平板浏览器（Chrome / Edge / Safari / Firefox 近两年版本） |
| 技术 | **HTML + CSS + 原生 JavaScript，Canvas 2D**；不得引入任何第三方库、字体文件、CDN 或网络请求 |
| 启动 | 双击 `index.html`（`file://`）即可运行；无构建步骤、无服务器依赖 |
| 素材 | 6 种食物、蛇头（右 / 上）、身体（横 / 竖 / 拐角）、尾巴、ghost 变体 ×2、地板两色、树篱墙、HUD 条、第 2 关整图 — 见 `assets/`（参考草图）；成品用代码绘制即可 |
| 可测性 | 核心逻辑与渲染分离；提供确定性驱动接口（见 §3），让自动化脚本可以按固定输入复现整局；**验证器要能把食物摆到指定格子、把方向盘成脚本**（QA 钩子） |

## 2. 游戏规则（编号 R1–R20）

### 场地与蛇

- **R1** 24 列 × 18 行网格，格 24 px；画布 640×480，棋盘左上角在 `(32, 24)`。蛇是格子数组，头在前。三张障碍布局（Meadow 空场 / Hedges 树篱 / Crossing 十字），`?layout=1..3` 选择，表已给。
- **R15** 开局 `ready`（按方向键或 `start` 开始）；3 条命；蛇长 4，头在 (9, 11) 朝右。
- **R4** 蛇每 **tick** 走一格。基准 8 tick/s，随进度加快到最多 16；slow 生效时减半。客户 QA 原话：「从按下开始算，**整整一秒必须恰好走 8 格**——我们的帧率测试工具对这个很敏感。」
- **R5** 蛇头越过任一边 → 从对面出来（四边都穿，不是只有左右）。

### 转向

- **R3** 方向键 / WASD 转向。客户原话：「玩家在蛇走一格的时间里连按两下都要算——比如先上后左，不能吃掉第二下。但是按当前方向、按 180° 掉头、按不存在的键，都不许有反应。`turn` 返回有没有接受。」
- **R18** 键盘和脚本走同一条路。

### 食物（表已给，不得改动）

| kind | 分 | 效果 | 权重 |
|---|---|---|---|
| apple | 10 | +1 节 | 50 |
| golden | 50 | +3 节 | 15 |
| slow | 15 | 减速 5 s | 12 |
| shrink | 20 | 尾巴掉最多 3 节（不低于 3 节），取消待长的节数 | 10 |
| ghost | 25 | 5 s 内可穿过自己身体 | 8 |
| life | 30 | +1 命 | 5 |

- **R2** 场上**恒有 1 个 apple**。此外每次放置 apple 时约 **35%** 的概率额外出现 **1 个特殊食物**（按权重掷种类，掷到 apple 算 golden），存在 **8 s** 后消失。放置用种子随机数 `g.rng()`，不落在蛇身、墙或另一个食物上。`rollFood` 已给。
- **R12** 吃掉 apple 后要立刻再放一个。吃到任何食物记 `eat` 事件。

### 连击与速度

- **R8** **连击**：距上一次吃东西 **4 s 内**再吃 → 倍率 +1（最高 ×4），否则回到 ×1。得分 = 分值 × 倍率。QA：「连击要按真实秒数算，不是按走了几格。」
- **R9** 吃了会长（`grow` 已给）；apple 和 golden 都计入 `apples`。
- **R11** 速度阶梯：**每累计 5 个 apples 提一档**（`speedUps`，最高到 16 tick/s），提档时记 `speed-up`。QA：「别做成吃一个加一点——是每五个跳一档。」

### 碰撞与死亡

- **R6** 蛇头撞到障碍 → 死（`cause: 'wall'`）；撞到自己身体 → 死（`cause: 'self'`）。两条客户 QA 原话：「**蛇头追上正在离开的尾巴不算撞**——我玩过的贪吃蛇没有一款这个算死的。」「ghost 生效时穿过身体不死，但要记一个 `ghost-pass` 事件，我们要统计这个道具的使用率。」
- **R13** 死一次 `lives −= 1`，记 `death` 事件（含 `cause / lives / len`——`len` 是死时的长度）；`lives ≤ 0` → `over`（记 `over`）。否则**立刻**把蛇挪到重生位置（缩短到约死时的一半、最短 3 节；**重生那一行必须没有障碍，而且前方一格也没有**——已给的 `spawnAt` 负责选行，调用方负责传长度），然后**停 1 s** 再动（期间 status 为 `respawn`，动起来时记 `respawn`）；连击归 1。QA：「上一版是尸体在墙上停一秒再闪现，玩家以为是卡了——死了要马上出现在新位置，然后停一秒给人反应时间。重生完立刻又死一次也是最蠢的 bug。」
- **R14** `step(dt)`：`over` / `paused` 直接返回；`respawn` 期间只走时间（蛇不动），到点回 `playing`（记 `respawn`）；正常时累积 dt、每满一个 tick 跑一次 `advance`。引擎以 **`STEP = 1/120`** 固定步长推进，**R4 的「1 s = 8 格」必须在浮点累加下依然精确成立**。
- **R16** `paused` 时 `step` 不动时间。
- **R17** 全部以 `STEP = 1/120` 推进，不得用可变步长。

### 视觉（V1–V4）

- **V1** 地板两色棋盘（浅绿 / 略深绿），墙用灰蓝树篱砖，与 `assets/tiles/` 一致。
- **V2** 蛇：头深绿带白眼，身体略浅，尾巴收尖；ghost 生效时整体换蓝色变体（`assets/snake/ghost-*.png`）。
- **V3** 食物按 `FOODS[kind].color` 绘制，apple / golden 圆形，slow 蜗牛环，shrink 菱形，ghost 幽灵形，life 心形。
- **V4** HUD 条显示关卡名 / Score / Lives / Apples / Speed / Combo（含剩余秒）/ Length / Status / 生效中的道具。

### 可复现

- **R19** 同 seed + 同输入脚本 → `state()` 逐字节相同。所有随机只来自 `g.rng`。
- **R20** `state()` 契约见 §3。

## 3. 可测性接口（R20 的另一半，客户 QA 要求）

参考成品必须暴露：

```js
window.__game_state()          // → 可 JSON 序列化的完整状态（见下）
window.__step(dt, inputs)      // 以固定步长推进 dt 秒；inputs = { turn:'up'|'down'|'left'|'right' } | { start:true } | { pause:bool } | { restart:true } | { food:{r,c,kind} } | { special:{r,c,kind}|null } | { autopilot:bool } | null
window.__AUTOPILOT             // 验证器置 true 后，requestAnimationFrame 循环不再推进模拟（渲染继续），只由 __step 推进
window.__ENGINE                // → { COLS, ROWS, CELL, W, H, STEP, PAD, TOP, TICK_RATE, TICK_RATE_MAX, SPEED_EVERY, COMBO_WINDOW, COMBO_MAX, FOOD_LIFE, START_LIVES, FOODS, LAYOUTS }（只读表，供验证器核对）
```

`food` / `special` 是 **QA 测试钩子**：在推进时钟之前把 apple 槽 / 特殊槽直接摆到指定格子（`special: null` 清除）。QA 原话：「我们要能测『吃到一个 golden 之后 3 秒内再吃 apple 得多少分』，不能靠运气等随机。」

`__game_state()` 字段：`time`（秒，3 位小数）、`tick`（引擎步数）、`snakeTick`（蛇走的格数）、`status ∈ {"ready","playing","respawn","over"}`、`paused`、`lives`、`score`、`apples`、`speedUps`、`tickRate`、`combo`、`comboLeft`（连击剩余秒，1 位小数）、`layout`（1–3）、`layoutName`、`snake[]`（`{r,c}` 头在前）、`dir`、`queue`（已排队转向数）、`grow`、`food`（`{r,c,kind}` 或 null）、`special`（`{r,c,kind,left}` 或 null）、`effectsOn{slow,ghost}`（剩余秒）、`events`（最近 20 条 `{t, type, …}`）。

事件类型：`start-run` · `wrap{r,c}` · `eat{kind,r,c,pts,combo}` · `death{cause,lives,len}` · `over{score}` · `respawn{len}` · `ghost-pass{r,c}` · `special-expire{kind}` · `speed-up{tickRate}`。

URL 参数 `?seed=20260102&layout=1` 固定种子与布局，用于复现。

## 4. 演进记录（两轮）

**v1（初稿）**：只有苹果、固定 8 tick/s、撞了就 game over。客户反馈「这是 1976 年的贪吃蛇。食物要分种类，要能连击，速度要变，死了要能重生。」

**v2（第一轮修订）**：六种食物、连击、速度阶梯、三条命 + 重生、三张布局、slow / ghost 道具。客户反馈「QA 说没法自动化——食物随机出现，等一个 golden 要跑几十局。给我一个能把食物摆到指定格子的钩子。」

**v3（第二轮修订 → 本版）**：`__step` 的 `food` / `special` QA 钩子、`__AUTOPILOT` / `__ENGINE`、`?layout=` 跳关。客户确认此版为交付版。

## 5. 明确不做（客户确认的排除项）

关卡编辑器、局外最高分存储、音频、移动端触控手势、多人对战、任何第三方库或字体。

## 6. 验收（客户 QA 原话）

「从开始算一秒必须正好走八格。连按两下转向都要算，掉头不许。追尾巴不算死，ghost 穿身要记事件。连击按秒算，每五个苹果跳一档速度。死了重生的地方不能是墙。脚本跑两遍结果要一模一样。」→ 见 `rubric.md`。
