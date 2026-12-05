# 下区「当前对话的外派对话」自动刷新 —— 开发计划

> 文档性质：**开发计划（待审核通过后实施）**。只规划步骤与内容（功能 + 技术），不含时间安排。
>
> 问题：下区派生列表的 `workerIds` 只在用户点击/切换/收展时重新拉取，后台新建/结束 worker 不会自动出现——用户观察到"后台有了、但不点击就不更新"。
>
> 本轮授权：只写本方案文档，不改功能代码、不提交。
>
> 证据约定：凡标「事实」者带 `文件:行号`；凡标「决定」者为本方案选定结论。

---

## 0. 定稿摘要（一页纸）

**一句话方案**：给 `DispatchPanel` 增加与 `AssistantTaskStats` 同构的「可见即定时拉取 + 回前台立即拉取」机制，用现有 `dispatchInFlight`(single-flight) + `seqRef`(单调序号) + `AbortController`(取消) 三件套保证并发/竞态安全；不改宿主、不改其它组件、不改数据接口。

### 0.1 已定方案要点

| # | 决定项 | 结论 |
|---|---|---|
| 1 | 刷新机制 | **方案 1（定时轮询）**：`setInterval` 每 5s 触发一次重新拉取；`visibilitychange` 回前台立即拉取、**隐藏只停定时器**（在途请求由主 fetch effect 的 abort/seq 机制处理，定时 effect 不接管 abort，见 §2 步骤 1） |
| 2 | 轮询间隔 | **5s**，与 `AssistantTaskStats` 的 `TASKSTATS_POLL_MS` 同值（事实：`client.js:971,1054/1059`）；但两者作用域不同，各自定义常量、不跨作用域引用 |
| 3 | 触发方式 | 复用 `fetchNonce`：定时器/`visibilitychange` 回调里 `setFetchNonce(n => n + 1)`，走现有 effect（`client.js:1138-1170`）重新拉取——**不新增 fetch 路径** |
| 4 | 空会话优化 | `!selectedId || !isAssistant` 时 effect 已提前 return（`client.js:1140`），定时器不启动，无无意义请求 |
| 5 | 并发/竞态安全 | 完全沿用 `dispatchInFlight`(单飞) + `seqRef.n`(单调序号) + 四重 gate（`client.js:1157-1159`）+ AbortController；轮询请求与点击请求走同一套防护 |
| 6 | 行内容更新 | **不改**——行状态圆点/标签依赖上区 `sessions`/`statuses` 推送（事实：`client.js:1176-1192`），本方案只解决"新增/消失的行不出现"；行内容更新由既有推送负责。**注意**：新行的出现也依赖 `sessions.byId[id]` 存在（`:1184` 会跳过缺失行），若宿主未推送该会话，仅刷新 `workerIds` 仍不显示——见 §5 风险 |

### 0.2 明确不做（防止范围回潮）

- 不做宿主推送事件方案（方案 2）——需改 dsh-assistant `index.js` + enkeep 双端、定义跨插件事件契约，工作量大且要同步升级两插件版本。
- 不把拉取挂到 `sessions` 快照更新（方案 3）——`sessions` 更新频率不确定，且当前症状恰说明 worker 创建未被它带动。
- 不复用任务计数 5s tick 信号跨组件传递（方案 4）——耦合 chip 与 panel，收益有限。
- 不加显式刷新按钮（方案 5）——用户要的是自动更新。
- 不改 `/dsh-assistant-tasks/sessions` 接口、不改 dsh-assistant 宿主、不改上区 `selectActivity` 分组逻辑、不改配置 schema。
- 不移除 `clearNow`/`fetchNonce` 的点击语义——点击即时刷新保留，轮询是叠加。

### 0.3 成功标准（总览）

1. 页面可见、当前为主会话且已选中时，后台新建/结束 worker 后**无需任何点击**，下区列表在 ≈5s 内自动出现/消失对应行。
2. 页面隐藏时停止轮询（无新请求），回前台立即拉取一次并恢复轮询。
3. 轮询与点击/切换并发时不出现重复请求、不错乱会话（四重 gate 生效）、不出现过期响应覆盖新列表。
4. 非主会话 / 未选中会话 / 下区收起时，轮询不启动或按现有 gate 跳过（`client.js:1140/1146`）。
5. 卸载/HMR dispose 后定时器与在途请求全部清理，无残留（与 `AssistantTaskStats` 的 cleanup 同构）。

---

## 1. 事实基线（已核实，供开发对照）

| # | 事实 | 证据 |
|---|---|---|
| 1 | `DispatchPanel` 的 workerIds 拉取 effect 依赖仅 `[selectedId, isAssistant, selectedIdRef, fetchNonce, lowerCollapsed]`，无任何定时器/事件订阅 | `client.js:1138-1170` |
| 2 | `fetchNonce` 只在 `clearNow()` 递增，而 `clearNow` 仅在上区行点击时同步调用 | `client.js:1114-1132`；`registerClear` 注册于 `:1133-1136` |
| 3 | `AssistantTaskStats` 已有成熟范式：首次 tick + 可见即 `setInterval(tick, TASKSTATS_POLL_MS)` + `visibilitychange` 回前台立即 tick/隐藏停表中断 + cleanup | `client.js:1030-1067` |
| 4 | dispatch 拉取复用 single-flight `dispatchInFlight`、单调 `dispatchSeq`、AbortController、四重 gate（`disposed`/`seq`/`selectedIdRef`/`isAssistant`，代码在 `:1157-1159`） | `client.js:1086-1087,1125-1129,1157-1166` |
| 5 | 下区行（state/label/是否出现）来自上区订阅的 `sessions.byId` + `statuses`；`byId` 缺失或被 archived 的 id 会被跳过（`:1184`），即**新行出现同时依赖 workerIds 与 byId 两者** | `client.js:1109-1112,1176-1192` |
| 6 | 上区 60s `setTick` 只驱动时间窗口重算，不拉 dispatch | `client.js:1501-1508` |
| 7 | 数据源接口 `GET /dsh-assistant-tasks/sessions?sessionId=`，带 `x-dsh-assistant-sessions: 1` 头，`cache:'no-store'` | `client.js:1084-1104` |

**结论（事实）**：当前下区列表的更新完全由用户交互驱动；后台 worker 会话创建/结束不会产生任何触发，故"不点击就不更新"是代码事实，不是错觉。

---

## 2. 步骤

### 步骤 1 — 在 DispatchPanel 增加定时拉取 effect

**(a) 完成什么（功能 + 技术）**
- 在 `DispatchPanel` 组件内（`client.js:1106-1226`）新增一个 `React.useEffect`，**借鉴但不同于** `AssistantTaskStats`（`:1030-1067`）：
  - **不做"首次 tick"**（关键差异）：主 fetch effect 在挂载时已执行一次（`fetchNonce` 初值 0，但 effect 挂载必跑，`:1138-1170`），定时 effect 若也首次 tick 会造成挂载 double fetch，违反成功标准 3。本 effect 只负责"定时 + 回前台"两类触发。
  - 条件：`!selectedId || !isAssistant || lowerCollapsed` 时不启动定时器（沿用现有 gate，避免空场景请求）。
  - `tick`：`setFetchNonce((n) => n + 1)`——复用现有 effect（`:1138-1170`）执行真实 fetch，不新增 fetch 代码路径。
  - `setInterval(tick, DISPATCH_POLL_MS)`：**在 DispatchPanel 作用域定义 `const DISPATCH_POLL_MS = 5000`**。`TASKSTATS_POLL_MS`（`:971`）是另一个函数作用域内的 const，跨作用域无法复用，只能同值定义、不强行共享。
  - `visibilitychange`：页面隐藏 → 清定时器；回前台 → `tick()` 一次 + 重建定时器。
  - cleanup：清定时器 + 移除事件监听（无在途请求所有权，见下）。
  - **依赖数组**：`[selectedId, isAssistant, lowerCollapsed]`——切换会话/收展时必须重建定时器，否则会对旧会话轮询；`selectedIdRef` 是稳定 ref，不需要进依赖。
- 技术：React `useEffect` + `setInterval` + `visibilitychange`；**不接管 AbortController**——在途请求的中断仍由主 fetch effect（`:1150/1162-1166`）的 `dispatchInFlight.ctrl` 负责（切换/卸载时其 cleanup 会 abort）。定时 effect 只递增 nonce，不 abort 任何请求。

**(b) 验收什么**
- 结构断言（client.js 文本）：新 effect 存在，含 `setInterval`、`visibilitychange`、`setFetchNonce`、`clearInterval`、`removeEventListener`；轮询间隔常量在本作用域定义为 5000；**断言无"挂载立即 tick"语句**（定时 effect 内不出现裸 `tick()` 调用）；
- 反例对照：① 删除 `setInterval` 行 → 断言变红；② 在定时 effect 内加回挂载 `tick()` → 断言变红（防 double fetch 回潮）。

**(c) 成功标准**
- 新 effect 具备三要素 + cleanup：**定时 tick / 隐藏停表 / 回前台 tick + cleanup**，明确**没有首次 tick**（这是与 `AssistantTaskStats` 的关键差异，因其挂载已有主 effect 拉取）；
- 只递增 `fetchNonce`，没有复制/新增任何 fetch 逻辑；
- `!selectedId`/`!isAssistant`/`lowerCollapsed` 三条件任一成立时无定时器运行；
- 依赖数组为 `[selectedId, isAssistant, lowerCollapsed]`，切换会话/收展会重建定时器。

---

### 步骤 2 — 确认 single-flight / seq gate 对轮询成立（不改逻辑，只验）

**(a) 完成什么（功能 + 技术）**
- 不新增代码；核对主 fetch effect（`:1138-1170`）在轮询触发下依然安全：
  - `dispatchInFlight.ctrl` 单飞：定时器在上一请求未完成时递增 nonce → 新 effect 运行 → 先 `abort()` 旧 ctrl（`:1150`）再发新请求，不会并发堆积；
  - `seqRef.n` 单调 + 四重 gate（`:1149,1157-1159`）：过期响应被丢弃；
  - 切换会话时 `clearNow()` 同步递增 seq + abort（`:1124-1132`），与轮询竞态同源防护。
- 若核对发现某条不成立，才在该步补最小修复（预期不需要）。

**(b) 验收什么**
- 静态核对表：逐条列出 single-flight / seq / abort / 四重 gate 的来源行号，结论均为"对轮询同样成立"；
- 无需改动的项要明确写"沿用，未改"。

**(c) 成功标准**
- 四重防护全部沿用、零改动；若确需补，必须有反例测试证明原逻辑在轮询下失效。

---

### 步骤 3 — 端到端行为验收（真机，不写自动化）

**(a) 完成什么（功能 + 技术）**
- 在已运行的 Web GUI 中人工验证：
  1. 打开主会话，确认下区出现既有外派行；
  2. 通过另一个入口/工具在后台新建 worker（派一个任务），**不点击下区、不切换会话**，观察 ≤5s 后新行自动出现；
  3. 让一个 worker 结束，观察 ≤5s 后其状态变化（圆点变 idle/行消失，视宿主快照而定）；
  4. 切到其它标签页使页面隐藏，再切回，观察回前台立即刷新一次；
  5. 收起下区，确认无轮询请求；展开后恢复。

**(b) 验收什么**
- 上述 5 个场景全部符合 0.3 成功标准；
- 浏览器控制台无异常（尤其无 `AbortError` 冒泡、无 React effect 警告）；
- 网络面板确认可见时 ≈5s 一次 `GET /dsh-assistant-tasks/sessions`，隐藏时无新增。

**(c) 成功标准**
- 场景 1-5 全绿；任何一项不符视为未完成，回到步骤 1 排查。

---

### 步骤 4 — 总验收（跨文件）

**(a) 完成什么（功能 + 技术）**
- 跑 enkeep 现有测试/检查（按仓库惯例，例如 `node --check client.js`；若有测试脚本按其 `package.json` 执行）；
- `git diff --check`；
- 打包安装到 web profile（遵循已用的 tarball 流程），重启宿主后按步骤 3 真机复验。

**(b) 验收什么**
- 静态检查、安装态、真机行为三层全过；
- 改动文件严格限于 `client.js`（+本方案文档），无越界。

**(c) 成功标准**
- `node --check client.js` 无输出、`git diff --check` exit 0；
- 安装后 dump-config exit 0、插件路由/组件正常；
- 无超出清单的改动。

---

## 3. 验收 Gate 总表

| Gate | 验什么 | 方法 | 反例（必须变红） |
|---|---|---|---|
| 1.1 定时 effect 结构 | 新 effect 含 setInterval/visibility/cleanup，间隔 5s | 文本断言 | 删 setInterval 行 |
| 1.2 nonce 复用 | 定时器只调 `setFetchNonce`，无新 fetch 路径 | 文本断言 | 复制一份 fetch 代码 |
| 1.3 空场景 gate | 三条件任一成立不启动定时器 | 文本/真机 | 收起下区仍发请求 |
| 1.4 无首次 tick | 定时 effect 内无挂载 `tick()`，避免 double fetch | 文本断言 | 加回挂载 tick() 后断言变红 |
| 2.1 并发安全 | single-flight/seq/abort/四重 gate（`client.js:1157-1159`）沿用未改 | 静态核对表 | 发现需改而未说明 |
| 3.1 自动出现 | 后台建 worker 不点击 ≤5s 出现新行（依赖 workerIds + byId 两者，见 §5） | 真机 + 网络面板 | 仍须点击才出现；若 workerIds 已刷新但行未出现 → 转 §5 byId 专项，不改轮询 |
| 3.2 隐藏/回前台 | 隐藏停轮询、回前台立即刷新 | 真机 + 网络面板 | 隐藏仍轮询或回前台不刷新 |
| 3.3 竞态 | 轮询与点击/切换并发不错乱 | 真机快速点击+等待轮询 | 出现错会话行/过期覆盖 |
| 4.1 静态/安装/越界 | check/diff/install/dump-config | 命令 | 任一失败或越界改动 |

---

## 4. 文件改动清单

| 文件 | 改动 | 步骤 | 备注 |
|---|---|---|---|
| `client.js` | `DispatchPanel` 内新增定时拉取 effect（约 15-25 行） | 步骤 1 | 唯一功能代码改动 |
| `docs/DISPATCH-AUTO-REFRESH-PLAN.md` | 本方案文档 | 全程 | 新增 |

> 硬约束：不改 `index.js`（宿主）、不改配置 schema、不改上区分组/接口、不改其它插件、不改 locale。

---

## 5. 风险与边界

- **轮询开销**：可见且选中的主会话每 5s 一次 GET；单个轻量只读接口，可接受；空会话/收起/非主会话已 gate 掉。
- **与点击语义叠加**：点击仍即时刷新（clearNow），轮询是叠加不是替代——不会出现"点了反而更慢"。
- **byId 双重依赖（重要边界）**：新行出现同时依赖 `workerIds`（本方案刷新）与 `sessions.byId[id]`（上区推送，`:1184` 缺失即跳过）。若宿主未把新 worker 会话推进 `sessions`，即使 workerIds 刷新，新行仍不出现。本方案不解决 byId 推送问题——若真机验收场景 3.1 失败但网络面板确认 workerIds 已刷新，则应另立"session 推送滞后"专项，而不是继续改轮询。
- **seq 竞态**：轮询 nonce 与点击 clearNow 共用 `seqRef`，天然互斥；无需额外锁。
- **HMR 安全**：定时 effect 必须返回 cleanup（清 interval + 移除 listener），否则 HMR 后残留定时器——这是步骤 1 的硬性验收点。

---

## 6. 完成定义（Definition of Done）

本计划完成当且仅当：
1. 步骤 1–4 每条"成功标准"满足；
2. Gate 总表 8 项全绿、每条反例对照均变红；
3. `node --check client.js` 无输出、`git diff --check` exit 0；
4. 打包安装到 web profile 后，真机场景 3.1（不点击自动出现新行）通过——这是本计划的核心验收，不通过即不算完成；
5. 无超出 §4 文件清单的改动。

---

## 7. 方案审核结论（全局规则要求）

> 本轮为**独立终审**（用户要求"仔细审核是否有遗漏/错误/重复/多余/逻辑问题"），非此前自审核的复述。

### 7.1 本轮发现并已修正的问题（6 项）

| # | 类型 | 问题 | 修正 |
|---|---|---|---|
| 1 | **逻辑错误（关键）** | 步骤 1 原写"仿 AssistantTaskStats 四要素（含首次 tick）"——但主 fetch effect 挂载已拉一次（fetchNonce 初值 0 仍执行），定时 effect 再首次 tick 会 **double fetch**，违反成功标准 3 | 改为"借鉴但不同：无首次 tick，只定时+回前台"；步骤 1(b) 加反例"加回挂载 tick() 断言变红" |
| 2 | 内部矛盾 | §0.1 决定 1 原写"隐藏时中断在途请求"，但步骤 1 技术说明"不接管 AbortController"——隐藏不触发主 effect cleanup，不可能中断在途请求 | 决定 1 改为"隐藏只停定时器，在途由主 effect 的 abort/seq 处理" |
| 3 | 事实错误 | 步骤 1 原写"若 TASKSTATS_POLL_MS 是常量则复用"——它定义在 `:971` 另一函数作用域，跨作用域不可复用 | 改为"在 DispatchPanel 作用域定义 `DISPATCH_POLL_MS = 5000`，同值不共享" |
| 4 | 遗漏（影响验收） | 未说明**新行出现也依赖 `sessions.byId[id]`**（`:1184` 跳过缺失行），只提"行内容依赖推送" | §0.1 决定 6、§1 事实 5、§5 风险全部补充 byId 双重依赖，并给出验收失败时的分流判定 |
| 5 | 遗漏（实施风险） | 定时 effect 的**依赖数组未写**，实施易漏 `selectedId`/`lowerCollapsed` 导致对旧会话轮询 | 步骤 1(a) 明确 `[selectedId, isAssistant, lowerCollapsed]` |
| 6 | 行号小错 | 四重 gate 行号 `:1156-1159` 含注释行 | §0.1 决定 5、§1 事实 4、步骤 2、Gate 表统一改为 `:1157-1159` |

### 7.2 审核维度结论

| # | 维度 | 结论 |
|---|---|---|
| 1 | 目标与依据 | ✅ 通过——根因有 `client.js:1138-1170` 行号证据，方案直击"无自动触发" |
| 2 | 改动范围 | ✅ 通过——仅 `client.js` 新增一个 effect + 本文档；不动宿主/接口/配置/其它插件/locale |
| 3 | 逻辑一致性 | ✅ 通过（本轮修 6 项后）——无 double fetch、无 abort 归属矛盾、无跨作用域常量误用、无行号错误 |
| 4 | 遗漏检查 | ✅ 通过——并发/竞态、空场景 gate、HMR cleanup、隐藏/回前台、依赖数组、byId 双重依赖、越界均覆盖；核心场景列为完成定义第 4 条 |
| 5 | 重复/多余 | ✅ 通过——无重复 fetch 路径、无多余按钮/配置；轮询与点击是叠加而非替代，已写明 |
| 6 | 不该动的 | ✅ 通过——文档只改自身；代码实施清单仅 `client.js`，无删除既有逻辑（`clearNow`/`fetchNonce`/四重 gate 全部保留） |
| 7 | 运行验证 | ⏳ 未执行（本轮只审文档、不改代码）——真机项在步骤 3/4，属实施阶段 |

**总评**：**修订后审核通过**，可进入实施（待用户明确授权）。核心风险已显式登记为 §5 的 byId 双重依赖，验收失败时按该节分流，不盲目改轮询。
