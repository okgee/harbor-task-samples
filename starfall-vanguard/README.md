# Starfall Vanguard — 惯性太空射击网页游戏（Visual Coding · 太空射击类 · 困难）

一个零依赖的 Canvas 2D 纵版太空射击：船有速度向量会漂移（推力 + 阻尼 + 撞墙反弹衰减），四把武器各有射速 / 伤害 / 热量 / 锁定半径 / 溅射的取舍，**热量锁枪**（持续射击过热 → 锁定一段时间且散热变慢），护盾 / 命 / 炸弹三种保命资源，六种敌人（直下 / 摆动 / 俯冲追击 / 装甲 / 分裂 / 三相 boss），10 波表驱动刷怪，连杀 combo 窗口按秒计。引擎固定步长 1/120 s，暴露 `window.__step(dt, inputs)` / `__game_state()` 让验证器按脚本复现每一次遭遇，并提供 `spawn` / `set` / `wave` / `weapon` / `bomb` QA 钩子摆出精确局面——装甲吸收、相位切换、分裂、combo 封顶都不靠刷怪运气。

| 项 | 值 |
|---|---|
| Harbor `name` | `clawhunt/starfall-vanguard` |
| 难度 / 类别 | **hard**（订单档位）/ browser-game |
| 判分项 | **37** 项，PASS / 37 = reward，部分分，fail-closed |
| **参考成品（oracle）** | **37/37 = 1.0**（确定性 `__step` 驱动，约 15 秒） |
| **starter（什么都不做）** | **0**（门：初始状态 + 船向左推 0.5 s 位移必须落在惯性公式算出的区间——starter 的 `stepPlayer` 是空的） |
| 不变量测试 | **32/32**（40 种子被动 120 s 不变量 + 40 种子主动 60 s + 30 种子确定性 + 规则级：combo 封顶 13200 / 护盾炸弹上限 / boss 三相伤害序列 / bomb 错误码 / 撞墙 / 12 种子清完 10 波到 clear） |
| 前沿模型 3 次 | glm-5.4 **3/3** · glm-5.3 **0/3**（三次全部 `finish_reason: length`——推理吃掉 4.8k–7.2k token，JS 在 `stepPlayer` 中段截断）· glm-4.7 **2/3**（第三次同样截断）。**有效运行 5/5 全 1.0** — 作者如实标注：这道题在 12k token 预算下对前沿模型**没有正确性区分度**，失败全是输出长度；见 `attempts/NOTES.md`（含 FMA 期间两处验证器场景修正的归因） |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions + docker，run 53197248373，2027-01-01T20:56Z；gate 通过；CI 仓库 private，原始 `ci/container-results.json` 可按需提供） |

## 四部分在哪

| 订单要求 | 文件 |
|---|---|
| 1. 原始需求（像真实委托，可含多轮演进） | **`brief.md`** — 客户视角「顶天地互动」→ 交付形态 → 编号规则 R1–R17 / 武器表 / 敌人表 / 波次表 → 热量规则 → 可测性接口 → **两轮演进记录**（v1→v2→v3：散热 14→8 + 锁枪 ×4、pulse 热量 6→5、nova 伤 / 热 / 锁定半径调整、boss 每相 20 hp、相位切换不算击杀、事件字段 `ekind`、`__step` 返回动作结果、`set.stopSpawner`、splitter 裂出修复）→ 排除项 → QA 验收原话。**只写玩家 / QA 能看到的现象，不写实现** |
| 2. 输入素材（参考图 / 设计稿） | **`assets/`** — `weapons/*.png` 4 张、`enemies/*.png` 6 张、`ship.png`、`items/*.png` 4 张、`tiles/stars.png`、`preview.png` 整局预览。全部由 `tools/gen_assets.py` 生成（纯 Python PNG 编码器，无 Pillow），`--check` 可逐字节复现 |
| 3. 参考成品（可运行完整代码 + 构建说明） | **`app/`** — 双击 `app/index.html` 即玩（`file://`，无构建）。完整引擎 `app/engine.js`；Harbor 版 oracle 在 `solution/solve.sh`（由 `tools/sync_oracle.py` 从 `app/engine.js` 派生） |
| 4. 验收 rubric | **`rubric.md`** — 视觉 4 条 / 功能 37 条 / 定量 5 条 / 难度 3 条 / 演进 1 条，每条是 / 否 + 数字 + 验证方法 + 对应检查点；另有 `docs/playtest-rubric.md`（agent 试玩 38 项） |
| 附：来源与授权 | **`PROVENANCE.md`**（每个文件从哪来 + 验证器夹具坑 + 实测数字表）+ **`ASSETS-LICENSE.md`**（文件 \| 类型 \| 字节 \| SHA-256 \| 许可）+ `LICENSE` / `LICENSE-ART` / `NOTICE` |

## 目录

```
task.toml              Harbor 任务定义（verifier environment_mode = separate，timeout 300 s）
instruction.md         给 solver 的任务说明（世界模型 + R1–R17 要点表 + 37 检查点表 + 难度在哪）
brief.md                原始需求（客户视角，两轮演进）
rubric.md               验收 rubric
README.md               本文件
PROVENANCE.md           来源说明
ASSETS-LICENSE.md       素材 SHA-256 表（gen_assets.py --check 可复现）
LICENSE / LICENSE-ART / NOTICE
package.json            仅用于把目录作用域定为 CommonJS（Node 24 对无 package.json 的 .js 走 ESM 自动检测，UMD 头会走全局分支）
app/                    参考成品（engine.js 完整版 + main.js + index.html）
assets/                 17 张 PNG（代码生成）
environment/
  Dockerfile            python:3.12-slim + Playwright + Chromium（验证器镜像）
  app/                  starter（engine.js 十一处 TODO；main.js / index.html 与 app/ 相同）
solution/
  engine.oracle.js      app/engine.js 的 ORACLE 头版本（sync_oracle.py 派生，Node 可 require）
  solve.sh              把 oracle 写进 /workspace/app/engine.js
tests/
  test.sh               Harbor 入口：内嵌 Python 验证器，读 $WS / $LOGS，写 reward.txt
  test_browser.py       同一份验证器（本机调试；--oracle 验 app/）
  test-invariants.cjs   Node 不变量（无需浏览器）
tools/
  gen_assets.py         生成 assets/（--check 校验 SHA-256）
  sync_oracle.py        从 app/engine.js 派生 oracle + solve.sh（--check 校验三份一致 + WEAPONS / ENEMIES / WAVES 三表逐行一致）
  smoke_node.cjs        引擎冒烟（37 项）
  fma_starfall.py       前沿模型 3×3（--replay 重建 attempts/README.md）
attempts/               FMA 原始响应 + 判分
docs/playtest-rubric.md
```

## 构建与运行

```bash
# 玩：双击 app/index.html，或
python -m http.server -d app 8080     # 然后打开 http://localhost:8080/?seed=20260102

# Harbor：agent 在 /workspace/app/engine.js 里实现十一处 TODO，然后跑 tests/test.sh → $LOGS/reward.txt

# oracle 1.0：直接判参考成品
python tests/test_browser.py --oracle    # → 37/37, reward 1.0

# 不变量 32/32（oracle）
ENGINE=solution/engine.oracle.js node tests/test-invariants.cjs

# 不变量对 starter 应 FAIL（10 项）
ENGINE=environment/app/engine.js node tests/test-invariants.cjs

# 三份引擎副本一致 + 三表逐行一致 + 素材可复现
python tools/sync_oracle.py --check && python tools/gen_assets.py --check
```

## 验证器怎么判（37 项）

无头 Chromium 真实加载 `index.html`（`file://`，无网络），**只用 `__step(dt, inputs)`** 驱动。每个检查点的期望值都由验证器**自己的**武器表 `V_WEAPONS` / 敌人表 `V_ENEMIES` / 波次表 `V_WAVES` 和物理常量重算，从不读引擎。QA 钩子用来摆出精确局面：

| 段 | 检查点 | 怎么判 |
|---|---|---|
| 门 | — | 无报错、钩子齐全、无外部 URL、初始状态（ready / 3 命 / 3 护盾 / 3 炸弹 / pulse / wave 0）；**推 0.5 s 后位移落在惯性公式区间**（starter 0 分）；**按 fire 必须出弹且第一发后 heat = pulse 热量**；**正前方 scout 在 pulse 下必死** |
| 惯性 / 热 | 03–07 | 撞墙 x 钳 4 速度 ×0.2；锁枪期间散热 ×4；解锁热量阈值；三把武器热量按各自表；切枪错误码 |
| 武器 | 08–13 | pulse 单发直线；spread 恰好 3 弹、夹角 0.28 rad；lance 穿透 2 个；nova 溅射 40 内两个敌人都掉血；射速（6 / 3.5 / 2.0 / 1.2 发每秒）；锁定半径内必命中 |
| 敌人 | 14–19 | scout 直下；weaver 摆动（`baseY` 下沉 + x 摆）；dive 到 y≥220 后朝玩家追；tank 装甲吸收 3 点；splitter 死后裂成 2 个 scout；敌弹无敌期间跳过 |
| boss | 20–23 | 每相 20 hp；19 伤仍在相 1；再 1 伤切相 2 **不算击杀**；相 3 伤害序列；boss 摆动 ±120 |
| 资源 | 24–29 | 护盾挡下 0.8 s 无敌；丢命回 (240,560) + 2 s 无敌 + combo 回 1；炸弹清弹 + 50 伤 + 1 s 无敌 + 错误码；道具四种效果 |
| 波次 / 确定性 / 输入 / 像素 | 30–37 | wave 1 五个 scout 全逃走 → 波次流转 0 击杀（船停在左下角避开 ram）；同 seed 同脚本相同；**真实键盘** Enter / Space / 数字键 / P；截图像素（命点红 / 热量条 / 船非背景）；restart 回 ready |

## 难度在哪

困难（订单档位）。难点在**多系统耦合**：惯性漂移 + 锁枪散热要同时成立（R3 里推力、阻尼、限速、撞墙、冷却、锁枪 / 解锁、散热七个量在一个函数里按序更新，顺序错一个就过不了 03–07）；装甲 / 相位 / 分裂三种「受伤但不一定死」的敌人走同一个 `damageEnemy`，相位切换必须**不计击杀不计分**（22）；combo 窗口按秒计且封顶 ×8；波次状态机 spawning → fighting → gap → 下一波要和刷怪队列、场上敌人数、击杀数三者对齐（30 / 31）；`__step` 的 QA 钩子要和真实输入共用同一套引擎函数，钩子摆的敌人在 20–23 要能被 lance 穿透。

**这些细节 brief / instruction 里只有现象描述**（「锁枪期间散热变慢」「boss 换相不算击杀」「splitter 死后裂成两个小机」），实现要 solver 自己推。

## 素材与代码来源

全部 PNG 由 `tools/gen_assets.py` 用纯 Python PNG 编码器生成（无 Pillow、无下载），色值与 `app/main.js` 的调色板同源；逐文件 SHA-256 在 `ASSETS-LICENSE.md`，`--check` 逐字节复现。代码 Apache-2.0，素材 CC0，无第三方字体 / 音频 / 库。详见 `PROVENANCE.md`。

## 实测（本机，2027-01-02）

| 量 | 值 |
|---|---|
| oracle（`solution/solve.sh` 后） | 37 / 37，reward 1.0，约 15 s |
| starter（未改） | fail-closed，reward 0；invariants 22 passed / 10 failed |
| invariants（oracle） | 32 / 32 |
| smoke（oracle，Node） | 37 / 37 |
| 素材审计 | 17/17：像素探针确认背景 / 船 / 四武器图标 / 六敌人 / 四道具颜色；视觉读回 11/11 可识别无黑边 halo；splitter 中线、lance 箭头、武器图标底色三处按读回修正后复读通过 |
| 前沿模型 ×3 | glm-5.4 **3/3** · glm-5.3 **0/3**（全截断）· glm-4.7 **2/3**（1.0 / 1.0 / 截断）；有效运行 5/5 = 1.0，失败均为 12k token 预算下的输出截断（`finish_reason: length`），归因见 `attempts/NOTES.md` |
| 容器 CI | **oracle 1.0 / NOP 0**（GitHub Actions + docker，run 53197248373，2027-01-01T20:56Z；gate 通过；CI 仓库 private，原始 `ci/container-results.json` 可按需提供） |
