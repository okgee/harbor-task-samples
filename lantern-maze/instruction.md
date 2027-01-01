# Lantern Maze：完成一个可自动验证的种子化迷宫游戏核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 迷宫游戏页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染（战争迷雾、提灯光晕、HUD、弹字）、键盘输入、Web Audio 点击音、验证钩子 `window.__step()` / `__game_state()` / `__ENGINE` / `__AUTOPILOT()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。常量表、`LEVELS`、LCG、道具放置（`buildLevel` 的第 2–5 步）、`reach` / `reachFrom`、`createGame`、`start` / `setPaused` / `restart`、视线（`los` / `losWall`）、`state` 已写好；**七处 `TODO`** 留给你：`carve`、`probe`、`move`、`land`、`step`、`visible`、`hint`

完整需求见 `brief.md`（客户视角，规则编号 R1–R12）。下面是玩家和 QA 能感知到的规则——**怎么实现由你决定**，验证器只看行为；但**迷宫的每一条通道、每一件道具的位置都是行为**。

## 规则要点

| 编号 | 规则（玩家 / QA 视角） |
|---|---|
| R1 | `(2w+1)×(2h+1)` 网格；32 位 LCG（`s = (s×1103515245+12345) mod 2³²`，`rnd(n) = (s >>> 15) mod n`）；递归回溯从房间 (0,0)，候选按北东南西，`rnd` 选一个；完美迷宫；起点 (1,1)。三关（不得改）：easy Cellar 4×4 seed 11 · normal Vaults 6×6 seed 23 · hard Catacombs 8×8 seed 37 |
| R2 | 放置已给（`buildLevel`）：出口 = 起点最远奇奇格；门沿起点→出口路径等距；钥匙 k = 「前门开、本门关」可达最远奇奇格且不与自己的门相邻；锤子 = 全门关可达最近奇奇格；裂缝 `gain ≥ 4` 按gain排序、每锤一道 |
| R3 | `probe`：墙 `wall` · 裂缝无锤 `cracked` · 门无钥 `locked` · 否则 `{ok:true}`（砸 `breaks` / 开 `opens`） |
| R4 | 拒绝码 `not-playing`（含暂停）/ `moving` / `bad-dir` / R3 的三种；拒绝不计 tick、`rejected+1`；**通过时立即消耗**钥匙 / 锤子（砸墙提灯 −1 最低 2），开始 8 tick 的移动；返回 `{ok:true, breaks, opens}` |
| R5 | 落地：`x,y` 更新、`steps+1`；钥匙已持有 → `skip-key` 留地上；否则拾取；锤子 +1；出口 → `won` |
| R6 | `step(dt)` = `round(dt/STEP)` 个 tick（≥1）；移动中每 tick `move.t+1`、`walkTicks+1`；空转什么都不发生；非 playing / 暂停不推进 |
| R7 | 一把钥匙开一扇门，开门即消耗 |
| R8 | 一把锤子砸一道裂缝，砸即消耗；提灯半径每次 −1 最低 2 |
| R9 | `visible`：切比雪夫 ≤ 提灯半径（插值位置）+ Bresenham 视线；墙可见 = 紧挨它之前的格不是墙；返回 `[[x,y],…]` |
| R10 | 能量 60；每 24 个走路 tick −1；**≤ 0 → `lost`，判定在落地检查之前**；到出口时能量保留 |
| R11 | `hint`：两遍 BFS（用 `probe`）——出口可达 → `{dir, len, target:'exit'}`；否则最近的地上的钥匙 / 锤子（平局 a,b,c,d,h）；都不行 → `null`；`len` = BFS 格数 |
| R12 | 无随机；同脚本 → `state()` 逐字节相同；`state()` 已给 |

## 数据

`LEVELS` 表已给且**不得改动**（`tools/sync_oracle.py --check` 会核对）。`createGame(opts)` 已给：`status:'ready'`、`energy 60`、`lantern 4`、`keys {a:false,…}`、`hammers 0`、`move null`、计数器全 0。`DIRS = [[0,-1],[1,0],[0,1],[-1,0]]`（北东南西），`DIR_NAMES = ['up','right','down','left']`。

## 运行时接口（不得改动）

`window.__step(dt, inputs)` → `inputs` 为 `{restart, level?}` / `{start}` / `{pause:bool}` / `{level}` / `{set:{x, y, energy, lantern, hammers, keys, cancelMove}}` / `{hint:true}` / `{move:dir}` 的任意组合；`move` 返回 `{ok:true, breaks, opens}` 或 `{ok:false, why}`，`hint` 返回 `{ok:true, hint:{dir,len,target}|null}`，否则返回 tick 数。
`window.__game_state()` → 见 R12 / brief §3。
`window.__ENGINE` → 表与 helper。
`window.__AUTOPILOT(on)` → 截图用。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），用 `__step` 确定性驱动（`set` 把玩家摆到任意格、摆能量 / 锤子 / 钥匙）+ 一次真实键盘（Enter + 方向键）+ 截图像素 + **验证器自己用 Python 重写的生成器**逐字节对照。共 **47 个检查点**（部分分）。

**先过门（否则 0 分）**：页面加载无报错、钩子齐全、无外部 URL、初始状态正确（`ready`、normal、seed 23、(1,1)、能量 60、提灯 4、13×13）、**整座 normal 迷宫（墙 / 出口 / 钥匙 / 门 / 锤子 / 裂缝）与验证器自己生成的逐字节一致**、hint → 一步走 8 tick 落到 (2,1)——全部由验证器自己的表判定。starter 的 `carve` 是「全开」占位，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 00 / 01 | 页面加载、钩子、无报错、无外部 URL / 初始状态 |
| 02 / 02b / 03 | **门**：normal 迷宫逐字节匹配 / 道具与出口位置 / hint → 锤子 2 格、一步 8 tick 落 (2,1) |
| 04 | easy 与 hard 迷宫逐字节匹配（hard 含 2 道裂缝、2 锤、3 钥匙、3 门） |
| 05 / 06 | hard 裂缝恰在期望格 / 两次加载确定性 |
| 07–09 | 撞墙 `wall` 不计 tick / `bad-dir`（名字与数字越界）/ 移动中再按 `moving` |
| 10 / 11 | 8 tick：前 7 tick 位置不变、第 8 tick 落地 / `step(0.5)` = 30 tick |
| 12 / 13 | 无钥匙开门 `locked` 什么都不变 / 无锤砸裂缝 `cracked` |
| 14 | 未开始 `not-playing`，step 不推进 |
| 15 / 16 | 拾取钥匙：`keys.a`、格变地板、`picks 1` / 已持有不拾取（留地上） |
| 17 / 18 | 持 a 开 A：`opens 'A'`、钥匙消耗、格变地板、**提交时即生效** / 之后站在原门格 |
| 19 / 20 | 锤子砸裂缝：锤 −1、`broken 1`、提灯 4→3、裂缝在提交时变地板 / 落地后是普通地板 |
| 21 | 提灯最低 2（第三次砸墙仍 2） |
| 22 | 到出口 → `won`、能量保留、`moving` 清空 |
| 23 / 24 / 25 | 走 3 格能量 59、`walkTicks 24` / 走 6 格 58 / 撞墙 + 空转 3 秒仍 58 |
| 27 / 28 | 能量 1 + 23 走路 tick：第 3 格前 7 tick 仍在玩 / **第 8 tick → `lost` 不是赢**、能量 0、`moving` 清空 |
| 29 | `lost` 后 `not-playing` |
| 29 / 30 / 31 / 32 | 视野：自己格可见、全部在切比雪夫 ≤ 提灯内 / 提灯 1 更少且 ≤1 / 提灯 8 ≥ 提灯 4 且有视线遮挡（墙后不可见）/ `"x,y"` 字符串契约 |
| 33 / 34 / 35 | 暂停冻结（tick / moving 不变、`not-playing`）、恢复继续 / restart → ready、裂缝恢复、锤 0、(1,1)、能量 60 / 选 easy 9×9 seed 11 逐字节匹配 |
| 36 / 37 / 38 / 39 | hard 开局 hint 指向 `h`（dir 0–3、`len` = BFS 距离）/ hint 的方向能走 / 持 a 后 hint 不再指 a、门锁着时不指 `exit` / 持全部钥匙 → `exit` 且 `len` = BFS 距离 |
| 40 | easy 跟着 hint 走 26 步 → `won`、拾 1 钥匙、开 A |
| 41 | 确定性：同一 30 动作脚本 → 状态快照相同 |
| 42 | **真实键盘**：Enter 开始、ArrowRight 是真实的移动进行中 |
| 43 / 44 | 像素：标题遮罩文字、能量条绿、(1,1) 玩家黄、相邻格亮 / 远格（提灯外）暗 |
| 45 | 全程无页面报错 |

任何文件引用外部 URL、钩子缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数——**用编辑工具只替换七处 TODO 所在的函数体，不要重新输出整个文件**；已给函数里的每一个变量选择（例如 `buildLevel` 用哪个网格算哪张距离图）都是规格的一部分，验证器会逐字节对照。`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

困难。**生成器是规格**：LCG 的取位（`>>> 15`，不是 `>>`——对 ≥ 2³¹ 的值算术右移会得到负索引）、候选方向的顺序、回溯的栈序，任何一处不同整座迷宫就不同（02 / 04 是门）。放置逻辑已给，但它依赖你的 `carve` 是完美迷宫（地板数 = `w×h×2−1`）——如果你加了环，门就不再是桥，钥匙会落到门后面。移动不是瞬移：8 tick 内位置不变但插值位置在变（10 / 42），`moving` 期间再按是 `moving` 不是 `bad-dir`（09）。消耗时点在提交不在落地（17 / 19：半路上 `set` 一下也能看到钥匙已经没了）。能量只在走路 tick 上扣（23–25），`lost` 判定在落地之前（27 / 28：能量 1 走第 3 格的第 8 tick，能量归零和落地同一 tick，必须是输）。`visible` 的墙可见规则（紧挨它之前的格不是墙）和插值位置决定了移动中的视野会变（29–32）。`hint` 要两遍：出口不可达时最近的锤子（距离 2）会把出口层剪掉，单遍 BFS 指错（36–39）。这些细节 brief 里都只有现象描述，需要你自己推出来。
