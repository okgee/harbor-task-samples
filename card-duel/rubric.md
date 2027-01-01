# Garden Duel — 验收 Rubric

> 与 `brief.md` 的 R1–R24 同一套编号对账。视觉 V1–V4 由人工截图核对；功能 F 由 `tests/test.sh`（Playwright，35 检查点）自动判定；定量 Q 由 `tests/test-invariants.cjs`（Node）与验证器常量共同判定；合规 D 由仓库文件核对。**参考成品必须全部达标；starter 必须 fail-closed 得 0。**

## A. 视觉（V1–V4）

| # | 项 | 达标标准 | 验证方法 | 权重 |
|---|---|---|---|---|
| V1 | 场面配色 | 画布背景深蓝 `#1b2430`；战场毡布绿（`#2f6b3a` 系）；玩家英雄面板墨绿 `#154a3a`、AI 英雄面板暗红 `#4a1518`；单位卡面玩家绿 `#1f4a2a` / AI 红 `#4a1f2a` | 打开 `app/index.html` 对照 `brief.md` §1 素材表与 `assets/preview.png` | 20 |
| V2 | 卡牌可辨 | 单位牌绿底 `#2e5d3a`、法术牌紫底 `#4a3a7a`；左上蓝费用宝石 `#90caf9`；嘲讽金标签 `#ffd54f` / 冲锋橙标签 `#ff8a65`；攻击 `#ffcc80` / 生命 `#ef9a9a` | 对照 `assets/cards/*.png`（14 张） | — |
| V3 | 单位状态可读 | 名称 / 攻 / 血实时；受伤后血量数字变红 `#ef5350`；sleeping 单位整体压暗（35% 黑）；嘲讽 / 亡语标识 | 用 `summon` 钩子摆出带嘲讽 / 亡语的单位后截图 | — |
| V4 | HUD 与提示 | 顶部 HUD 显示回合 / 状态 / 手牌数；右侧红色 End turn（`#c62828`，非玩家回合灰 `#444`）；选牌后「Choose a target — Esc to cancel」；拒绝时底部黑条提示错误文案；结束遮罩「You win / You lose / Draw + press R to restart」 | 打开页面操作一回合 | — |

## B. 功能（R1–R24）

| # | 规则 | 达标（是 / 否） | 验证方法 | 检查点 |
|---|---|---|---|---|
| ★ | 页面加载 | 无报错、无外部 URL、`__act` / `__game_state` 存在、初始 30/30 血、玩家 5 张 AI 4 张、法力 1/1 对 0/0、`turn 1`、两副 30 张牌库 | 验证器 fail-closed 门（用验证器自己的卡表） | 门 |
| ★ | 出牌骨架 | 给一张 Sprout + 10 法力 → 打上场、`sleeping:true`、法力 9 | 验证器 fail-closed 门（starter 得 0） | 门 / 02 |
| R5 | 召唤失调 | 刚上场的单位攻击 → `sleeping` | 检查点 03 | 03 |
| R4 / R22 | 回合流程 | 过一回合：单位醒、`attacksLeft 1`、法力 2/2、AI maxMana 1 且抽了 1 张、`turn 2` | 检查点 04 | 04 |
| R14 | 不能打自己 | 攻击己方英雄 → `bad-target` | 检查点 07 | 07 |
| R17 | 攻击英雄 | 扣攻击者攻击力（AI hp −1） | 检查点 05 | 05 |
| R6 | 一回合一次 | 第二次攻击 → `no-attacks` | 检查点 06 | 06 |
| R5 | 冲锋 | Bumblebee 进场当回合可攻击英雄（−3） | 检查点 08 | 08 |
| R17 / R18 | 同时结算 | 1/2 打 2/3：2/3 → 2/2，1/2 死，英雄不动 | 检查点 09 | 09 |
| R15 / R16 | 嘲讽 ×2 | 有嘲讽时打英雄 → `taunt`；打非嘲讽单位 → `taunt`；打嘲讽允许且攻击者同时受伤 | 检查点 10、11、12 | 10, 11, 12 |
| R1 / R10 | 场满 | 5 单位时第 6 个 → `board-full` | 检查点 13 | 13 |
| R9 / R10 | 法力不够 | → `no-mana` | 检查点 14 | 14 |
| R10 | 不在手 | uid 424242 → `not-in-hand` | 检查点 15 | 15 |
| R11 | 缺目标 | 伤害法术不带目标 → `need-target` | 检查点 16 | 16 |
| R12 / R18 | 伤害法术 | Lightning 杀 3 血单位、扣 3 法力 | 检查点 17 | 17 |
| R12 | 伤害法术打脸 | Spark → AI hp −2 | 检查点 18 | 18 |
| R11 | 治疗限己方 | Dew 打敌方英雄 → `bad-target` | 检查点 19 | 19 |
| R12 | 治疗 | Dew 打自己 20 → 24 | 检查点 20 | 20 |
| R12 | 增益 | Fertilizer +2/+2（1/2 → 3/4） | 检查点 21 | 21 |
| R11 | 增益限单位 | Fertilizer 打英雄 → `bad-target` | 检查点 22 | 22 |
| R11 | 抽牌无目标 | Prune 带单位目标 → `bad-target` | 检查点 23 | 23 |
| R12 / R8 | 抽 1 | Prune：手牌不变、牌库 −1 | 检查点 24 | 24 |
| R12 | 抽 2 | Harvest：手牌 +1、牌库 −2 | 检查点 25 | 25 |
| R19 | 亡语全场伤害 + 级联 | Seed Pod 死 → 玩家 sprout 死、thornling 3 → 1；AI wisp-mother 不受影响 | 检查点 26 | 26 |
| R19 | 亡语抽牌 | Wisp Mother 死 → AI 抽 1 | 检查点 27 | 27 |
| R19 | 亡语打脸 | Rose Knight 被 Spark 打到 2 血不死、被 Lightning 杀死 → 玩家英雄 −2 | 检查点 28 | 28 |
| R20 | 胜负 | 致胜 → `won`；结束后 end turn → `game-over` | 检查点 29 | 29 |
| R8 | 爆牌 | 手牌 10 后第 11 张起 burn，记事件 | 检查点 30 | 30 |
| R7 | 疲劳 | 牌库空后每次抽 1、2、3……递增 | 检查点 31 | 31 |
| R23 | 确定性 | 同 seed 同动作 → `state()` 相同；不同 seed 不同 | 检查点 32 | 32 |
| R22 / R20 | 真实输入 | 真实鼠标点 End turn 过回合；真实按键 R 重开到 `turn 1` / 5 张手牌 | 检查点 33 | 33 |
| V1 | 像素 | 玩家英雄面板绿、毡布绿、手牌有内容（非背景色） | 检查点 34 | 34 |
| ★ | 全程 | 35 个检查点期间无页面报错 | 检查点 35 | 35 |

## C. 定量（脚本必须算出的数字）

| # | 量 | 值 | 来源 |
|---|---|---|---|
| Q1 | 法力阶梯 | 回合 n 开始时 `maxMana = min(10, n)`，`mana = maxMana`；AI 同理（AI 第 k 回合 maxMana = k） | R4，`MANA_MAX` |
| Q2 | 疲劳 | 第 k 次空抽伤害 = k（`fatigue` 计数 = 已空抽次数） | R7 |
| Q3 | 手牌上限 | 10；`give` 也遵守（满了直接 burn） | R8，`HAND_MAX` |
| Q4 | 牌库 | 30 = 14 × 2 + sprout + spark；sprout / spark 各 3 份，其余各 2 份 | R1，`DECK_LIST` |
| Q5 | AI 被动局 | 玩家每回合都 pass：30 个 seed 下 AI 全部在 5–60 回合内获胜，且同 seed 复现一致 | R21 / R23，`tests/test-invariants.cjs` |

## D. 合规

| # | 项 | 达标 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256）+ `PROVENANCE.md` + `LICENSE`（Apache-2.0）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 量 | 值 |
|---|---|
| Oracle（`solution/solve.sh` 后） | 35 / 35，reward 1.0 |
| Starter（未改） | fail-closed，reward 0 |
| 不变量（`tests/test-invariants.cjs`） | 19 / 19（含 60 种子 × 随机合法动作全程不变量、60 种子确定性、30 种子 AI 被动局、200 种子牌库组成） |
| 前沿模型 ×3 | glm-5.4 **2/3**（第 3 次 drawCards 未实例化卡片 → 页面崩溃 fail-closed）· glm-5.3 **2/3**（第 3 次冲锋单位 attacksLeft 漏设 → 08 失败 0.971）· glm-4.7 **3/3**（见 `attempts/README.md`） |
