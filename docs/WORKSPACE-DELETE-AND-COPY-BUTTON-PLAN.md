# 工作区删除按钮与上一条指令复制按钮（隐藏显示不重排）开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**（不写天数、工时、日期、排期）。本文档不改任何代码；实施须用户另行明确授权。
> **依据**：用户三项需求——① 在工作区 tab 的工作区行上加"删除工作区"按钮（用 dsh 侧边栏同一个删除 API）；② 删除按钮样式采用"隐藏/显示都不改变文字排版"的方式；③ 输入框上方"上一条指令"条的复制按钮也改成同样机制。
> **已拍板决策**：保留确认弹窗（防误删，与 dsh 原生一致）；两个按钮统一用 `opacity:0` + 固定宽度 + `:hover/:focus-within` 显现（dsh 聊天区成熟方案）；删除参数为 `workspaceId`。

---

## 1. 目标与范围

**做什么（三项唯一目标）**：
1. enkeep 工作区 tab 的每一行行尾增加"删除工作区"按钮，点击调用 dsh 侧边栏同一个 `workspaces.delete(workspaceId)`，带确认弹窗；删除当前选中工作区时清除选中态；
2. 该删除按钮的显示机制为：`opacity:0` + 固定占位宽度，hover / focus-within 时显现，**隐藏和显示都不改变行内文字排版**；
3. "上一条指令"条的复制按钮改用**完全相同机制**（`opacity:0` + 固定宽度 + hover/focus-within），隐藏/显现均不引起文字重排。

**不做什么**：
- 不改 dsh 核心 / 工作区服务实现 / preset / dsh-assistant；
- 不改工作区 tab 的筛选/计数/选中联动（`+A`/`+S` 用 workspaceId 的逻辑保持）；
- 不改对话 tab 的列表与行操作（归档/置顶/重命名不动）；
- 不删除磁盘目录与会话日志（dsh `delete` 语义本身只移除注册，见证据 4）；
- 不新增依赖、不改 package.json、不提交 / 推送 / 发布 / 重启。

**承诺边界**：只承诺上述三项；不承诺"删除工作区会删除文件夹"（事实相反，保留），不承诺触屏设备的 hover 行为（用 `@media (hover:hover)` 规避）。

---

## 2. 证据与可行性依据（file:line，实施前按本机安装版本复核）

| # | 事实 | 证据 |
|---|---|---|
| 1 | dsh 侧边栏删除工作区调用链：`deleteWorkspace(workspaceId)` → `workspaces.delete(workspaceId)` | dsh 安装版 `dsh-client-ui-workspace/lib/client.js:5195-5197` |
| 2 | 服务名 `workspaces`，签名 `delete(workspaceId: WorkspaceId): Promise<void>`，失败抛错 | `dsh-api-workspace-controller/lib/client.js:381-392`；`dsh-cordis-client-runner/lib/client.js:1641-1647` |
| 3 | enkeep 已用 `get('workspaces')` 服务（`workspaces.create({path})`） | `enkeep/client.js:3148-3153` |
| 4 | 删除语义：只从列表移除，保留文件夹与会话日志，会话归入"未分组" | dsh 文案 `dsh-client-ui-workspace/lib/client.js:4799-4801`；底层 `dsh-workspace/lib/index.js:461-471` |
| 5 | dsh 原生有确认弹窗（取消/删除） | `dsh-client-ui-workspace/lib/client.js:4090-4117,3812-3824` |
| 6 | enkeep 已有确认弹窗机制（`confirmArchive` + `portalToBody` + `data-enkeep-modal-mask`）可复用 | `enkeep/client.js:1584,2072-2078` |
| 7 | 当前工作区行渲染：`workspaceListNode` 里的单个 `h('button',...)`（label + count） | `enkeep/client.js:1853-1866` |
| 8 | 当前对话行按钮用 `display:none` → hover `inline-flex`（出现时占位会重排，故**不照搬**） | `enkeep/client.js:202-210` |
| 9 | dsh 聊天区成熟方案：`@media (hover:hover){[data-actions-reveal=hover] .actions{opacity:0;transition:...} :hover/:focus-within{opacity:1}}`——始终占位但透明，不改变排版 | `dsh-client-ui-chat/lib/client.js:5151`、用法 `:6992` |
| 10 | "上一条指令"条由 enkeep 渲染：组件 `LastPromptDockBar`，按钮 `data-enkeep-lastprompt-copy`，默认 `display:none`、hover `inline-flex` | `enkeep/client.js:1452,1537-1542,300-306` |
| 11 | `HeaderIcon` 现有 kind：new/workspace/settings/collapse/expand/sidebar-*/rename/archive/pin/unpin（**无 delete**，需加一个 SVG path） | `enkeep/client.js:850-877` |

**可行性结论**：三项都可行，改动仅在 `dsh-enkeep/client.js` 单文件，复用已注入的 `workspaces` 服务与既有弹窗/图标机制，不涉及 dsh 核心或 assistant。

---

## 3. 步骤清单

### 步骤 1｜工作区行删除按钮 + 确认弹窗

**① 做什么（功能）**
把工作区 tab 的每一行从单个 button 改为「选择按钮 + 行尾删除按钮」结构：
- 删除按钮在小图标按钮（20×20，复用 `data-enkeep-row-action` 视觉），点击弹确认框；
- 确认后调用 `get('workspaces').delete(w.workspaceId)`；
- 若删除的是当前 `selectedWorkspaceId`，删除成功后清空选中态（否则 `+A`/`+S` 拿失效 id）；
- 失败时显示错误提示（不静默吞异常）。

**② 用什么技术**
- `ActivityBar` 内新增 state：`confirmWorkspaceDelete`（`{ workspaceId, title }`）、`workspaceDeleteError`（string 或 null）；
- **删除必须走 prop proxy（不可在 ActivityBar 内直接调 `get`）**：`ActivityBar` 定义在 factory 顶层（L1566），而 `get` 是 `apply(ctx) → ctx.effect` 回调内的局部常量（L3194），作用域不可达——直接调用会 `ReferenceError`。照 `archiveSession` 既有模式，在 effect 内定义 `deleteWorkspace = async (workspaceId) => { const workspaces = get('workspaces'); if (!workspaces || typeof workspaces.delete !== 'function') throw new Error('workspaces.delete 服务不可用'); return workspaces.delete(workspaceId) }`，经 `inject()` + 渲染 props 传入 ActivityBar；
- 删除处理：`confirmDeleteWorkspace`：前置检查 `typeof deleteWorkspace === 'function'`，`busyRef` 防重入，`await deleteWorkspace(target.workspaceId)`，成功后 `setSelectedWorkspaceId(cur => cur === target.workspaceId ? null : cur)`，catch 设置 `workspaceDeleteError`（try 覆盖到调用，保证服务异常也有可见错误）；
- 确认弹窗：复用 `portalToBody` + `data-enkeep-modal-mask`，参照 `confirmArchive`（`client.js:2072-2078`）的按钮结构与样式类，文案「确定删除工作区「X」？仅从列表移除，文件夹与会话记录会保留。」；
- `HeaderIcon` 新增 `delete` kind（一个 trash SVG path，参照 L856-877 的 `h('svg', common, h('path',...))` 形态，无新依赖）；
- 点击删除按钮 `e.stopPropagation()`，避免触发行的选中；
- **早退守卫必须同步**：`client.js:1925` 的 `if (!hasItems && !hasAnyWorkspace && !lowerActive && !confirmArchive && !stopArchiveTarget && !archiveError && !renameTarget) return null` 需加入 `!confirmWorkspaceDelete && !workspaceDeleteError`——否则工作区全删空后触发的确认/错误弹窗会随整个 ActivityBar 一起消失；
- **错误提示复用现成 modal**：参照 `archiveError` 的错误弹窗（`client.js:2089-2095`，`data-enkeep-modal-error`），用 `portalToBody(workspaceDeleteError ? ...)` 展示，按钮「确定」清除 `workspaceDeleteError`。

**③ 完成什么（交付物）**
工作区行有删除入口；确认后调用官方 API；成功/失败都有反馈；选中态一致性保持。

**④ 验收什么 / 成功标准**
1. `node --check client.js` exit=0；
2. 源码断言：`deleteWorkspace` proxy（effect 作用域）含 `workspaces.delete(workspaceId)`；`ActivityBar` 函数体内**无裸 `get(` 调用**；proxy 经 inject + 渲染 props 传入；`confirmDeleteWorkspace` 成功后清 `selectedWorkspaceId`、catch 设置 `workspaceDeleteError`；
3. 删除按钮 onClick 有 `e.stopPropagation()`；确认弹窗引用 `confirmWorkspaceDelete`；
4. 真机：点删除 → 弹确认 → 取消则列表不变；确认后该工作区从列表消失且**磁盘目录仍在**（可复核）；
5. 删除当前选中工作区后，`+A`/`+S` 回到"无选中"行为（不传 workspaceId）；
6. 服务缺失 / API 抛错时有可见错误提示（复用 `data-enkeep-modal-error` 弹窗），无静默失败；
7. 边界：删掉最后一个工作区（此时 hasItems=0、hasAnyWorkspace=0）后，后续删除/错误弹窗仍正常显示（早退守卫含新 state）。

---

### 步骤 2｜两个按钮统一"不重排"显示机制（删除按钮 + 复制按钮）

**① 做什么（功能）**
把工作区删除按钮与"上一条指令"复制按钮都改为 `opacity` 方案：按钮**始终占固定空间**但透明，hover / focus-within 时显现。隐藏与显现都不改变相邻文字的排版位置。

**② 用什么技术**
- 新增 CSS（参照 `dsh-client-ui-chat/lib/client.js:5151`）：
  ```
  @media (hover:hover){
    [data-enkeep-reveal]{opacity:0;transition:opacity 80ms;}
    [data-enkeep-reveal-host]:hover [data-enkeep-reveal],
    [data-enkeep-reveal]:focus-within{opacity:1;}
  }
  ```
  （**hover 宿主用父容器** `[data-enkeep-reveal-host]`，鼠标移入整条/整行即显现——透明按钮自身无法被"看见"以定位鼠标，若用按钮自身 `:hover` 会造成可发现性退化；按钮容器带 `data-enkeep-reveal`；`focus-within` 保证键盘可达；`@media (hover:hover)` 规避触屏）
  **注意：不对 reveal 容器设 `pointer-events:none`**——否则 `:focus-within` 无法触发；透明按钮保持可交互。`@media (hover:hover)` 之外（触屏 / hover:none）不加 `opacity:0`，按钮始终可见
- **复制按钮**：把 `LASTPROMPT_CSS` 的 `[data-enkeep-lastprompt-copy]` 从 `display:none` 改为 `display:inline-flex` 固定尺寸（`min-width:58px`）+ `data-enkeep-reveal`；`[data-enkeep-lastprompt]:hover ... display:inline-flex` 规则删除；按钮固定占位后 flex 自动为文字分配恒定宽度，**无需额外 padding-right**（复审发现原 padding-right:64px 多余且与按钮实际宽度不匹配，已删）；bar 外层加 `data-enkeep-reveal-host`；
- **删除按钮**：工作区行改为外层容器 `[data-enkeep-activity-workspace-row]`（flex，带 `data-enkeep-reveal-host`），内含选择按钮（flex:1，承载 label/count）+ 行尾 actions 容器（固定宽度 + `data-enkeep-reveal`）；因 actions 容器始终占固定宽度，选择按钮的布局不随按钮显示变化；不另加行级 hover 背景（按钮自身已有 hover 背景，复审判定重复已删）；
- 不改动这两个按钮各自的 onClick/tooltip/复制逻辑（仅显示机制变化）。

**③ 完成什么（交付物）**
两个按钮隐藏/出现均零重排；键盘可达；触屏不误触。

**④ 验收什么 / 成功标准**
1. `node --check client.js` exit=0；
2. 源码断言：`LASTPROMPT_CSS` 中不再有 `[data-enkeep-lastprompt-copy]{...display:none...}` 与 `:hover ... display:inline-flex`；存在 `opacity:0` + `@media (hover:hover)` + `:focus-within` + `[data-enkeep-reveal-host]:hover`；按钮 `display:inline-flex; min-width:58px`；text 无 `padding-right`（固定占位由 flex 保证）；
3. 删除按钮容器有 `data-enkeep-reveal`；CSS 规则同时覆盖 `:hover` 与 `:focus-within`；
4. 真机（关键验收）：鼠标移到/移出"上一条指令"条，复制按钮出现/消失时，**指令文字的每一行字的位置不变**（无横向跳动、无重新截断）；工作区行同理；
5. 键盘 Tab 到按钮时可见（focus-within 生效）；触屏设备（hover:none）下按钮始终可见（不被隐藏）；
6. 复制功能仍可用（写入剪贴板、「已复制」反馈不变）；删除功能仍可用（步骤1）。

---

### 步骤 3｜打包安装与真机验收

**① 做什么（功能）**
从已实现的工作区打包安装 enkeep，真机验证上述两项与回归。

**② 用什么技术**
干净 worktree → `npm pack` → `dsh plugin --profile web remove/add` → GUI 实测 + 源码/安装态断言 + dump-config。

**③ 完成什么（交付物）**
tarball、安装记录、真机验收记录。

**④ 验收什么 / 成功标准**

| # | 场景 | 成功标准 |
|---|---|---|
| 1 | 工作区行删除 | 按钮 hover 显现不重排；确认/取消流程正确；删除后列表更新、目录保留 |
| 2 | 选中态 | 删除选中工作区后 `+A`/`+S` 回退到无选中行为 |
| 3 | 复制按钮 | hover/移出时文字排版零变化；复制功能正常 |
| 4 | 回归 | 对话 tab、工作区 tab 筛选/计数、`+A`/`+S` preset 与目录联动、下区外派均正常 |
| 5 | 环境 | GUI 200、0 PENDING/FAILED、`node --check` exit=0、无新增控制台报错 |

---

## 4. Gate（阶段门禁）

| Gate | 进入条件 | 通过标准 |
|---|---|---|
| G1（方案审核） | 本文档完成 | 方案审核显式"通过"后才实施 |
| G2（代码验收） | 步骤 1、2 完成 | 两步骤④全部满足，`node --check` 通过 |
| G3（真机验收） | 步骤 3 完成 | 5 项场景全部满足 |
| G4（终检） | G2、G3 通过 | 全面检查（遗漏/错误/重复/多余/越界/误删）显式通过 |

**任一 Gate 不通过 → 回退修复重验，不得跳级。**

---

## 5. 改动清单（精确边界）

| 文件 | 改动 | 规模 |
|---|---|---|
| `dsh-enkeep/client.js:167-175` | 新增 `[data-enkeep-reveal]` CSS + 工作区行外层容器 flex 布局（`[data-enkeep-activity-workspace-row]`，选择按钮 flex:1） | ~7 行 |
| `dsh-enkeep/client.js:279-307` | `LASTPROMPT_CSS`：复制按钮 display 方案 → opacity 方案 + text padding-right | ~8 行 |
| `dsh-enkeep/client.js:850-877` | `HeaderIcon` 新增 `delete` kind | ~1 行 |
| `dsh-enkeep/client.js:1584-1585` | 新增两个 state（确认/错误） | ~2 行 |
| `dsh-enkeep/client.js:1767-1800` | 新增 `removeWorkspace` + 确认/错误处理 | ~15 行 |
| `dsh-enkeep/client.js:1853-1866` | 工作区行改为「选择 + 行尾删除」结构 | ~12 行 |
| `dsh-enkeep/client.js:1925` | 早退守卫加入 `!confirmWorkspaceDelete && !workspaceDeleteError` | 1 行 |
| `dsh-enkeep/client.js:2072-2090` | 新增删除确认弹窗 + 错误弹窗（复用现有 modal 样式） | ~14 行 |
| `dsh-enkeep/client.js:3261` | effect 内新增 `deleteWorkspace` proxy（调用 `get('workspaces').delete`） | ~7 行 |
| `dsh-enkeep/client.js:3280,3291` | proxy 经 inject() + 渲染 props 传入 ActivityBar | 2 行 |
| 本方案文档 | 新增 | 1 文件 |

**冻结清单（零 diff 要求）**：dsh 核心 / 工作区服务、`dsh-assistant`、`+A`/`+S` 的 preset 与 workspaceId 联动、对话 tab 列表与行操作、工作区 tab 的筛选/计数、preset 定义、`cordis.patch.yml`、错误记录那一路（已搁置）。

---

## 6. 风险与边界

| # | 项 | 评估 / 对策 |
|---|---|---|
| 1 | 删错工作区 | 保留确认弹窗；文案明确"文件夹与会话记录保留" |
| 2 | 删除服务不可用 / 抛错 | 前置检查 `typeof workspaces.delete === 'function'`，catch 设置错误提示，不静默 |
| 3 | 删除选中工作区后残留失效 id | 成功后清 `selectedWorkspaceId` |
| 4 | opacity 方案下按钮透明但仍可点 | 透明按钮 `pointer-events` 需注意：hover 区域应落在按钮容器上（用 reveal 容器作 hover 宿主），避免透明按钮误拦截点击 |
| 5 | 固定宽度预留导致文字区变窄 | 一次性固定布局，位置恒定、不重排——正是用户目标 |
| 6 | 触屏无 hover | `@media (hover:hover)` 限定，触屏下按钮始终可见 |
| 7 | 键盘可达 | `:focus-within` 保证 Tab 聚焦时显现 |

---

## 7. 红线自检

- [x] 只规划步骤 / 内容 / 技术 / 验收，**无时间估算**
- [x] 不改框架、不改 dsh 核心 / 工作区服务 / preset / assistant
- [x] 不改业务流 / 数据流 / 模块职责（仍由 enkeep 做 UI，dsh 服务做删除）
- [x] 不动 `+A`/`+S` 联动与对话 tab 逻辑
- [x] 不动错误记录那一路（已搁置）
- [x] 不含提交 / 推送 / 打包 / 发布 / 重启动作（实施须另行授权）

---

## 8. 审核结论（方案审核）

- **verdict**：**修复后通过** → 4 处方案修正 + 4 处终检修正 + 1 处 Critical 作用域修正已落实，当前文档**通过**
- **理由**：
  1. 三项需求与拍板决策逐条对应（删除 API/确认弹窗/选中态清理；opacity 不重排机制；复制按钮同机制），无时间估算；
  2. 证据链完整并复核：`workspaces.delete(workspaceId)` 调用链、确认弹窗、既有 modal/copy 渲染点、dsh 聊天区 opacity 约定均定位到 file:line；
  3. 用户核心诉求"隐藏/显示都不改变文字排版"通过 opacity + 固定宽度方案覆盖，且不照搬会占位的 `display:none → inline-flex`；
  4. 冻结清单明确（不动 dsh 核心/工作区服务/assistant/+A/+S 联动/对话 tab/错误记录那一路），红线自检全过。
- **审核中发现并修复的问题**：
  1. 改动清单漏了"工作区行外层容器 flex 布局 CSS"——已补入（步骤2技术与改动清单同步）；
  2. opacity 方案的 `pointer-events` 处理未明确——已写明"不对 reveal 容器设 `pointer-events:none`，否则 `:hover` 永不触发"，并明确触屏下始终可见；
  3. **早退守卫漏新 state**：`client.js:1925` 的早退条件未含 `confirmWorkspaceDelete` / `workspaceDeleteError`，工作区删空后弹窗会随 ActivityBar 一起消失——已补入守卫、改动清单与边界验收；
  4. **错误提示展示位不明**：方案只说"显示错误提示"未指明机制——已明确复用 `archiveError` 同款 `data-enkeep-modal-error` 弹窗（消除重复设计）；
  5. **终检修正（实施后 code-review 发现）**：① reveal 宿主改为父容器（按钮自身 `:hover` 有可发现性退化）；② 删除多余的 `padding-right:64px`（按钮固定占位已由 flex 保证零重排，额外 padding 白白缩窄文字）；③ CSS 注释说明与对话行 display:none 约定的权衡；④ 删除重复的行 hover 背景。文档与代码已同步。
  6. **二次终检 Critical 修正**：删除处理在 ActivityBar（factory 顶层 L1566）内直接调用 `get('workspaces')`，而 `get` 定义于 `apply(ctx) → ctx.effect` 回调（L3194）内——作用域不可达，点击确认必抛 `ReferenceError`（且在 try 外，连错误弹窗都不出现）。改为照 `archiveSession` 既有模式的 prop proxy：effect 内定义 `deleteWorkspace`，经 inject + 渲染 props 传入。已加源码断言（ActivityBar 内无裸 `get(`）。`node --check` 无法捕获此类作用域错误，故以显式作用域审查补上。
- **未决项**：无（保留确认弹窗、opacity 方案、delete 图标 kind 均为已确认/建议默认）。
- **未覆盖范围**：真机"文字排版零变化"需在步骤3用鼠标 hover/移出实测；enkeep 无自动化测试套件，以源码断言 + 安装态校验替代。
- **审核方式**：独立逐段复核本文档 + 复核 file:line 证据 + 检查需求-步骤-验收覆盖关系，未默认通过。
