# Rhythm Pulse：完成一个可自动验证的四轨节奏游戏判定核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 节奏游戏页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、键盘输入、HUD、Web Audio 点击音、验证钩子 `window.__step()` / `__game_state()` / `__ENGINE` / `__AUTOPILOT()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。判定窗口 / 分数 / combo / HP / offset 表、三张谱、音符构建、`createGame`、`start` / `setPaused` / `setOffset` / `restart` / `step` / `state` 已写好；**七处 `TODO`** 留给你：`judgeWindow`、`mult`、`applyJudge`、`findNote`、`press`、`release`、`stepNotes`

完整需求见 `brief.md`（客户视角，规则编号 R1–R12）。下面是玩家和 QA 能感知到的规则——**怎么实现由你决定**，验证器只看行为。

## 规则要点

| 编号 | 规则（玩家 / QA 视角） |
|---|---|
| R1 | 四轨 D F J K；音符理想时刻 = `beat × 60 / BPM`；三张谱已给（不得改）：easy 100 / normal 128 / hard 150 BPM |
| R2 | 判定窗口半宽：Perfect ±25 ms · Great ±60 ms · Good ±110 ms；按 |按下时刻 − (理想时刻 + offset)| 判；窗外是 ghost（不扣血、不计 combo） |
| R3 | 分数 Perfect 300 / Great 200 / Good 100 / Miss 0，乘 combo 乘数 |
| R4 | 固定步长 1/240 s；动作在该次 `step` 的 tick 之前执行；同脚本同状态 |
| R5 | 按下 → 该轨最近未判定音符判头；拒绝码 `not-playing` / `bad-lane` / `already-down`（press）、`not-playing` / `bad-lane` / `not-down`（release） |
| R6 | combo 非 Miss / Break +1；乘数 `1 + 0.1 × floor(combo / 10)` 封顶 2.0；**乘数用判定后的 combo**；Miss / Break 归零 |
| R7 | hold：头判一次、尾判一次（同样加 offset）；早于「尾 − Good」松开 → Break（combo 0、HP −5、尾不计分）；过尾不松 → 自动尾 Perfect 并释放；**没按的 hold：头尾都 Miss 但 `counts.miss` 只 +1、HP 只扣一次** |
| R8 | HP 100 起；Miss −8、Break −5、Perfect +1（≤ 100）；HP ≤ 0 → `over`，之后不再判 |
| R9 | offset −150…+150 ms 步进 5 ms；判定真值 = 理想时刻 + offset，头尾同样偏移；局中可改 |
| R10 | `ready`（t = −2.0）→ `playing` → 最后一条尾 + 2.0 s → `clear`；`pause` 冻结；`restart` 回 `ready` |
| R11 | 无随机；判定从不读音频时钟；同脚本 → `state()` 逐字节相同 |
| R12 | `state()` 契约已给：`chart / bpm / time / tick / status / paused / offset / hp / combo / maxCombo / score / mult / counts / lanes / holding / next / total / lastJudge / events(≤60) / upcoming(≤24)` |

## 数据

`CHARTS` 表已给且**不得改动**（`tools/sync_oracle.py --check` 会核对）。`buildNotes(chartKey)` 已给：每颗音符 `{id, lane, beat, type, t, end, lenBeats, judged, headJudge, tailJudge, holding, broken, heldTicks}`。`createGame(opts)` 已给：`time: -2`、`status: 'ready'`、`offset: 0`、`hp: 100`、`counts`、`lanes[4]`、`hold[4]`、`events`。

## 运行时接口（不得改动）

`window.__step(dt, inputs)` → `inputs` 为 `{press:lane}` / `{release:lane}` / `{start}` / `{restart, chart?}` / `{pause:bool}` / `{offset:sec}` / `{chart}` / `{set:{time, hp, offset, releaseAll}}` 之一；返回按下 / 松开的 `{ok, judge, nid, delta}` 或 tick 数。press 的 `judge` 是 `'perfect' | 'great' | 'good' | 'ghost'`（窗外 = `'ghost'` 字符串，不是 null），拒绝时 `{ok:false, why}`；release 的 `judge` 是 `'perfect' | 'great' | 'good' | 'break'`，松开一颗已判完的 tap 为 `null`。
`window.__game_state()` → 见 R12。
`window.__ENGINE` → 表与 helper。
`window.__AUTOPILOT(on)` → 截图用。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），用 `__step` 确定性驱动（`set.time / set.hp / set.offset` 摆出精确时刻）+ 一次真实键盘（Enter + D）+ 一次真实 `[` `]` 按键 + 截图像素。共 **42 个检查点**（部分分）。

**先过门（否则 0 分）**：页面加载无报错、钩子齐全、无外部 URL、初始状态正确（`ready`、normal 128 BPM、t = −2、hp 100、offset 0、38 颗音符）、**在精确时刻按第一颗音符必须 Perfect 且分数 300**——全部由验证器自己的表判定。starter 的 `press` / `judgeWindow` / `applyJudge` 是空的，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 01 | 初始状态（见门） |
| 02 | 门：exact-time press → perfect、score 300、combo 1 |
| 03–05 | +0 → perfect / +40 → great / −100 → good |
| 06 / 06b | +120：音符已 miss（hp −8）、迟按是 ghost / +115 中间无 tick → ghost、hp 不动 |
| 07 | 边界：25 ms perfect、30.5 ms great |
| 08 / 09 / 09b | −40 → great / 分数 perfect 300 / great 200 |
| 10–13 | offset +50 → 在 +50 按 perfect 且 delta 0 / −30 / snap 5 ms（12.3→10）与 clamp ±150 / +150 后在 0 按 → ghost |
| 14 | 该轨最近未判定音符优先（不是已过的那颗）：nid 5、good |
| 15 / 16 | 该轨已按 → `already-down`，松开再按可以 / 没按就松 → `not-down`；轨 4 → `bad-lane` |
| 17 | 同拍两轨同时按各自 perfect |
| 18–21 | 8 颗 perfect：combo 8、2400、mult 1.0 / 两条 hold 后 combo 12、mult 1.1、2400 + 300 + 3×330 / 第 13 颗 330 / 7 颗 miss → combo 0、mult 1.0、hp = 50 + 13 − 56 = 7 |
| 22–28 | hold：头 perfect +300 combo +1、按到尾松 → 尾 perfect / 半程松 → break、combo 0、hp −5（相对）、无尾分 / 过尾不松 → 自动尾 perfect、lane 释放 / 没按 → 头尾都 miss、`counts.miss` +1、hp −8 / 尾前 100 ms 松 → 尾 good / hp 3 时 break → over / offset +50 偏移尾（尾+50 松 → perfect） |
| 29 / 30 | 13 次 miss → hp 0 → over，之后不判 / perfect 回血 97 → 98、封顶 100 |
| 31 | easy 全打：最后尾 + 2 s → `clear`、分数保留、0 miss |
| 32–34 | pause 冻结、resume 继续 / restart → ready、同谱、0 分、t −2 / 选 hard：150 BPM、b0 仍 perfect |
| 35 | 确定性：同脚本 → `state()` 相同 |
| 36 / 37 | **真实键盘**：Enter 开始、D 在 t=0 → perfect / **真实按键** `[` `]` 改 offset ∓5 ms |
| 38 / 39 | 像素：判定线亮、四接收器红 / 琥珀 / 绿 / 蓝、标题遮罩 / HP 条绿、分数已绘 |
| 40 | 全程无页面报错 |

任何文件引用外部 URL、钩子缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

中等。每条规则都不难，难点在**固定步长下的边界与三态**：判定窗口 ±25 ms 在 1/240 s 下是不是整数 tick，决定了 +25 是 Perfect 还是 Great（07）；`stepNotes` 推进 `next` 指针时若把「已过窗但未判」的音符也推过去，它就永远不会 miss——06 和 21 盯这个；hold 有头 / 尾 / 断三个终态，加上「没按的 hold 只罚一次」这个与直觉不同的规则（22–25）；乘数取判定**后**的 combo，第 10 颗本身就要按 ×1.1 算（19 / 20）；offset 必须同时作用于头与尾（10 / 28）；`set.time` 长跳之后 `over` 状态不能再判（29）。验证器的 06 / 07 / 19 / 20 / 23 / 25 / 28 / 29 专门盯这几处——这些细节 brief 里都只有现象描述，需要你自己推出来。
