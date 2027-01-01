# Garden Duel：完成一个可自动验证的 1v1 卡牌对战核心

`/workspace/app/` 是一个零依赖的 Canvas 2D 卡牌对战页面（**不要引入任何外部 CDN / 库 / 字体**）：

- `index.html` — 页面骨架，依次加载 `engine.js`、`main.js`（**只读**）
- `main.js` — 渲染、鼠标 / 键盘输入、HUD、验证钩子 `window.__act()` / `__game_state()` / `__RECTS()`（**只读**，已完整）
- `engine.js` — **唯一允许修改的文件**。14 张卡的表、30 张牌库、种子随机数、`act()` 入口、`state()` 契约已写好；**十四处 `TODO`** 留给你：`startTurn`、`drawCards`、`validTarget`、`canPlay`、`summon`、`play`、`canAttack`、`attack`、`dealDamage`、`processDeaths`、`applyOnDeath`、`checkEnd`、`aiDecide`、`aiTurn`

完整需求见 `brief.md`（客户视角，规则编号 R1–R24）。下面是玩家和 QA 能感知到的规则——**怎么实现由你决定**，验证器只看行为。

## 规则要点

| 编号 | 规则（玩家 / QA 视角） |
|---|---|
| R1 | 双方各 30 血英雄、30 张牌库（表已给，不得改）、手牌上限 10、场上单位上限 5、法力上限 10 |
| R2 | 开局：玩家先手。双方各抽 4 张，先手方在自己的回合开始时再抽 1 张 |
| R3 | 一局按回合交替；`turn` 计玩家已开始的回合数，开局为 1；`active` 为当前行动方 |
| R4 | 每个回合开始：法力上限 +1（到 10 封顶）、法力回满、己方场上单位全部醒来并可攻击 1 次、抽 1 张 |
| R5 | 打单位牌 → 进场。非冲锋单位进场当回合**不能攻击**（`sleeping`），下一回合开始才能动；冲锋单位进场即可攻击 |
| R6 | 每个单位每回合只能攻击 1 次 |
| R7 | 牌库空了还要抽 → 英雄受伤：第 1 次 1 点，第 2 次 2 点，第 3 次 3 点……逐次 +1（`fatigue` 记次数）；记 `fatigue` 事件 |
| R8 | 手牌已有 10 张再抽到的牌**直接弃掉**，不进手牌；记 `burn` 事件 |
| R9 | 打牌要满足：轮到你、牌在手、法力够、（单位牌）场上有空位、（法术）目标合法。拒绝时返回对应错误码 |
| R10 | 错误码（按优先级）：`game-over` / `not-your-turn` / `not-in-hand` / `no-mana` / `board-full` / `need-target` / `bad-target` |
| R11 | 法术目标：`any` 任意英雄或单位；`friendly` 己方英雄或单位；`friendly-unit` 只能己方单位；`none` 不能带目标（带了算 `bad-target`）。不存在的 uid 算 `bad-target` |
| R12 | 伤害法术扣血、治疗法术回血（不超上限）、增益法术 +atk/+hp（同时抬 maxHp）、抽牌法术抽 N 张 |
| R13 | 打出的牌离手、扣费、记 `play` 事件 |
| R14 | 攻击要满足：轮到你、单位在己方场上、没睡、还有攻击次数、目标不是己方 |
| R15 | 对面场上有**嘲讽**单位时，只能攻击嘲讽单位（打英雄或打非嘲讽单位都拒绝：`taunt`） |
| R16 | 错误码：`game-over` / `not-your-turn` / `not-on-board` / `sleeping` / `no-attacks` / `bad-target` / `taunt` |
| R17 | 攻击单位：双方**同时**扣血（各承受对方攻击力）；攻击英雄：英雄扣攻击力。攻击者 `attacksLeft −1`，记 `attack` 事件 |
| R18 | 单位血 ≤ 0 就死：从场上移除，记 `death` |
| R19 | 亡语：带 `onDeath` 的单位死时触发，记 `onDeath`。三种：对敌方所有单位造成 N 点伤害 / 对敌方英雄造成 N 点伤害 / 己方抽 N 张。亡语杀死的单位**也要触发它的亡语** |
| R20 | 英雄血 ≤ 0 → 结束：对方死我方活 `won`、我方死 `lost`、同死 `draw`；记 `game-over`。结束后除 `restart` 外所有动作拒绝（`game-over`） |
| R21 | AI 回合由 `aiDecide` 逐步决策，返回 `{ kind:'play'|'attack', uid, target }` 或 `null`。必须**确定性**（同 seed 同状态 → 同决策），且只能通过 `play()` / `attack()` 行动——受和玩家完全相同的规则约束 |
| R22 | 结束玩家回合：记 `turn-end`，**同步**跑完 AI 回合（AI 回合开始 → 决策直到 `null` → 结束），然后开始玩家新回合 |
| R23 | 所有随机只来自 `g.rng`（洗牌用）；同 seed + 同动作序列 → `state()` 逐字节相同 |
| R24 | `state()` 契约已给：`seq / seed / turn / active / status / player / ai / events`（每方 `hp / maxHp / mana / maxMana / fatigue / deck(数) / hand / board`；events 最近 40 条） |

## 坐标与数据

`act(g, action)` 入口已给并分发到你的函数：`{play:{uid,target}}` / `{attack:{uid,target}}` / `{end:true}` / `{restart:true}`，以及 QA 钩子 `{give:{to,id}}` / `{summon:{to,id,sleeping}}` / `{set:{side:{hp,mana,maxMana,fatigue,clearHand,clearBoard}}}`（钩子直接改状态，不走来牌流程——别删）。

`target = { side:'player'|'ai', kind:'hero'|'unit', uid }`，英雄目标 `uid` 为 null。

`CARDS` / `DECK_LIST` 表已给且**不得改动**（`tools/sync_oracle.py --check` 会核对）。

## 运行时接口（不得改动）

`window.__act(action)` → 返回引擎结果 `{ ok, ... }` 或 `{ ok:false, error }`。
`window.__game_state()` → 见 R24。
`window.__RECTS()` → 渲染层点击区域（已实现，别删）。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），用 `__act` 确定性驱动（`give` / `summon` / `set` 钩子摆出精确局面）+ 一次真实鼠标点击（End turn）+ 一次真实按键（R）+ 截图像素。共 **35 个检查点**（部分分）。

**先过门（否则 0 分）**：页面加载无报错、钩子齐全、无外部 URL、初始状态正确（30/30 血、玩家 5 张手牌 AI 4 张、法力 1/1 对 0/0、`turn 1`、两副 30 张牌库）、**给一张 1 费单位牌 + 10 法力后能打上场并处于 sleeping**——全部由验证器自己的卡表判定。starter 的 `startTurn` / `drawCards` 是空的，所以什么都不做得 **0**。

| # | 检查 |
|---|---|
| 01 | 初始状态（见门） |
| 02 | 打 1 费单位：进场 sleeping，法力恰好 −1 |
| 03 | 刚进场的单位攻击 → `sleeping` |
| 04 | 过一回合：单位醒、可攻 1 次；法力 2/2；AI 走了它的回合（AI maxMana 1、抽了 1 张）；`turn 2` |
| 05 / 06 / 07 | 攻击英雄扣攻击力 / 一回合只能攻一次 `no-attacks` / 不能打自己 `bad-target` |
| 08 | 冲锋：进场当回合就能打英雄 |
| 09 | 同时结算：1/2 打 2/3 → 2/3 变 2/2，1/2 死，英雄不动 |
| 10 / 11 / 12 | 嘲讽：打英雄拒 / 打非嘲讽单位拒 / 打嘲讽允许且攻击者也同时受伤 |
| 13 / 14 / 15 | 场满 `board-full` / 法力不够 `no-mana` / 不在手 `not-in-hand` |
| 16 | 伤害法术不带目标 → `need-target` |
| 17 / 18 | lightning 杀 3 血单位、扣 3 法力 / spark 打英雄 −2 |
| 19 / 20 | 治疗法术打敌方英雄拒 / 打自己 20 → 24 |
| 21 / 22 | 增益 +2/+2 / 增益不能打英雄 |
| 23 / 24 / 25 | 抽牌法术带单位目标拒 / prune 抽 1（手牌不变、牌库 −1）/ harvest 抽 2（手牌 +1、牌库 −2） |
| 26 / 27 / 28 | 亡语：seed-pod 死 → 对敌方全场 2 点（含级联）/ wisp-mother 死 → AI 抽 1 / rose-knight 死 → 玩家英雄 −2 |
| 29 | 致胜：`won`；结束后 end turn → `game-over` |
| 30 | 手牌上限：第 11 张起 burn |
| 31 | 疲劳：牌库空后每次抽 1、2、3……递增 |
| 32 | 同 seed 同动作 → `state()` 相同；不同 seed 不同 |
| 33 | **真实输入**：鼠标点 End turn 过回合；键 R 重开到 `turn 1` / 5 张手牌 |
| 34 | 像素：玩家英雄面板绿、战场毡布绿、手牌有内容 |
| 35 | 全程无页面报错 |

任何文件引用外部 URL、钩子缺失或页面报错 → **0 分**。别改 `index.html`、`main.js` 和已给好的函数；`node /workspace/tests/test-invariants.cjs` 可以在本机先跑（容器里没有 node 时跳过）。

## 难度在哪

中等。卡牌对战每条规则都不难，难点在**顺序与一致性**：伤害要"同时"结算——先扣 defender 再扣 attacker 看起来一样，但若 attacker 先死就不该再造成伤害，验证器 09 / 12 盯这个；亡语走队列——seed-pod 的亡语杀死 wisp-mother 时 wisp-mother 的亡语也要触发，且一个亡语不能触发两次（26 / 27）；嘲讽判定要在"目标存在性"之后、"攻击次数"之前（10 / 11 与 16 的错误码优先级不同）；召唤失调要和 `attacksLeft` 对齐，否则 `summon` 钩子摆出的 ready 单位会在 09 / 10 失效；法力阶梯、疲劳递增、手牌 burn 三者都依赖**精确的回合开始顺序**（04 / 30 / 31）；AI 必须是确定性的且经 `play()` / `attack()` 走，否则 32 和 04 对不上。验证器的 04、09、12、26、31、32 专门盯这几处——这些细节 brief 里都只有现象描述，需要你自己推出来。
