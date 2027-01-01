# Starfall Vanguard — 惯性漂移纵版射击（Visual Coding · 射击类 · 困难）

你要完成的是一个网页纵版射击游戏的**引擎**（`environment/app/engine.js`，UMD 模块，浏览器里暴露为 `window.StarEngine`）。页面 `index.html` 和渲染层 `main.js` 已给出且**不可修改**：它们只调用本文件导出的函数。starter 里 11 个函数体被挖空，每个空上方有一行 `// TODO(Rx)` 指向本文件的规则编号。

完整规则与两轮需求演进见 `brief.md`；这里只列你实现时要以**现象**核对的东西，以及验证器逐项打分的检查点。

## 世界模型

- 画面 480×640；**固定步长** `STEP = 1/120 s`，所有运动都按 `step(g, dt)` 推进，所有随机数走 `g.rng()`（seed 决定），同 seed + 同输入脚本 → 同状态。
- 玩家船有速度向量 `(vx, vy)`，推力 + 阻尼 → **会漂移**（松手后还滑一小段）。撞墙把速度乘 0.2。
- 4 把武器（`WEAPONS` 表）：pulse / spread / lance / nova。射击积累**热量**，到 100 **锁枪** 1.5 s，热量降到 40 以下才解锁；不射击时散热，锁枪期间散热 ×4。
- 6 种敌人（`ENEMIES` 表）：scout / weaver / diver / tank（护甲 3）/ splitter（死後裂成 2 个 scout）/ boss（3 相，每相 20 hp，三套弹幕）。10 波（`WAVES` 表），最后一波是 boss。
- 连杀 combo：2.5 s 内再杀 → 倍率 +1（上限 ×8）；被打中（护盾挡下也算）→ 倍率回 1。
- 护盾 3 格先扣；没护盾被打 → 命 −1、2 s 无敌、回到 (240, 560)；3 命用完 → `status = 'over'`。清完第 10 波 → `status = 'clear'`。
- 炸弹：清空敌弹 + 全屏每个敌人 50 伤害 + 1 s 无敌。

## 规则表（R — 只写你能观察到的现象）

| # | 现象 |
|---|---|
| R1 | `createGame({seed})` 返回 `status:'ready'`，玩家在 (240, 560)、速度 0、pulse、热量 0，3 命 2 炸弹 0 护盾，wave 0 |
| R2 | `step` 在 ready / over / clear / paused 时**不推进**；playing 时 `time += dt`、`tick += 1`，顺序 stepPlayer → stepSpawner → stepEnemies → stepBullets → stepEBullets → stepItems |
| R3 | 惯性：推力 1400、阻尼 6.0、限速 320；对角推力归一化；位置钳在场内 `r=4`；撞墙速度 ×0.2；冷却递减；锁枪/解锁判定；散热 8/s（锁枪时 ×4）；`input.fire` 时调 `fireWeapon` |
| R4 | `start` 把 ready → playing 并开第 1 波；`setPaused` 只在 ready / playing 有效 |
| R5 | 波次状态机：spawning（按队列表计时出怪）→ fighting（场上清空）→ gap（`WAVE_GAP` 2 s，记 `wave-clear`）→ 下一波；第 10 波清空 → `status:'clear'` |
| R6 | 出怪位置由 pattern 决定：line 等距横排、v 左右交替、sides 两侧随机、boss 居中 |
| R7 | `fireWeapon`：锁枪或冷却 >0 返回 false；冷却 = 1/rate；热量 + w.heat（上限 100）；≥100 → `locked` 到 `time + 1.5`；生成 pellets 颗子弹（spread 扇形；nova 在 260 px 内锁定最近敌人追踪）；`shoot` 事件 |
| R8 | 子弹：追踪弹每步转向目标；出界删；碰敌（跳过 dead 和已 hit 过的）→ `damageEnemy`；splash 对周围敌人半伤；pierce 用完或无 pierce 则删除；末尾把 dead 敌人从 `g.enemies` 移除 |
| R9 | 敌弹：出界删；玩家无敌期间**跳过**；碰到玩家 → 删弹 + `hitPlayer(g,'bullet')` |
| R10 | 敌人：boss 先下沉到 y=90 再左右摆 ±120、按相射（1 aimed / 2 fan / 3 ring）；straight 直下；weave 用 `baseY` 下沉 + x 摆动；dive 到 y≥220 后朝玩家追；y > H+40 逃走（`dead`，不计分）；非 splitter 且非裂出的敌人 2.5–4.5 s 直射一发；撞玩家 → `damageEnemy(e,3,'ram')` + `hitPlayer(g,'ram')`；末尾清 dead |
| R11 | `enemyFire` 四种弹幕：aimed（朝玩家 210 px/s）、straight（150 px/s 向下）、ring（8 + phase×4 颗，120 px/s，带 40 px/s 下漂）、fan（−2..2 × 0.22 rad） |
| R12 | `hitPlayer`：无敌期忽略；护盾 >0 → 护盾 −1、0.8 s 无敌、combo 回 1、`shield-hit`；否则命 −1、2 s 无敌、回 (240,560) 速度清零、combo 回 1、`death`；命 ≤0 → `status:'over'` |
| R13 | `applyItem`：shield（上限 3）/ bomb（+1）/ score（+500×combo）/ weapon（用 `g.rng()` 从另外三把里换） |
| R14 | `damageEnemy`：护甲先吸收（armour −，dmg −，`armour` 事件）；hp −=；`hit` 事件；hp ≤0 → `dead`；**boss 相位未满**：复活到下一相 20 hp、回中、`boss-phase`，**不算击杀不计分**；否则 combo 判定、score += def.score×combo、kills +1、`kill`；splitter 裂 2 个 scout（±18 px，vy 160）；`g.rng() < 0.18` 掉道具（权重 weapon 30 / shield 30 / bomb 20 / score 20，`item-drop`） |
| R15 | `useBomb`：非 playing → `game-over`；0 炸弹 → `no-bombs`；否则炸弹 −1、清敌弹、每个敌人 50 伤害、1 s 无敌，返回 `{ok, cleared, damaged}` |
| R16 | `switchWeapon`：未知名字 → `bad-weapon`；同名 → `changed:false`；否则换枪、冷却清零 |
| R17 | 事件用 `g.logEvent(kind, data)`，`kind` 是事件类型（`spawn` 事件里敌人种类字段叫 `ekind`）；`state()` 透出最近 24 条 |

## 验证器检查点（37 项，PASS / 37 = reward，部分分）

验证器在无头 Chromium 里加载页面，**只**通过 `window.__step(dt, inputs)` 和 `window.__game_state()` 驱动；`inputs` 可以是 `{left,right,up,down,fire}`，也可以是 QA 钩子 `{start}` / `{pause}` / `{restart}` / `{weapon}` / `{bomb}` / `{spawn:{kind,x,y}}` / `{set:{x,y,vx,vy,heat,invuln,shield,lives,bombs,clearEnemies,clearBullets,stopSpawner}}` / `{wave:n}`。每个期望数字由验证器自己的表重算，不读你的引擎。

**Fail-closed（直接 0 分）**：页面加载失败 / 引用外网 / 初始状态错 / 按住左 0.5 s 船不加速 / 按射击不出子弹不加热量 / 正前方的 scout 打不死。

| # | 检查点 |
|---|---|
| 01 | 初始：ready、3 命 2 炸弹 0 护盾、wave 0、pulse、(240, 560) |
| 02 | 惯性：按左 0.5 s → vx ≈ −230；松手后 x 仍在减、速度衰减 |
| 03 | 撞墙：x 钳在 4，速度被撞没 |
| 04 | 对角推力速度 ≤ 320 |
| 05 | start → playing、wave 1 spawning；射击出子弹、有热量 |
| 06 | pulse：6 发/s × 5 热 − 8/s 散热（0.25 s 两发 ≈ 8） |
| 07 | 松开射击热量下降 |
| 08 | 持续射击 ~4.5 s 过热锁枪，热量上限 100 |
| 09 | 锁枪期间不射 |
| 10 | 1.5 s 后且热量 < 40 解锁（锁枪期间 ×4 散热） |
| 11 | 空闲热量归 0 |
| 12 | spread 一枪 3 颗 |
| 13 | lance 一枪 14 热 |
| 14 | nova 在 260 px 内锁敌出一颗追踪弹 |
| 15 | 击杀：正前方 scout 死于两发 pulse → 分 100、combo 1 |
| 16 | 2.5 s 内第二杀 → ×2（100+200 = 300） |
| 17 | 窗口外再杀 → 回 ×1（400） |
| 18 | tank 护甲 3 先吸收，hp 仍 9 |
| 19 | 持续射击后护甲归 0、hp 开始掉 |
| 20 | splitter 死 → 两条 `spawn` scout 事件 |
| 21 | boss 三相各 20 hp，`boss-phase` 走完，最终死亡 |
| 22 | 相位切换不算击杀：boss 死 = 1 杀、分 3000 |
| 23 | 护盾吸收（2→1），不丢命 |
| 24 | 护盾挡下后 0.8 s 无敌 |
| 25 | 丢命：回 (240,560)、2 s 无敌 |
| 26 | 无敌期船仍能惯性移动 |
| 27 | 炸弹：50 伤（scout/tank 死、boss 相 1→2）、清弹、炸弹 2→1 |
| 28 | 炸弹后 1 s 无敌 |
| 29 | 第二颗炸弹可用，第三颗 → `no-bombs` |
| 30 | wave 1：5 个 scout 入队、spawning |
| 31 | wave 1 scout 全逃走 → wave-clear → gap → wave 2，0 击杀 |
| 32 | 确定性：同 seed 同脚本同状态；异 seed 不同 |
| 33 | 真实键盘：Enter 发射、按住 Space 射击、`2` 切 spread |
| 34 | 像素：热量条有填充、船画出来了、3 个红点命 |
| 35 | P 暂停冻结时间、P 恢复 |
| 36 | R 重开回标题、3 命 2 炸弹 |
| 37 | 全程无页面错误 |

## 难度在哪

不是长度，是**耦合**：惯性让你不能「贴着打」（R3 的速度会带你去撞弹幕）；热量锁枪逼你在 nova（锁敌、高热）和 pulse（低热、直射）间切换，而 boss 左右摆 ±120 让直射大量落空——测试 21 用 nova 在 90 s 内打死三相；splitter 死后裂出的 scout 不射但直冲，和 wave 表同时出怪会叠在一起；`stepBullets` 末尾清 dead 的时机和 `damageEnemy` 里 boss 复活 `return` 的先后决定 boss 会不会被误删；`hitPlayer` 的护盾分支和掉命分支的无敌时长不同。验证器的每个数字都是可复现的：固定步长 + 种子随机 + 同步 `__step`。
