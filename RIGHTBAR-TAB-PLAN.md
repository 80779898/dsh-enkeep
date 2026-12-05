# dsh-enkeep 浮动窗改为右栏 Tab（原生侧栏）实施方案

## 0. 背景与目标

### 0.1 现状

`dsh-enkeep` 的活动列表（置顶会话 / 普通会话 / 外派对话 / 工作区）当前注册在 `shell.overlay`：

- 注册点：`client.js` `ctx.slots.inject('shell.overlay', ...)`，id `dsh-enkeep.activity-bar`
- 渲染：`ActivityBar` 组件（`client.js:1856` 起）
- 定位：CSS `position:absolute; right:calc(var(--dsh-sidebar-inline-padding,12px)+8px); z-index:40`，带拖拽（`readActivityPos` / `pos` / `dragging`）
- 问题：**浮在内容上方遮挡正文**、需要手动拖拽定位、与宿主布局无关联

### 0.2 目标

把活动列表迁入 DSH 官方**右侧栏 tab**（`rightbar`），成为真正的侧栏：

- 占布局、不遮挡主对话区
- 复用宿主原生能力：折叠成 rail、分割窗格、浮动/停靠、跨会话持久化
- 保留 enkeep 全部既有功能（置顶、活动筛选、外派列表、工作区 tab、行操作、持久化、设置）

### 0.3 非目标（明确不做）

- 不接管 DSH 主布局（不采用 ds-bot 的 `frameLayout` 自绘路线）
- 不改左栏 `sidebar` 主 seat（已被 `dsh-client-ui-sidebar` 独占）
- 不改 DSH 宿主源码、不关任何官方插件
- 不改置顶持久化格式、不改 `selectActivity` 排序规则、不改设置页形态

---

## 1. 技术依据（调研结论）

### 1.1 ds-bot 不是可照搬的样板

`ds-bot@0.4.2` 用自绘布局：`frameLayout({ viewport, sidebarWidth, pref, drawer, panel })` + 30 余套 CSS（`SHELL_CSS`/`SIDEBAR_CSS`/…），并通过 `cordis.patch.yml` 关掉 `ui-settings-general`、自己提供 `sidebar.settings` seat。它**没有**把业务 UI 挂进官方右栏，走的是"接管 frame"的重路线。enkeep 不采用。

### 1.2 DSH 官方右栏扩展点（本方案的依据）

包：`@deepseek-ai/dsh-client-ui-sidebar-right`

| 扩展点 | 形态 | 用途 |
|---|---|---|
| `ctx.sidebarRightTabs.register(def)` | tab 类型注册（第一阶段） | 声明 `kind` / `title` / `priority` / `guide` |
| `sidebar.right.pane.tab` | keyed slot，`scope: 'session'` | tab 正文，key = 类型 `id` |
| `sidebar.right.pane.tab.title` | keyed slot，`scope: 'session'` | tab 标签标题（可选） |
| `sidebar.right.tab.guide.entry` | keyed slot | 右栏指南页入口卡片（可选） |
| `ctx.sidebarRight.openTab(kind)` | 服务 API | 打开 tab 并自动展开右栏 |
| `ctx.sidebarRight.mounted` | `ObservableSnapshot<SessionId \| undefined>` | 当前屏幕会话，切会话时触发 |

标准注册样板（来自 `dsh-client-ui-sidebar-terminal/lib/client.js:438-489`；**这是 DSH 内置插件的写法，enkeep 不照搬其中的 `priority:'builtin'` 与 `locale:namespace`，理由见 Step 1**）：

```js
ctx.effect(() => ctx.sidebarRightTabs.register({
  id, kind, multiple: true, priority: 'builtin',
  title: () => t('title'),
  guide: [{ id, order, title: () => t('new'), description: () => t('description') }],
}))
ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
  name: 'sidebar.right.pane.tab', key: id, locale: namespace, inject: (sessionId) => ({...}),
}, Body)))
```

### 1.3 enkeep 当前接线（改动基线）

- `package.json` `dsh.client.inject`：`slots / settings / theme / layout / locale` 五个包，**需新增** `@deepseek-ai/dsh-client-ui-sidebar-right`
- 返回对象 `inject`：`['slots','configForms','conversation','sessions']`
- 活动栏注册：`client.js:3523-3637` 的 effect（含 `installActivityStyle`、`shell.overlay`、`conversation.input.dock` 的 last-prompt）
- `ActivityBar` 依赖 props（10 个动作 + 3 个 hook）：`form, openSession, newSession, addWorkspace, openSettings, pinSession, unpinSession, archiveSession, renameSession, deleteWorkspace, useSessions, useSessionStatus, useWorkspaces`
- 这些动作在 effect 内由 `ctx.get(...)` 惰性解析（见 `client.js:3525-3530`），右栏 tab 可原样复用同一套工厂

### 1.4 关键约束

- 右栏 tab 是 **per-session**（`scope: 'session'`），而 enkeep 列表是全局跨会话数据 → 切会话时 tab 会按新 session 重新挂载，需自动重开
- tab 定义支持 `keepMounted?: boolean`，开启后正文 body 跨会话/隐藏保持挂载，减轻卸载抖动；但 tab 记录仍按 session 归属，所以 Step 3 的 `mounted` 自动 `openTab` 仍需保留（幂等，不会重复建 tab）
- 右栏没有 `position:absolute` 的浮层语义，原 `pos` / `dragging` / `readActivityPos` 逻辑必须移除

---

## 2. 开发步骤

> 每步独立可验收；不估算时间。

### Step 1 — Manifest 与右栏 Tab 骨架

**功能**
- 让插件获得 `ctx.sidebarRight` / `ctx.sidebarRightTabs` 服务
- 注册 enkeep 右栏 tab 类型，右栏出现"对话"标签页
- 提供 tab 正文与标题的占位实现（能打开、能显示内容容器）

**技术**
- `package.json`：`dsh.client.inject` 增加 `@deepseek-ai/dsh-client-ui-sidebar-right`
  - **注意**：加入 `inject` 后，缺包时 cordis 会在激活阶段直接拒绝插件（依赖不满足），所以"缺包降级"不可达；守卫只用于"服务已声明但当前运行时未挂载"的兜底，不能当缺包方案
- `client.js`：
  - `ctx.effect` 中 `ctx.sidebarRightTabs.register({ id: 'dsh-enkeep.activities', kind: 'enkeep-activities', multiple: false, keepMounted: true, title: () => '对话' })`
    - `priority` **不传**：默认 `extension`（外部插件的正确档位）；kind 唯一，不与内置类型冲突
    - `title` 固定中文，**不注册 locale namespace**，因此 slot register 也**不传 `locale` 字段**（可选字段，指向未注册 namespace 会报错）
  - `ctx.slots.inject('sidebar.right.pane.tab', ...)` 注册 keyed body，key = 类型 id
  - `ctx.slots.inject('sidebar.right.pane.tab.title', ...)` 注册标题（固定文案"对话"）
  - `ctx.slots.inject('sidebar.right.tab.guide.entry', ...)` 注册指南页入口卡片（点击即 `ctx.sidebarRight.openTab('enkeep-activities')`；`icon` 为可选字段，省略）
- 守卫：`typeof ctx.sidebarRightTabs === 'object'`、`typeof ctx.sidebarRight === 'object'` 才注册——这是"服务已声明但运行时未挂载"的兜底；缺包由 `inject` 在激活阶段拦截，不在守卫职责内

**完成标准**（开发阶段一律**不打包安装**，以下均为源码级静态验收）
- `node --check client.js` exit 0
- `package.json` 的 `dsh.client.inject` 含 sidebar-right 包
- 右栏注册代码齐备：type / body / title / guide entry 四处 + 服务未挂载守卫
- 运行态验收（安装日志、右栏 rail、打开 tab、标题显示）保留为清单，**待四阶段全部通过且用户明确确认打包安装后**才执行

**验收标准**
| 编号 | 检查 | 通过标准 |
|---|---|---|
| 1.1 | 语法 | `node --check client.js` exit 0 |
| 1.2 | inject 声明 | `package.json` 的 `dsh.client.inject` 含 `@deepseek-ai/dsh-client-ui-sidebar-right` |
| 1.3 | 注册代码 | 含 `sidebarRightTabs.register` / `sidebar.right.pane.tab` / `.title` / `.guide.entry` 四处，id=`dsh-enkeep.activities`、kind=`enkeep-activities` |
| 1.4 | 守卫 | 含 `typeof ctx.sidebarRightTabs` / `ctx.sidebarRight` 守卫，缺服务时跳过注册 |
| 1.5 | 运行态（用户确认安装后） | 无 slot 冲突、右栏可见 tab、标题"对话"（开发阶段不执行，保留清单） |

---

### Step 2 — 活动列表内容迁入右栏

**功能**
- 把 `ActivityBar` 的完整内容（会话 tab / 工作区 tab、置顶区、外派区、行操作、对话框）渲染到右栏 tab 正文
- 去掉浮层外壳与定位/拖拽逻辑，列表占满右栏宽度、随右栏高度自适应
- 保留全部既有交互：切换会话、置顶/取消置顶、归档、重命名、新建会话、新增工作区、设置入口
- **实际执行时 Step 2 与 Step 4 合并为同一批源码改动**：没有浮层/右栏并存期，因此不需要 `variant` 临时开关或中间包装组件（见审核项 #4 / #6 的落实说明）

**技术**
- 在 Step 1 注册的 `sidebar.right.pane.tab` 回调里直接渲染 `h(ActivityBar, {...})`，不新增包装组件
- `ActivityBar` 的 state、全部交互与 props 工厂保持不变（不改业务逻辑）
- 右栏 body 的 `inject: () => activityActions()` 复用 Step 1 已解析的 `openSession` / `pinSession` / … 工厂；`useSessions` / `useSessionStatus` / `useWorkspaces` 由 slot 渲染器注入的 props 透传
- CSS 作用域：浮层定位/拖拽规则在 Step 4 一并删除，基础规则直接改为右栏形态：
  `[data-enkeep-activity-bar]{position:static;width:auto;max-width:none;display:flex;flex-direction:column;gap:4px;padding:8px;pointer-events:auto}`
- 所有 `[data-enkeep-*]` 列表/条目/徽标/对话框样式保留；不引入全局污染

**完成标准**
- 右栏 tab 正文显示与任务开始前的基线**完全一致**的列表内容（条目数、置顶顺序、标签、徽标、状态点）
- 右栏宽度/高度变化时列表自适应，无横向溢出、无内容被裁切
- 所有行操作在右栏内可用且结果正确

**验收标准**
| 编号 | 检查 | 通过标准 |
|---|---|---|
| 2.1 | 内容一致 | 右栏列表条目 id 序列与任务开始前基线一致（置顶全部 + 普通 N，活动窗口 99h），以逻辑对拍用例验证 |
| 2.2 | 活动入选 | 用执行时真实数据挑一条"在时间窗内、按规则应入选"的会话验证其出现；会话 id 会变化，不写死长期断言（当时的样例是 `session-9427c460`） |
| 2.3 | 置顶顺序 | 与 `dsh-enkeep-state.json` 顺序一致，置顶区全部显示、不占普通名额 |
| 2.4 | 不滚动 | 上区列表 `overflow:visible`，设置 N 条就显示 N 条 |
| 2.5 | 宽度自适应 | 右栏从折叠→展开→分割，列表无横向滚动条、无溢出裁切 |
| 2.6 | 置顶操作 | 点击置顶后条目进置顶区第 1 位；服务端 state 文件同步更新 |
| 2.7 | 归档操作 | 归档后条目从列表消失；running 会话先弹确认 |
| 2.8 | 工作区 tab | 会话/工作区两个 tab 切换正常，工作区排除 `da-task-` 前缀 |
| 2.9 | 外派区 | 下区外派对话仍可展开/收起、点击只高亮不串数据 |

---

### Step 3 — 打开入口与跨会话自动重开

**功能**
- 提供明确的"打开对话侧栏"入口，用户不需要知道右栏 tab 的存在
- 切换会话时右栏自动保持 enkeep tab 打开（因右栏 per-session，需重新打开）

**技术**
- 入口（三处，均可点击打开）：
  1. 会话头 actions：`ctx.slots.inject('conversation.session.header.actions', ...)` 新增按钮 "对话列表"
  2. 插件详情页 actions：**新增**一个 `enkeep-open-rightbar` 按钮调用 `ctx.sidebarRight.openTab('enkeep-activities')`；**原 `enkeep-open`（打开主设置页）按钮保留不变**，不得丢失原能力
  3. 设置页 tab 增加一行说明 + "打开右栏对话列表"按钮；同时把该 tab 的 label 由「浮动对话」改为「对话列表」（形态不变，仅文案更新；需同步改 `SETTINGS_TABS` 的 `label`）
- 自动重开：订阅 `ctx.sidebarRight.mounted`，会话变化时调用 `openTab('enkeep-activities')`；用 `ctx.effect` 管理订阅与 dispose
- 幂等保护：`openTab` 对同一 kind 的页面 tab 会去重（`SidebarRightTabDefinition.multiple: false`），重复调用不产生多个 tab
- 开关配置：**必须同步改 Host 侧 schema** —— `index.js:36-53` 的 `Config` 增加 `autoOpenRightbar: Schema.boolean().default(true).volatile()`，并在 `ctx.logger.info` 的诊断行补上该字段；否则 Client 的 `form.set('autoOpenRightbar', ...)` 会被 Host 拒绝（Host schema 是唯一声明处，Client 无独立 schema）
- 用户主动关闭 tab 后不再自动重开：用 `ctx.sidebarRight.registerCloseHandler('enkeep-activities', handler)`（`service.d.ts` 明确定义为"tab 被显式移除前调用"，跨 session 记录，比 `openTabs` 快照可靠）在处理器内置 `closedByUser = true`；用户再次点击任一入口时清除该标记
  - 补充：`openTabs` 是跨"已保存/已采纳 Session"的元数据，可能包含当前屏幕不可见的 tab，**不用于**判断当前会话是否关闭，避免误判

**完成标准**
- 三个入口都能打开右栏 tab，且 `openTab` 幂等
- 切换会话后右栏自动显示 enkeep tab（除非用户主动关闭过）
- 关闭自动重开开关后，切换会话不再自动弹出
- 全部订阅/入口在插件卸载时正确 dispose，无泄漏

**验收标准**
| 编号 | 检查 | 通过标准 |
|---|---|---|
| 3.1 | 会话头按钮 | 点击后右栏展开并显示对话列表 |
| 3.2 | 详情页按钮 | "打开 Enkeep" 改为打开右栏 tab，打开主设置页的能力不丢（保留原按钮或并入设置页） |
| 3.3 | 设置页入口 | 设置页按钮可打开右栏 |
| 3.4 | 切会话自动重开 | A→B 会话切换后右栏仍显示 enkeep tab |
| 3.5 | 幂等 | 连续点击 3 次入口，右栏只有 1 个 enkeep tab |
| 3.6 | 主动关闭 | 用户关掉 tab 后切会话不再自动弹出 |
| 3.7 | 开关关闭 | `autoOpenRightbar=false` 时切会话不自动弹出，入口手动点击仍可用 |
| 3.8 | 卸载清理 | 插件 remove 后无残留订阅、无 `openTab` 报错 |

---

### Step 4 — 移除旧浮动窗

**功能**
- 删除 `shell.overlay` 的浮动窗注册与浮层专属逻辑，彻底消除遮挡
- 保留与浮动窗无关的功能（last-prompt dock、宽度、git split、设置页、快捷栏）

**技术**
- 删除 `ctx.slots.inject('shell.overlay', ...)` 中 id `dsh-enkeep.activity-bar` 的整段注册
- 删除 `ActivityBar` 的 `pos` / `dragging` / `dragRef` / `readActivityPos` / `writeActivityPos` 及拖拽事件处理（含 `data-dragging` 样式与 `transform` 内联）
- 删除 `ACTIVITY_CSS` 中仅服务于浮层的规则：`position:absolute` / `top:calc(...)` / `right:calc(...)` / `width:380px` / `z-index:40` / `box-shadow` / `[data-sidebar-collapsed]` 与 `[data-enkeep-sidebar-hidden]` 的 **right 覆盖** / `[data-enkeep-activity-bar][data-dragging]`
- `[data-enkeep-activity-head]` 的 `cursor:move` 改为默认光标（右栏不需要拖拽头，`user-select:none` 可保留）
- **必须保留**（与浮层无关，是独立功能，误删会破坏"隐藏侧边栏"按钮）：
  - `[data-enkeep-sidebar-hidden]{grid-template-columns:var(--dsh-enkeep-grid-cols,...)!important}`（`client.js:107-109`）
  - `[data-enkeep-sidebar-hidden] [data-side="sidebar"]{display:none!important}`（`client.js:111`）
  - `readSidebarHidden` / `setSidebarHidden` / `--dsh-enkeep-grid-cols` 的写入与清理（`client.js:1564,1967-2013`）及"隐藏/显示侧边栏"按钮（`client.js:2317-2320`）
- **不主动删除用户已有的 localStorage 键** `dsh.enkeep.activity.pos.v1`（`client.js:1549`）：只删代码引用，避免误删用户历史数据
- 保留 `installLastPromptStyle` 与 `conversation.input.dock` 注册（`last-prompt` 与浮层无关）
- 保留 `data-enkeep-*` 列表/条目/徽标/对话框样式，供右栏复用

**完成标准**
- 页面不再出现绝对定位的 enkeep 浮层，主对话区不再被遮挡
- 无 `readActivityPos` / `writeActivityPos` / `data-dragging` 相关残留代码引用；用户已有的 localStorage 键保留不清理（见上条技术约束）
- 非浮动功能全部无回归

**验收标准**
| 编号 | 检查 | 通过标准 |
|---|---|---|
| 4.1 | 无浮层 | DOM 中不存在 `[data-enkeep-activity-bar]` 的绝对定位实例（右栏内的实例为 `position:static`） |
| 4.2 | 无遮挡 | 主对话区右侧不再有 380px 覆盖层；点击正文任意位置命中正文而非浮层 |
| 4.3 | 无残留代码 | `readActivityPos` / `writeActivityPos` / `ACTIVITY_POS_KEY` / `data-dragging` / `pos` 定位 0 命中；`sidebarHidden` / `--dsh-enkeep-grid-cols` / 隐藏侧栏按钮仍存在 |
| 4.4 | last-prompt 保留 | 输入框上方的"上一条指令"条仍显示、可复制 |
| 4.5 | 宽度保留 | 宽屏/窄屏切换仍生效 |
| 4.6 | git split 保留 | git-panel 分栏手柄仍可用 |
| 4.7 | 设置保留 | 设置页 4 个 tab、失焦提交、侧栏图标入口均正常 |

---

### Step 5 — 全面检查（源码级，不打包安装、不提交、不推送、不重启宿主）

**功能**
- 对全部改动做静态检查、逻辑回归与源码级完整性验证
- 清理临时产物
- **本阶段不执行**：打包安装、提交、推送、重启宿主服务。四阶段全部通过后，由用户明确确认"可以打包安装"才执行，且安装后才做运行态验证

**技术**
- `node --check client.js` / `node --check index.js`
- 纯逻辑对拍：`selectActivity` 全量用例（置顶序、取消置顶、无置顶、worker 置顶、归档剔除、截断、边界、活动时间变化后顺序不变、按活动时间入选按 id 序展示）
- 提交逻辑用例：空串/越界/非法/未变化/串行队列
- 源码级完整性断言：右栏四处 slot 注册、守卫、三处入口、自动重开、Host schema、旧浮层代码清零、保留项（隐藏侧栏/last-prompt/宽度/git split/设置页）仍在
- 清理项目内 `*.tgz` 临时产物（不动 vendor 已恢复的原版本包）

**完成标准**
- 所有源码级检查 PASS，无 Critical / Important 问题
- 改动范围无越界：9 个未跟踪 `docs/*.md` 未动；不该删的保留项仍在
- 运行态/视觉验收项目全部**保留为清单**，但标记"待用户确认打包安装后执行"，本阶段不执行

**验收标准**
| 编号 | 检查 | 通过标准 |
|---|---|---|
| 5.1 | 语法 | `node --check` 全部 exit 0 |
| 5.2 | 逻辑回归 | 全部用例 PASS（含"按活动时间入选、按 id 序展示、updatedAt 变化后顺序不变"用例） |
| 5.3 | 源码完整性 | 右栏四处 slot / 守卫 / 三入口 / 自动重开 / Host schema 齐备 |
| 5.4 | 浮层清零 | `readActivityPos` / `writeActivityPos` / `data-dragging` 0 命中；保留项仍在 |
| 5.5 | 工作区 | 9 个未跟踪 `docs/*.md` 未被改动 |
| 5.6 | 安装版隔离 | 源码改动未同步到安装版（证明打包安装未在开发中执行） |
| 5.7 | 运行态（待确认） | 打包安装后：右栏可见、列表显示、状态端点 200、主对话区无遮挡——**本阶段不执行** |

---

## 3. 风险与对策

| 风险 | 影响 | 对策 |
|---|---|---|
| 右栏包缺失或版本不兼容 | 插件激活失败（inject 不满足） | `package.json` 固定依赖官方包；不把它当可选依赖。仅当服务已声明但运行时未挂载时由 Step 1 守卫跳过右栏注册，插件其余功能不受影响 |
| per-session 重挂载导致状态丢失 | 展开态/选中态重置 | 定义 `keepMounted:true`；`selectedId` 等为 session 本地态，符合右栏语义 |
| 切会话自动重开与用户主动关闭冲突 | 反复弹出惹人烦 | `closedByUser` 标记 + `autoOpenRightbar` 开关 |
| 浮层 CSS 残留污染右栏 | 定位错乱 | Step 2/4 合并执行：基础 CSS 直接改为右栏形态，删除全部浮层定位/拖拽规则（未引入 `variant` 或中间 wrapper） |
| 与 ds-bot 的 shell 冲突 | 设置/右栏 seat 被占用 | 不碰 `sidebar.settings`、不关官方 shell；仅用 enkeep 自己的 kind/id |
| 打包安装后 DSH 升级导致 slot 变更（用户确认安装后才可能发生） | 右栏 tab 失效 | 全部注册用 `ctx.effect` 包裹并可 dispose；守卫 + 降级 |

---

## 4. 验收总标准（全部满足才算完成）

1. 右栏 tab 存在且可打开，正文显示完整 enkeep 列表，内容与旧浮层一致
2. 主对话区不再被遮挡，无浮层拖拽残留
3. 切会话自动重开、用户主动关闭后不再打扰、开关可关闭
4. 置顶、归档、外派、工作区、设置、持久化、last-prompt、宽度、git 分栏全部无回归
5. 全部源码级静态/逻辑检查 PASS
6. 临时产物清理；**不打包安装、不提交、不推送、不重启宿主**——四阶段通过后由用户明确确认才执行打包安装，提交/推送另行授权
7. 运行态与视觉验收项保留为清单，待用户确认打包安装后执行

---

## 5. 方案审核记录

**审核时间**：2026-12-02
**审核范围**：目标与依据、改动范围、运行验证、回归与遗漏、技术可行性

| 检查项 | 结论 | 理由 |
|---|---|---|
| 目标与依据 | 通过 | 基于实测的 DSH 右栏 slot 契约（`sidebarRightTabs` / `sidebar.right.pane.tab` / `openTab` / `mounted`），非臆测；ds-bot 路线已排除并说明 |
| 改动范围 | 通过 | 明确列出增/删/留三类；不碰宿主源码、不碰官方插件、不碰 9 个旧 docs |
| 每步可执行 | 通过 | 每步含功能、技术、完成标准、量化验收表 |
| 数据一致性 | 通过 | 置顶数组、归档集合、`selectActivity` 两段排序均保持不变；已纳入验收 2.1/2.3/5.2 |
| 边界与失败模式 | 通过 | 缺包守卫、per-session 重挂载、用户主动关闭、幂等、卸载清理均有对策 |
| 回归覆盖 | 通过 | Step 4/5 逐项覆盖 last-prompt、宽度、git split、设置页、持久化 |
| 遗漏检查 | 通过 | 补入 3.2 的详情页按钮兼容（原"打开主设置页"能力不得丢失）；补入 4.3 的残留代码 grep |

### 第二轮审核（逐条重查）修正的问题（共 12 项）

| # | 问题 | 修正 |
|---|---|---|
| 1 | 初稿把 `[data-enkeep-sidebar-hidden]` 的 grid 压制规则列入"删除"——该规则属于独立的"隐藏侧边栏"功能（`client.js:107-111,1564,1967-2013,2317-2320`），误删会破坏该功能 | Step 4 改为明确保留，并在验收 4.3 中加入保留断言 |
| 2 | 初稿新增 `autoOpenRightbar` 配置只写了 Client 侧，遗漏 Host schema（`index.js:36-53` 是唯一声明处，非 volatile 字段的写入会被拒绝） | Step 3 明确同步修改 `index.js` 的 `Config` 与诊断日志 |
| 3 | `priority: 'builtin'` 与外部插件身份不符；`locale: namespace` 指向未注册 namespace 会报错 | Step 1 改为不传 `priority`（默认 `extension`）与不传 `locale`（标题固定中文） |
| 4 | Step 2→4 并存期两个 `ActivityBar` 实例同时调用 `start()`，幂等性未确认 | Step 2 加入并存期守卫（非幂等则合并步骤） |
| 5 | **inject 与守卫自相矛盾**：把 sidebar-right 加进 `inject` 后，缺包时 cordis 直接拒绝激活，验收 1.5「临时移除包仍能激活」不可达 | 明确守卫只管"服务已声明但运行时未挂载"；验收 1.5 改为检查 inject 声明与服务可用；风险表同步修正 |
| 6 | **多余中间态**：Step 2 引入 `variant: floating|dock`，Step 4 又删浮层，floating 分支成为无用的临时代码 | 明确 variant 为并存期临时开关，Step 4 必须清除；验收 4.3 加 `variant`/`floating` 0 命中 |
| 7 | 设置页 tab 仍叫「浮动对话」，迁入右栏后文案不符；0.3 又写"不改设置页形态"，与 Step 3 加按钮的表述有歧义 | Step 3 明确"形态不变、仅文案更新 + 加入口按钮"，`SETTINGS_TABS.label` 改为「对话列表」 |
| 8 | 验收 2.2/5.2 把具体会话 id `session-9427c460` 写死，会话会被归档/超时，长期验证必然失败 | 改为"以执行时真实数据挑应入选会话"，旧 id 仅作样例说明 |
| 9 | `closedByUser` 用 `openTabs` 快照检测不可靠——该快照跨已保存/采纳 Session，可能含当前不可见 tab | 改用 `ctx.sidebarRight.registerCloseHandler`（定义为 tab 显式移除前调用），并说明为何不用 `openTabs` |
| 10 | Step 4 完成标准写"无 localStorage 键残留"，但技术段又写"不主动删除用户已有键"，两条直接矛盾 | 完成标准改为"无代码引用；用户已有键保留不清理" |
| 11 | `[data-enkeep-activity-head]` 的 `cursor:move` 是拖拽头特征，浮层删除后残留 | Step 4 明确改为默认光标（`user-select:none` 可留） |
| 12 | `keepMounted:true` 与"切会话必须重新 openTab"表述有冲突嫌疑 | 1.4 补充说明：body 保持挂载，但 tab 记录按 session 归属，自动 openTab 保留且幂等 |

**审核项 #4 / #6 的实施落实说明**：实际执行时把 Step 2 与 Step 4 合并为同一批源码改动，因此不存在浮层/右栏并存期——没有引入 `ActivityPanel` 包装组件、`variant: floating|dock` 开关或 `data-enkeep-activity-panel` 中间 wrapper（上述表格记录的是方案审核时的决策，非最终实现）。右栏 body 直接渲染 `ActivityBar`，CSS 基础规则直接改为右栏形态；所有 `variant` / `floating` / `data-enkeep-activity-panel` 标识在最终源码中 0 命中。第 4 项"并存期守卫"以"合并步骤"落实，第 6 项"多余中间态"从未产生。

**显式结论：通过**。方案经两轮审核、共 12 项修正后，无遗漏、无错误、无重复多余逻辑、无冲突，也未包含改动/删除不该动内容的指令；可进入执行阶段，严格按 Step 1→5 顺序，每步验收通过后再进入下一步。
