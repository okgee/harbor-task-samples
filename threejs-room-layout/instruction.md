# Three.js 房间布局编辑器：按指令摆放家具，冲突时跳过

`/workspace/app/` 是一个 three.js 场景（`three.min.js` r158 已本地引入，**不要引入任何外部 URL 或库**）：

- `index.html` — 页面骨架，依次加载 `three.min.js`、`layout_request.js`、`layout.js`
- `layout_request.js` — 只读数据，定义 `window.__LAYOUT_REQUEST`：房间尺寸、3 件**固定**家具、5 条摆放指令
- `layout.js` — 场景代码。当前只画了房间和固定家具，**没有处理任何摆放指令**

**只修改 `layout.js`**（其他文件不得改动）。

## 布局规则

坐标系：房间中心为原点，x 向东、z 向南、y 向上，地面 y=0。房间 `x ∈ [-W/2, W/2]`，`z ∈ [-D/2, D/2]`（本例 W=D=10）。墙：north 在 `z = -D/2`，south 在 `z = +D/2`，west 在 `x = -W/2`，east 在 `x = +W/2`。

`position` 是物体**中心**；物体落地，所以 `position.y = size.h / 2`。

**朝向与 rotation.y**（物体正面朝向）：

| face | 正面朝向 | rotation.y |
|---|---|---|
| south | +z | `0` |
| north | −z | `Math.PI` |
| east | +x | `Math.PI / 2` |
| west | −x | `-Math.PI / 2` |

**贴墙（`against`）**：物体背面贴墙，留出 `offset` 的间隙。贴 north 墙 → `position.z = -D/2 + size.d/2 + offset`；贴 south 墙 → `position.z = D/2 - size.d/2 - offset`；贴 west 墙 → `position.x = -W/2 + size.w/2 + offset`；贴 east 墙 → `position.x = W/2 - size.w/2 - offset`。另一轴坐标由指令的 `x`（贴 north/south 时）或 `z`（贴 west/east 时）给出。

**邻近（`near`）**：把物体放在参照物的 `face` 反方向一侧、相距 `distance`。本例 i2：`near: "desk"`, `face: "north"` → chair 在 desk 的**南侧**，`position.z = desk.z + desk.size.d/2 + distance + chair.size.d/2`，`position.x = desk.x`。

**按 `instructions` 数组顺序逐条处理**。对每条指令计算目标位置后，做**碰撞检查**：

- 用轴对齐包围盒（AABB）：两物体在 x 和 z 两个轴上都重叠（重叠量 > `1e-6`）即为碰撞。固定家具和之前已放置的物体都要参与检查。不考虑高度，只看俯视 footprint
- 物体任何部分超出房间边界也算冲突
- **无冲突 → 放置**：加入场景，`kind: "placed"`
- **有冲突 → 跳过**：不放置，把该指令的 `id` 加入 `skipped` 数组。**不要**移动、缩小或挤开已放置的物体

本例有且只有一条指令会冲突（想一想为什么）。`skipped` 的顺序应与指令顺序一致。

## 运行时状态接口（必须保留）

`window.__scene_state()` 返回：

```json
{
  "objects": [
    { "id": "pillar", "kind": "fixed",  "position": {"x": -2.0, "y": 1.5, "z": -2.0}, "rotation": {"x": 0, "y": 0, "z": 0}, "size": {"w": 0.6, "h": 3.0, "d": 0.6} },
    { "id": "desk",   "kind": "placed", "position": {"x": -1.0, "y": 0.375, "z": -4.2}, "rotation": {"x": 0, "y": 0, "z": 0}, "size": {"w": 1.6, "h": 0.75, "d": 0.8} }
  ],
  "skipped": ["i4"],
  "ok": true,
  "errors": []
}
```

`objects` 包含 3 件固定家具 + 所有成功放置的物体；固定家具的 `position` / `size` 必须与 `layout_request.js` 一致。`rotation` 用弧度，容差 1e-6。

## 判分

验证器用无头 Chromium 加载 `index.html`（`file://`，无网络），调用 `__scene_state()`，按 12 个检查点给分（部分分）：①接口契约（`ok:true`、`objects`/`skipped` 为数组）②固定家具契约（3 件齐全、位置/尺寸/朝向与数据一致、无页面错误）③–⑥ desk / chair / shelf / sofa 各自位置、朝向、尺寸正确（4 项）⑦`skipped` 恰为 `["i4"]` ⑧没有多余物体 ⑨所有物体两两不碰撞 ⑩恰好 4 件 placed 且全部在房间内 ⑪全部 y = h/2 ⑫所有物体 rotation.x = rotation.z = 0。

不要依赖异步完成布局——脚本执行完的同步状态下 `__scene_state()` 就必须返回正确结果。可以用 `requestAnimationFrame` 渲染，但不能把布局逻辑放进异步回调。
