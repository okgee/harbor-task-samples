# Agent 试玩 Rubric（Play-test Rubric）

> 用途：让一个 AI agent（或 QA）像玩家一样**手动**玩参考成品 5 分钟，然后逐项打勾。与 `rubric.md` 的自动判定互补——这里盯的是自动检查抓不到的「手感」和「表现」问题。每项是 / 否，附「怎么看」。

试玩入口：浏览器打开 `app/index.html`（参考构建），或 `environment/app/index.html`（先 `solution/solve.sh` 写入 oracle）。URL `?seed=20260102&layout=1`（`layout=2` 树篱、`layout=3` 十字直接测后两关）。

## 一、开局（30 秒）

| # | 问题 | 怎么看 |
|---|---|---|
| P1 | 页面打开 **1 秒内**出现完整棋盘：24×18 浅绿棋盘格、深蓝外框、中央一条 4 节蛇头朝右、一个红苹果 | 计时 |
| P2 | HUD 一行八项（Meadow / Score 0 / Lives 3 / Apples 0 / Speed 8/s / Combo x1 / Length 4 / Status ready） | 看 |
| P3 | 半透明遮罩上「Garden Snake」+「Arrows / WASD to steer · Space or click to start · P pause · R restart」 | 看 |
| P4 | 蛇**不动**（ready 状态下键盘只入队不走） | 等 3 秒 |

## 二、第一分钟（1 分钟）

| # | 问题 | 怎么看 |
|---|---|---|
| P5 | 按 Space 或点击：遮罩消失、闪「Go!」、蛇向右移动；数 1 秒**正好 8 格** | 秒表 |
| P6 | 按 ↑：下一格就朝上（不是隔一格）；按 ↓（反向）：**没反应** | 操作 |
| P7 | 快速连按 ↑ ←：两个都生效，走出「上 1 左 1」的直角弯 | 操作 |
| P8 | 蛇头到右边从左边出来（穿墙），不死 | 等它走到边 |
| P9 | 吃到苹果：+10、Length 5、Apples 1、新苹果出现在别处、蛇**尾部**长一节（不是头变大） | 操作 |
| P10 | 4 秒内再吃一个：Score +20、Combo x2 且后面带剩余秒数倒计时 | 操作 |
| P11 | 等 4 秒以上再吃：Score +10、Combo 回 x1 | 操作 |

## 三、食物与道具（2 分钟，可刷新页面重来）

| # | 问题 | 怎么看 |
|---|---|---|
| P12 | 金苹果（金色）：+50 × 当前倍率、Length +3 | 碰运气或改 seed |
| P13 | 蜗牛环（绿）：Speed 显示 4/s，HUD 出现 slow 倒计时，5 秒后回 8/s | 看 HUD |
| P14 | 菱形（紫）：尾巴明显缩 3 节，但不会短于 3 | 先吃几个苹果再吃 |
| P15 | 幽灵（蓝）：整条蛇**变蓝**，5 秒内穿过自己不死，到时变回绿 | 操作：故意绕一圈穿身 |
| P16 | 心形（橙）：Lives +1 | 看 HUD |
| P17 | 特殊食物周围有**白色倒计时环**，约 8 秒走完一圈后食物消失 | 看 |
| P18 | 吃到第 5 个苹果：Speed 跳到 9/s（不是每吃一个 +1）；第 10 个 → 10/s | 数 Apples |

## 四、死亡与重生（1 分钟）

| # | 问题 | 怎么看 |
|---|---|---|
| P19 | 故意撞自己：Lives 2、蛇**立刻**出现在中央行（变短约一半、最短 3 节）、停 1 秒后动 | 操作 |
| P20 | `?layout=2`：直冲右边的树篱 → Lives 2，重生位置那一行没有树篱、前方一格也没有；**不会重生即死** | 操作 |
| P21 | 连死三次：「Garden Over」遮罩 + score +「press R to restart」；此时按方向键无反应 | 操作 |
| P22 | 按 P：遮罩「Paused」、蛇和倒计时都冻结；再按 P 恢复 | 操作 |
| P23 | 按 R：回 ready、Lives 3、Score 0、Length 4 | 操作 |

## 五、确定性与脚本接口（QA 用）

| # | 问题 | 怎么看 |
|---|---|---|
| P24 | 控制台：`__game_state()` 返回完整字段（time 3 位小数、snake 头在前、events 最近 20 条） | DevTools |
| P25 | `__AUTOPILOT = true` 后画面仍在渲染但蛇不再自己走；`__step(0.125)` 推一次走 1 格 | DevTools |
| P26 | `__step(0, {food:{r:9,c:15,kind:'golden'}})` 后苹果槽直接出现在 (9,15)；`{special:null}` 清除特殊槽 | DevTools |
| P27 | 同一 URL 刷新两次 + 同一套 `__step` 脚本：`JSON.stringify(__game_state())` 逐字节相同 | DevTools |
| P28 | `?layout=3`：十字障碍布局，名字 Crossing | 看 |

## 六、合规

| # | 问题 | 怎么看 |
|---|---|---|
| P29 | DevTools Network 面板：除本地 `index.html` / `engine.js` / `main.js` 外**零请求**（无 CDN / 字体 / 图） | 看 |
| P30 | 控制台无报错、无 warning | 看 |
