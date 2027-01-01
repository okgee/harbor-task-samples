# Three.js 方块堆叠：把五个立方体叠成一座塔

`/workspace/app/` 是一个 three.js 场景（已本地引入 `three.min.js` r158，**不要引入任何外部 CDN 或第三方库**）：

- `index.html` — 页面骨架，加载 `three.min.js` 和 `stacker.js`
- `stacker.js` — 场景代码。当前五个彩色立方体（red / green / blue / yellow / purple，各 1×1×1）散落在地面上

**只修改 `stacker.js`**（`index.html` 和 `three.min.js` 不得改动）。

## 目标

把五个立方体叠成**一座塔**，自下而上的颜色顺序必须是：

```
purple   (top)    y = 4.5
yellow            y = 3.5
blue              y = 2.5
green             y = 1.5
red      (bottom) y = 0.5
```

每个立方体：

1. `position.x` 与 `position.z` 都为 `0`（误差 ≤ 0.01）
2. `position.y` 按上表（误差 ≤ 0.01）：底块贴地（y=0.5），上面每块比下面一块高 1.0
3. `rotation.x / y / z` 都为 `0`（误差 ≤ 0.01）——方块不得倾斜或旋转
4. 塔的**中心轴**在原点 `(0, *, 0)`

## 运行时状态接口（必须保留）

页面必须暴露 `window.__scene_state()`，返回：

```json
{
  "objects": [
    { "id": "red",    "color": "red",    "position": {"x": 0, "y": 0.5, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0} },
    { "id": "green",  "color": "green",  "position": {"x": 0, "y": 1.5, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0} },
    { "id": "blue",   "color": "blue",   "position": {"x": 0, "y": 2.5, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0} },
    { "id": "yellow", "color": "yellow", "position": {"x": 0, "y": 3.5, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0} },
    { "id": "purple", "color": "purple", "position": {"x": 0, "y": 4.5, "z": 0}, "rotation": {"x": 0, "y": 0, "z": 0} }
  ],
  "ok": true,
  "errors": []
}
```

`objects` 数组**固定五项**，`id` / `color` 与起始版本一致，顺序不限。不要增删立方体。

## 判分

验证器会用无头浏览器加载 `index.html`（`file://`，无网络），等待页面脚本执行完毕后调用 `window.__scene_state()`，按 9 个检查点给分（部分分）：①接口契约（`ok:true`、恰好 5 个对象、五个 id 齐全）②–⑥ 每个方块各自在正确的 `(0, y, 0)`、rotation 全 0、`color` 与 `id` 一致（red/green/blue/yellow/purple 各 1 项）⑦五个高度构成 0.5/1.5/2.5/3.5/4.5 阶梯 ⑧全部 x=0 且 z=0（塔在原点轴上）⑨塔的轮廓：red 底块贴地（y=0.5）且 purple 顶块在 y=4.5。什么都不做只能拿到第 ① 项（1/9）。

不要依赖动画或定时器完成布局——脚本执行完的同步状态下 `__scene_state()` 就必须返回正确结果。可以用 `requestAnimationFrame` 做渲染，但**不能**把位置修改放进异步回调。
