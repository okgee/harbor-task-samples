# Three.js 地牢逃亡：实现一个可自动通关的 2 关迷宫游戏

`/workspace/app/` 是一个 three.js 页面（已本地引入 `three.min.js` r158，**不要引入任何外部 CDN 或第三方库**）：

- `index.html` — 页面骨架，依次加载 `three.min.js`、`levels.js`、`game.js`
- `levels.js` — **只读关卡数据** `window.__LEVELS`（网格、图例、每关限时、玩家半径）
- `game.js` — **唯一允许修改的文件**。场景、材质、HUD、关卡解析、键盘监听、运行状态与验证钩子已经写好，留了 `TODO`

## 关卡数据

```js
window.__LEVELS = {
  tileSize: 1.0,          // 每个 tile 1×1；tile (r, c) 的中心在 ((c+0.5), (r+0.5))
  playerRadius: 0.3,      // 玩家碰撞半径
  levels: [ { id, name, timeLimit, grid: ["###########", "#P#...#...#", ...] }, ... ]
}
```

图例：`#` 墙 · `.` 地面 · `P` 起点 · `C` 金币 · `K` 钥匙 · `D` 上锁的门 · `E` 出口 · `^` 尖刺 · `T` 时间水晶。行 0 在北边（z=0），列 0 在西边（x=0）。

每关的出口都在一扇上锁的门后面；钥匙在**不经过门**就能到达的位置。

## 要实现的规则

1. **移动**：`KeyA/ArrowLeft` = −x，`KeyD/ArrowRight` = +x，`KeyW/ArrowUp` = −z，`KeyS/ArrowDown` = +z；斜向须归一化（不能更快）；速度 `SPEED`（≥ 2 tile/s，可调）。x 与 z **分开移动**（先 x 后 z），这样贴墙时会沿墙滑动而不是卡死。
2. **碰撞**：玩家是半径 `R` 的方块，任何时候都**不能与墙 tile 或关闭的门重叠**。门的固体半宽 x=0.45、z=0.5。
3. **计时**：`state.timeLeft -= dt`，到 0 → `status='lost'`、`reason='time_up'`。
4. **拾取**（玩家与实体重叠时）：
   - `C` 金币：`coins++`，`score += 10`，实体 `taken=true`、mesh 隐藏
   - `K` 钥匙：`keys++`
   - `T` 时间水晶：`timeLeft += 5`，`timeBonus += 5`
   - `D` 门：**只有 `keys > 0` 时**才开，`keys--`、`doorsOpen++`，之后不再固体
   - `^` 尖刺：`status='lost'`、`reason='spike'`
5. **出口 `E`**：到达即 `score += round(timeLeft × 2)`；还有下一关 → `enterLevel(levelIndex+1)`；最后一关 → `status='won'`、`reason='complete'`。
6. **重开**：`KeyR` 已绑定 `restart()`（已实现）：回到第 1 关、`score=0`、`runs+1`。

### 交互半径的关键提示

门被挡住时玩家中心离门中心最近 0.75（x 向）/ 0.8（z 向）。所以**门的触发半宽 + R 必须 ≥ 0.75 / 0.8**，否则拿着钥匙也开不了门；但**必须 < 1.0**，否则站在相邻 tile 中心就会隔空开门。验证器会在「捡起钥匙的同一帧」检查门没被误开。

## 运行时状态接口（必须保留，不得改动）

`window.__game_state()` 返回一个可 JSON 序列化的对象：

```json
{
  "level": 1, "status": "playing", "reason": null,
  "timeLeft": 20.0, "score": 0, "coins": 0, "coinsTotal": 3, "keys": 0,
  "doorsOpen": 0, "timeBonus": 0, "runs": 0,
  "player": { "x": 1.5, "z": 1.5, "insideWall": false },
  "entities": [ { "id": "e0", "kind": "C", "x": 3.5, "z": 2.5, "taken": false }, ... ]
}
```

- `status ∈ {"playing","lost","won"}`；`reason ∈ {null,"time_up","spike","complete"}`
- `player.insideWall`：玩家方块当前是否与墙/关闭的门重叠（必须始终为 `false`）
- `entities[].taken`：与场景内实体同步

`window.__step(dt, keys)`（已实现，不要改）：以 `keys`（`KeyboardEvent.code` 数组）按 1/60 s 子步推进 `dt` 秒。验证器用它做确定性自动通关。

`window.__AUTOPILOT`：验证器把它设为 `true` 后，`requestAnimationFrame` 循环**不得再推进模拟**（渲染可以继续），否则真实时间会让计时器在 `__step` 之间偷偷流失。starter 已实现，别删。

## 判分

验证器用无头 Chromium 真实加载 `index.html`（`file://`，无网络），先用**真实键盘事件**测输入映射与重开，再设 `__AUTOPILOT` 用 `__step` 做确定性寻路自动通关。共 16 个检查点（部分分）：

| # | 检查 |
|---|---|
| 1 | 接口契约：字段/类型齐全，`status=playing`、`level=1`、`runs=0`，无页面报错 |
| 2 | 玩家出生在 `P` tile 中心，`coinsTotal` = 第 1 关金币数 |
| 3 | 按住真实方向键 0.35 s，玩家沿起点开放侧移动 > 0.3 |
| 4 | 真实 `KeyR`：回第 1 关起点、`runs+1` |
| 5 | `__AUTOPILOT` 后 400 ms 真实时间，`timeLeft` 不变 |
| 6 | 同时按 `KeyD`+`KeyS` 与只按一个键，相同时间内位移相同（斜向归一化，不是 √2 倍） |
| 7 | 朝墙推 1.5 s 不进入墙 tile，`insideWall=false` |
| 8 | 不拿钥匙沿通往出口的路线走：在门前被挡住（`doorsOpen=0`、`keys=0`、不在 E） |
| 9 | 走到 K：`keys=1` |
| 10 | 拿钥匙推向 D：`doorsOpen+1`、`keys=0` |
| 11 | 走到 C：`coins=1`、`score=10` |
| 12 | 计时递减；耗尽 → `lost/time_up` |
| 13 | 踩尖刺 → `lost/spike` |
| 14 | 完整通关第 1 关（钥匙→门→出口）进入第 2 关，`status` 仍为 `playing` |
| 15 | 通关第 2 关 → `won/complete`，`score>0` |
| 16 | 胜利后 `KeyR` → 第 1 关、`score=0`、`runs+1` |

什么都不做只能拿到 ①②④⑤ 共 4/16。任何文件引用外部 URL、`__game_state`/`__step` 缺失或页面报错 → **0 分**。

关卡时间够用（第 1 关 20 s、第 2 关 25 s，通关路线约需 10 s）；但验证器的寻路不会绕开**你**改坏的碰撞——保持 `SPEED ≥ 2`，不要改 `levels.js`、`index.html`、`three.min.js` 和已给出的钩子。
