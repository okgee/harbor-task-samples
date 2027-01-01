# Kiln Breaker：完成一个可自动验证的打砖块游戏核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 打砖块游戏页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、鼠标 / 键盘输入、HUD、验证钩子 `window.__game_state()` / `__step()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。砖型 / 道具表、5 关布局、速度阶梯规则、固定步长时钟、`state()` 契约已写好；**七处 `TODO`** 留给你：`launch`、`activate`、`damageBrick`、`stepBalls` 主体、autopilot 分支（`stepPaddle`）、`stepLasers`、`stepPowerups`

完整需求见 `brief.md`（客户视角，规则编号 R1–R20）。下面是要点。

## 规则要点

| 编号 | 规则 |
|---|---|
| R1 | 13 列 × 8 行砖场，格 48×24 px，砖块 44×20（`brickRect`）。画布 640×480，左 / 右 / 上墙在 `PAD=20` / `TOP−20=40`，挡板 `y = H−36` |
| R2 | 6 种砖（表已给）：normal 1 hp 10 分 / two 2 hp 20 / three 3 hp 30 / armour **∞** / bomb 爆 3×3 / drop 掉道具。5 关布局 `LEVELS` 已给，**不得改动** |
| R3 | `launch`：每个 stuck 球以 `ballSpeed(g)` 大小、`g.rng()` 给出的 **−70°…−30°** 方向（向上）出发；`serve → playing`；返回发射数 |
| R4 | 飞行球每步先把速度**归一到** `ballSpeed(g)`（阶梯 / 减速），再按 **≤4 px 的子步** 积分（防穿透 20 px 砖） |
| R5 | 三面墙反弹（左 / 右 / 上），并把球推回墙内 |
| R6 | **挡板 english**：只在球**下降时**判定；`hit = (球x − 挡板中心) / (挡板半宽)` 夹到 [−1,1]，反弹角 `−90° + hit × 60°`，速度 = `ballSpeed(g)` |
| R7 | 砖碰撞侧向：比较球心到砖块两轴的**穿透量**，翻较小的那一轴（`reflectSide`） |
| R8 | `damageBrick`：armour 永不破（记 `clank`）；否则 `hp −= 1`，hp > 0 = chip 不加分；hp ≤ 0 → `alive=false`、`bricksBroken+1`、`score += pts` |
| R9 | bomb 破时把 3×3 内所有**非 armour** 砖一并打掉（每块计 `bricksBroken` 和分）；drop 砖破时按 `DROP_TABLE.drop` 用 `g.rng()` 掷一个道具从砖中心下落（90 px/s） |
| R10 | 速度阶梯：每破 **8** 块可破砖 `speedRamps +1`（上限 16），`ballSpeed = min(420, 260 + 10 × ramps)`；slow 生效时再 **×0.6** |
| R11 | 6 种道具（表已给）：wide 挡板 130 / 12 s · multi 每个飞行球裂成 3（±25°，同速）· slow 8 s · laser 每 0.25 s 从挡板两端发 2 发（500 px/s，1 hp）· fire 8 s 穿透不反弹 · life +1 命。接到时 `caught.push(kind)` |
| R12 | `activate` 实现 R11；计时器 `effectsOn[kind] = time + dur`，到期由 `stepPaddle` 复位（已实现） |
| R13 | 激光以 500 px/s 上升，进入某块活砖矩形 → `damageBrick(…, true)` 并消失；出顶 → 消失 |
| R14 | 球落出底部 → 移除；场上没球了 → `lives −= 1`；`lives ≤ 0` → `over`，否则 `serve` + 重置挡板 / 效果 + 新 stuck 球 |
| R15 | `bricksBroken ≥ bricksTotal` → `clear`（armour 不计入 total） |
| R16 | `clear` / `over` 时 `step()` 直接返回；`launch` 只发射 stuck 球 |
| R17 | autopilot（验证器 / 演示模式）：挡板追**最低的下降球**，偏移 **45%** 挡板宽让反弹带角度；只有 stuck 球时回中。手动模式（已实现）：左右键 420 px/s |
| R18 | 全部以 `STEP = 1/120` 固定步长推进；`stepPaddle → stepBalls → stepLasers → stepPowerups` 顺序**不得改** |
| R19 | 同 seed + 同输入脚本 → `state()` 逐字节相同（随机只来自 `g.rng`） |
| R20 | 所有输入都走 `__step(dt, inputs)`，不得有旁路 |

## 坐标与数据

像素坐标，(0,0) 在画布左上。砖用 `(r, c)` 寻址，`brickRect(b)` 给像素矩形。`BRICKS` / `POWERUPS` / `DROP_TABLE` / `LEVELS` 表已给且**不得改动**。

## 运行时接口（不得改动）

`window.__game_state()` → `{ time, tick, level, lives, score, status, paddle:{x,w,y}, balls:[{x,y,vx,vy,stuck,fire}], bricks:[{id,r,c,type,hp,alive}], powerups:[{kind,x,y}], lasers, effectsOn:{wide,slow,laser,fire}, bricksBroken, bricksTotal, ballsLost, caught, speedRamps }`（armour 的 `hp` 输出为 **−1**）

`window.__step(dt, inputs)`：`inputs = { left, right } | { paddle_x } | { launch:true } | { next_level:true } | { restart:true } | { powerup:'wide'|… } | { autopilot:bool } | null`，先应用输入再推进 `round(dt/STEP)` 步；返回 `{ ok, … }` 或 `null`。

`window.__AUTOPILOT`：验证器置 `true` 后 rAF 不再推进模拟（已实现，别删）。

`launch()` 返回发射的球数。`nextLevel()` 返回 `{ ok:true, level }` 或 `{ ok:false, reason }`。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），**真实鼠标点击发球** + `__step` 确定性驱动（autopilot 批量推进）+ 截图像素。共 **26 个检查点**（部分分）。

**先过门（否则 0 分）**：页面加载无报错、钩子齐全、无外部 URL、第 1 关 **52 块砖**、**第一次 launch 球必须向上且速度 = 260**——全部由验证器自己的常量判定。starter 的 `launch` 什么都不做，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 01 | launch → playing，球向上 260 px/s |
| 02 | 同 seed 两次 launch 向量相同 |
| 03 | 飞行 2 s 速度恒 260 |
| 04 | 左墙反弹（vx 由负变正） |
| 05–06 | 挡板 english：中心 → −90°，右缘 → −30°（±3°） |
| 07 | autopilot 打 1 关：破 ≥10 块且 `score` = 破砖分之和 |
| 08 / 08b | two / three 砖有 chip 但仍活着；每块已破砖 hp = 0 |
| 09 | armour 全部仍活 |
| 10–12 | wide → 130；life → 4；multi → 3 球 |
| 13–15 | slow → 156；`effectsOn` 倒计时；wide 12 s 后回 80 |
| 16 | laser 激活后 ≥2 发 |
| 17 | fireball 破砖不反弹（vy 不变号） |
| 18–20 | 丢球 → lives 2 / serve；三丢 → over；over 后 launch 返回 0 |
| 21 | restart → serve / 3 命 / 0 分 / 52 砖 |
| 22 | `?level=3` → 4 块 armour |
| 23 | 速度阶梯：破 ≥8 后 `speed = 260 + 10 × ramps` |
| 24 | 像素：第 4 行橙 two、第 5 行黄 normal、空行深色、挡板浅色 |
| 25 | **真实鼠标**点击发球 |

任何文件引用外部 URL、`__game_state` / `__step` 缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

专家。打砖块的难点不在规则数量而在**几何与时序**：球以 260–420 px/s 飞、砖只有 20 px 高，不做子步就会穿透；挡板反弹角必须由**命中位置**决定而不是简单 `vy = −vy`，否则验证器的 05/06（−90° / −30°）拿不到；砖块反弹要选**穿透较小**的轴，否则擦边会翻错方向让 03（速度恒定）和 07（破砖数）失败；`activate` 要把计时器写到 `effectsOn` 而不是直接改状态，否则 14/15 的倒计时和到期复位对不上；丢球判定要在球**完全**离开画布之后、且要在多球时只在最后一球丢才扣命。验证器的 05–07、13、17、23 专门盯这几处。
