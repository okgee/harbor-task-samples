# Ridge Watch：完成一个可自动验证的固定路径塔防游戏核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 塔防游戏页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、鼠标 / 键盘输入、HUD、建造面板、验证钩子 `window.__game_state()` / `__step()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。蛇形路径、塔 / 敌 / 波次表、升级曲线、固定步长时钟、`state()` 契约已写好；**七处 `TODO`** 留给你：`canPlace`、`stepSpawner`、`stepEnemies` 主体、`pickTarget`、`dealDamage`、`fire`、`stepProjectiles`

完整需求见 `brief.md`（客户视角，规则编号 R1–R20）。下面是要点。

## 规则要点

| 编号 | 规则 |
|---|---|
| R1 | 16×10 网格，一条蛇形车道（84 格，从 (0,0) 进、(8,15) 出）。敌人沿车道走，带浮点 `dist`（已走过的格数）；`distToCell(d)` 已给 |
| R2 | 塔只能建在**草地**格：网格内、非车道、无塔、`gold ≥ cost`。拒绝原因固定为 `out-of-grid` / `on-path` / `occupied` / `no-gold` / `unknown-tower` |
| R3 | 波次按表刷怪：每波若干组，组间 **1.2 s**，组内每 `gap` 秒一只，组首只在组开始后的**下一 tick** 出现 |
| R4 | 敌人每步前进 `speed × dt` 格；被减速时 **×0.5** |
| R5 | `dist ≥ pathLength()` → 敌人消失、**扣 1 命** |
| R6 | 索敌：射程内（到塔格中心距离 ≤ `range`）、沿车道**最靠前**的活敌 |
| R7 | 伤害 = `max(1, round(dmg − armour))`；击杀奖励 `bounty` 金 + `bounty×10` 分，塔 `kills+1` |
| R8 | gun / cannon / frost 发**追踪弹**（8 格/s），到达才结算；目标已死则子弹消失 |
| R9 | 特效：cannon 对落点 `splash` 格内所有敌人造成伤害；frost 命中后 `slowUntil = time + slowFor`；tesla **瞬发**并连锁到前一只 1.5 格内最近的 ≤3 只，每跳伤害 ×0.7 |
| R10 | 每塔冷却 `1/rate` 秒 |
| R11 | 升级 3 级：伤害 ×1 / ×1.6 / ×2.56，射程 +0 / +0.2 / +0.4；费用 = `round(base × 0.7 × 当前等级)`；满级拒绝 `max-level` |
| R12 | 出售退 `floor(总投入 × 0.6)` |
| R13 | 开局 220 金、20 命；`?wave=N` 从第 N 波前的建造阶段开始，额外 `(N−1)×60` 金 |
| R14 | 清波奖励 **+20 金 +100 分**；第 12 波清完 → `won` |
| R15 | 命 ≤ 0 → `lost`（立即，优先于清波） |
| R16 | 建造阶段才能 `startWave`；刷怪中再按 → 拒绝 `reason: 'spawning'` |
| R17 | 全部以 `STEP = 1/30` 固定步长推进；`speed ×2` 时 `dt×2`；`paused` 时 `step()` 直接返回 |
| R18 | 所有建造操作走 `placeTower / upgradeTower / sellTower`；重开用 `E.createGame({seed, wave})` |
| R19 | 同 seed + 同操作脚本 → 逐字节相同的状态（目前没有随机，但仍须保证浮点顺序稳定） |
| R20 | 所有输入都走 `__step(dt, inputs)`，不得有旁路 |

## 坐标与数据

行 0 在上、列 0 在左。`PATH_CELLS[i] = [r, c]`，车道长度 84。塔中心 `(c+0.5, r+0.5)`。`TOWERS` / `ENEMIES` / `WAVES` / `UPGRADE` 表已给且**不得改动**。

## 运行时接口（不得改动）

`window.__game_state()` → `{ time, tick, gold, lives, score, wave, phase, speed, paused, enemies:[{id,kind,hp,dist,x,y,slowed}], towers:[{id,type,r,c,lvl,dmg,range,kills}], projectiles, pendingGroups, spawnQueue }`

`window.__step(dt, inputs)`：`inputs = { place:[r,c,type] } | { upgrade:[r,c] } | { sell:[r,c] } | { start_wave:true } | { speed:1|2 } | { pause:bool } | { restart:true } | null`，返回最后一个建造操作的结果（或 `null`），然后推进 `round(dt/STEP)` 步。

`window.__AUTOPILOT`：验证器置 `true` 后 rAF 不再推进模拟（已实现，别删）。

`placeTower()` 返回：`{ ok:true, tower:id }` 或 `{ ok:false, reason }`。`upgradeTower()` 返回 `{ ok:true, lvl, cost }`。`sellTower()` 返回 `{ ok:true, refund }`。`startWave()` 返回 `{ ok:true, wave }` 或 `{ ok:false, reason }`。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），**一次真实鼠标点击建造** + `__step` 确定性驱动 + 截图像素。共 **22 个检查点**（部分分）。

**先过门（否则 0 分）**：页面加载无报错、初始 `phase=build / gold=220 / lives=20`、车道与 brief 一致、**第一座塔必须能建在草地上**——全部由验证器用自己的表判定。starter 的 `canPlace` 返回 `not-implemented`，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 1 | 建 gun 扣 50 金 |
| 2 | 拒绝：车道上 / 已占用 / 越界（原因字符串精确匹配） |
| 3 | 拒绝后金不变 |
| 4 | 升级 L1→L2 花 35、伤害 9.6、射程 2.8 |
| 5 | 升级 L2→L3 花 70、伤害 15.36 |
| 6 | L3 再升 → `max-level` |
| 7 | 出售退 93（投入 155 × 0.6），金 = 158 |
| 8 | 四种塔各在新局可建，伤害 / 射程与表一致；金不够 → `no-gold` |
| 9 | `start_wave` → `spawning`，wave=1 |
| 10 | 刷怪中再 `start_wave` → 拒绝 |
| 11 | 第 1 波 t=1.7 s 时恰好 3 只已出（0 / 0.8 / 1.6） |
| 12 | cannon + frost 清完第 1 波，0 漏 |
| 13 | 清波后金 = 波前 + 20 + 6×6 |
| 14 | 建造阶段 wave 计数保持 1、场上无敌 |
| 15 | 同脚本两次 25 s 状态逐字节相同 |
| 16 | ×2 速度 5 s 推进 10 s 模拟时间 |
| 17 | 暂停冻结时钟 |
| 18 | `?wave=12` 开局 wave=11、金 880 |
| 19 | 无塔打第 12 波（30 只）→ `lost`、命 0 |
| 20 | 满配防守守住第 12 波 → `won` |
| 21 | 像素：入口绿 / 出口红 / 车道沙色 / 草地绿 |
| 22 | **真实鼠标**点击 (7,7) 建成当前选中塔 |

任何文件引用外部 URL、`__game_state` / `__step` 缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

专家。塔防的难点不在单条规则而在**顺序与边界**：`step()` 里刷怪 → 移动 → 索敌开火 → 子弹飞行 的顺序决定了同 tick 内「刚刷出的敌人会不会被打」「漏出的敌人还能不能被击杀」；tesla 连锁要按「离上一只最近」而不是「离塔最近」；cannon 溅射要以**落点**为圆心而不是塔；减速要判断 `time < slowUntil` 而不是扣速度值；升级费用按**当前等级**算而不是目标等级。验证器的 11、13、19、20 专门盯这几处——11 盯刷怪时序，13 盯击杀奖励是否每只都入账，19/20 盯 30 只敌人全部漏出和满配守住两种极端。
