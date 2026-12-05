# 活动区对话行显示派生任务计数（active/waiting）开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**。本文档不改代码；实施须用户审核通过后授权。
> **依据**：用户反馈——助手外派统计目前只显示在对话顶部（chip），希望在**活动区每个助手对话的名字后面**显示 `(活跃/待决)` 结构（如 `(7/2)`）。用户明确只要 **active / waiting** 两个数，不要 ended24h。
> **已拍板决策**：纯 enkeep 改动——复用现有 `?all=1` 每会话数据源（已含 active/waiting），不改 assistant、不新增请求、不动顶部 chip（顶部保留）。因此**无需重启**。

---

## 1. 目标与范围

**做什么（两个目标）**：
1. 活动区（上区对话列表）的每个**助手对话行**，名字后面显示 `(active/waiting)` 计数，如 `(7/2)`；
2. 仅在两个数全为 0（或无数据）时不显示，避免无意义的 `(0/0)`。

**不做什么**：
- 不改顶部 `AssistantTaskStats` chip（保留原样，两处并存）；
- 不改 assistant / `?all=1` 接口 / 数据结构；
- 不改状态圆点逻辑（`activeDerived` 布尔仍只看 active/waiting）、不改行的保留/排序/截断；
- 不改下区外派列表、工作区 tab、`+A`/`+S`；
- 不新增网络请求、不改轮询频率（复用 store 的 5s 轮询）；
- 不重启 DSH（纯外观改动，rev 自动更新）。

**承诺边界**：只承诺在**助手对话行**显示两个计数；worker 会话本就不进上区（`selectActivity` 已排除），不在范围内。

---

## 2. 证据与可行性依据（file:line）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 顶部三数中前两个是 active/waiting，第三个 ended24h；用户只要前两个 | `client.js:1115-1117` |
| 2 | `?all=1` 接口实测每会话返回 `{active, waiting}`（正是所需两数） | 实测 HTTP 200：`{"sessions":{"session-xxx":{"active":7,"waiting":2}}}` |
| 3 | derived store 已解析并保存每会话 `{active, waiting}` | `client.js:1153-1158` |
| 4 | `selectActivity` 每行已拿到 `d`（含 active/waiting），但只产出布尔 `activeDerived` | `client.js:814,834` |
| 5 | 活动区行名字渲染在 `data-enkeep-activity-label` span | `client.js:2093` |
| 6 | `data-enkeep-activity-main` 是 flex 容器（dot + label），label 有 ellipsis | `client.js:200,244` |
| 7 | store 已接入 ActivityBar 并为 `selectActivity` 提供 `activeDerived` | `client.js:1888-1898` |

**可行性结论**：数据已在前端 store 中，只需把每会话的两数从 store 传到行数据、再渲染一个小 span——**纯 enkeep 显示层改动，约 3 处、几行代码，无新增请求、无需重启**。

---

## 3. 步骤清单

### 步骤 1｜`selectActivity` 把每会话两数带上行

**① 做什么（功能）**
在 `selectActivity`（L834）的 `out.push(...)` 中，除现有 `activeDerived`（布尔）外，新增字段 `derivedCounts`，值为该行的 `d`（即 `{active, waiting}` 或 null）。

**② 用什么技术**
- `d` 在 L814 已计算（`const d = (activeDerived && activeDerived[id]) || null`），直接复用；
- 新增字段 `derivedCounts: d`，**不修改** `activeDerived` 的布尔语义（仍只看 active>0||waiting>0，供圆点/保留/排序用）。

**③ 验收与成功标准**
- 有派生的行：`derivedCounts = {active:N, waiting:M}`；无派生的行：`derivedCounts = null`；
- `activeDerived` / `state` / 排序 / 截断逻辑逐字不变。

### 步骤 2｜活动区行名后渲染计数

**① 做什么（功能）**
在 `data-enkeep-activity-label`（L2093）之后加一个小 span：
- 内容：`('(' + active + '/' + waiting + ')')`；
- 仅当 `derivedCounts` 存在且 `active>0 || waiting>0` 时渲染；全 0 / null 不渲染（与顶部"全0隐藏"一致）；
- tooltip（`title`）可加完整说明（如 `活跃 7 · 待决 2`），或保持原 title 不变——以不破坏现有 title 语义为前提，优先保持原 title，另给该 span 自己的 `title`。

**② 用什么技术**
- 在 `h('button', {data-enkeep-activity-main}, ...)` 的 children 中，`label` span 之后追加计数 span；
- CSS：计数 span `flex:none;opacity:.7;font-size:11px;white-space:nowrap`；label 保持 `overflow:hidden;text-overflow:ellipsis`，这样名字过长时先截断名字、计数不被挤掉。

**③ 验收与成功标准**
- 有派生的助手行显示 `(7/2)` 结构；无派生的行名字后无多余内容；
- 名字很长时计数仍完整可见（label 省略号、计数不省略）；
- 点击行、圆点、hover 按钮、高亮等既有行为不变。

### 步骤 3｜代码审查

**① 做什么（功能）**：对 diff 做分级审查（Critical/Important/Minor + file:line + 显式结论），重点：
- `derivedCounts` 是否正确传递、是否误改 `activeDerived` 语义；
- 计数渲染条件是否覆盖全 0/null 隐藏；
- 是否误改顶部 chip、下区、工作区、圆点/排序逻辑。

**② 用什么技术**：`git diff` 逐行 + `node --check` + code-review skill（只读）。
**③ 验收**：结论为"通过"或"修复后通过"，无未解决 Critical/Important。

### 步骤 4｜打包安装（不重启）

**① 做什么（功能）**：`npm pack` → 安装到 web profile → 核对安装态源码 hash → GUI 断言新代码生效；清理 pack 产物。**不重启**（外观改动 rev 自动更新）。
**② 技术**：沿用既有 tarball 流程。
**③ 验收**：安装态与源码 SHA256 一致；GUI 200；服务代码含新计数渲染逻辑。

### 步骤 5｜真机确认（用户执行）

- 用户观察活动区助手对话行名字后是否出现 `(N/M)`；派/停任务后数字是否随 5s 轮询更新。

---

## 4. 方案自审（显式结论）

| 检查项 | 结论 |
|---|---|
| 目标与依据 | ✅ 直击用户诉求（名字后显示 active/waiting 两数），有实测数据源证据 |
| 数据来源 | ✅ 复用现有 `?all=1` store，不新增请求、不改 assistant、无需重启 |
| 改动范围 | ✅ 仅 enkeep 显示层：1 个数据字段 + 1 个渲染 span + 少量 CSS |
| 回归风险 | ✅ `activeDerived` 布尔语义、圆点、保留、排序、顶部 chip、下区全部不动 |
| 全0隐藏 | ✅ 与顶部一致（全 0/null 不渲染），无 `(0/0)` |
| 布局 | ✅ 计数 `flex:none`，label 仍 ellipsis，长名字不挤掉计数 |
| 重复/多余 | ✅ 无重复请求、无重复计算，复用 `d` |
| 验证手段 | ✅ node --check + 审查 + 打包安装 + GUI 断言 + 用户真机确认 |

**方案审核结论：待用户审核**（本文档只规划，不改代码）。
