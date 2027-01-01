# Garden Snake：完成一个可自动验证的贪吃蛇游戏核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 贪吃蛇页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、键盘输入、HUD、验证钩子 `window.__game_state()` / `__step()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。食物表、3 张障碍布局、combo / 速度阶梯常量、`freeCells` / `rollFood` / `tickRate` / `state()` 已写好；**七处 `TODO`** 留给你：`turn`、`advance`、`eat`、`die`、`placeFood`、`step` 主体

完整需求见 `brief.md`（客户视角，规则编号 R1–R20）。下面是客户能感知到的规则——**怎么实现由你决定**，验证器只看行为。

## 规则要点

| 编号 | 规则（玩家 / QA 视角） |
|---|---|
| R1 | 24×18 网格，格 24 px；画布 640×480，棋盘左上 `(PAD=32, TOP=24)`。蛇 = `[{r,c}]` 头在前 |
| R2 | 食物表已给：apple 10 分 +1 节 / golden 50 分 +3 / slow 15 分 减速 5 s / shrink 20 分 尾部 −3 / ghost 25 分 穿身 5 s / life 30 分 +1 命。场上**恒有 1 个 apple**；约 35% 的时候还会多出 1 个**特殊食物**（`rollFood` 掷种类，apple 结果变 golden），8 s 后消失。放置用 `g.rng()`，不落在蛇身 / 墙 / 另一个食物上 |
| R3 | 方向键转向。玩家在蛇走一格的时间里连按两下都要生效；按当前方向、按 180° 反向、按不存在的方向 → 忽略。返回 `true/false` 表示是否接受 |
| R4 | 蛇每 tick 走一格；`tickRate = min(16, 8 + speedUps)`（已给），slow 生效时 ×0.5。**速度变化必须精确到 tick**：从 start 起 1.000 s 内恰好走 8 格 |
| R5 | 蛇头越过棋盘任一边 → 从对面出来（四边都穿） |
| R6 | 蛇头撞到障碍 → 死（`wall`）；撞到自己身体 → 死（`self`）。**正在离开的尾巴不算撞**。ghost 生效时穿过身体不死，记 `ghost-pass` 事件 |
| R7 | 吃到食物就吃掉；特殊食物到时消失（记 `special-expire`）；每走一格 `snakeTick +1` |
| R8 | **连击**：距上一次吃东西 4 s 内再吃 → 倍率 +1（最高 ×4），否则回到 ×1。得分 = 分值 × 倍率 |
| R9 | 吃了会长（`grow` 已给）；apple / golden 计入 `apples` |
| R10 | slow / ghost：持续 `dur` 秒（`effectsOn`）；shrink：尾巴掉最多 3 节，但蛇不会短于 3 节，且取消待长的节数；life：`lives +1` |
| R11 | 速度阶梯：**每累计 5 个 apples 提一档**（`speedUps`，最高到 `tickRate` 16），记 `speed-up` |
| R12 | 吃完记 `eat` 事件；apple 被吃掉后要马上再放一个 |
| R13 | 死一次 `lives −= 1`，记 `death`（含 cause / lives / len）；`lives ≤ 0` → `over`。否则**立刻**把蛇挪到重生位置（缩短到约死时的一半、最短 3 节；**重生行必须无障碍、前方一格也无障碍**——用已给的 `spawnAt`），然后**停 1 s** 再继续动（期间 status 为 `respawn`）；连击归 1 |
| R14 | `step(dt)`：`over` / `paused` 直接返回；`respawn` 期间只走时间，到点回 `playing`；正常时累积 dt、每满一个 tick 跑一次 `advance`。引擎以 `STEP = 1/120` 步进——**累积器要让「1 s = 8 格」在任何浮点误差下都成立** |
| R15 | 开局 `ready`，`start()` → `playing`；3 命；蛇长 4，头在 (9, 11) 朝右 |
| R16 | `paused` 时 `step` 不动时间 |
| R17 | 全部以 `STEP = 1/120` 固定步长推进 |
| R18 | 所有输入都走 `__step(dt, inputs)`，不得有旁路 |
| R19 | 同 seed + 同输入脚本 → `state()` 逐字节相同（随机只来自 `g.rng`） |
| R20 | `state()` 契约已给：`time / tick / snakeTick / status / paused / lives / score / apples / speedUps / tickRate / combo / comboLeft / layout / snake / dir / queue / grow / food / special / effectsOn / events`（最近 20 条） |

## 坐标与数据

行 0 在上、列 0 在左。`LAYOUTS[i].rows[r][c] === '#'` 为墙。`FOODS` / `LAYOUTS` / `DIRS` 表已给且**不得改动**。

## 运行时接口（不得改动）

`window.__game_state()` → 见 R20。

`window.__step(dt, inputs)`：`inputs = { turn:'up'|'down'|'left'|'right' } | { start:true } | { pause:bool } | { restart:true } | { food:{r,c,kind} } | { special:{r,c,kind}|null } | { autopilot:bool } | null`（`food` / `special` 是 QA 测试钩子，先于时钟应用），然后推进 `round(dt/STEP)` 步；返回 `{ ok, turned }` / `{ ok, started }` / …或 `null`。

`window.__AUTOPILOT`：验证器置 `true` 后 rAF 不再推进模拟（已实现，别删）。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），`__step` 确定性驱动（用 `food` 钩子摆食物、`turn` 钩子转向）+ 截图像素 + 一次真实键盘事件。共 **22 个检查点**（21 编号 + 03b，部分分）。

**先过门（否则 0 分）**：页面加载无报错、钩子齐全、无外部 URL、初始 `ready / 3 命 / 长 4 / tickRate 8 / 头 (9,11)`、**start 后 1 秒蛇头恰好前进 8 格**——全部由验证器自己的常量判定。starter 的 `advance` 什么都不做，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 01 | start → playing；1 s = 8 tick，头 c = 19 |
| 02 | 两个快速转向都入队（up 后 left），4 tick 后头 (8, 12) |
| 03 / 03b | 180° 反向被拒（`turned:false`）；非反向被接受 |
| 04 | 向右 24 格穿墙回到 c = 11，lives 3 |
| 05 | 吃 apple：+10、combo 1、长 5、apples 1、新 apple 在空闲格 |
| 06 | 4 s 内第二个 apple → 20 分（combo 2）、`comboLeft > 3` |
| 07 | 4.5 s 后第三个 apple → 10 分（combo 回 1） |
| 08 | combo 窗口内 golden → 100 分（50 × 2）、+3 节（长度 9 或 10，取决于吃到的那一 tick 是否已计生长） |
| 09 | slow：tickRate 4、剩余 > 4 s；5.2 s 后回 8 |
| 10 | shrink：长 −3（不低于 3） |
| 11 | ghost：穿过自己身体不死，记 `ghost-pass` |
| 12 | life：lives 4、+30 |
| 13 | 速度阶梯：5 apples → 9，10 → 10（`speedUps 2`） |
| 14 | 自撞：`death:self`、lives 2、**立刻**出现在重生位置、1 s 后 `respawn` 恢复、长 = 死时长的一半（向上取整，最短 3） |
| 15 | layout 2 撞树篱：`death:wall`、lives 2、**死后立即**重生存活行且前方一格无墙 |
| 16 | 第三次死 → `over`、lives 0；over 后 `step` 时间不动 |
| 17 | pause 时间冻结，取消后恢复 |
| 18 | restart → ready / 3 / 0 / 长 4 / 头 (9,11) |
| 19 | 同 20 s 输入脚本两次 `state()` 逐字节相同 |
| 20 | 像素：地板浅绿、蛇头深绿、墙灰蓝 |
| 21 | **真实键盘** ArrowUp 入队并在下一 tick 生效 |

任何文件引用外部 URL、`__game_state` / `__step` 缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

中等偏上。贪吃蛇的规则人人会写，难点全在**边界与浮点**：固定步长累积器不加容差，`1/120 × 120` 会比 1.0 少一丁点，1 s 就只走 7 格（01 直接 0 分）；转向队列要允许一 tick 内两次转向，但「反向」必须相对**已排队**的方向判断而不是当前方向，否则 02/03b 对不上；自撞检测里**尾巴格是安全的**——除非这一 tick 正在生长——而 ghost 要在同一个判断里放行并记事件（11/14）；连击窗口按秒数算而不是按 tick（06/07）；重生长度取**死时**长度的一半（14），重生行必须无墙否则立刻再死（15）；速度阶梯按累计 apples 推导而不是每次 +1（13）。验证器的 01、02、11、14、15、16 专门盯这几处——这些细节 brief 里都只有现象描述，需要你自己推出来。
