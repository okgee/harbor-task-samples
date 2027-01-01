# Rhythm Pulse — 原始需求（Original Brief）

> 真实委托形态的需求文档。客户：一家做休闲网页小游戏的发行商（匿名）。本文件是制作人视角的原始需求，含两轮演进；每条规则带编号 **R#**，参考成品与验收 rubric 用同一套编号对账。
> Language: bilingual (中文为主，关键术语附英文)。Difficulty: 中等（订单档位）— 复杂度来自固定步长下判定窗口的整数 tick 边界、hold 的头 / 尾 / 断三态与「没按的 hold 只算一次罚」、combo 乘数取判定后还是判定前、offset 校准同时作用于头与尾、以及 `stepNotes` 推进指针时不能跳过未判定音符，不来自音符数量。**本文件只描述玩家能看到的现象；怎么实现由承包方决定，验收只看行为。**

---

## 0. 委托背景

客户要在网页上做一款**四轨下落式节奏游戏**，用于一个「街机合集」页面。要求零依赖、打开即玩、可嵌入 iframe。客户明确说：「别做一个只能听的 demo。要有判定窗口、要有长条、要有 combo 乘数和血量；要能校准延迟——我用蓝牙耳机玩，不校准根本没法玩。还有，我们要能用脚本自动测，所以整个判定必须是**确定性的固定步长**，测试要能把时间直接摆到任意一刻、按任意时刻按键——不能靠人手打、不能靠音频时钟。」

## 1. 交付形态

| 项 | 要求 |
|---|---|
| 平台 | 现代桌面 / 平板浏览器（Chrome / Edge / Safari / Firefox 近两年版本） |
| 技术 | **HTML + CSS + 原生 JavaScript，Canvas 2D**；不得引入任何第三方库、字体文件、CDN 或网络请求 |
| 启动 | 双击 `index.html`（`file://`）即可运行；无构建步骤、无服务器依赖 |
| 素材 | 4 种 tap 音符、4 种 hold 长条与端帽、4 个接收器、4 种判定徽章、节拍线贴图、整局预览图 — 见 `assets/`（参考草图）；成品用代码绘制即可 |
| 可测性 | 核心逻辑与渲染分离；**固定步长**（1/240 s）确定性驱动接口（见 §3），让自动化脚本可以按固定动作序列复现整局；**验证器要能把时间直接摆到任意一刻、改血量、改 offset、按下 / 松开任意轨**（QA 钩子） |

## 2. 游戏规则（编号 R1–R12）

### 轨道与时间

- **R1** 四轨 **D F J K**（lane 0–3）。一张谱（chart）= 音符列表 `{lane, beat, type: 'tap' | 'hold', len?}` 加一个 BPM；音符的理想时刻 = `beat × 60 / BPM`。三张谱已给（**表不得改动**，见下），`easy` 100 BPM / `normal` 128 BPM / `hard` 150 BPM。
- **R2** 判定窗口（半宽，秒）：**Perfect ±25 ms · Great ±60 ms · Good ±110 ms**。按下的时刻与「理想时刻 + offset」之差取绝对值判定；超出 Good 就是空按（ghost），不扣血、不计 combo。QA：「窗口是硬数字，不要给我做成按帧算——测试会在 +25 ms 和 +30.5 ms 各按一次，前者必须 Perfect。」
- **R3** 分数 **Perfect 300 / Great 200 / Good 100 / Miss 0**，再乘 combo 乘数（R6）。
- **R4** 固定步长 **1/240 s**。所有动作（按下 / 松开 / 改 offset / 摆时间）在一次 `step` 的 tick **之前**执行，所以同一份脚本永远得到同一份状态。QA：「不要 `requestAnimationFrame` 的 dt 直通引擎——我 240 Hz 的屏幕和 60 Hz 的屏幕打出来必须一样。」

### 谱面表（已给，不得改动）

`D F J K` 为轨；`^n` 为 hold 长度（拍）。每行是一个拍位上的全部音符。

| 谱 | BPM | 音符 | 拍位 → 音符 |
|---|---:|---:|---|
| `easy` Warm-up | 100 | 24（20 tap + 4 hold） | b0 D · b1 F · b2 J · b3 K · b4 D J · b5 F K · b6 F^2 K^2 · b8 D · b8.5 F · b9 J · b9.5 K · b10 D K · b11 F J · b12 D^3 J^3 · b16 D F J K |
| `normal` Pulse | 128 | 38（32 + 6） | b0 D · b0.5 F · b1 J · b1.5 K · b2 D · b2.5 D · b3 J · b3.5 J · b4 F^1.5 K^1.5 · b6 D J · b6.5 F K · b7 D F J K · b8 F^2 K · b9 D · b10 J^2 D · b11 F · b12 D · b12.5 F · b13 J · b13.5 K · b14 D J · b14.5 F K · b15 D F J K · b16 D^4 K^4 |
| `hard` Overdrive | 150 | 58（45 + 13） | b0 D · b0.25 F · b0.5 J · b0.75 K · b1 K · b1.25 J · b1.5 F · b1.75 D · b2 D^1 J^1 · b3 F K · b3.5 D F J K · b4 F^2.5 K · b4.5 D J · b5 D K · b5.25 D K · b6 J^1.5 D^1.5 · b7.5 F K · b8 D · b8.25 F · b8.5 J · b8.75 K · b9 K J · b9.5 F D · b10 D^2 K^2 · b11 F J · b12 D · b12.25 F · b12.5 J · b12.75 K · b13 D J · b13.5 F K · b14 D^1 F^1 J^1 K^1 · b15.5 D F J K · b16 D^4 K^4 |

所有拍位对齐 16 分音符（0.25 的整数倍）；每张谱第一颗音符在 b0（t = 0）。

### 按键与判定

- **R5** 按下某轨：找该轨**最近的未判定音符**（按 |时刻差|）判定头；同拍两轨同时按各判各的。该轨已按下再按 → 拒绝 `already-down`；没按就松 → `not-down`；轨号越界 → `bad-lane`；没在播放中 → `not-playing`。QA：「测试会在 b2 同时按 D 和 J，两颗都得判——别做成一次只判一颗。」
- **R6** combo：判定不是 Miss / Break 就 +1。乘数 = `1.0 + 0.1 × floor(combo / 10)`，封顶 **2.0**；**乘数用判定后的 combo**（第 10 颗 Perfect 本身就按 ×1.1 算 = 330）。Miss / Break 把 combo 归零。
- **R7** hold（长条）：头按下判一次（R2），按住到尾再判一次尾（按松开时刻与「尾理想时刻 + offset」之差判）。松开早于「尾 − Good」→ **Break**：combo 归零、HP −5、尾不计分。按住过尾不松 → 自动判尾 Perfect 并释放该轨。**没按的 hold**：头 Miss、尾 Miss，但 `counts.miss` 只 +1、HP 只扣一次。QA：「长条没按就是一次 miss——别头尾各扣我 8 血。」
- **R8** 血量：开局 **100**，Miss **−8**，Break **−5**，Perfect **+1**（封顶 100）；HP ≤ 0 → `over`，之后不再判定任何音符。
- **R9** offset 校准：`−150 ms … +150 ms`，步进 **5 ms**；判定真值 = `理想时刻 + offset`，**头与尾同样偏移**。局中允许改。QA：「我蓝牙耳机是 +80 延迟，校准后我在 +80 按必须是 Perfect。」
- **R10** 一局：`ready`（t = −2.0 前奏）→ `playing` → 最后一条尾 + **2.0 s** 后 `clear`（或 HP 0 → `over`）。`pause` 冻结时间；`restart` 回 `ready`。

### 可复现

- **R11** 同一份 `__step` 脚本 → `state()` 逐字节相同。没有任何随机；判定从不读音频时钟。
- **R12** `state()` 契约见 §3。

## 3. 可测性接口（R12 的另一半，客户 QA 要求）

参考成品必须暴露：

```js
window.__step(dt, inputs)      // → 推进恰好 dt 秒（整 tick）；动作在 tick 之前执行；返回按下 / 松开的判定结果或 tick 数
                                //   press → {ok:true, judge:'perfect'|'great'|'good'|'ghost', nid, delta} 或 {ok:false, why}
                                //   release → {ok:true, judge:'perfect'|'great'|'good'|'break'|null} 或 {ok:false, why}（null = 松开一颗已判完的 tap）
window.__game_state()          // → 可 JSON 序列化的完整状态（见下）
window.__ENGINE                // → { STEP, LANES, JUDGE, SCORE, COMBO_STEP, MULT_*, HP_*, OFFSET_*, LEAD_IN, TAIL_OUT, CHARTS, CHART_ORDER, … }
window.__AUTOPILOT(on)         // → true: 页面自己的循环跑游戏（截图用）；false: 只有 __step 推进
```

`inputs`（一次调用可带一项）：
- `{ press: lane }` / `{ release: lane }` — 按下 / 松开
- `{ start }` / `{ restart, chart? }` / `{ pause: bool }` / `{ offset: sec }` — 流程
- `{ chart: 'easy' | 'normal' | 'hard' }` — `ready` 时选谱
- `{ set: { time?, hp?, offset?, releaseAll? } }` — **QA 钩子**：把时间直接摆到任意一刻（重置推进指针、不判定任何音符）、改血量、改 offset

QA 原话：「我要测『长条松在一半』——不能靠真打 3 秒钟。给我 `set.time` 直接摆到头判完的那一刻，再 `set.time` 摆到中间按松开。」

`__game_state()` 字段：`chart` · `bpm` · `time` · `tick` · `status ∈ {"ready","playing","paused","clear","over"}` · `paused` · `offset` · `hp` · `combo` · `maxCombo` · `score` · `mult` · `counts {perfect, great, good, miss, break, ghost}` · `lanes[4]`（bool，是否按下）· `holding[4]`（正在按住的 hold 的 nid 或 null）· `next` · `total` · `lastJudge` · `events`（最近 60 条）· `upcoming`（≤ 24 颗未判定音符）。

事件类型：`judge{nid, lane, which:'head'|'tail', result, delta, score}` · `game-over{score, maxCombo}` · `clear{score, maxCombo}`。

URL 参数 `?chart=hard` 固定初始谱，用于复现。

## 4. 演进记录（两轮）

**v1（初稿）**：只有 tap，没有窗口表，按帧判定，没有血量。客户反馈「这不是节奏游戏，是反应测试。要有 Perfect / Great / Good 的毫秒窗口，要有长条和 combo 乘数，要有血量。」

**v2（第一轮修订）**：加判定窗口表、hold、combo 乘数、HP；但判定用 `requestAnimationFrame` 的 dt 直通，窗口边界在不同刷新率下漂移。客户反馈「QA 说没法自动化——60 Hz 下 +25 ms 是 Perfect，144 Hz 下有时是 Great。给我固定步长，窗口边界用 tick 算。」

**v3（第二轮修订 → 本版）**：固定步长 1/240 s、`__step` 驱动、`set.time / hp / offset` QA 钩子、`__AUTOPILOT`、`?chart=`。客户确认此版为交付版。

## 5. 明确不做（客户确认的排除项）

多人对战、谱面编辑器、局外进度 / 排行榜、音频文件 / 音乐（Web Audio 合成 click 仅作输出反馈）、动画过渡、移动端触控手势、任何第三方库或字体。

## 6. 验收（客户 QA 原话）

「+25 ms 是 Perfect，+30.5 ms 是 Great，−100 ms 是 Good，+120 是 Miss 加空按。第 10 颗 Perfect 按 330 算。长条松在一半是 Break、combo 归零、扣 5 血、尾不给分。长条没按只算一次 miss。校准 +50 之后在 +50 按是 Perfect。血 0 之后不再判。同一份脚本跑两遍结果一模一样。」→ 见 `rubric.md`。
