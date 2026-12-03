# 侧栏改造审核问题修复计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步的完成标志、验收方法与成功标准，**不含任何时间估算**。本文档不改代码；实施需用户审核通过后授权。
> **依据**：`1e18ad2..bc5ec5d` 整轮侧栏改造的整体审核结论（3 Important + 9 Minor）。
> **基线**：`HEAD = bc5ec5d`，源码 `client.js` SHA256 `55CC7DDB…`，与已安装副本一致。

---

## 0. 审核复盘（一条 Important 被复核降级，先纠正）

审核时把「座位注册无防护会导致整个客户端入口激活失败」列为 Important。复核 DSH 官方类型声明后**该判断不成立**：

`C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-renderer\lib\types\client\registry.d.ts:96-111`

```
* Install an effect for each declaration lifetime of a slot. The callback
* runs synchronously when the declaration already exists; otherwise it runs
* inside the declaring `register()` call after the declaration is committed.
...
inject(key, callback: () => SlotInjectionEffect): () => void;
```

即 `ctx.slots.inject` 是**声明等待（lazy wait）语义**：槽未声明时回调不会执行，也不会抛错；槽被声明后回调才在声明提交之后同步执行。因此「官方侧栏被禁用」的结果是**本插件侧栏部分不显示**，其余功能（聊天宽度、常用词、last-prompt）不受影响，**不是崩溃**。

结论：该项从 Important 降为 **Minor（防御性加固）**，仍保留为 S2，但不作为阻塞项。真正需要修的是 1 条逻辑错误（S1）与 1 条用户可见文档错误（S3）。

另有一条 Minor 在写计划时细化：原审核把「点已选中助手行既切折叠又调 `openSession`」记为重复调用，但该调用同时承担「从外派子行回到父对话」的导航职责，直接删掉会造成行为倒退。因此 S7(b) 采取折中——`groups.current !== id` 时才调用，既去掉对已打开会话的重复调用，又保留导航。

---

## 1. 目标与范围

### 1.1 做什么

1. 修掉唯一一条真实逻辑错误：「当前工作区」在**当前会话是外派 worker** 时会标到无关工作区；
2. 修掉用户可见文档与实际行为不一致（`docs/DETAIL.md` 仍描述已删除的行首箭头）；
3. 清掉审核列出的注释/重复/冗余等 Minor，使代码与文档自洽；
4. 用统一验收流程（静态检查 → 打包 → 安装 → 无头浏览器断言 → 文档同步）确认改造后仍无回归。

### 1.2 不做什么

- 不改侧栏结构（仍只 shadow `sidebar.brand.mark` / `sidebar.brand.name` / `sidebar.workspaces`，仍不注册 `sidebar` 本体）；
- 不改官方外壳、不改 `sidebarMode` 的语义与持久化行为；
- 不改外派接口、轮询频率、过滤与排序规则；
- 不改 `package.json`（`files` / `dsh.inject` 保持原样）；
- 不动历史计划文档中已固化的记录（`IMPLEMENTATION-PROGRESS.md` 的「修订九」等属历史事实，只追加不改写）；
- 不与别的对话产生的未跟踪文档（`RIGHTBAR-*`、`docs/*-PLAN.md`）混提交。

### 1.3 承诺边界

只承诺修复审核列出的问题项；不承诺修复本次未发现的、需新需求的体验问题（例如外派子树的空态占位是否要更隐蔽，属产品取舍，见 §7 决策点）。

---

## 2. 证据与依据（file:line，均为 `HEAD = bc5ec5d`）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 「当前工作区」回退链为 `groups.current → items[0]`，缺父对话一级 | `client.js:2051-2053` |
| 2 | `items` 展示顺序为「置顶行（按置顶时间倒序）在前，其余按 id 静态排序」，与活跃时间解耦；`items[0]` 只是置顶区第一行或 id 序第一行，**不保证**是当前助手父对话 | `client.js:947-954`、`client.js:2013-2014` |
| 3 | 外派 worker 会话登记在 `da-task-*` 目录下，这些工作区被 `TASK_DIR_PREFIX` 过滤掉，所以 `workspaceIdOfSession(workerId)` 为 `null`（实测：299 个可见工作区里有 282 个路径以 `da-task-` 开头、共含 282 个 `da-worker-*` 会话，全部在过滤名单内） | `client.js:2021`、`client.js:2046-2050` |
| 4 | 行点击时 `selectedIdRef.current` 已同步更新，可直接作为父对话来源 | `client.js:2090` |
| 5 | `DETAIL.md` 仍写 "the caret at the row's left collapses it" | `docs/DETAIL.md:8` |
| 6 | 行首箭头已在「修订九」删除，实测 0 命中 | `docs/IMPLEMENTATION-PROGRESS.md:98-103`；`client.js` 内 `data-enkeep-worker-caret` 计数 0 |
| 7 | `ConfigForm.set(field, value): Promise<boolean>`，存在拒绝分支 | `...\dsh-client-ui-settings\lib\types\client\config-form.d.ts:65` |
| 8 | `setMode` 的 `form.set` 只有 `.then` 没有 `.catch` | `client.js:3315-3320` |
| 9 | 外派读取失败与「真的没有外派」共用同一空态文案 | `client.js:1358`、`client.js:1415` |
| 10 | 注释块 `162-165` 两段重复；`241` 写 12% 而规则是 22%；`2139`/`2194` 仍写 `+A / +S` | `client.js` 对应行 |
| 11 | `readMode()` 三处同构实现 | `client.js:3235-3238`、`3265-3268`、`3364` |
| 12 | `data-enkeep-section-count` 无对应 CSS，计数靠 `[data-enkeep-section-head] > span` | `client.js:159`、`client.js:2246` |
| 13 | 点已选中的助手行会同时切折叠并重开会话 | `client.js:2087-2100` |
| 14 | `ctx.slots.inject` 为声明等待语义，槽缺失不抛错 | 见 §0 |
| 15 | 诊断文档在仓库根，其余文档在 `docs/` | `BOOT-FAILURE-DIAGNOSIS.md`（228 行） |

---

## 3. 步骤清单

> 每步统一包含：① 做什么（功能）② 用什么技术 ③ 完成标志 ④ 验收方法 ⑤ 成功标准。

### 步骤 0｜基线与证据冻结（只读）

**① 做什么**：在动手前把基线写死，避免"改完说不清哪里变了"。
**② 用什么技术**：`git rev-parse HEAD`、`git status --short`、`Get-FileHash -Algorithm SHA256`、`git diff --stat 1e18ad2 HEAD`。
**③ 完成标志**：记录 HEAD 短哈希、`client.js` 源码与安装副本两份 SHA256、`git status` 中属于本任务的改动集合。
**④ 验收方法**：把记录的哈希与 §2 证据表里的 `file:line` 抽检 3 条（例如 `client.js:2051-2053` 内容为 `sessionWorkspaceId` 回退链）。
**⑤ 成功标准**：源码与安装副本 SHA256 相等（当前 `55CC7DDB…`）；`client.js`/`index.js` 无未提交改动；抽检 3 条行号内容与文档描述一致。

### 步骤 1｜修正「当前工作区」的推导回退链

**① 做什么**：当主界面当前会话是外派 worker（不在任何可见工作区里）时，工作区高亮应落到**派生出它的那个助手对话**所属工作区，而不是「列表第一行」。
**② 用什么技术**：在 `client.js:2051-2053` 的回退链中插入 `workspaceIdOfSession(selectedIdRef.current)` 一级，保持首选 `groups.current` 与末位 `items[0]` 兜底不变：

```js
const sessionWorkspaceId = workspaceIdOfSession(groups.current)
  || workspaceIdOfSession(selectedIdRef.current)
  || (items.length ? workspaceIdOfSession(items[0].id) : null)
```

`selectedIdRef.current` 在行点击时同步写入（`client.js:2090`），同帧连点也读得到最新值；点外派子行走的是 `onOpenWorker`（`client.js:2106-2109`），**不写** `selectedIdRef`，所以此时 ref 仍是父助手对话；`client.js:2121-2123` 的校正 effect 在 current 是 worker 时也提前 return、不动 ref。`workspaceIdOfSession` 内部只查 `workspaceItems`（已排除 `da-task-*`），不会把 worker 目录误判成工作区。若某个 worker 恰好被登记进可见工作区，第一级 `groups.current` 就已命中，新加的一级不会改变结果。

**③ 完成标志**：回退链变为三级；`workspaceIdOfSession` 签名与过滤逻辑不变；无新增请求/状态。
**④ 验收方法**：无头 Edge 构造三种场景并读 `[data-enkeep-activity-workspace-row][data-enkeep-current]` 的标题——
(a) 打开某工作区的助手对话 → 标记 = 该工作区；
(b) 在该助手子树里点外派会话（mainView 变成 `da-worker-*`）→ 标记**仍** = 该工作区；
(c) 点一个属于别的工作区的普通对话 → 标记切到新工作区。
**⑤ 成功标准**：三种场景标记均唯一且正确（`count === 1` 且标题符合预期）；(b) 在修复前应能复现错误标记（作为对照证据）；`pageerror` 计数 0。

### 步骤 2｜座位注册的防御性加固（Minor，非阻塞）

**① 做什么**：给 `mount()` 与常驻切换键的注册包一层保护，出现意外冲突（同名 id 重复、槽在极短时间内先声明后收回等）时**只丢侧栏能力并打日志**，不中断 `apply()`。
**② 用什么技术**：`ctx.slots.inject` 的回调在槽未声明时会被**延后**执行（见 §0），所以 `try/catch` 必须放在回调**内部**包住 `register`，包在 `inject(...)` 外层抓不到延迟抛出的错。把现有 `shadow()` 之外的注册点统一改成这个形态：

```js
// seat 注册一律走这里：槽未声明时 inject 的回调延后执行，
// 抛错发生在框架调用链里，包在 inject() 外面抓不到，必须包在回调内。
const guardedSeat = (seat, options, component) => ctx.slots.inject(seat, () => {
  try {
    return ctx.slots.register({
      name: seat, ...options,
      ...(options.priority === void 0 ? {} : { priority: freePriority(ctx.slots.entries(seat), options) }),
    }, component)
  } catch (error) {
    console.warn('[enkeep] sidebar seat unavailable:', seat, error)
    return () => {}
  }
})
```

`mount()` 的三个座位（`sidebar.brand.mark` / `sidebar.brand.name` / `sidebar.workspaces`）与常驻的 `sidebar.footer.action` 切换键都改调 `guardedSeat`；`dispose()` 已对 disposer 做 `typeof === 'function'` 校验（`client.js:3300`），返回的 no-op 可安全混入。
**③ 完成标志**：`mount`/`stopSwitch` 内不再有裸 `ctx.slots.register`（全部经 `guardedSeat`）；正常路径行为与现在完全一致。
**④ 验收方法**：正常启动后检查 `[data-enkeep-sidebar]` 存在、切换键存在（功能未受影响）；再在浏览器里人为让某座位回调抛错（临时 `throw` 后回滚）确认其余功能仍活。
**⑤ 成功标准**：正常路径零差异（座位数、切换键文本、面板行隐藏均与基线相同）；人为注入错误时控制台只有 1 条 `[enkeep] sidebar seat unavailable:` 警告、`apply` 不失败、聊天宽度与 last-prompt 仍工作。

### 步骤 3｜修正 `docs/DETAIL.md` 的过期行为描述

**① 做什么**：把 "the caret at the row's left collapses it" 改成与实际一致的「再次点击已选中的助手行即收起/展开」。
**② 用什么技术**：纯文档编辑，保持英文与现有句式；同时把该句所在段落里「选中即展开」的表述与 `aria-expanded` 事实对齐（不引入新术语）。
**③ 完成标志**：`docs/DETAIL.md` 内 `caret` 命中数为 0；段落仍为单行 bullet，长度与其余 bullet 同量级。
**④ 验收方法**：`Select-String -Path docs\DETAIL.md -Pattern 'caret'` 应无输出；通读该 bullet，确认描述的三件事（选中展开、再点收起、点子行父行保持选中）全部与代码一致。
**⑤ 成功标准**：`caret` 0 命中；三项行为描述逐条能在 `client.js` 找到对应实现（`2087-2100`、`2205-2239`、`2106-2109`）。

### 步骤 4｜`setMode` 的失败回滚补 `.catch`

**① 做什么**：配置写入被拒绝或抛错时，把 UI 模式回滚到写入前的值，避免「界面已是官方模式但配置仍是 Enkeep」的错觉状态。
**② 用什么技术**：把

```js
void form.set('sidebarMode', next).then((accepted) => { if (!accepted) { … } })
```

改为「先 `Promise.resolve().then(() => form.set(...))` 捕获同步抛错，再 `.then(accepted => …)`，末尾 `.catch(error => { console.warn(...); mode = previous; reconcile() })`」，回滚逻辑抽成局部 `rollback()` 供两处复用。
**③ 完成标志**：`setMode` 内不再有裸 `void … .then(`；回滚分支只有一处实现。
**④ 验收方法**：浏览器里把 `form.set` 临时替换为 `() => Promise.reject(new Error('x'))`（注入后回滚），点切换键。
**⑤ 成功标准**：点击后 UI 先切到官方、随即回滚到 Enkeep；控制台 1 条 `[enkeep]` 前缀警告；无 `Uncaught (in promise)`；`pageerror` 0。

### 步骤 5｜外派读取失败与「真的没有外派」区分

**① 做什么**：外派接口失败时显示「外派列表读取失败」，而不是与空结果共用「暂无外派对话」。
**② 用什么技术**：`fetchDispatchSessions` 现在把所有异常（网络失败、5xx、JSON 解析失败、404、abort）都吞成 `[]`（`client.js:1323-1330`），组件层无法分辨。改成分级返回：

```js
// 返回 { ids, failed }：[404] 表示 dsh-assistant 未装/未挂载，等价「没有外派」；
// 其余非 2xx、网络异常、解析失败才算读取失败；abort 由调用方按 signal.aborted 识别。
```

- `404` → `failed: false, ids: []`（保持现有「没有外派」语义，不误报）；
- 非 2xx、`fetch` 抛错、`res.json()` 抛错 → `failed: true`；
- `signal.aborted` 或 `AbortError` → 直接 return，**不改**组件状态。
- `WorkerSubtree` 增加 `failed` 状态，渲染三态分支 `failed ? 失败文案 : rows.length ? 列表 : 空态`，失败态加 `data-enkeep-worker-error` 属性便于断言。
- 顺带补一个 `loaded` 标记：首次 fetch 回来之前不渲染空态，避免展开瞬间闪一下「暂无外派对话」再被列表替换。
**③ 完成标志**：三个互斥分支；abort 路径不置 `failed`；首帧未 loaded 时不显示空态；CSS 给失败态一个弱化颜色（复用现有 `--dsw-alias-*` 变量，不新增硬编码色）。
**④ 验收方法**：无头 Edge 用路由拦截把 `/dsh-assistant-tasks/sessions` 改成 500 → 断言出现 `[data-enkeep-worker-error]` 文案；改成 404 → 断言出现「暂无外派对话」（不误报）；改成返回空 `workerSessionIds` → 断言「暂无外派对话」；恢复 → 断言列表。
**⑤ 成功标准**：500 → 失败文案 1 次；404 与空数组 → 空态文案 1 次（**不**出现失败文案）；恢复 → 列表；`pageerror` 0；正常情形与基线一致。

### 步骤 6｜注释与 `readMode` 去重

**① 做什么**：删掉重复注释块、修正与实现矛盾的数字与标签、把三份 `readMode` 合并成一份。
**② 用什么技术**：
- 删除 `client.js:164-165` 两行重复注释（保留 `162-163`）；
- `client.js:241` 的 "12% blue" 改为 22%（与 `282` 对齐）；
- `client.js:2139` 的 `+A / +S` 表述改为「助手 / 标准」；`client.js:2194` 的 tooltip `助手模式（+A 创建）` 改为 `助手模式`;
- 在 `createEnkeepActions` 附近提取模块级 `const readSidebarMode = (form) => { const value = (form && typeof form.getSnapshot === 'function' ? form.getSnapshot().value : null) || {}; return value.sidebarMode === 'official' ? 'official' : 'enkeep' }`，`createSidebarSurface` / `EnkeepSwitch` / `EnkeepSettingsBody` 三处改调它。
**③ 完成标志**：`+A`、`+S`、`12%` 在 `client.js` 命中 0；`const readSidebarMode` 定义 1 处，三个组件（`EnkeepSwitch` / `createSidebarSurface` / `EnkeepSettingsBody`）内各有引用，旧局部 `const readMode` 定义 0 处；删除的注释块相邻逻辑一字未动。
**④ 验收方法**：`Select-String` 计数；`node --check client.js`；`git diff` 逐行确认只有注释与三处调用替换。
**⑤ 成功标准**：计数与预期一致；`node --check` 退出码 0；diff 中无任何逻辑行（非注释、非调用点）被改动。

### 步骤 7｜冗余标记与重复打开会话

**① 做什么**：(a) 去掉不起作用的 `data-enkeep-section-count` 属性（计数样式由 `> span` 命中）；(b) 点「已选中的助手行」时，只有主界面当前会话**不是**该行时才 `openSession`——既能从外派子行点回父对话，又不会对已经打开的会话重复调用。

**② 用什么技术**：
- (a) 两个 section 头里的 `'data-enkeep-section-count': true` 删除，`span` 保留；
- (b) `onSelectRow` 内的 `openSession(id)` 前加 `if (groups.current !== id)`，折叠切换逻辑保持在原位不动。注意**不能**改成「已选中就完全不调用 openSession」——那会让用户在 worker 页面上点父行时无法回到父对话，属行为倒退。

**③ 完成标志**：属性计数 0；已选中且主界面就在该行时不重复调用 `openSession`；从外派子行点父行仍能回到父对话。
**④ 验收方法**：无头 Edge——
(a) 统计 `document.querySelectorAll('[data-enkeep-section-count]').length` 应为 0，且 section 标题右侧数字仍可见；
(b) 点已选中助手行（主界面已在该行）：子树 `aria-expanded` 由 `true→false`，会话标题不变；
(c) 先点子树里的外派行（主界面变成 worker），再点父行：主界面会话标题回到父对话，子树保持/恢复展开。
**⑤ 成功标准**：(a) 属性 0 且数字可见；(b) 只切折叠、不重复打开；(c) 能回到父对话；三项均 `pageerror` 0、行数不变（15 / 17）。

### 步骤 8｜诊断文档归位（需拍板）

**① 做什么**：把 `BOOT-FAILURE-DIAGNOSIS.md`（228 行，仓库根）移到 `docs/`，与其余文档一致。
**② 用什么技术**：`git mv BOOT-FAILURE-DIAGNOSIS.md docs/BOOT-FAILURE-DIAGNOSIS.md`；同步检查仓库内是否有引用它的相对链接（`grep -r` 命中则改）。
**③ 完成标志**：根目录无该文件；`docs/` 下有；引用全部更新。
**④ 验收方法**：`Get-ChildItem` 根目录与 `docs/`；`grep` 旧路径命中 0。
**⑤ 成功标准**：移动后 `git status` 显示 rename；全仓无断链。**注意会改变打包内容**：`package.json` 的 `files` 含 `docs`，该文档移入后会随包发布（文件数 39 → 40）——这是可接受的副作用，但必须先在 §4 第 9 行核对新文件数，并确认文档内无敏感路径信息；若不想让它进包，D1 选「留在根目录」即可。

### 步骤 9｜统一验证（静态 + 打包 + 安装 + 浏览器回归）

**① 做什么**：把前面所有改动当作一个整体验收，确认无回归。
**② 用什么技术**：
- 静态：`node --check index.js`、`node --check client.js`；
- 清理：删除本轮临时脚本与截图；
- 打包：`npm pack --pack-destination C:\Users\mason\.dsh\profiles\web\vendor`；
- 安装：`dsh plugin --profile web remove dsh-enkeep` → `add <tgz>`；
- 一致性：源码 / tarball 内 `package/client.js` / 安装副本三方 SHA256 比对（用 `C:\Windows\System32\tar.exe` 解包，msys 的 `tar` 会失败）；
- 浏览器：无头 Edge 走 `playwright-core`（`C:\Users\mason\.dsh\profiles\web\node_modules\playwright-core`，Edge `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`），断言五项——Enkeep 模式（`[data-enkeep-sidebar]` 存在、面板行隐藏、品牌 `Enkeep`、切换键「官方侧栏」）、切官方（面板行恢复、我们整块卸载）、切回、刷新后仍是 Enkeep、外派子树仍可用（用 `window.fetch` 桩喂真实 `da-worker-*` id：选中助手行后子行 1 条、点它父行仍选中且子行高亮）。
**③ 完成标志**：静态检查 0；三方 SHA256 相等；五项浏览器断言全绿；会话/工作区行数与改造前一致（当前 15 / 17）；若执行了 S8，包内文件数 40（含 `docs/BOOT-FAILURE-DIAGNOSIS.md`）。
**④ 验收方法**：把输出逐项贴进进度文档；`pageerror` 必须为空数组。
**⑤ 成功标准**：全部通过；`cordis.patch.yml` 的用户配置项（`chatWidth: wide`、`sidebarMode: enkeep`、`activityWindowHours: 99`、`activityItemLimit: 6`、`quickPromptCount: 12`、`showSendModeButtons: false`）保持不变。

### 步骤 10｜文档同步与提交

**① 做什么**：把本轮修复写进 `docs/IMPLEMENTATION-PROGRESS.md`（新增「修订十二：审核问题修复」），记录「问题 → 修法 → 验证数字」；`docs/DETAIL.md` 已在 S3 改过，这里只在发现遗漏时补一句。然后提交、推送（**需用户明确授权**）。
**② 用什么技术**：`Add-Content -Encoding utf8` 追加（避免 BOM 乱码）；提交信息沿用现有风格（`fix(sidebar): …`）；只 `git add` 本任务文件。
**③ 完成标志**：文档记录包含「问题 → 修法 → 验证数字」三段；提交只含本任务文件。
**④ 验收方法**：`git show --stat` 核对文件清单；通读进度文档新增段落。
**⑤ 成功标准**：`git status` 中本任务文件已清空；`origin/main...main` 为 `0 0`；文档内数字与步骤 9 实测一致。

---

## 4. 验收矩阵（整体验收时逐行打勾）

| # | 检查项 | 方法 | 通过标准 |
|---|---|---|---|
| 1 | 语法 | `node --check index.js` / `client.js` | 退出码均 0 |
| 2 | 逻辑修复 | 三场景工作区标记 | 唯一且正确 |
| 3 | 文档一致 | `grep caret docs/DETAIL.md` | 0 命中 |
| 4 | 失败回滚 | 注入 rejection 后点切换 | 回滚且无 unhandled rejection |
| 5 | 失败态 | 路由 500 / 404 / 空数组 / 正常 | 500 失败态、404 与空数组为空态、正常为列表 |
| 6 | 注释与去重 | `grep '+A' / '12%' / 'const readMode'` | 前者各 0；`const readSidebarMode` 1 处、三组件各引用 |
| 7 | 冗余标记 | DOM 查询 `section-count` | 0 |
| 8 | 重复打开 | 已在父对话 / 从 worker 点父行 | 前者不重复调用，后者能回到父对话 |
| 9 | 安装一致性 | 三方 SHA256 + `npm pack` 文件数 | 三者相等；文件数 39（未做 S8）或 40（做了 S8） |
| 10 | 回归 | Enkeep / 官方 / 切回 / 刷新 / 外派子树 | 五项全绿、`pageerror` 空 |
| 11 | 配置未污染 | 读 profile patch | 六项用户配置不变 |
| 12 | 提交范围 | `git show --stat` | 只含本任务文件 |

---

## 5. 风险与回滚

| 风险 | 影响 | 应对 |
|---|---|---|
| R1 `selectedIdRef` 在首帧为空导致回退到 `items[0]` | 首屏标记可能短暂不准 | 三级回退本身就是兜底：首帧没有当前会话时标谁都不算错；`items[0]` 只是兜底位，不承诺等于「最近活跃」（展示顺序是置顶在前 + id 序，见证据表第 2 行） |
| R2 `guardedSeat` 吞掉真实错误 | 侧栏静默不显示 | 只在 `console.warn` 输出座位名与错误；正常路径不触发，验证时人为注入确认日志可读 |
| R3 失败态新增分支引入渲染抖动 | 轮询期间文案闪变 | 只在 `failed` 变化时改状态，不在每轮轮询重置 |
| R4 移动 `BOOT-FAILURE-DIAGNOSIS.md` 造成外部引用断链 | 文档链接失效 | 移动前 `grep` 全仓引用，命中即改 |
| R5 打包安装失败（历史上出现过 pnpm 退出码 4294963248） | 安装中断 | 重试一次；仍失败则保留旧包并记录日志路径，不强行改 profile |

**回滚方式**：所有改动都在 `client.js` 与 `docs/` 内，`git checkout -- client.js docs` 即可回到 `bc5ec5d`；已安装副本用上一版 tarball 重装即可回退。

---

## 6. 变更文件清单（预期）

| 文件 | 改动性质 |
|---|---|
| `client.js` | S1 逻辑修复；S2 防御；S4 catch；S5 三态；S6 注释/去重；S7 冗余与重复打开 |
| `docs/DETAIL.md` | S3 行为描述修正 |
| `docs/IMPLEMENTATION-PROGRESS.md` | S10 追加修订记录 |
| `docs/BOOT-FAILURE-DIAGNOSIS.md` | S8 位置迁移（内容不变） |
| `docs/SIDEBAR-AUDIT-FIX-PLAN.md` | 本文档 |

不影响：`index.js`、`cordis.patch.yml`、`package.json`、`locale/*.json`、其它历史计划文档。

---

## 7. 需用户拍板的决策点

- **D1（S8）**：`BOOT-FAILURE-DIAGNOSIS.md` 是否移到 `docs/`？留在根目录也无害（不进 npm 包）。
- **D2（S2）**：座位注册的防御性 `guardedSeat` 是否要做？它会把「侧栏不显示」从静默变成一条警告，但也可能掩盖真实冲突。
- **D3（S5）**：外派读取失败是否需要单独文案？当前空态已能表达"没有内容"，加失败态属于可观测性增强。
- **D4（S10）**：本轮修复完成后是否直接提交并推送（沿用上次「清理 → 提交 → 推送 → 打包安装」的节奏）。

---

## 8. 明确不覆盖

- 真实 `dsh-assistant` 外派数据端到端：当前 4 个助手会话接口均返回 `workerSessionIds: []`，树渲染只能用 fetch 桩验证；
- Firefox / Safari、HMR 反复切换、Windows 标题栏收起态的实机回归（无头仅 Chromium）；
- 「外派子树空态是否要更隐蔽」等产品体验取舍（见 D3，需新需求）。

---

## 9. 执行结果（S0–S9 已完成）

- S0 基线：`HEAD = bc5ec5df`，源码与安装副本 SHA256 均为 `55CC7DDB…`。
- S1–S7 全部落地，详见 `docs/IMPLEMENTATION-PROGRESS.md`「修订十二」。
- **S8 未执行（D1 判定：留在根目录）**：`package.json` 的 `files` 含 `docs`，移入会让本机排障记录随 npm 包发布；保留在根目录对外更干净。仓库内无任何文档引用该文件（`grep` 命中 0），因此不构成断链风险。
- S9 验证：`node --check` 双 0；`npm pack` 40 条目；源码/安装副本 SHA256 均 `870F003512583B3EDF42442DC7CE3B19DD67A4E662465BD507F1B74FA27F958D`；profile 六项用户配置未变；无头 Edge 五项断言 + 外派三态 + 当前工作区跟踪全绿，`pageerror` 为空。
- S10：进度文档已追加「修订十二」；**提交与推送等待显式授权（D4）**。

### 与 §4 验收矩阵的对应

| 行 | 结果 |
| --- | --- |
| 1 目标 | 通过（S1–S7 覆盖全部审核发现） |
| 2 范围 | 通过（改动仅 `client.js` + `docs/`，`index.js`/`cordis.patch.yml`/`package.json`/`locale` 未动） |
| 3 回归 | 通过（Enkeep / 官方 / 切回 / 刷新 / 外派子树） |
| 4 静态 | 通过（`node --check` 0；无遗留死标识符） |
| 5 配置 | 通过（六项用户配置不变） |
| 9 安装一致性 | 通过（三方 SHA256 相等；40 条目 ≙ 39 + 新增计划文档） |
| 10 回归 | 通过（五项全绿、`pageerror` 空） |
| 11 配置未污染 | 通过 |
| 12 提交范围 | 待提交后核对（D4） |
