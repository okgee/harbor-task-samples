# Garden Duel — 原始需求（Original Brief）

> 真实委托形态的需求文档。客户：一家做休闲网页小游戏的发行商（匿名）。本文件是制作人视角的原始需求，含两轮演进；每条规则带编号 **R#**，参考成品与验收 rubric 用同一套编号对账。
> Language: bilingual (中文为主，关键术语附英文)。Difficulty: 中等（订单档位）— 复杂度来自同时伤害结算、亡语级联、嘲讽与目标校验的错误码优先级、召唤失调与攻击次数的对齐、法力 / 疲劳 / 手牌上限三者依赖的回合开始顺序、以及 AI 必须确定性地经同一套 play / attack 走，不来自牌数。**本文件只描述玩家能看到的现象；怎么实现由承包方决定，验收只看行为。**

---

## 0. 委托背景

客户要在网页上做一款**1v1 卡牌对战**，用于一个「街机合集」页面。要求零依赖、打开即玩、可嵌入 iframe。客户明确说：「别做一个只有随从互撞的 demo。要有法术、嘲讽、亡语；要有法力和疲劳；AI 要会换牌、会解大件、会算斩杀。还有，我们要能用脚本自动测，所以整局必须可复现，而且测试要能把指定的牌塞进手里、把指定的单位摆到场上——不能靠洗牌运气。」

## 1. 交付形态

| 项 | 要求 |
|---|---|
| 平台 | 现代桌面 / 平板浏览器（Chrome / Edge / Safari / Firefox 近两年版本） |
| 技术 | **HTML + CSS + 原生 JavaScript，Canvas 2D**；不得引入任何第三方库、字体文件、CDN 或网络请求 |
| 启动 | 双击 `index.html`（`file://`）即可运行；无构建步骤、无服务器依赖 |
| 素材 | 14 张卡牌草图、2 个英雄头像、战场毡布纹理、整局预览图 — 见 `assets/`（参考草图）；成品用代码绘制即可 |
| 可测性 | 核心逻辑与渲染分离；提供确定性驱动接口（见 §3），让自动化脚本可以按固定动作序列复现整局；**验证器要能把牌塞进手、把单位摆上场、改血改法力**（QA 钩子） |

## 2. 游戏规则（编号 R1–R24）

### 场面与牌库

- **R1** 双方英雄各 **30 血**；牌库 **30 张**（下表每张 ×2，再加 1 张 Sprout 和 1 张 Spark——表已给，不得改动）；手牌上限 10；场上单位上限 5；法力上限 10。
- **R2** 开局：玩家先手。双方各抽 4 张；先手方在自己的回合开始时按 R4 再抽 1 张（所以开局玩家 5 张手牌、AI 4 张）。
- **R3** 回合交替。`turn` = 玩家已开始的回合数（开局 1）；`active` = 当前行动方。

**卡牌表（已给，不得改动）**：

| id | 名称 | 类型 | 费 | 攻 | 血 | 关键词 / 效果 |
|---|---|---|---:|---:|---:|---|
| sprout | Sprout | 单位 | 1 | 1 | 2 | — |
| thornling | Thornling | 单位 | 2 | 2 | 3 | — |
| bumblebee | Bumblebee | 单位 | 2 | 3 | 1 | **冲锋** |
| hedge-guardian | Hedge Guardian | 单位 | 3 | 2 | 5 | **嘲讽** |
| seed-pod | Seed Pod | 单位 | 2 | 0 | 3 | **嘲讽**；亡语：对敌方所有单位 2 点伤害 |
| wisp-mother | Wisp Mother | 单位 | 3 | 2 | 2 | 亡语：己方抽 1 张 |
| rose-knight | Rose Knight | 单位 | 4 | 4 | 4 | 亡语：对敌方英雄 2 点伤害 |
| oak-elder | Oak Elder | 单位 | 5 | 4 | 6 | — |
| spark | Spark | 法术 | 1 | — | — | 2 点伤害（任意目标） |
| lightning | Lightning | 法术 | 3 | — | — | 4 点伤害（任意目标） |
| dew | Dew | 法术 | 2 | — | — | 回 4 血（己方目标） |
| fertilizer | Fertilizer | 法术 | 2 | — | — | +2/+2（己方单位） |
| prune | Prune | 法术 | 1 | — | — | 抽 1 张（无目标） |
| harvest | Harvest | 法术 | 3 | — | — | 抽 2 张（无目标） |

### 回合流程

- **R4** 每个回合开始时：法力上限 +1（到 10 封顶）、法力回满、己方场上所有单位醒来并可攻击 1 次、抽 1 张。QA：「法力要按回合数走，第 3 回合就是 3/3，别给我做成每次 +2。」
- **R5** 打单位牌 → 进场。非冲锋单位进场当回合**不能攻击**（`sleeping: true`），要到自己的下一个回合开始才能动；带**冲锋**的单位进场即可攻击。QA：「冲锋就是当回合能打，没有别的。」
- **R6** 每个单位每回合只能攻击 1 次（`attacksLeft`）。
- **R7** 牌库空了还要抽 → 英雄受伤：第 1 次受伤 1 点，第 2 次 2 点，第 3 次 3 点……**逐次 +1**（`fatigue` 记次数）；记 `fatigue` 事件。QA：「疲劳是炉石那种，一次比一次疼，别做成固定 1 点。」
- **R8** 手牌已有 10 张时再抽到的牌**直接弃掉**，不进手牌；记 `burn` 事件。QA：「爆牌要有事件，我们要统计爆牌率。」

### 出牌

- **R9** 打牌条件：轮到你、牌在手、法力够、（单位牌）场上有空位、（法术）目标合法。不满足就拒绝，返回错误码。
- **R10** 错误码（按优先级）：`game-over` / `not-your-turn` / `not-in-hand` / `no-mana` / `board-full` / `need-target` / `bad-target`。QA：「错误码要能区分——QA 脚本靠它判断是哪条规则拦的。」
- **R11** 法术目标：`any` = 任意英雄或单位；`friendly` = 己方英雄或单位；`friendly-unit` = 只能己方单位（英雄不行）；`none` = 不能带目标（带了算 `bad-target`）。目标 uid 不在场上算 `bad-target`。
- **R12** 伤害法术扣血（可致死，走 R18 / R19）；治疗法术回血但不超上限；增益法术 +atk / +hp 且同时抬 maxHp；抽牌法术抽 N 张（走 R7 / R8）。
- **R13** 打出的牌离手、扣费、记 `play` 事件（含 target）。

### 战斗

- **R14** 攻击条件：轮到你、单位在己方场上、没睡、还有攻击次数、目标不是己方。
- **R15** 对面场上有**嘲讽**单位时，只能攻击嘲讽单位——打英雄或打非嘲讽单位都拒绝，错误码 `taunt`。QA：「嘲讽是硬规则，不是优先级。」
- **R16** 错误码：`game-over` / `not-your-turn` / `not-on-board` / `sleeping` / `no-attacks` / `bad-target` / `taunt`。
- **R17** 攻击单位：双方**同时**扣血——各承受对方的攻击力；攻击英雄：英雄扣攻击者的攻击力。攻击者 `attacksLeft −1`；记 `attack` 事件。QA：「同时结算——1 血的蜜蜂撞 2 攻的单位，两边都得死，不能因为蜜蜂先死就不还手。」
- **R18** 单位血 ≤ 0 就死：从场上移除，记 `death`。

### 亡语与胜负

- **R19** 带 `onDeath` 的单位死时触发（记 `onDeath`）。三种：对敌方**所有**单位 N 点伤害 / 对敌方英雄 N 点伤害 / 己方抽 N 张。**亡语杀死的单位也要触发它的亡语**。QA：「Seed Pod 炸死对面的 Wisp Mother，对面要抽牌——链式反应不能断。」
- **R20** 英雄血 ≤ 0 → 一局结束：对方死我方活 `won`、我方死 `lost`、同死 `draw`；记 `game-over`。结束后除 `restart` 外所有动作都拒绝（`game-over`）。

### AI

- **R21** AI 回合由 `aiDecide(g)` 逐步决策，返回 `{ kind:'play'|'attack', uid, target }` 或 `null`（没得做了）。必须**确定性**（同 seed 同状态 → 同决策；不许用 `Math.random`），且只能通过 `play()` / `attack()` 行动——受和玩家完全相同的规则约束（法力、嘲讽、召唤失调都要遵守）。客户想要的强度：会算斩杀、会先上大怪、会用法术解大件、残血会治疗、有嘲讽必须先打嘲讽。QA：「AI 不用很强，但不能作弊——它也不能穿嘲讽打脸。」
- **R22** 玩家点结束回合：记 `turn-end`，**同步**跑完整个 AI 回合（AI 回合开始 → 反复 `aiDecide` 直到返回 `null` → 回合结束），然后立刻开始玩家的新回合。

### 可复现

- **R23** 所有随机只来自 `g.rng`（只用于洗牌）；同 seed + 同动作序列 → `state()` 逐字节相同。
- **R24** `state()` 契约见 §3。

## 3. 可测性接口（R24 的另一半，客户 QA 要求）

参考成品必须暴露：

```js
window.__act(action)           // → { ok:true, ... } 或 { ok:false, error:'<code>' }
window.__game_state()          // → 可 JSON 序列化的完整状态（见下）
window.__RECTS()               // → 渲染层点击区域 { card:[], unit:{player:[],ai:[]}, hero:{player,ai}, endTurn }（canvas 内坐标）
window.__ENGINE                // → { HERO_HP, HAND_MAX, BOARD_MAX, MANA_MAX, START_HAND, CARDS, DECK_LIST }（只读表，供验证器核对）
```

`action`：
- `{ play: { uid, target } }` / `{ attack: { uid, target } }` / `{ end: true }` / `{ restart: true }` — 玩家动作
- `{ give: { to:'player'|'ai', id } }` — **QA 钩子**：把一张指定 id 的牌直接塞进该方手牌（手牌满则 burn）
- `{ summon: { to, id, sleeping } }` — **QA 钩子**：把一个指定 id 的单位直接摆到该方场上（`sleeping:true` 则当回合不能动；否则 ready）
- `{ set: { player?: { hp?, mana?, maxMana?, fatigue?, clearHand?, clearBoard? }, ai?: {...} } }` — **QA 钩子**：直接改血 / 法力 / 疲劳计数，或清空手牌 / 场上

`target = { side:'player'|'ai', kind:'hero'|'unit', uid }`，英雄目标 `uid: null`。

QA 原话：「我们要能测『Seed Pod 炸死 Wisp Mother 时对面抽不抽牌』——不能靠洗牌凑牌、等回合凑场面。给我直接摆的钩子。」

`__game_state()` 字段：`seq`（动作序号）、`seed`、`turn`、`active`、`status ∈ {"playing","won","lost","draw"}`、`player` / `ai` 各 `{ hp, maxHp, mana, maxMana, fatigue, deck（剩余张数）, hand[]（{uid,id,name,type,cost,atk,hp,maxHp,taunt,charge}）, board[]（同 hand 字段 + sleeping, attacksLeft, onDeath） }`、`events`（最近 40 条 `{seq, type, …}`）。

事件类型：`turn-start{side,turn,mana}` · `turn-end{side}` · `draw{side,id,uid}` · `fatigue{side,n,hp}` · `burn{side,id,uid}` · `give{side,id,uid}` · `summon{side,uid,id}` · `play{side,uid,id,target}` · `attack{side,uid,target}` · `damage{side,uid,n,hp}` · `hero-damage{side,n,hp}` · `heal{side,uid?,n}` · `buff{side,uid,atk,hp}` · `death{side,uid,id}` · `onDeath{side,uid,kind}` · `game-over{status}` · `clear-hand{side}` · `clear-board{side}`。

URL 参数 `?seed=20260102` 固定种子，用于复现。

## 4. 演进记录（两轮）

**v1（初稿）**：只有单位牌，无关键词，AI 随机出牌。客户反馈「这不是卡牌游戏，是掷骰子。要有法术、嘲讽、亡语；AI 要会算斩杀。」

**v2（第一轮修订）**：加 6 张法术、嘲讽 / 冲锋 / 亡语三种关键词、确定性优先级 AI（斩杀 → 大怪 → 解大件 → 治疗 → 增益 → 抽牌 → 攻击）。客户反馈「QA 说没法自动化——要测 Seed Pod 炸 Wisp Mother 得靠洗牌凑牌，跑几十局都凑不齐。给我能把牌塞进手、把单位摆上场的钩子。」

**v3（第二轮修订 → 本版）**：`__act` 的 `give` / `summon` / `set` QA 钩子、`__RECTS`、`?seed=`。客户确认此版为交付版。

## 5. 明确不做（客户确认的排除项）

多人对战、卡组编辑器、局外进度 / 天梯、音频、动画过渡、移动端触控手势、任何第三方库或字体。

## 6. 验收（客户 QA 原话）

「1 血蜜蜂撞 2 攻单位两边都死。有嘲讽就不能打脸。Seed Pod 炸死 Wisp Mother 对面要抽牌。法力第 3 回合就是 3/3。疲劳一次比一次疼，爆牌要有事件。错误码要能分清是哪条规则拦的。AI 不能穿嘲讽打脸。脚本跑两遍结果要一模一样。」→ 见 `rubric.md`。
