# 浮动窗口助手对话：有活跃派生任务时状态至少为「运行中」—— 开发计划

> 文档性质：**开发计划（阶段 1 产出，待审核）**。只规划步骤与内容（功能 + 技术），不含时间安排。
>
> 需求：浮动窗口（Activity bar）里的助手对话，即使主会话自身 `running=false`（显示灰色/停止），
> 只要它有**仍在运行的派生（外派）任务**，整行状态就应至少是「运行中」（绿色 ongoing），
> 不能是灰色停止态；若该行已是其他状态（等待互动 / 运行中 / 完成未看），则照常显示、不被覆盖——
> **只修正「灰色 idle」这一种情况**。
>
> 本轮授权：只写本方案文档，不改功能代码、不提交。
>
> 证据约定：标「事实」者带 `文件:行号`；标「决定」者为本方案选定结论。

---

## 0. 定稿摘要（一页纸）

**一句话方案**：给 dsh-assistant 的只读 `stats` 端点增加一个**向后兼容的批量模式** `?all=1`，返回"每个来源会话的活跃派生任务计数"映射；enkeep 侧新增一个工厂级 store 定时（5s）拉取该映射，上区 `selectActivity` 在计算行状态与过滤时读取它——**仅当某行本会是 `idle` 且该会话有活跃派生任务时，提升为 `ongoing`**，其余状态一律不动。

### 0.1 已定方案要点

| # | 决定项 | 结论 |
|---|---|---|
| 1 | 数据源 | **扩展 dsh-assistant 现有只读 stats 端点**，新增 `GET /dsh-assistant-tasks/stats?all=1`（沿用自定义头 `x-dsh-assistant-stats: 1`），返回 `{ok:true, sessions:{ [sourceSessionId]: {active, waiting} }}`。不带参数的旧行为完全不变（chip 不受影响）。 |
| 2 | 活跃口径 | 与现有 chip 一致：`ACTIVE_STATUSES`（`queued`/`running`/`waiting_human`/`waiting`）；`active>0 \|\| waiting>0` 即视为"有活跃派生任务"。严格只认 truthy `sourceSessionId`，legacy 任务一律不计（防止串会话）。 |
| 3 | 提升规则 | **只在 `state` 本应为 `idle` 时**提升为 `ongoing`。优先级保持 `awaiting > running > unread > hasActiveDerived > idle`，前面任一命中都不被覆盖（满足"其他状态正常显示"）。 |
| 4 | 过滤修正（关键） | `selectActivity` 的超时过滤 `client.js:781` 必须同步加 `&& !hasActiveDerived`——否则有活跃派生的行会被提前剔除，根本不进渲染。 |
| 5 | 轮询机制 | enkeep 新增工厂级 store，仿 `AssistantTaskStats` 的 single-flight + seq + AbortController + 可见即 5s 轮询 + 隐藏停表；一次请求拿全量映射，避免逐行 N 个请求。 |
| 6 | 圆点样式 | 复用现有 `[data-enkeep-dot="ongoing"]`（绿色），**不新增 CSS**。 |

### 0.2 明确不做（防止范围回潮）

- 不改主会话/worker 会话模型、不改任务状态机、不改 `ACTIVE_STATUSES`/`ENDED_STATUSES` 口径。
- 不改现有 stats 端点"传 sessionId / 不传"的旧响应契约（chip 走的路径零改动）。
- 不新增鉴权（沿用决定 4b：自定义头为轻量误用防护、非安全边界；返回仅计数、不敏感）。
- 不逐会话 N 个请求（不做"对上区每行分别查 stats"）。
- 不改下区 DispatchPanel、不改 `sessions` 接口、不改配置 schema、不改 locale。
- 不覆盖 awaiting/ongoing/unread 状态（只修 idle）。

### 0.3 成功标准（总览）

1. 助手对话主会话 `running=false` 且有活跃派生任务时，浮动窗口该行显示绿色 ongoing 圆点，而非灰色 idle。
2. 同一行若处于 awaiting（等待互动）/ 本就 running / unread（完成未看），状态照旧显示，不被 ongoing 覆盖。
3. 活跃派生任务全部结束后（无 active/waiting），该行在下一个刷新周期恢复为原本应有的状态（idle/unread 等）。
4. 超时（`!recent`）但有活跃派生的会话行不再被 `client.js:781` 过滤掉，能正常出现。
5. 页面隐藏时停止批量轮询、回前台立即刷新；单飞/seq/abort 保证无并发堆积与过期覆盖。
6. 现有 header 计数 chip 行为零变化（旧 stats 路径未被破坏）。

---

## 1. 事实基线（已核实）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 上区行状态：`state = awaiting ? 'awaiting' : (running ? 'ongoing' : (unread ? 'unread' : 'idle'))`，`running` 取 `st.running ?? row.running` | `client.js:771-784` |
| 2 | 超时过滤会把 `!running && !unread && !recent && !isPinned && !awaiting` 的行剔除 | `client.js:781` |
| 3 | `selectActivity` 调用点唯一，参数 `(sessions, statuses, archived, hours, now, pinnedSet, itemLimit)` | `client.js:1737` |
| 4 | 圆点渲染 `h('span', {'data-enkeep-dot': it.state})`，样式含 `ongoing`(绿)/`unread`(橙)/`idle`(灰) | `client.js:1878`、`client.js:210-219` |
| 5 | stats 端点：`computeTaskStats(tasks.values(), sessionId)`，无 sessionId 时返回空 `{active:0,waiting:0,ended24h:0,hasStats:false}` | dsh-assistant `index.js:1001-1004`、`src/task-stats.js:21-23` |
| 6 | 活跃口径 `ACTIVE_STATUSES = {queued, running, waiting_human, waiting}`；`waiting_human` 同时计入 `active` 与 `waiting` | dsh-assistant `src/statuses.js:8` |
| 7 | 归属严格：只统计 truthy `sourceSessionId === sessionId`，legacy 任务不 fail-open | dsh-assistant `src/task-stats.js:31-32` |
| 8 | enkeep 已有工厂级 single-flight 范式（stats store / wordStore）与 `useSyncExternalStore` 订阅 | `client.js:1000-1067`、`2082-2119`、`2352-2356` |
| 9 | `sessions` 端点 `workerSessionIdsFor` 不区分任务状态（active/ended 都返回），不能用于判断"活跃" | dsh-assistant `index.js:73-86` |

**结论（事实）**：灰色 idle 的根因是主会话自身 `running=false`；而"活跃派生任务"数据在 enkeep 侧不可得，必须从 dsh-assistant 的 `engine.tasks` 经只读端点导出。

---

## 2. 步骤

### 步骤 1 — dsh-assistant：新增活跃会话聚合纯函数

**(a) 完成什么（功能 + 技术）**
- 在 `dsh-assistant/src/task-stats.js` 新增纯函数 `aggregateActiveSessions(tasksIterable, nowMs = Date.now())`：
  - 遍历任务，只认 truthy `sourceSessionId`；
  - 状态在 `ACTIVE_STATUSES` 内的计入该 `sourceSessionId` 的 `active`（`waiting_human` 同时计入 `waiting`，与 `computeTaskStats` 口径一致）；
  - 返回 `{ [sourceSessionId]: { active, waiting } }`，无任务的会话不出现在映射里。
- 复用 `ACTIVE_STATUSES`（从 `./statuses.js` 导入），不另立状态集。

**(b) 验收什么**
- 纯函数单测：多会话归属正确、legacy（无 sourceSessionId）被排除、终态任务不计、waiting_human 同时进 active/waiting、空输入返回 `{}`。
- 反例对照：把"终态任务计入"的断言改错必须变红。

**(c) 成功标准**
- 归属口径与 `computeTaskStats` 逐条一致（同 truthy 约束、同 ACTIVE_STATUSES）；
- 返回结构稳定、纯函数无副作用、可注入时钟（若需）。

---

### 步骤 2 — dsh-assistant：stats 端点加 `?all=1` 批量模式

**(a) 完成什么（功能 + 技术）**
- 在 `dsh-assistant/index.js` 的 stats 路由 handler（`:987-1005`）加分支：
  - `url.searchParams.get('all') === '1'` → 返回 `{ ok: true, sessions: aggregateActiveSessions(engine.tasks.values()) }`；
  - 否则沿用原路径 `computeTaskStats(..., sessionId)`，响应**逐字不变**。
- 从 `./src/task-stats.js` 同时导入新函数。
- 自定义头校验、GET 校验、错误降级逻辑保持不变。

**(b) 验收什么**
- 端点单测/实测：`?all=1` 带自定义头返回 200 + 映射；不带头返回 403；非 GET 返回 405；不带 `all` 时响应与旧版字节一致。
- 反例对照：删掉 `all` 分支后批量断言必须变红。

**(c) 成功标准**
- 旧路径零回归（现有 chip 不受影响）；
- 新路径只暴露 `{sessionId: {active,waiting}}`，不含任务明细/目录/凭据等内部字段（与决定 4b 一致）。

---

### 步骤 3 — enkeep：新增"活跃派生会话"工厂级 store

**(a) 完成什么（功能 + 技术）**
- 在 `client.js` 新增工厂级单例 store（仿 `AssistantTaskStats` `:1000-1067`）：
  - 定时拉取 `GET /dsh-assistant-tasks/stats?all=1`，头 `x-dsh-assistant-stats: 1`，`cache:'no-store'`；
  - single-flight（`inFlight.ctrl`）+ 单调 seq + AbortController + 可见即 `setInterval(tick, TASKSTATS_POLL_MS)`、隐藏停表并中断、回前台立即 tick、cleanup 全清；
  - 状态为 `{ sessions: {...} }`，通过 `subscribe`/`getSnapshot` 暴露（`React.useSyncExternalStore` 订阅，兼容降级路径同 `:2352-2356`）。
  - 失败/缺席（404/assistant 未装）降级为空映射，不报错。

**(b) 验收什么**
- 逻辑驱动测试（mock fetch/定时器）：可见定时拉取、隐藏停表、回前台立即刷新、单飞不并发、过期 seq 丢弃、cleanup 清理、失败降级空。
- 反例对照：去掉 seq guard 后"过期响应覆盖"断言必须变红。

**(c) 成功标准**
- 一次请求拿全量（非逐行 N 请求）；
- 无任何请求时不残留定时器；HMR/卸载后清理干净；
- 接口缺席时行为与原状一致（无派生高亮）。

---

### 步骤 4 — enkeep：`selectActivity` 读取映射并修正状态/过滤

**(a) 完成什么（功能 + 技术）**
- `ActivityBar`（`client.js:1731-1737`）用 store 订阅拿到 `activeDerived`（`{[sid]:{active,waiting}}`）并传入 `selectActivity`（新增一个参数）。
- `selectActivity`（`:753-817`）内：
  - 对每行算 `hasActiveDerived = !!(st2 && (st2.active > 0 || st2.waiting > 0))`，其中 `st2 = activeDerived && activeDerived[id]`；
  - 过滤行（`:781`）改为：`if (!running && !unread && !recent && !isPinned && !awaiting && !hasActiveDerived) continue`；
  - 状态行（`:784`）改为：`const state = awaiting ? 'awaiting' : (running ? 'ongoing' : (unread ? 'unread' : (hasActiveDerived ? 'ongoing' : 'idle')))`；
  - 更新 `:782` 注释，加入"派生活跃"这一档。
- 不改圆点 CSS（复用 `ongoing`）。

**(b) 验收什么**
- 单元/逻辑测试覆盖状态矩阵（见 Gate 4.1）；
- 真机目视：主会话 running=false + 活跃派生 → 绿色；awaiting/unread 不被覆盖；派生结束后恢复。

**(c) 成功标准**
- 只改 idle 一档，awaiting/ongoing/unread 全部保持原语义；
- 超时但有活跃派生的行不再被过滤；
- 下区、上区分组逻辑不变（外派会话仍只在下区）。

---

### 步骤 5 — 打包、安装与总验收

**(a) 完成什么（功能 + 技术）**
- 分别打包 dsh-assistant 与 dsh-enkeep 为新 tarball，安装到 web profile（更新 specifier + lockfile）；
- 因改了 dsh-assistant 宿主层 → 需重启宿主；enkeep client.js 由 bundle rev 变更驱动刷新；
- 跑 dsh-assistant 全套测试（`node --test tests/*.test.cjs`）、`node --check`、enkeep `node --check client.js`、`git diff --check`。

**(b) 验收什么**
- 静态 / 安装态 / 真机三层全过；dump-config exit 0、无 PENDING；
- 改动范围严格限于 §4 清单，无越界、无冻结文件改动。

**(c) 成功标准**
- 0.3 六条全部满足；真机核心场景（灰色→绿色、其他状态不变）通过。

---

## 3. 验收 Gate 总表

| Gate | 验什么 | 方法 | 反例（必须变红） |
|---|---|---|---|
| 1.1 聚合口径 | 纯函数归属/终态/legacy/waiting_human 正确 | 单测 | 终态计入 → 红 |
| 2.1 端点兼容 | 旧路径字节不变；`all=1` 只返回映射；403/405 | 实测/单测 | 删 all 分支 → 红 |
| 3.1 store 行为 | 5s 轮询/隐藏停/回前台刷新/单飞/seq/cleanup/降级 | 逻辑驱动 | 去 seq guard → 红 |
| 4.1 状态矩阵 | idle+派生→ongoing；awaiting/running/unread 不覆盖；超时行保留 | 逻辑驱动 + 真机 | 覆盖 awaiting → 红 |
| 4.2 过滤修正 | 有活跃派生的超时行不被 `:781` 剔除 | 逻辑驱动 | 还原旧过滤 → 红 |
| 5.1 静态/安装/真机 | check/diff/install/dump-config + 目视 | 命令 + 真机 | 任一失败 |

**状态矩阵测试项（Gate 4.1 展开）**

| # | running | awaiting | unread | hasActiveDerived | 期望 state |
|---|---|---|---|---|---|
| 1 | false | false | false | true | ongoing（本次修正） |
| 2 | false | true | false | true | awaiting（不覆盖） |
| 3 | true | false | false | true | ongoing |
| 4 | false | false | true | true | unread（不覆盖） |
| 5 | false | false | false | false | idle（原样） |

---

## 4. 文件改动清单

| 仓库 | 文件 | 改动 | 步骤 |
|---|---|---|---|
| dsh-assistant | `src/task-stats.js` | 新增 `aggregateActiveSessions` 纯函数 | 1 |
| dsh-assistant | `index.js` | stats 路由加 `?all=1` 分支 + 导入 | 2 |
| dsh-assistant | `tests/task-stats.test.cjs`（或现有测试文件） | 新增纯函数/端点测试 | 1-2 |
| dsh-enkeep | `client.js` | 新增 store + `selectActivity` 状态/过滤修正 + 调用点 | 3-4 |
| dsh-enkeep | `docs/DERIVED-ACTIVE-STATUS-PLAN.md` | 本方案文档 | 全程 |

> 冻结边界：不改主会话/worker 模型、状态机、`ACTIVE_STATUSES`/`ENDED_STATUSES`、现有 stats 旧契约、
> 下区 DispatchPanel、`sessions` 接口、配置 schema、locale、其它插件。

**红线自检**：本方案的 dsh-assistant 改动是**新增只读聚合能力**（additive），不改引擎权责、
不改现有数据流向、不改业务流、不改框架——属于局部实现，不触碰"框架/业务流/业务逻辑/数据流/
权责边界"红线。跨插件接口扩展是本需求唯一可行路径（enkeep 无其它数据源）。

---

## 5. 风险与边界

- **等待互动的派生任务**：`waiting_human` 计入 active（口径与 chip 一致），故任务等待人介入时主会话行也会亮绿；若要求"仅真正 running 才亮绿"，需改口径——本方案按 chip 口径处理，列为可讨论点。
- **请求频率**：可见时每 5s 一次全量请求；接口很轻（内存遍历 tasks），可接受；隐藏即停。
- **接口缺席**：老版本 dsh-assistant 无 `all` 分支时返回空映射 → 无高亮，行为回退到改前，不报错。
- **隐私**：映射仅 `sessionId → {active,waiting}` 计数，与现有 chip 同口径，不含明细/目录/凭据。

---

## 6. 完成定义（Definition of Done）

1. 步骤 1–5 每条"成功标准"满足；
2. Gate 总表 6 项全绿，每条反例对照均变红；
3. `node --test`（dsh-assistant）0 fail、两个 `node --check`、`git diff --check` exit 0；
4. 打包安装后真机核心场景通过：主会话 running=false + 活跃派生 → 绿色 ongoing；awaiting/unread 不被覆盖；
5. 无超出 §4 文件清单的改动，冻结边界零改动。

---

## 7. 方案审核结论（阶段 2）

| # | 维度 | 结论 |
|---|---|---|
| 1 | 目标与依据 | ✅ 通过——灰色 idle 根因（`client.js:784`）与数据源缺失（事实 5/9）均有行号证据 |
| 2 | 改动范围 | ✅ 通过——两插件各 2-3 个文件，additive 只读扩展，红线自检通过 |
| 3 | 逻辑一致性 | ✅ 通过——优先级顺序明确、只改 idle 一档、旧 stats 契约不变 |
| 4 | 遗漏检查 | ✅ 通过（已捕获关键遗漏）——`client.js:781` 过滤项若不改则方案无效，已列为步骤 4 与 Gate 4.2 |
| 5 | 重复/多余 | ✅ 通过——复用 ongoing CSS、复用 single-flight 范式、一次全量请求，无 N 请求、无新样式 |
| 6 | 不该动的 | ✅ 通过——冻结边界逐条列明，未纳入下区/sessions/状态机/配置/locale |
| 7 | 运行验证 | ⏳ 未执行（本轮只规划+审核，未改代码）——真机项在步骤 5 |

**总评**：方案审核通过。**待你确认一点**：步骤 1-2 需改 dsh-assistant 宿主（新增只读 `?all=1` 端点），属于跨插件增量——我已判定为非红线、可自行实施；若你认为这属于需授权的架构/数据流变动，请告知，否则我按协议继续全自动进入阶段 3 实施。
