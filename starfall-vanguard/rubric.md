# 验收 Rubric — Starfall Vanguard

> 四部分各自怎么判。每条是 / 否 + 数字 + 验证方法 + 对应检查点。F 段的 37 条由 `tests/test.sh` 自动判定，PASS / 37 = reward。

## A. 视觉（V1–V4）

| # | 项 | 要求 | 怎么验 | 对应检查点 |
|---|---|---|---|---|
| V1 | 场面配色 | 画布背景深空 `#0b1020`；星点三档 `#455a64 / #90a4ae / #eceff1` 随时间下滚；玩家船 `#4fc3f7` + 座舱 `#e3f2fd` | 打开 `app/index.html` 对照 `assets/preview.png` | 34 |
| V2 | 敌人可辨 | scout 红菱 `#ef5350`、weaver 紫椭圆 `#ab47bc`、diver 橙倒 V `#ff7043`、tank 棕方块 + 浅内块 `#8d6e63/#d7ccc8`、splitter 青菱 + 中线 `#26c6da`、boss 宽红五边 + 粉眼 `#e53935/#ffcdd2`；受伤后头顶红血条 | 用 `{spawn}` 钩子摆出六种敌人截图 | — |
| V3 | 弹道可辨 | 玩家子弹按武器着色（pulse `#4fc3f7` / spread `#aed581` / lance `#ce93d8` 长条 / nova `#ffb74d`）；敌弹红 `#ff5252` + 浅心 `#ffcdd2` | 射击截图 | — |
| V4 | HUD 与提示 | 画布内 HUD：左上 SCORE、右上 WAVE n/10、中央金色 ×combo；命红点 `#ff8a80`、护盾青点 `#80deea`、炸弹橙点 `#ff8a65`；底部热量条（底 `#263238`，填充蓝 / ≥60 琥珀 / 锁枪红 + LOCKED 字样）；标题「Press ENTER to launch」；结束遮罩 SECTOR CLEAR / SHIP LOST + 分数 + Press R | 打开页面玩一局 | 34 / 35 / 36 |

## B. 功能（R1–R17）→ 37 检查点

| 检查点 | 要求 | 规则 | 门 |
|---|---|---|---|
| 01 | 初始 ready、3 命 2 炸弹 0 护盾、wave 0、pulse、(240,560) | R1 | ★ |
| 02 | 按左 0.5 s → vx ≈ −230；松手滑行减速 | R3 | ★ |
| 03 | 撞墙 x=4、速度撞没 | R3 | |
| 04 | 对角速度 ≤ 320 | R3 | |
| 05 | start → playing、wave 1 spawning；射击出弹 + 热量 | R4 / R7 | ★ |
| 06 | pulse 0.25 s 两发 ≈ 8 热 | R7 | |
| 07 | 松开射击散热 | R3 | |
| 08 | ~4.5 s 过热锁枪 | R7 | |
| 09 | 锁枪不射 | R7 | |
| 10 | 1.5 s + 热 < 40 解锁 | R3 | |
| 11 | 空闲热归 0 | R3 | |
| 12 | spread 3 颗 | R7 | |
| 13 | lance 14 热 | R7 | |
| 14 | nova 锁敌追踪 | R7 | |
| 15 | scout 死于两发 pulse → 100 分 | R8 / R14 | ★ |
| 16 | 2.5 s 内第二杀 ×2 | R14 | |
| 17 | 窗口外回 ×1 | R14 | |
| 18 | tank 护甲先吸收 | R14 | |
| 19 | 护甲归 0 后 hp 掉 | R14 | |
| 20 | splitter 裂 2 scout | R14 | |
| 21 | boss 三相 | R14 / R10 | |
| 22 | 相位切换不算击杀 | R14 | |
| 23 | 护盾吸收不丢命 | R12 | |
| 24 | 护盾 0.8 s 无敌 | R12 | |
| 25 | 掉命回中 + 2 s 无敌 | R12 | |
| 26 | 无敌期仍可漂 | R3 / R12 | |
| 27 | 炸弹 50 伤 / 清弹 / 2→1 | R15 / R14 | |
| 28 | 炸弹 1 s 无敌 | R15 | |
| 29 | 第三颗炸弹 → no-bombs | R15 | |
| 30 | wave 1 入队 5 scout | R5 / R6 | |
| 31 | 逃走 → wave-clear → gap → wave 2 | R5 / R10 | |
| 32 | 确定性 | R2 | |
| 33 | 真实键盘 Enter / Space / 2 | 页面 | |
| 34 | 像素：热量条 / 船 / 命点 | 渲染 | |
| 35 | P 暂停冻结 | R2 / R4 | |
| 36 | R 重开 | 页面 | |
| 37 | 无页面错误 | — | |

## C. 定量（脚本必须算出的数字）

| # | 项 | 数字 | 规则 / 来源 |
|---|---|---|---|
| Q1 | 热量经济 | pulse 净 +22/s → 4.5 s 锁；锁枪散热 32/s → 100→40 约 2 s；1.5 s 锁时 + 2 s 散热 ≈ 2.1 s 后可射 | R3 / R7，`HEAT_DRAIN 8 × LOCK_DRAIN_MULT 4` |
| Q2 | boss 三相 | 每相 20 hp；50 伤只推一相；死亡 = 1 杀 3000 分 | R14，`BOSSES.hpPerPhase` |
| Q3 | combo | 20 连杀倍率封顶 ×8，总分 100 × (1+2+…+8 + 12×8) = 13200 | R14，`COMBO_MAX 8` |
| Q4 | 波次 | 10 波 ≥ 90 个敌人；最后一波 boss | R5，`WAVES` |
| Q5 | 被动局 | 40 个 seed 下不动的船 120 s 内必死；40 seed 主动 60 s 全程不变量成立；12 seed 经 damageEnemy 清完 10 波到 clear | `tests/test-invariants.cjs` |

## D. 合规

| # | 项 | 是/否 | 证据 |
|---|---|---|---|
| D1 | 素材与代码来源可追溯、授权覆盖训练与改写 | 是 | `ASSETS-LICENSE.md`（逐文件 SHA-256，17 文件）+ `PROVENANCE.md` + `LICENSE`（MIT）+ `LICENSE-ART`（CC0） |
| D2 | 无真实生产数据、凭证、隐私 | 是 | 全部素材由 `tools/gen_assets.py` 代码生成；无第三方字体 / 音频 / 库 |
| D3 | 四部分齐全且在一个目录 | 是 | `brief.md`（需求）/ `assets/`（素材）/ `app/`（成品）/ `rubric.md` + `README.md`（说明） |

## E. 参考成品的实测（README 回填）

| 项 | 值 |
|---|---|
| oracle（`solution/solve.sh` → `tests/test.sh`） | **37/37 = 1.0** |
| starter（`environment/app` 直接跑 test.sh） | **0**（三道门全挡） |
| 不变量 | **32/32** |
| 前沿模型 3 次 | 见 `attempts/README.md`（如实记录，含失败归因） |
