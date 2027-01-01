# Orchard Lines：完成一个可自动验证的 8×8 三消游戏核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 三消游戏页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、鼠标 / 触摸 / 键盘输入、HUD、验证钩子 `window.__game_state()` / `__step()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。PRNG、关卡表、倍率表、固定步长时钟、`state()` 契约已写好；**六处 `TODO`** 留给你：`findMatches`、`legalMoves`、`dealBoard`、`shuffleBoard`、`resolveBoard`、`swap` 主体（以及 `ensurePlayable`）

完整需求见 `brief.md`（客户视角，规则编号 R1–R18）。下面是要点。

## 规则要点

| 编号 | 规则 |
|---|---|
| R1 | 横 / 纵连续 ≥ 3 个相同 kind 即匹配；返回所有命中格 `{r,c}` |
| R2 / R11 | 开局棋盘无匹配且至少有一步合法交换；任何时刻死局 → 洗牌（保持 64 个水果的多重集），`shuffles++` |
| R3 / R4 | 只允许相邻交换；无匹配的交换**回退**、**不扣步**、重置 `idle` 与 `hint`，返回 `{ok:false, reason:'no-match', reverted:true}` |
| R5 | 消除后列内下落、顶部补齐（用 `rng`）；棋盘始终 8×8 整数 0–5 |
| R6 / R7 | 每格 60 分；一次交换内第 n 轮倍率 ×1 ×2 ×3 ×4（封顶）。`chainMultiplier()` 已给 |
| R8 | 级联直到无匹配；`chain` = 轮数 |
| R12 | 有效交换恰好扣 1 步 |
| R15 / R16 | `score ≥ target` → `clear`；`movesLeft == 0` 且未达标 → `fail`（`endIfFinished()` 已写好，你只需在 `swap` 末尾调用它） |
| R14 | 空闲 5 s 出提示（`step()` 已写好，依赖你的 `legalMoves()`） |
| R18 | 所有输入都走 `swap()`；重开用 `E.createGame({seed, level})` 重建 |

## 坐标与数据

行 0 在上、列 0 在左。kind 为整数 `0..5`。`board[r][c]`。种子 PRNG `makeRng(seed)` 已给；**所有随机必须走它**，否则同一 seed 两次发牌不同（检查点 3 会挂）。

## 运行时接口（不得改动）

`window.__game_state()` → `{ status, level, seed, score, target, movesLeft, movesTotal, time, idle, hint, shuffles, chains, lastEvent, board[8][8], legalMoves }`

`window.__step(dt, inputs)`：`inputs = { swap:[r1,c1,r2,c2] } | { restart:true } | null`，返回本次 `swap()` 的结果或 `null`。

`window.__AUTOPILOT`：验证器置 `true` 后 rAF 不再推进模拟（已实现，别删）。

`swap()` 返回：成功 `{ ok:true, chain, gained, score, movesLeft, status, events:[{cells, chain, gained}] }`；失败 `{ ok:false, reason }`。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），**一次真实鼠标点击交换** + `__step` 确定性驱动 + 截图像素。共 **18 个检查点**（部分分）。

**先过门（否则 0 分）**：初始棋盘必须是 8×8 整数 kind、无匹配、至少一步合法交换——这三条由**验证器自己的 Python 规则**判定，不看你的 `findMatches`。starter 的 `dealBoard` 返回空棋盘，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 1 | 接口契约：`status=playing`、`level=1`、`score=0`、`movesLeft=12`、棋盘 8×8、无页面报错 |
| 2 | 初始无匹配（验证器判）且 `legalMoves ≥ 1`，且你的 `findMatches(初始棋盘)` 长度为 0 |
| 3 | 同 seed 两次加载棋盘相同 |
| 4 | **真实鼠标**点击两格完成一次交换：`movesLeft` 12→11，`score > 0` |
| 5 | 无效交换回退、不扣步、棋盘逐格不变 |
| 6 | 匹配交换 `gained ≥ 180` 且 `gained % 60 == 0` |
| 7 | 匹配交换恰好扣 1 步 |
| 8 | `chainMultiplier(1..6) == [1,2,3,4,4,4]` |
| 9 | 出现 chain ≥ 2 的交换，且该次 `gained ≥ 360` |
| 10 | 若干次交换后棋盘仍是完整的合法 8×8 |
| 11 | 空闲 4 s 无提示，5.5 s 有提示 |
| 12 | 提示指向的交换确实能匹配（验证器判） |
| 13 | 交换后 `hint === null` 且 `idle < 0.1` |
| 14 | 走到结束：`status ∈ {clear, fail}` 且 `clear ⇔ score ≥ target` 且 `movesLeft ≥ 0` |
| 15 | 结束后 `swap` 返回 `{ok:false, reason:'not-playing'}` |
| 16 | 结束遮罩已绘制（棋盘中心像素变暗） |
| 17 | `{restart:true}` 后回到首次发牌（逐格相同、score 0、moves 12） |
| 18 | 六种 kind 渲染为六种不同填充色 |

任何文件引用外部 URL、`__game_state` / `__step` 缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

中等。单条规则都不难，难在**组合后的边界**：洗牌要保持多重集；级联的倍率要按轮数而不是按格数；无效交换不能扣步但要清计时；`clear` 判定要在 `movesLeft` 扣完**之前**（达标即过关，哪怕最后一步刚好用完）。验证器的检查 9、14 专门盯这几处。
