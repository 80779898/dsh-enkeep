# dsh-enkeep 活动列表覆盖官方左侧栏（只移植两个按钮，支持双模式切换）—— 开发计划

> ⚠️ **部分内容已失效（0.2.2 起）**：文中涉及 `+A` 助手对话 / 外派子树的部分随
> `dsh-assistant` 体系移除。左栏覆盖与双模式切换本身仍然有效。现行规格见
> `docs/DETAIL.md`。

> 依据：用户指令「自建左侧栏（ds-bot 路线）我们照抄整个，但是要把官方的那个最下面更多里的设置按钮放到我们自己的侧边栏上面；还有侧边栏的那个最上面的收窄和显宽的按钮也留着」+ 修正「我要覆盖，只是这两个按钮移植到我们自己的侧边栏上」+ 修正「面板行这个不要」+ 修正「照抄 dsh-bot 那种可以和官方切换的模式，我们界面只放我们想放自己的东西」。
> 本计划只规划步骤与内容（功能 + 技术 + 完成物 + 验收标准），**不规划时间**。

---

## 0. 范围

### 0.1 需求拆解（已定稿）

| # | 需求 | 落地位置 |
|---|---|---|
| R1 | **覆盖**官方左侧栏：官方品牌行、面板行、工作区浏览器、页脚动作都不再出现在左列 | Step 1 |
| R2 | 只移植两个按钮：**官方设置入口**（含设置弹窗）与**收窄/显宽** | Step 1 / Step 2 / Step 4 |
| R3 | 我们自己的活动列表成为左栏主体 | Step 3 |
| R4 | 照抄 ds-bot 自有左列的**标题行与收窄 rail 交互**；栏宽默认沿用宿主轨道（形态 2 才抄 ds-bot 固定列） | Step 1 / Step 5（+ Step 9 可选） |
| R5 | 原浮动窗下线，无残留 | Step 6 |
| R6 | 面板行（`sidebar.panellist`）**不要** | Step 1（不声明该座） |
| R7 | 照抄 ds-bot 的**双模式切换**：Enkeep 模式（我们的左栏）/ 官方模式（官方左栏），可随时切换且持久化 | Step 1 / Step 6 / Step 7 |

> R7 新增的「官方侧栏 / Enkeep 侧栏」按钮是**我们自己的模式控制件**，不是第三个「从官方移植的按钮」；R2 的「只移植两个按钮」仍然成立。

### 0.2 覆盖 + 双模式的落地方式（关键）

**不是**用 `z-index` 盖一层，而是**抢占 `sidebar` 单座**：`sidebar` 是 single 座位，同一时刻只有一个占用者（[ui-sidebar/lib/client.js:487](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar\lib\client.js#L487-L520)）。Enkeep 模式下我们抢占后：

- 官方 `SidebarRoot` **根本不挂载** → 官方左栏内容彻底不存在，没有「隐藏但仍在」的重复可访问树、没有层级冲突、没有 z-index 战争。
- 官方侧栏的几何（264–420 拖宽、56 rail、折叠动画、宽度偏好）**照旧由宿主提供**，我们不需要测量、不需要 margin 让位、不需要固定列。
- 切到官方模式 / 卸载 / 禁用 → 我们的注册回收 → 官方侧栏自动回来。

**双模式**照抄 ds-bot 的 `surface` 机制（§2.7）：模式状态持久化，切换时**整体挂载/撤收我们这一组注册**，官方界面自动接管。这比 ds-bot 的「固定列 + 盖住 + 中栏 margin 让位」路线少一整层补偿逻辑，同时保留「随时回到官方」的退路。

### 0.3 非目标

- 不改宿主源码、不关任何官方插件（**不关 `ui-settings-general`**，ds-bot 关掉它自建设置壳，我们不跟）。
- 不重写官方设置弹窗（R2 用官方座位原样渲染）。
- 不重写官方工作区浏览器（它随覆盖一起不再出现）。
- 默认不做 drawer（抽屉）态；仅在 D-2 选「形态 2」时按 Step 9 移植 ds-bot 那套。

### 0.4 明确「不动」清单（防止误删）

以下功能**与左栏覆盖无关，一律不改、不删**：

| 保留项 | 现状位置 |
|---|---|
| 中栏 enkeep 设置面板（`main` key=`enkeep`）与 `plugins.detail.actions` 的「打开 Enkeep」按钮 | [client.js:3469-3516](client.js#L3469-L3516) |
| 官方设置弹窗中的 enkeep 分区（`settings.section`, id=`enkeep`） | [client.js:3697](client.js#L3697-L3703) |
| 聊天宽度 `WIDE_CSS`、composer 发送方式双按钮、常用词、快捷提示词 | [client.js:60](client.js#L60-L80) / [3713](client.js#L3713) |
| `conversation.input.dock` 的 last-prompt 条、顶部派生任务 chip | [client.js:3628](client.js#L3628-L3635) / [3655](client.js#L3655) |
| git 面板分隔拖动、行操作服务（`uiWorkspace` / `sessions` / `workspaces`） | [client.js:648](client.js#L648-L744) / [3565](client.js#L3565-L3607) |
| 置顶持久化（DSH 目录）、会话分组与状态计算 | 现有存储层，不动 |
| `state.js`、Host RPC 路由（`/dsh-enkeep/state` 等） | 与左栏无关，不动 |
| `conversation.input.dock` 的 last-prompt 注册与 `LASTPROMPT_STYLE_ID` 样式 | 与浮层 effect 同处一个 `ctx.effect`，删除时只摘 `stopOverlay`，保留 `stopDock` |

---

## 1. 决策点（需确认项）

| 编号 | 决策 | 默认 | 说明 |
|---|---|---|---|
| ~~D-1~~ | ~~面板行去留~~ | **已定：不要**（R6，不声明 `sidebar.panellist`） | 连带影响见 §2.6 |
| D-2 | 列宽形态 | **形态 1：占用宿主轨道（264–420，原生拖拽；收窄 56）** | 形态 2（ds-bot 固定列 + margin 让位 + 自持宽度）只在需要「>420 宽」或「抽屉」时才做（Step 9） |
| D-3 | 双模式默认 | **Enkeep 模式**（我们的左栏） | 官方模式为可切换退路；若默认官方模式，多数用户看不到新界面 |
| D-4 | 模式状态存储 | **沿用我们现成的 volatile Config**（`sidebarMode`） | ds-bot 用 `localStorage('ds-bot:surface')`；我们所有开关已走 configForms，避免双份状态。切换机制抄 ds-bot，存储用我们自己的 |
| D-5 | 桌面壳（Windows 标题栏 / macOS leading） | **Web 优先；Step 8 不阻塞** | 当前 GUI 是 Web |
| D-6 | 旧浮动窗 | **直接下线，不保留双形态** | 保留双形态＝长期维护两套布局 |

---

## 2. 技术依据（已实测）

### 2.1 座位契约

`sidebar` 为一个 **single + scope root** 座位，官方占用者声明了 7 个子座。本计划只声明 **1 个**（`sidebar.settings`），其余全部不声明：

| 子座 | 本计划 | 说明 |
|---|---|---|
| `sidebar.brand.mark` | 不声明 | 官方品牌不进我们的栏，由我们的标题承担 |
| `sidebar.brand.name` | 不声明 | 同上 |
| `sidebar.toggle.badge` | 不声明 | 官方收窄键角标；我们自己的收窄按钮不需要 |
| `sidebar.panellist` | **不声明** | R6：面板行不要 |
| `sidebar.workspaces` | 不声明 | 工作区浏览器随覆盖消失，会话浏览由我们的列表承担 |
| `sidebar.settings` | **声明并渲染** | ← 这就是「官方设置按钮」的唯一移植点 |
| `sidebar.footer.action` | 不声明 | 官方/第三方页脚动作不进我们的栏 |

占用者会收到 `{ collapsed, width }`（[dsh-client-ui-layout/lib/client.js:300](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-layout\lib\client.js#L300-L304)），收起时 `width = 56`（Web）/`0`（macOS、Windows 标题栏模式）。

**关键**：`children` 里没写的座位就不会被声明，官方/第三方对这些座位的注册自然不触发（`slots.inject` 等不到声明）——这就是「覆盖」的实现机制，不需要隐藏、不需要删除别人的代码。

### 2.2 抢占规则

single 座位只有一个赢家，**priority 数值越小越优先**（官方 `freePriority` 注释：「starts far below the -10 that plugins commonly use and goes below whatever already holds the cell」，[ds-bot/client.js:68333](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68333-L68339)）。抄它并对本场景（`sidebar` 无 key/id）做简化：

```js
function freePriority(entries, priority) {
  const taken = entries.map(e => (e.options?.priority ?? 0) - 1)
  return Math.min(priority, ...taken)
}
// 注册：priority: freePriority(ctx.slots.entries('sidebar'), -100)
```

`ctx.slots.entries(key)` 是 renderer 的公开 API（[registry.d.ts:164](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-renderer\lib\types\client\registry.d.ts#L164)），`entriesOfSlot` 亦存在（同文件 :174）。**先 dispose 再计算再注册**（HMR/开关往返时避免把自己的旧条目算进去）。

### 2.3 官方设置按钮为什么能「原样移植」

`sidebar.settings` 的官方占用者是 `ui-settings-general` 的 `SettingsRoot`（[ui-settings-general/lib/client.js:1180](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-general\lib\client.js#L1180-L1250)）。它的组件契约只要 `{ wide }` + 自己的 store/inject（[SettingsRoot.d.ts](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-general\lib\types\client\SettingsRoot.d.ts)、[shell-contract.d.ts](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-general\lib\types\client\shell-contract.d.ts)），**不依赖官方 SidebarRoot 的私有 props**，所以移到我们的容器里能正常工作。

它的设置弹窗是 `createPortal` 到 body（[ui-settings-general/lib/client.js:280](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-general\lib\client.js#L280)），所以放在 264px 的列里不会被裁剪；但仍**不要**在我们的列根节点上写 `overflow:hidden`（见 Step 4）。

所以我们只要在自己的 `children` 中声明 `sidebar.settings` 并在自己 footer 里 `renderSlot('sidebar.settings', { wide })`，**官方设置按钮、官方设置弹窗、`settings.open` 快捷键、`settings.launcher`（「更多」区）全部原样回来**，官方 UI 一行不复制。

### 2.4 收窄/显宽为什么等于「移植」

官方收窄键最终只做一件事：`ctx.layout.toggleSidebar()`（[ui-sidebar/lib/client.js:487-520](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar\lib\client.js#L487-L520) 的 `injectProps.toggleSidebar`）。我们画自己的按钮，调同一个 API，图标/aria/快捷键提示与官方一致，宿主 56px rail 与折叠动画全由 AppFrame 负责 → 行为完全等价。

### 2.5 几何来源（我们不用管）

- 列宽：宿主 `computeColumns` + AppFrame 内联 `grid-template-columns`；
- 拖宽：AppFrame 的 `DragHandle`（我们不占 sidebarCol 以外的东西，手柄照旧）；
- 收窄：`ctx.layout.toggleSidebar()`；`ILayout` 无 `setSidebar`（[service.d.ts](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-layout\lib\types\client\service.d.ts)）；
- 宿主行为：收窄会遗忘拖拽宽度、展开回默认 280px（[stores.d.ts](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-layout\lib\types\client\stores.d.ts)）。形态 1 接受；要「记住宽度」＝形态 2（Step 9）。

### 2.6 覆盖 + 不要面板行的连带影响（审核后新增，必须知情）

| 影响 | 证据 | 补救 / 接受 |
|---|---|---|
| **插件管理主面板**（`main` key=`plugins`）失去侧栏入口 | 唯一入口是 `sidebar.panellist` 的 `plugins` 行（[plugin-manager/lib/client.js:4477](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-plugin-manager\lib\client.js#L4477)） | **可接受**：官方设置弹窗里仍有完整插件页（`settings.section`，[settings-plugins/lib/client.js:201](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-plugins\lib\client.js#L201)，页内 `settings.plugins.tab` 由 [plugin-inventory/lib/client.js:757](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-settings-plugin-inventory\lib\client.js#L757) 提供）；`pluginNavigation.openBundle` 仍可 `selectPanel('plugins')` |
| **定时任务管理主面板**（`main` key=`schedules`）失去侧栏入口 | 唯一入口是 `panellist` 的 `schedules` 行（[schedule/lib/client.js:7484](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-schedule\lib\client.js#L7484)） | **已知功能损失，需你确认接受**。逐会话任务入口仍在会话头 `conversation.session.header.utilities`（[client.js:7509](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-schedule\lib\client.js#L7509)）；ds-bot 账号菜单也有「Scheduled tasks → selectPanel('schedules')」（[ds-bot/client.js:50930](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L50930)）。如果两处都不用，任务总览页就打不开 |
| 会话行上的**定时任务标记**消失 | `sidebar.session.row.leading` / `.hover` 是 `sidebar.workspaces` 的子座（[schedule/lib/client.js:7528](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-schedule\lib\client.js#L7528)），我们不声明该座 | **接受**；若之后需要，可在我们的 ActivityList 行里显式渲染这些座（额外工作，非本轮） |
| macOS 收起态出现**两个展开入口** | `shell.leading` 是 ui-sidebar 单独注册（[ui-sidebar/lib/client.js:522](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar\lib\client.js#L522)），抢占 `sidebar` 不会让它消失 | Step 8 处理：macOS 下我们的收窄按钮让位给 `shell.leading`（隐藏我们的，或并排不重叠） |
| ds-bot 处于 Bot 面时，底部设置入口形态变成它的账号菜单 | ds-bot shadow `settings.launcher`（AccountLauncher，内含「Settings → openSettings('overview')」） | 两者都打开同一个官方设置弹窗，功能等价；视觉差异记入验收记录。切到官方模式可回退；但 ds-bot Bot 面仍会画它自己的固定左列，需把它也切到 Agent 模式（见 §2.7） |
| `showLauncher` 配置变成死开关 | 它现在只控制我们自己的 `sidebar.panellist` 行（[client.js:3483](client.js#L3483-L3496)） | **必须删除**：从 `index.js` Config/诊断日志、`client.js` 设置页「显示侧栏按钮」复选框一并移除（Step 6）；不要留一个点了没反应的开关 |

> 若你确认「定时任务总览页必须可达」，有两个退路：① 切到**官方模式**即可恢复面板行（本次新增的双模式自带的补救，无需额外开发）；② 在我们的列底部加一个我们自己的按钮调 `layout.selectPanel('schedules')`（超出「只移植两个按钮」范围，需另行确认）。默认用 ①。

### 2.7 照抄 ds-bot 的双模式切换机制（新增，R7）

**ds-bot 现成实现**（可直接抄结构）：

| 零件 | 出处 | 作用 |
|---|---|---|
| `readMode` / `writeMode` + `STORAGE.surface` | [ds-bot/client.js:68340](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68340-L68350) | 持久化 `bot` / `agent` 模式 |
| `groupsFor({mode, plain})` | [ds-bot/client.js:68272](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68272-L68274) | 纯函数：模式 → 该挂载哪些注册组 |
| `surfaceGroups(install, {onError})` | [ds-bot/client.js:68285](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68285-L68332) | `reconcile` / `withdraw` / `remount` / `dispose`，整组注册的安装与撤收 |
| `surface.subscribe(reconcile)` | [ds-bot/src/client/index.js:1856](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\src\client\index.js#L1856) | 模式变化即重算挂载 |
| 切换入口（列内按钮、账号菜单、设置页、快捷键 `switch-surface`） | [ds-bot/client.js:50133](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L50133) / [50933](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L50933) / [63875](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L63875) / [74313](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L74313) | 多处可切回官方 |

**我们的简化版（只抄机制，不抄多余复杂度）**：

- 模式：`sidebarMode = 'enkeep' | 'official'`，**持久化用我们现成的 volatile Config**（D-4），不引入第二个 `localStorage` 状态源。
- 组：只有一组 `sidebar`（ds-bot 有 `shell` + `conversation` 两组，我们不需要会话皮肤，也不改 conversation）。
  ```js
  const groupsFor = mode => ({ sidebar: mode === 'enkeep' })
  const surfaceGroups = { reconcile, withdraw, dispose } // 抄 ds-bot，去掉 remount/verifySidebar（单座用不上）
  ```
- `reconcile()`：撤收顺序与 ds-bot 一致（先撤后装），`withdraw` 走 `ctx.effect` 返回的 disposer；安装失败即回滚并保留官方侧栏。
- 切换入口：① 我们列头部的「官方侧栏」按钮（Enkeep 模式）；② 官方设置弹窗 enkeep 分区里的模式开关（**两种模式都能用**，是官方模式下的返程入口）；③ 可选快捷键 `enkeep.sidebar.switch`，**不占用 ds-bot 的 `Ctrl+Shift+M`**。
- 与 ds-bot 同启：ds-bot Bot 面会画自己的 `.bt-leftcol` 固定列并强制宿主侧栏折叠；这时要么把 ds-bot 切到 Agent 模式（它的 `Ctrl+Shift+M`），要么把我们把模式切到官方——两者独立，互不调用。

**为什么这比「只有一个 `leftColumn` 开关」更好**：
- 用户有可见、可逆的退路：列头按钮一键切官方，不必禁用插件或改 `cordis.patch.yml`；设置页里也有同一开关作为官方模式下的返程入口。
- 官方模式回归即是 §2.6 所有连带影响（面板行、定时任务总览页、会话行标记）的即时补救。
- 机制是现成的，抄 `groupsFor` + `surfaceGroups` 约 50 行，比自己发明状态机风险低。

**代价（需在验收里覆盖）**：两种模式都要跑 §5 矩阵，切换往返要测重复注册/泄漏；默认模式为 Enkeep（D-3），否则多数用户看不到新界面。

---

## 3. 目标结构

```
AppFrame(root)                          ← 宿主，不动
└─ sidebarCol (264–420 / 收起 56)
   └─ slots: 'sidebar'                  ← 【我们独占】EnkeepSidebarRoot
      ├─ 标题行：自己的标题（默认「对话」）+ 收窄/显宽按钮   ← R2 移植②
      │            + 「官方侧栏」切换按钮                    ← R7 模式切换
      ├─ 新建会话：+A / +S（沿用现有动作）
      ├─ 中部：ActivityList（对话 / 工作区 tab、状态点、行操作）  ← R3
      ├─ 外派下区：DispatchPanel（助手模式下）
      └─ 底部：renderSlot('sidebar.settings', { wide })          ← R2 移植①（官方设置按钮 + 弹窗）
```

> 官方品牌行、面板行、工作区浏览器、页脚动作**不出现**——不是被盖住，是没被声明，等于不存在。
> 会话行的定时任务标记也不出现（见 §2.6）。

数据流不变：`useSessions / useSessionStatus / useWorkspaces` 由渲染器注入；动作走 `ctx.get('uiWorkspace' | 'sessions' | 'workspaces' | 'layout')` 惰性解析；配置走 `ctx.configForms.get('enkeep')`。

---

## 4. 开发步骤

> 每步以「上一步验收全绿」为前置；每步可独立回退（未特别说明时＝注释掉本步注册）。

### 变更面（严格限定）

| 文件 | 变更 |
|---|---|
| `client.js` | 新增左栏占用者、双模式状态机与列内列表；删除浮动窗注册、浮层定位/拖拽、自带隐藏侧栏逻辑、`showLauncher` 复选框与 panellist 注册；文件头注释（:11）同步 |
| `index.js` | `Config` **新增** `sidebarMode: Schema.union(['enkeep','official']).default('enkeep').volatile()`；**删除** `showLauncher`（已死）；诊断日志同步 |
| `cordis.patch.yml` | 删 `showLauncher: true`，加 `sidebarMode: enkeep`（配置层默认值必须跟上 schema） |
| `locale/zh.json`、`locale/en.json` | 插件描述从「侧栏入口按钮」改为「可切换的 Enkeep 左栏」 |
| `docs/DETAIL.md` | 用户可见功能说明同步（移除 sidebar launcher、补双模式） |
| `package.json` | **不改**；`dsh.client.immediately: true` 与现有 inject 保持 |

> 历史方案文档（`DEV-PLAN.md` / `UI-PLAN.md` / `ACTIVITY-BAR-PLAN.md` 等）保留原样，不作为「全仓 0 引用」的验收对象；见 6.2 的限定。

---

### Step 0 — 决策落定与基线快照（非开发步）

**功能**
- 确认 D-2～D-6（含默认模式）；确认接受 §2.6 的定时任务总览页影响（现在可通过切换官方模式补救）；采集改造前基线。

**技术**
- 基线：当前左栏截图（宽 / 56 rail）、`sidebar` 子座实际呈现、官方设置弹窗打开方式与 `settings.open` 快捷键、`localStorage` 中 `dsh.enkeep.*` 键清单、「定时任务总览页」当前可达路径。
- 先把 §5 回归矩阵空跑一遍，记录既有失败项（不把历史问题算成本次回归）。

**完成物**：基线记录（截图 + DOM 断言 + 键清单）。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 0.1 | 决策 | D-2～D-6 均有明确选择（或确认默认）；§2.6 影响已确认接受，且知悉官方模式可即时恢复面板行 |
| 0.2 | 基线 | 基线材料归档，可复现 |
| 0.3 | 矩阵基线 | §5 每条记录「改造前：通过/失败/不适用」 |

**回滚**：无（只读）。

---

### Step 1 — 抢占 `sidebar` 单座，建立一个「空壳左栏」

**功能**
- 让官方左栏整体退场，换上我们的空壳：标题行 + 收窄按钮 + 占满剩余高度的空白中部 + 底部官方设置行。
- 本步**不含**我们的会话列表（Step 3 再灌内容），目的是先单独验收「覆盖」与两个按钮的移植是否成立。

**技术**
- 注册（照抄官方注册样板的结构）：
  ```js
  const stop = ctx.slots.inject('sidebar', () => ctx.slots.register({
    name: 'sidebar',
    priority: freePriority(ctx.slots.entries('sidebar'), -100),
    children: {
      'sidebar.settings': { kind: 'single', scope: 'root' },   // R2① 唯一声明的官方子座
    },
    // 必须包含 Step 3 用到的全部动作，不能只放 toggleSidebar（照抄当前
    // shell.overlay 的 inject 清单，去掉浮层专属项）。
    inject: () => ({
      toggleSidebar: () => ctx.layout.toggleSidebar(),
      openSession, newSession, addWorkspace,
      openSettings, pinSession, unpinSession,
      archiveSession, renameSession, deleteWorkspace,
    }),
  }, EnkeepSidebarRoot))
  ```

  动作实现已从旧 `shell.overlay` effect 中抽成同名局部函数（或移到共享作用域），逻辑保持原样；`useSessions / useSessionStatus / useWorkspaces / renderSlot` 仍由渲染器全局注入，不需要在这里重复声明。
- 组件签名：`({ collapsed, width, renderSlot, usePanelInfo, ...injected })`，`wide = !collapsed`；根节点带 `data-enkeep-sidebar` 标记。**不写 `overflow:hidden`**（官方设置弹窗 portal 到 body，但列内其它 popover 需要溢出空间）。
- 注册受**双模式状态机**控制（§2.7）：`groupsFor(sidebarMode) => ({ sidebar: mode === 'enkeep' })`；`form.subscribe` 驱动 `surface.reconcile()`，**先 dispose 再计算 `freePriority` 再注册**；切到 `official` 即撤收我们的注册、官方左栏自动回来。
- 模式状态存 `Config.sidebarMode`（D-4），不引入额外 `localStorage`；`surface` 初值由当前配置读取，`set(mode)` 写回配置并通知重算。
- 样式：只用宿主 token（`--dsw-alias-*`、`--dsh-sidebar-inline-padding`、`--dsh-frame-top-clearance`），独立 `data-plugin-css` 标记。

**完成物**：左栏容器组件 + 样式表 + 注册逻辑。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 1.1 | 语法 | `node --check client.js` 退出码 0 |
| 1.2 | 覆盖成立 | 页面只有一个左栏（我们的）；官方品牌行、面板行、工作区浏览器、页脚动作**均不出现**；无重复可访问树 |
| 1.3 | 几何继承 | 拖分隔条可改宽 264–420；`sidebar.left.toggle` 收窄为 56、展开恢复；折叠动画正常 |
| 1.4 | 设置按钮存活 | 底部显示官方设置按钮，点击打开官方设置弹窗；`settings.open` 快捷键可用；无被裁剪 |
| 1.5 | 模式切换 | Config `sidebarMode='official'` 即时回官方左栏（无需重启），再切 `enkeep` 恢复我们的左栏；往返 ×2 无重复注册 |
| 1.6 | 卸载回滚 | 禁用插件后官方左栏完整回归，无残留 DOM/样式/observer |
| 1.7 | 无闪烁 | 一次刷新内不出现「官方左栏 → 我们的左栏」的可见抖动（可记录可接受的一次性闪烁） |
| 1.8 | 服务不受影响 | 覆盖后 `ctx.get('uiWorkspace')`（`openSession`/`pinSession`/`archiveSession`）、`workspaces`、`sessions` 服务仍可用（仅座位不渲染，不等于插件不加载） |
| 1.9 | 动作注入完整 | 左栏 `inject` 含 Step 3 用到的全部动作；逐步点击不出现 `undefined is not a function` |

**回滚**：注释 Step 1 注册（本步不删任何旧代码）。

---

### Step 2 — 标题行与收窄/显宽按钮

**功能**
- 顶部行：我们自己的标题（默认「对话」，可在设置里改名）+ 收窄/显宽按钮 + **「官方侧栏」模式切换按钮**（R7）；不加官方品牌、不加官方 badge。

**技术**
- 收窄/显宽：单击一律 `ctx.layout.toggleSidebar()`；图标/文案随 `wide` 切换；`aria-label`、`title` 文案与官方一致。
- 快捷键提示为**可选增强**：`ctx.get('shortcuts')` 可取到时，从其 `catalog.getSnapshot()` 找 `sidebar.left.toggle` 填 `aria-keyshortcuts` / tooltip；取不到就省略键帽提示（不注册新依赖、不改 `package.json`）。宿主快捷键由宿主处理，不重复注册。
- 模式切换按钮：点击 `setSidebarMode('official')` → `surface.reconcile()` 撤收左栏注册 → 官方侧栏回归；放在标题行右侧，图标用「退出/切换」语义，带 tooltip「切换到官方侧栏」。
- 纯正常流布局，无 `position:fixed/absolute`。

**完成物**：标题行与按钮样式、图标映射。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 2.1 | 收窄/显宽 | 点击在宽态 ⇄ 56 rail 间切换，图标与 aria 随态变化，键盘可聚焦 |
| 2.2 | 提示一致 | tooltip 显示「收窄侧边栏 / 展开侧边栏」；`shortcuts` 服务可用时键帽与官方一致，不可用时无键帽但不报错 |
| 2.3 | 语义正确 | `aria-expanded` / `aria-label` 与状态一致；无嵌套 button |
| 2.4 | 无溢出 | 264 / 280 / 420 三种宽度下标题与按钮不换行、不截断 |
| 2.5 | 模式按钮 | 点击「官方侧栏」后我们的左栏整体撤收、官方左栏完整呈现；无残留 DOM/样式；tooltip/aria 清晰 |

---

### Step 3 — 中部灌入我们的活动列表

**功能**
- 原有三块内容（头部 tab + 计数 + 动作、会话/工作区列表、外派下区）搬进中部并占满剩余高度。
- 去掉浮层语义：不再 `position:absolute`、不再拖动、不再双击复位、不再读写 `dsh.enkeep.activity.pos.v1`。

**技术**
- `ActivityBar` → 拆出 `ActivityList`（纯内容、无定位），复用其数据/动作逻辑（分组、状态点、置顶、行操作、`+A/+S`、新建工作区、打开 enkeep 设置、`DispatchPanel`）。
- 中部 `flex:1;min-height:0;overflow:auto`，列表自身滚动；`overscroll-behavior:contain`。
- 行操作仍走 `uiWorkspace.pinSession/unpinSession/archiveSession`、`sessions.using(...).rename`、`workspaces.delete`；打开会话仍走 `uiWorkspace.openSession`。
- 空态：不再整块 `return null`（左栏不能凭空消失）。
- 两处「设置」职责不同：列内动作按钮打开 **enkeep 设置面板**（`layout.selectPanel('enkeep')`），底部官方行打开 **官方设置弹窗**；图标与文案必须能区分。
- **不渲染** `sidebar.session.row.leading/hover`（§2.6 已确认），不要在 ActivityList 里创建这些座位的声明。

**完成物**：`ActivityList` 组件 + 并入左栏样式。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 3.1 | 内容等价 | 对话/工作区双 tab、计数、状态点（ongoing/awaiting/unread/idle）、置顶标记全部显示 |
| 3.2 | 交互等价 | 打开会话、置顶/取消、重命名、归档、删除工作区、+A/+S、新建工作区、打开 enkeep 设置全部可用 |
| 3.3 | 外派下区 | 助手模式会话下显示外派列表、数量、当前标记、自动刷新 |
| 3.4 | 滚动 | 只有中部滚动；标题行/底部固定；无整页滚动条 |
| 3.5 | 空态 | 无会话/无工作区时显示空态，左栏结构仍在 |
| 3.6 | 无定位残留 | 中部节点无 `position:absolute/fixed`、无 drag 事件、不再写 `activity.pos` |
| 3.7 | 双设置入口 | 列内按钮开 enkeep 面板、底部官方行开官方弹窗，互不误触 |
| 3.8 | 不动项 | §0.4 清单中的功能逐项仍可用（尤其官方设置弹窗里的 enkeep 分区与中栏 enkeep 面板） |

---

### Step 4 — 底部官方设置行的位置与形态

**功能**
- 官方设置行固定在列底（不随列表滚动）；宽态是「图标 + 文案 + 快捷键」形态，rail 态是图标形态。
- 第三方注册了 `settings.launcher` 时与官方设置键同区呈现（ds-bot Bot 面形态差异见 §2.6）。

**技术**
- 结构：`footer { flex:none }` 包 `renderSlot('sidebar.settings', { wide })`，传 `wide = !collapsed` 让官方自己处理 rail 形态。
- 列根节点**不加** `overflow:hidden`；footer 自身也不加，保证 popover/弹窗不被裁剪。
- 若需要分隔线/内边距，只加在我们的容器上，不改官方节点样式。

**完成物**：底部区域布局与间距。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 4.1 | 固定 | 列表滚动时底部设置行不动、不被遮挡 |
| 4.2 | 弹窗 | 点击打开官方设置弹窗；Esc/关闭按钮正常；弹窗内分区导航可用（含 enkeep 分区） |
| 4.3 | 快捷键 | `settings.open`（Web：`Ctrl/Cmd+Alt+,`）打开同一弹窗 |
| 4.4 | launcher 共存 | 有 `settings.launcher` 注册时该区不重叠、不吞点击；ds-bot 同启时功能等价（都打开官方弹窗） |
| 4.5 | rail | 56px 下只显示图标形态，可点、有 tooltip/aria |

---

### Step 5 — 收窄态（rail）适配

**功能**
- `collapsed: true`（56px）：标题行收成图标、收窄键变展开键、新建会话变图标、前 N 条会话（状态点 + 圆标 + tooltip）、官方设置图标。

**技术**
- `wide = !collapsed` 单一开关驱动全部子块；rail 下隐藏 hover 才出现的行操作，tooltip 承载语义。
- 官方子座按契约传参：`sidebar.settings` → `{ wide }`（`size`/`active` 是 panellist 的，本计划不声明该座）。

**完成物**：rail 渲染分支与样式。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 5.1 | 不溢出 | 56px 内不换行、不横向滚动 |
| 5.2 | 可点可达 | 每个 rail 项点击目标 ≥ 可视尺寸，tooltip 显示完整名称 |
| 5.3 | 官方一致 | 官方设置在 rail 下形态与官方左侧栏一致 |
| 5.4 | 往返 | 展开→收窄→展开后选中态/滚动位置不回退成错误值 |

---

### Step 6 — 旧浮动窗下线与死配置清理

**功能**
- 移除 `shell.overlay` 的 `dsh-enkeep.activity-bar` 注册与全部浮层专属逻辑。
- 删除已死的 `showLauncher` 配置与 UI（§2.6）。
- 在官方设置弹窗的 **enkeep 分区**加模式开关（`sidebarMode`），作为官方模式下的返程入口；不动 `settings.section` 注册本身。

**技术**
- 删除：`shell.overlay` 注册块**仅 `stopOverlay` 那一段**（[client.js:3608-3627](client.js#L3608-L3627)）、`ACTIVITY_CSS` 中浮层定位（`position:absolute` / `right:` / `left:` / `translate`）与拖拽（`data-dragging`、`cursor:move`）规则、`ACTIVITY_POS_KEY` 读写与 `resetPos`；列内列表统一改用新标记 `data-enkeep-activity-list`，不复用 `data-enkeep-activity-bar`。
- **同一 `ctx.effect` 内的 `conversation.input.dock` last-prompt 注册（`stopDock`）和 `LASTPROMPT_STYLE_ID` 样式必须原样保留**；`installActivityStyle()` 保留调用但改为安装新左栏样式，返回 disposer 中保留 `stopDock()`。禁止整块删掉 effect（会误删 last-prompt）。
- 删除与「接管左栏」互斥的自带隐藏能力：`SIDEBAR_HIDE_KEY` / `readSidebarHidden` / `writeSidebarHidden` / `getAppFrame` / `sidebarGridWithZeroTrack` / `onToggleSidebarHide`、`[data-enkeep-sidebar-hidden]` 三条规则与整块隐藏 effect（含 MutationObserver）。
- 删除 `sidebar.panellist` 注册块（[client.js:3484-3499](client.js#L3484-L3499)）与配置 `showLauncher`：`index.js` Config 字段 + 诊断日志、`client.js` 文件头注释（:11）+ 设置页「显示侧栏按钮」复选框（[client.js:3386-3388](client.js#L3386-L3388)）与其读取（:3296）、`cordis.patch.yml` 的 `showLauncher: true`、`docs/DETAIL.md` 与两个 locale 的描述文案。**不要把 `plugins.detail.actions` 的「打开 Enkeep」一起删掉**——它是中栏设置面板的保底入口。
- `cordis.patch.yml` 同步加 `sidebarMode: enkeep`，随后用 `dsh --profile web --dump-config` 验证配置层无残留旧字段。
- 设置页：`SETTINGS_TABS` 的「浮动对话」改「对话栏」，相关文案里的「悬浮条」改「左栏」；在设置页 body 增加模式开关（两态单选/开关，写 `sidebarMode`，`ConfigForm.subscribe` 回调里读到变化才 `surface.reconcile()`）；历史方案文档不改写。
- 可选快捷键：`enkeep.sidebar.switch`（避开 ds-bot 的 `Ctrl+Shift+M`），调用同一 `setSidebarMode`；不注册也可由设置页完成切换。
- 迁移：清除旧 `dsh.enkeep.activity.pos.v1` 残留键。

**完成物**：净删后的 `client.js` / `index.js` / `cordis.patch.yml` + locale / DETAIL 文案更新（历史方案文档不动）。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 6.1 | 无残留注册 | 无 `shell.overlay` 的 activity-bar 注册、无 `dsh-enkeep.activity-bar` id、无 `sidebar.panellist` 注册 |
| 6.2 | 无残留键 | 无 `dsh.enkeep.activity.pos` 读写；旧键被清理；`showLauncher` 在**代码 + 生效配置（patch/locale/DETAIL）**中 0 引用（历史方案文档允许保留） |
| 6.3 | 无孤儿样式 | 无 `[data-enkeep-activity-bar]`、无 `data-dragging`、无浮层 `position:absolute` 规则 |
| 6.4 | 隐藏能力下线 | 无 `SIDEBAR_HIDE_KEY` / `[data-enkeep-sidebar-hidden]` / `sidebarGridWithZeroTrack` 残留 |
| 6.5 | 死代码 | 无未引用常量/函数（`node --check` + 引用扫描） |
| 6.6 | 其它浮动件 | last-prompt 条、快捷提示、发送按钮、顶部 chip 行为不变 |
| 6.7 | 保底入口仍在 | 官方设置 → 插件详情 →「打开 Enkeep」仍可打开中栏设置面板 |
| 6.8 | 返程入口 | enkeep 设置分区里的模式开关在**两种模式下都可见可用**：切官方/切 Enkeep 都即时生效，刷新后保持上次模式 |
| 6.9 | 配置层同步 | `--dump-config` 中 enkeep 层含 `sidebarMode: enkeep` 且无 `showLauncher`；DETAIL/locale 文案不再宣传侧栏入口按钮 |

---

### Step 7 — 双模式切换、首次加载与热更新稳定性

**功能**
- 刷新/热更/模式切换/启用禁用切换时，左栏不闪、不重、不残留；两种模式都能稳定往返。

**技术**
- `surfaceGroups.reconcile()`：先 `withdraw` 再 `mount`，每组注册挂在 `ctx.effect` 上（卸载即回收）；模式切换先 dispose 再计算 `freePriority` 再 register。
- 样式表用 `data-plugin-css` 幂等安装并返回 disposer；不重复注入。**所有左栏选择器统一挂在 `[data-enkeep-sidebar]` 作用域下**，插件生命周期内一直存在也不污染官方左栏；模式切换不安装/卸载样式，只挂载/撤收组件。
- 观测：切换前后 `ctx.slots.entries('sidebar')` 的条目快照，确认只有一个活跃条目；官方模式下快照不含我们的组件。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 7.1 | 首帧 | 刷新后最终只有我们的左栏；若出现一次性闪烁，记录并评估是否可接受 |
| 7.2 | 热更 | HMR 重载后样式/注册无重复、无残留 observer |
| 7.3 | 模式往返 | Enkeep→官方→Enkeep ×3，注册条目恒为 1；官方模式下无我们的 DOM/样式残留 |
| 7.4 | 内存 | 无 setInterval/observer 泄漏（卸载后计数归零） |
| 7.5 | 持久化 | 模式切换后刷新仍保持；禁用插件再启用也保持用户最后选择的模式 |

---

### Step 8 — 桌面壳适配（Web 验收后可放行）

**功能**
- Windows 标题栏模式：左栏顶部留出 `--dsh-windows-titlebar-height`。
- macOS：收起态的 `shell.leading`（官方新会话/展开控件）与我们的收窄按钮**不重叠**——我们的按钮在 `shell.leading` 挂载时隐藏（或让位），避免双入口。

**技术**
- 只用 CSS 变量驱动的内边距与层级，不改交互；检测条件用 `data-shell-leading` 节点是否挂载（或 `document.documentElement.dataset.platform === 'darwin' && collapsed`）。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 8.1 | 标题栏 | 顶栏不被左栏内容覆盖、可拖动区域不被控件吞掉 |
| 8.2 | macOS | 收窄态只有一个展开控件、红绿灯不被遮挡（有桌面环境时） |
| 8.3 | Web 不回归 | Step 1–7 验收矩阵仍全绿 |

---

### Step 9 — 自持宽度 + 让位（ds-bot 形态 2，仅当 D-2 选形态 2）

**功能**
- 列宽自持（默认 320，可拖 264–520），宿主轨道压到 56/0，中栏用 margin 让位；需要时支持抽屉。

**技术（整段移植）**
- `frameLayout({ viewport, sidebarWidth, pref, drawer, panel })`：`open / rail / drawer / hidden` 决策（[ds-bot/client.js:25263](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L25263-L25283)）。
- `installFrameWatch`：rAF 合流的 `ResizeObserver` + `MutationObserver`（盯 `data-sidebar-collapsed` / `data-animating`），动画帧不采信宽度（[ds-bot/client.js:47982](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L47982-L48050)）。
- `chatRoom.setLeft(width)`：按 `_centerCol` 哈希类名生成规则写 `margin-left: Npx !important; width:auto`（[ds-bot/client.js:47958](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L47958-L47961)）。
- 固定列语义抄 `.bt-leftcol`（fixed / left:0 / top:0 / bottom:0 / 标题栏避让 / grip / drawer 阴影，[ds-bot/client.js:25395](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L25395-L25417)）。
- 过渡对齐 `--ds-transition-duration-slow` / `--ds-ease-in-out`；`prefers-reduced-motion` 关闭。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 9.1 | 占位不遮挡 | 宽度变化时正文/输入框不被覆盖，无横向滚动条 |
| 9.2 | 宽度持久化 | 拖宽后刷新保持；收窄→展开回自持宽度（不回落 280） |
| 9.3 | 动画一致 | 与宿主折叠动画同时起止；拖动过程中无过渡 |
| 9.4 | 窄屏 | <1024px 自动 rail，手动展开不压死中栏 |
| 9.5 | 清理 | 卸载移除动态规则、observer、rAF |

---

### Step 10 — 回归验收与打包

**功能**
- 全量回归 + 安装验证，交付可用版本。

**技术**
- `node --check index.js / client.js`；`npm pack --dry-run`；`dsh plugin --profile web add` 安装后重启宿主验证。
- 按 §5 矩阵逐条打勾，形成验收记录。

**验收**

| 编号 | 检查 | 通过标准 |
|---|---|---|
| 10.1 | 静态 | 两入口语法通过；pack 文件表含 client.js/locale/icon/docs |
| 10.2 | 加载 | 启动日志无 `apply` 异常、无 slot 冲突告警；`--dump-config` 可见 enkeep 层 |
| 10.3 | 矩阵 | §5 全绿（含两种模式各跑一遍）；§2.6 连带影响逐条复核 |
| 10.4 | 双向回滚 | 切官方模式 → 官方左栏完整；切 Enkeep 模式 → 我们的左栏完整；禁用插件 → 官方左栏完整（各一次） |
| 10.5 | 记录 | 验收记录归档（步骤/结论/证据） |

---

## 5. 回归矩阵（每轮交付都跑）

| 维度 | 条目 | 通过标准 |
|---|---|---|
| 覆盖 | 官方内容清理 | 官方品牌行/面板行/工作区浏览器/页脚动作不出现；无隐藏但可聚焦的残留节点 |
| 移植 | 官方设置 | 按钮 → 弹窗；`settings.open` 快捷键；弹窗内分区导航（含 enkeep）；launcher 共存 |
| 移植 | 收窄/显宽 | 按钮与 `sidebar.left.toggle` 快捷键同效；56 rail；动画正常 |
| 几何 | 拖宽 264 / 280 / 420 | 内容不溢出、正文不被遮 |
| 几何 | 右栏开合 / 宽模式 | 左栏不变形，中栏让位正确 |
| 几何 | 窗口 <1024 | 自动 rail，可展开 |
| 功能 | 列表全动作 | Step 3 的 3.1–3.3、3.8 全通过 |
| 不动项 | 设置弹窗 enkeep 分区、中栏 enkeep 面板、composer/last-prompt/chip/git 面板 | 全部与基线一致 |
| 连带影响 | 定时任务总览页可达性 | 官方模式下必须可达；Enkeep 模式下按 §2.6 确认接受（另有设置开关可随时回官方模式补救） |
| 双模式 | 模式切换与持久化 | 列内按钮 / 设置页开关 / 可选快捷键三处一致；往返 ×3 注册恒为 1；刷新与禁用启用后保持 |
| 稳定性 | 首帧 / HMR / 卸载 / 模式往返 | 无重复注册与样式、无泄漏、官方能回归 |
| 兼容 | 宿主升级 | `sidebar` 子座契约变化时显式降级（不注册、回官方左栏） |
| 兼容 | 与 ds-bot 同启 | 两插件模式独立；ds-bot Bot 面的固定列与我们的 Enkeep 模式冲突时，可切各自官方/Agent 模式；设置入口形态差异已记录 |
| 兼容 | macOS `shell.leading` | 收窄态只有一个展开控件，红绿灯不被遮挡 |

---

## 6. 风险与回滚

| 编号 | 风险 | 影响 | 处置 |
|---|---|---|---|
| R-1 | 与宿主子座契约强耦合 | 升级改契约时我们可能抛错/空白 | 注册包在 `ctx.effect`，失败即不注册（自动回官方左栏）；升级按 §2.1 复核 |
| R-2 | 与 ds-bot 抢左列 | ds-bot 的 Bot 面左列不挂载；其 `.bt-leftcol` 仍可能与我们的列重叠 | 双模式：切官方模式即让我们退场；ds-bot 需另切 Agent 模式（它的 `Ctrl+Shift+M`）；文档写明两插件模式独立 |
| R-3 | 面板行消失 | `plugins` / `schedules` 主面板失去侧栏入口 | 用户已明确不要面板行；plugins 仍可从官方设置进入；schedules 影响见 §2.6，**切官方模式即完整恢复**，需你确认接受 Enkeep 模式下的损失 |
| R-4 | 官方品牌行消失 | 左栏不再显示 DeepSeek 品牌 | 由我们的标题行承担；如需品牌 mark 可在标题行加（一行改动） |
| R-5 | 264–420 列宽信息密度下降 | 长标题更易截断 | 行布局改两行（名称 + 状态/计数）+ tooltip；rail 只留圆标 |
| R-6 | 首帧闪烁 | 我们的注册晚于官方 | `immediately: true` + 低优先级抢占；记录一次闪烁是否可接受 |
| R-7 | 与既有 CSS 补丁冲突 | 多处宿主 DOM 补丁（git 面板分隔、composer 按钮） | 左栏样式独立命名空间 `[data-enkeep-sidebar]`；不对宿主元素新增 `!important` |
| R-8 | 死配置残留 | `showLauncher` 保留会让复选框点了没反应 | Step 6 同时删除 Config / 日志 / UI / patch / locale / DETAIL；验收 6.2 / 6.9 |
| R-9 | 双模式状态与注册不同步 | 切模式后残留注册或官方左栏不回 | 单一状态源 `Config.sidebarMode` + `surface.reconcile()`；切换前后快照 `ctx.slots.entries('sidebar')` 断言恒为 1；往返 ×3 验收 |
| R-10 | 误删同 effect 内的 last-prompt | 删除 `shell.overlay` 时顺手删掉 `stopDock`，上一条指令条消失 | Step 6 明确只摘 `stopOverlay`；验收 6.6 检查 last-prompt 仍在 |

**回滚路径**：Step 1 前 = 现状；Step 1 后 = 切 `sidebarMode='official'`（无需改代码）；Step 6 后 = 从 git 取回 `shell.overlay` 注册块。

---

## 7. 审核结论（Gate）

### 7.1 本轮审核发现并已修正的问题

| # | 问题 | 修正 |
|---|---|---|
| 1 | 上一版仍把「面板行」作为 D-1 决策项，与你刚拍板的「不要」矛盾 | 删除 D-1；R6 固定为不声明 `sidebar.panellist`；全文同步 |
| 2 | 上一版说 `showLauncher`「默认关闭并标注」，会留下一个点了没反应的死开关 | Step 6 明确删除 Config + 日志 + UI 三处；验收 6.2 全仓 0 引用 |
| 3 | 上一版把「面板行保留」写成默认，掩盖了 `schedules` 主面板会失去唯一入口 | §2.6 列出三处连带影响与证据，并要求你在 Step 0 确认接受 |
| 4 | 上一版未处理 macOS `shell.leading` 与我们的展开键双入口 | Step 8 + 回归矩阵 macOS 条目 |
| 5 | 上一版未区分 ds-bot Bot 面下 `settings.launcher` 会替换官方兜底按钮 | §2.6 + 验收 4.4：功能等价、视觉差异记录 |
| 6 | 上一版 `freePriority` 片段保留了与本场景无关的 key/id 过滤 | §2.2 简化实现；并明确「先 dispose 再算再注册」 |
| 7 | 「覆盖」容易被误读成删掉 enkeep 自己的设置入口 | §0.4 不动清单 + 验收 3.8 / 6.7，保住中栏面板与 `settings.section` |
| 8 | 用户新提出照抄 ds-bot 双模式切换；上一版只有隐藏的 `leftColumn` 布尔开关，官方模式下无返程入口 | 新增 R7 / §2.7：`sidebarMode` 双模式 + `groupsFor`/`surfaceGroups` 简化抄用；列内按钮 + 设置页开关（两模式通用）+ 可选快捷键；Step 1/2/6/7 与矩阵同步 |
| 9 | 若照抄 ds-bot 的 `localStorage` 模式存储，会与我们现成的 configForms 持久化形成双份状态 | D-4 明确只抄机制、不抄存储；单一状态源 `sidebarMode`，刷新/禁用启用保持（验收 7.5） |
| 10 | 双模式与 ds-bot Bot 面、macOS `shell.leading` 的交叉场景上一版缺失 | §2.7 共存说明 + 矩阵新增两行 + R-2 改写 + Step 8 |
| 11 | R4 仍写「照抄 ds-bot 栏宽」，与 D-2「默认沿用宿主轨道」冲突 | R4 改为只抄标题行/rail 交互，宽度说明归 D-2/Step 9 |
| 12 | Step 1 的 `inject` 片段只有 `toggleSidebar`，会让 Step 3 的会话/工作区动作全部失效 | 补全为与旧 `shell.overlay` 同款动作清单；验收 1.9 |
| 13 | Step 2 写 `ctx.shortcuts.catalog`，但 `shortcuts` 未列入 `package.json` inject，且 API 应为 `catalog.getSnapshot()` | 改为可选 `ctx.get('shortcuts')`，取不到则不显示键帽；不改 `package.json`；验收 2.2 |
| 14 | 删除 `showLauncher` 漏了 `cordis.patch.yml` / locale / `docs/DETAIL.md` / `client.js:11`，「全仓 0 引用」无法达成 | 变更面与 Step 6 补齐；新增验收 6.9；6.2 限定为代码+生效配置，历史文档保留 |
| 15 | 删除 `shell.overlay` 时可能误删同一 `ctx.effect` 里的 `stopDock`（last-prompt）与样式 disposer | Step 6 明确只摘 `stopOverlay`；§0.4 与 R-10 双重保护；验收 6.6 |
| 16 | Step 7 对左栏样式「安装/不安装」写成「或」，不确定；风险编号 R-9 插在 R-3/R-4 之间 | 样式统一加 `[data-enkeep-sidebar]` 作用域常驻；R-9 移到末尾并补 R-10 |

### 7.2 审核维度

| 维度 | 结论 | 依据 |
|---|---|---|
| 目标与依据 | 通过 | R1–R7 逐条映射；「覆盖＝抢占单座、不声明即不渲染」有契约依据（§2.1）；两个按钮各有源码级移植路径（§2.3 / §2.4）；双模式机制有 ds-bot 源码依据（§2.7） |
| 改动范围 | 通过 | 只动 `client.js`、`index.js`、`cordis.patch.yml`、两个 locale、`docs/DETAIL.md` + 本计划；**不改 `package.json`**、不动宿主源码、不关官方插件；§0.4 明确保留项与 last-prompt 保护 |
| 运行验证 | 通过（待执行） | 每步有编号验收项与通过标准；含双模式往返、持久化、双向回滚、配置层 dump 与矩阵基线 |
| 回归与遗漏 | 通过 | §5 覆盖 14 个维度；10 条风险均有处置；§2.6 三项连带影响显式列出，官方模式即补救 |
| 待用户拍板 | D-2（宽度形态）；D-3（默认模式）；§2.6 的 schedules 影响 | D-4/D-5/D-6 采用默认 |

**显式结论：经二次逐条审核，本计划（含双模式切换）通过审核，可进入执行；执行前置条件为确认 D-2、D-3 与 §2.6 的定时任务影响。本轮未修改任何产品代码或 profile。**

---

## 8. 抄用清单（ds-bot → enkeep）

| 抄用点 | 用于 | 出处 |
|---|---|---|
| `freePriority(entries, opts)` 抢占单座（本场景简化） | Step 1 | [ds-bot/client.js:68334](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68334-L68339) |
| `groupsFor` + `surfaceGroups` 双模式注册组（撤收/重挂/回滚，简化为 1 组） | Step 1 / Step 7 | [ds-bot/client.js:68272](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L68272-L68332) / [src/client/index.js:1849](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\src\client\index.js#L1849-L1857) |
| 多处切换入口（列内按钮 / 设置页 / 快捷键） | Step 2 / Step 6 | [ds-bot/client.js:50133](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L50133) / [63875](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L63875) / [74313](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L74313) |
| 固定列 + 测量 + 让位（整套） | Step 9（仅形态 2） | [ds-bot/client.js:25263](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L25263-L25283) / [47982](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L47982-L48050) / [47958](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L47958-L47961) |
| rail / drawer 交互与图标收敛 | Step 5（Step 9） | [ds-bot/client.js:50102](C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js#L50102-L50710) |
| `sidebar` 单座 + children 声明 + injectProps 注册样板 | **Step 1（直接照抄）** | [ui-sidebar/lib/client.js:487](C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar\lib\client.js#L487-L520) |

**不抄**：ds-bot 关闭 `ui-settings-general` 自建设置壳（与本计划 R2 冲突）；它「盖一层再让位」的补偿链路（我们靠抢占单座直接覆盖，只在 D-2 选形态 2 时才需要）；它的 `localStorage('ds-bot:surface')` 模式存储（我们用单一 `Config.sidebarMode`，避免双份状态）；`verifySidebar/remount` 冷启动补丁（单座场景用不上，仅在实测出现漏挂载时再补）。

---

## 9. 执行修订（实现阶段）：改为 shadow 子座位结构

**触发**：按本计划 Step 1 抢占 `sidebar` 单座实现后，出现两个真实缺陷：

1. 声明 `children: { 'sidebar.settings': … }` 抛 `slot "sidebar.settings" is already declared (by an entry in "sidebar")`，插件启动失败（`web boot: 1 entry did not activate`）；
2. 去掉该声明后启动恢复，但官方外壳的 `renderSlot` 不是自动注入的 prop，`renderSlot is not a function` 崩溃。

**原因**：dsh-bot 的真实结构并不抢占 `sidebar` 本体。它只 `shadow()` 子座位——`sidebar.workspaces`、`sidebar.brand.mark`、`sidebar.brand.name`、`sidebar.footer.action`、`settings.trigger`、`settings.launcher`、`shell.overlay`——并把面板行用 CSS（`nav[class*="_panelList"]`）隐藏；模式切换就是这批注册的 mount / dispose。本计划 §2.7 抄了它的 `groupsFor/surfaceGroups`，却把「占谁的座位」这一步做成了抢占父座，属于抄错层级。

**修订后的实现（已落地）**

- 只 shadow `sidebar.workspaces` 一个子座位，`priority` 用 `freePriority(entries('sidebar.workspaces'), -100)`；
- 官方外壳原样保留：顶部收窄/显宽、底部设置按钮、宽度 clamp、收放动画全部原生，**不再移植任何官方按钮**（原 Step 2 的按钮移植要求由此自然满足）；自绘 header/footer/rail、Windows 标题栏补位等代码全部删除；
- 面板行改为 `html[data-enkeep-surface] nav[class*="_panelList"]{display:none!important}`，随模式挂/撤；
- 模式切换仍由 `Config.sidebarMode` 单一状态源驱动；官方模式下额外注册一个 `sidebar.footer.action` 的「E」按钮，避免切过去后无路可回（该值会写进 profile 的 patch 层，刷新后仍生效）。

**验证**（无头 Edge + playwright，页面强刷，不重启宿主）：Enkeep 模式 `[data-enkeep-sidebar]` 挂载、面板行 `display:none`、活动列表 313 个节点；点「官方」后本组件卸载、面板行恢复可见、footer 出现「E」；点「E」回到 Enkeep；刷新后仍为 Enkeep；全程无 console error / pageerror。

---

## 10. 执行修订二：补齐 ds-bot 的全部子座位（整条侧栏归我们自己）

**触发**：修订一只抄了 `sidebar.workspaces` 一个座位，顶部仍是官方 logo + 官方站名，模式按钮还在我们内容区内的自制标题条里，观感像「在官方侧栏里塞了个面板」，与 ds-bot「整条侧栏都是自己的、只在最下面留一个切换按钮」明显不同。

**ds-bot 的真实座位集合**（`C:\Users\mason\.dsh\profiles\web\node_modules\ds-bot\client.js`，`shadow()` 定义在偏移 4205445 附近）：

| 座位 | 组件 | 作用 |
|---|---|---|
| `sidebar.brand.mark` | `BrandMark` | 顶部 logo 换成自己的 |
| `sidebar.brand.name` | `BrandName` | 顶部站名换成自己的 |
| `sidebar.workspaces` | `TeamSidebar` | 浏览区换成自己的列表 |
| `sidebar.footer.action` | `FooterAccount` / `BotReturn` | 底部动作区：账号 + 「回到 DS Bot」 |
| `sidebar.toggle.badge` | `DesktopUpdateBadge` | 收窄键上的角标（可选） |
| `settings.trigger` / `settings.launcher` | `YouAvatar` / `AccountLauncher` | 设置入口的账号按钮（与本计划无关，不抄） |
| `shell.overlay` ×4 | 各类浮层 | 与本计划无关，不抄 |

它另外用 CSS 把官方外壳的其余部分隐藏：`[class*="_newSession"]`、`nav[class*="_panelList"]`、`[class*="_logoRow"]>[class*="_brand"]`、以及官方 `[class*="_toggle"]`（改成自己的切换键）；面板行与官方开关都由它自己重画。

**本项目的取舍**：用户明确要求保留官方「收窄/显宽」和「底部设置」两个按钮，因此**不隐藏官方 `[class*="_toggle"]`、也不隐藏 `_settingsArea`**，只做这三件事：

- shadow `sidebar.brand.mark` → 本站 icon（`EnkeepMark`，24px，取自 `icon.svg`）；
- shadow `sidebar.brand.name` → `Enkeep`（600/14px）；
- shadow `sidebar.workspaces` → 活动列表（原 `EnkeepWorkspaces`，去掉自制标题条与自制展开键）；
- 再注册一个**常驻**（两种模式都在）的 `sidebar.footer.action`（`id: enkeep-switch`, `order: -300`）：Enkeep 模式显示「官方侧栏」，官方模式显示「Enkeep 左栏」，与官方设置按钮并排——就是 ds-bot `BotReturn` 的位置与语义。

由此官方外壳只保留「frame」职责：宽度 clamp、收放动画、顶部开关、底部设置。可见内容（logo、站名、列表、底部切换键）全部归本插件。

**验证**（无头 Edge，强刷，不重启宿主；安装副本与源码 SHA256 相同）：

| 场景 | brand | 列表 | footer 切换键 | 面板行 | 宽度 |
|---|---|---|---|---|---|
| Enkeep | `Enkeep` + 本站 mark | 314 节点 | 「官方侧栏」86×32 @ y=822 | 隐藏 | 280 |
| 官方 | 官方 | 卸载 | 「Enkeep 左栏」105×32 @ y=822 | 显示 | 280 |
| 切回 | `Enkeep` | 314 节点 | 「官方侧栏」 | 隐藏 | 280 |
| 收窄 | 隐藏 | rail 保留 | 图标 32×32 | 隐藏 | 55 |
| 再展开 | `Enkeep` | 314 节点 | 「官方侧栏」 | 隐藏 | 280 |

全程无 pageerror。

---

## 11. 执行修订三：顶部两个入口 + 对话/工作区上下结构

用户要求（本轮）：
1. 去掉官方「新建会话」按钮，位置换成我们自己的两个按钮；
2. 去掉我们那个向上收起的按钮；
3. 对话与工作区不再用 tab，直接上下结构。

落地：

- 官方新建行：`html[data-enkeep-surface] [class*="_newSession"]{display:none!important;}`（`_newSession` 是官方 SidebarRoot CSS Module 的新建会话行，与 `_panelList` 同属外壳内可安全隐藏的整行）。
- 我们的两个入口：`[data-enkeep-new-row]` 内两枚等宽按钮 — `+A 助手对话`（`newSession('dsh-assistant-main')`）与 `+S 标准对话`（`newSession('standard')`），32px 高、8px 圆角，直接落在新建行的位置。
- 收起键：删除 `[data-enkeep-activity-toggle]` 与其 state；竖向收窄只保留官方顶部原生键（避免两个收窄键语义重复）。
- 上下结构：`[data-enkeep-activity-scroll]` 内两个 `[data-enkeep-section]` —— `对话`（计数 + 会话行）在上，`工作区`（计数 + 新建工作区/设置两个图标入口 + 工作区行）在下；`activityTab` state 删除，两段常驻。
- 收窄态（55px rail）：`[data-enkeep-new-row]` 与 `[data-enkeep-section-head]` 一并隐藏，只留状态点行，与官方 rail 行为一致。

验证（无头 Edge，强刷，不重启宿主；安装副本 SHA256 == 源码 `D02E3540…`）：Enkeep 模式 `newLabels=["+A 助手对话","+S 标准对话"]`、两段 `对话 15 个 / 工作区 270 个`、`officialNewSessionVisible=false`、`oldToggle=false`；官方模式官方新建行与面板行恢复、我们整块卸载；收窄后新入口 0×0；无 pageerror。

---

## 12. 执行修订四：外派列表改为对话行内子树

**触发**：助手会话的派生（外派）会话原本集中在工作区下方的 `DispatchPanel` 里，只有「当前选中对话」一个视角。翻列表时看到一堆 `da-task-xxxx`，不知道各自属于哪个助手对话；选中别的行面板又整块消失，像是一个旁挂的调试列表。

**方案（采用对话行内联树，而不是另开侧栏面板）**

| 备选 | 取舍 |
|---|---|
| 行内子树（采用） | 父子关系直接可见；与对话列表同一滚动容器、同一套行样式；只对助手行生效，普通会话零改动 |
| 另开一列/抽屉 | 需要新占用官方座位，冲突面大，且与 ds-bot 结构不一致 |
| 保留底部面板 + 分组 | 关系仍要靠文字辨认，等于没解决 |

**落地**

- `WorkerSubtree({ parentId, sessions, statuses, archivedIds, dispatchLimit, activeWorkerId, onOpenWorker })` 取代 `DispatchPanel`：每个实例自带 `seqRef` 与 `ctrlRef`（`AbortController`）做单飞与取消，多行同时展开互不打断；可见且展开时 5s 轮询。
- 行渲染外层包 `[data-enkeep-activity-group]`，选中助手行即展开：`treeOpen = isAssistantRow && isSelectedRow && collapsedWorkersFor !== it.id`。
- 展开/收起不设箭头键（用户要求「不要显示前面的箭头」）：再次点击同一助手行即切换，`onSelectRow(id, { assistant })` 负责在 `collapsedWorkersFor` 上记 `id` / `null`；行按钮保留 `aria-expanded`（仅助手行）供读屏与自动化断言。
- 子树样式：`[data-enkeep-worker-list]` 左缩进 12px、**不画竖线**（窄列里缩进 + 12px 小字 + 状态点已足够表达层级），子行 `[data-enkeep-worker-item]` 12px 字号、6px 状态点（ongoing 绿脉冲 / awaiting 空心橙 / unread 橙 / idle 灰）、当前项 inset 2px 绿条；背景始终画在子行自身，hover 不改变行宽。子行文字 x≈54，父行 x=48，差 6px。
- 打开外派会话用 `onOpenWorker`（`openSession` + `setActiveWorkerId`），**不**改写 `selectedId`；`isAssistantWorkerSession` 命中时限制层校正 effect 保持父行选中，子行以 `[data-enkeep-worker-current]` 高亮。
- 删除随之冗余的管线：`lowerCollapsed` / `clearLower` / `registerLowerClear` / `clearLowerRef` 及两处调用、模块级 `dispatchSeq` / `dispatchInFlight` 单例、底部面板的折叠键与 head 计数。

**验证**（无头 Edge，强刷，不重启宿主；安装副本 SHA256 == 源码 `1AB0352F…`）

| 场景 | 结果 |
|---|---|
| 初始 | 共 15 行；助手行与普通行外观一致（无箭头、无占位） |
| 选中助手行 | 子树展开：list `{x39,w229}`、子行 `{x46,w222,h24}`；父行仍 244×26；`scrollWidth 268 == clientWidth 268`；`aria-expanded=true` |
| 再点同一行 | 子树卸载、`aria-expanded=false`；第三次点恢复 |
| 点外派会话 | 打开该会话，父行保持选中，子行 `current` 高亮 |
| 点普通会话行 | 无 `aria-expanded`，无子树 |
| 收窄态 | 子树隐藏，rail 仅留状态点 |
| 错误 | 无 pageerror |

注：现有 4 个助手会话的 `/dsh-assistant-tasks/sessions` 均返回空列表，树的渲染用桩数据（真实 `da-worker-*` id）验证，接口本身此前已单独验证过。

**子树缩进的四种候选（最终选 A）**

| 方案 | 做法 | 子行文字 x | 取舍 |
|---|---|---|---|
| A（采用） | 无竖线、12px 缩进、12px 小字 + 状态点 | ≈54（父行 48） | 干净、窄列省空间；层级靠字号与轻缩进，多子行时略弱 |
| B | 无竖线、完全不缩进 | 48 | 最整齐，但长标题时容易看成同级 |
| C | 保留 1px 竖线、缩进 12px | ≈52 | 从属感最强，代价是多一根线与约 2px 空间 |
| D | 浅色圆角底块（引用块式） | 48 | 分组最直观，但和 hover 背景互相打架，需额外状态 |

选 A 的依据：用户实测「没有竖线了、距离还可以」；244px 列宽下竖线属于第四种冗余信号（缩进、字号、状态点已足够）。
