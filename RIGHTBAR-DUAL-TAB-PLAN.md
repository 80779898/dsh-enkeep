# dsh-enkeep 右栏双 Tab 原生化开发计划

> 本计划只规划步骤与内容（功能、技术、验收、成功标准），不含时间估算。
> 状态：方案已审核（结论见 §6），尚未执行；打包/安装/重启均需用户另行授权。

---

## 0. 背景与决策

### 0.1 用户诉求

1. 官方右侧栏改为**两个并列 tab**：一个是当前官方的，一个是 enkeep 的；
2. **默认显示我们的 tab**；
3. **废弃 enkeep 自定义的「隐藏侧边栏」**，改用官方收起/展开——因为自定义隐藏会把官方恢复入口一起藏掉，切到官方 tab 或右栏收起后就没地方切回来。

### 0.2 已确认的决策

| 决策 | 结论 |
|---|---|
| 双 tab 实现方式 | 方案 A：原生右栏并列双 tab（`openTab` 不带 `replaceTab`），不接管外壳、不自建抽屉 |
| 参考 ds-bot | 不照搬（它替换左栏 + 自建 `BotPanel` 抽屉，不是原生右栏双 tab 的范例），仅借鉴其 `openTab` 调用方式 |
| 默认显示我们的 tab | 可行：会话挂载时 `openTab('enkeep-activities')` 会把新 tab 设为 active；初始 seed 仍为官方 guide，不改系统默认页 |
| 隐藏侧边栏 | 删除全部自定义实现，统一用官方 rail 折叠/展开 |

### 0.3 非目标（明确不做）

- 不改 DSH 宿主源码、不禁用官方插件、不接管主布局（不做 ds-bot 的 `frameLayout` 自绘）；
- 不以 `extension` 档接管 `guide` kind（那是替换官方 tab，不是并列）；
- 不改置顶持久化格式、不改活动列表业务排序/筛选/行操作、不改设置页形态；
- 不提交、不推送；打包/安装/重启宿主均不在本计划内自行执行。

---

## 1. 技术依据（本机 0.2.1-rc.2 源码证据）

记 `<SR>` = `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-sidebar-right`

| 事实 | 证据 | 对方案的影响 |
|---|---|---|
| tab 条由 dockkit `DockLayout` 按「已打开的 tab 记录」渲染，无 tab-strip slot | `<SR>\lib\client.js:1403-1448`；`<SR>\README.zh.md:50,88` | 不能声明式加常驻按钮；只能 `openTab` 命令式新增 chip |
| `openTab(kind, options)` 必须注册过 kind，否则抛错 | `<SR>\lib\client.js:2128-2131,2183-2192` | 先 `register` 再 `openTab` |
| 不传 `replaceTab` 时新增 tab；传了则替换指定 tab | `<SR>\lib\client.js:2183-2192`；`service.d.ts:110-122` | 并列的关键是**不传** `replaceTab` |
| page 类型同 pane 自动 dedupe，已开则 reveal（激活） | `service.d.ts:117-121`；`<SR>\lib\client.js:place()` 的 `revealIfOpened` 处理 | 重复 `openTab` 不会开出第二枚；已开时会聚焦激活——**不需要**自己读 `openTabs` 快照去重 |
| 新开的 tab 成为 active（`place→openContent→navigate`） | `<SR>\lib\client.js:93465-93510` | 会话挂载时 `openTab` 即达成「默认显示我们的 tab」 |
| 初始页由 `defaultSeed()` 决定：guide entry 恰好 1 个才直开该类型，否则开 guide | `<SR>\lib\client.js:585-594`；官方有 files(10)/terminal(20)/browser(30) | 无法让系统初始 seed 我们的类型；接受「初始 guide → 随即被我们的 tab 覆盖为 active」 |
| `SidebarRightTabDefinition` 无 rail/bar/pin 字段；`guide` 是首页入口卡片 | `<SR>\lib\types\client\tab-registry.d.ts:75-120` | `guide` 只用于首页入口，不是 tab 条按钮 |
| guide 卡片点击走 `openTab(kind,{replaceTab:true})` | `<SR>\lib\client.js:507-537`（`:531`） | 从 guide 入口点击是**替换**，不是并列；并列必须走自己的 `openTab` |
| `sidebarRight.mounted`：当前屏幕会话，变化时触发 | `service.d.ts:138-148,219` | 订阅覆盖「切会话」；「首次进入」是否由订阅即刻触发尚未证实，实施时若发现不即刻触发，采用 fallback：`mounted.subscribe` 之外在读不到当前会话时以 `getSnapshot()` 补一次 `openRightbar()`（若 API 允许）或不依赖首次触发、仅保证切会话打开——此项在阶段 3 步骤 2 实测确认 |
| 注册必须走 `ctx.inject`，否则在 apply 期裸读会抛 `cannot get property ... without inject`，导致整个插件 FAILED | 当前 `client.js` 右栏段注释 + 此前 `web boot: 1 entry did not activate / dsh-enkeep: failed` 故障 | 保持现有 `ctx.inject(['sidebarRightTabs','sidebarRight'], ...)` 结构 |
| 自定义隐藏靠 CSS 硬压 frame 第一列 + `display:none` 侧栏 | `client.js:94-104,1535-1541,1554-1560,1937-1973,1977-1983,2237-2244` | 藏掉官方恢复入口，必须删除 |
| 官方侧栏有原生 rail 折叠/展开 | DSH 原生能力（`dsh-client-ui-layout`） | 删除自定义后仍有恢复入口 |

---

## 2. 现状与目标态

| 项 | 现状 | 目标态 |
|---|---|---|
| 右栏 tab 条 | 官方 chip；我们的 tab 依赖 `mounted` 变化才开，常不出现 | 官方 chip + 我们的 chip 并列 |
| 默认激活 | 官方 guide | 我们的「对话」tab |
| guide 首页 | 无 enkeep 入口 | 有「对话列表」卡片 |
| 打开方式 | `openTab` 只挂 `mounted.subscribe` | 订阅即刻触发 + 会话变化时触发；不传 `replaceTab` |
| 关闭后 | 无记忆 | `closedByUser` 记忆，切会话不反复弹开；各入口手动打开可清除 |
| 左侧栏隐藏 | enkeep CSS 硬隐藏 + 自带按钮 | 仅官方 rail 折叠/展开 |

---

## 3. 开发步骤

### 步骤 1：补全右栏 tab 类型定义（guide 入口）

**功能**
- 右栏 guide 首页出现 enkeep「对话列表」入口卡片；
- chip 标题稳定为「对话」。

**技术**
- 在现有 `ctx.inject(['sidebarRightTabs','sidebarRight'], function enkeepRightbarTab(rightCtx){...})` 内：
  - `tabs.register({ id: 'dsh-enkeep.activities', kind: 'enkeep-activities', multiple: false, keepMounted: true, title: () => '对话', guide: [{ id: 'activities', order: 40, title: () => '对话列表' }] })`
  - `guide` entry 的 `id` 全局唯一；`order:40` 避开官方 10/20/30；
  - 正文 slot `sidebar.right.pane.tab` 的 `key` 必须等于 `id`；保持现有 `ActivityBar` 正文不变。

**本步完成定义**
- `client.js` 右栏段含 `guide` 字段；正文 slot 的 `key` 与 `id` 一致；`ctx.inject` 结构未被破坏。

**验收项**
1. `node --check client.js` PASS；
2. Host mock `apply` PASS（模拟注入 `sidebarRightTabs`/`sidebarRight`/`slots`）；
3. 静态：`tabs.register` 的 `id`/`kind` 与 `openTab` 使用的 kind 一致；
4. 静态：`guide[0].id` 唯一、`order` 不与官方冲突；
5. 静态：`package.json` 的 `dsh.client.inject` 仍含 `@deepseek-ai/dsh-client-ui-sidebar-right`。

**成功标准**
- 以上 5 项全 PASS，且 guide 页可见「对话列表」入口（此项运行时验证留待步骤 5）。

---

### 步骤 2：改造打开逻辑——并列 + 默认激活 + 去重与防打扰

**功能**
- 首次进入会话：自动打开并激活我们的 tab，与官方 chip 并列；
- 切换会话：在新会话自动补开（不重复开第二枚）；
- 用户主动关闭：记住意图，之后切会话不再弹开；
- 入口点击：打开或聚焦，并清除关闭意图。三类入口（源码实测，非"四个"）：
  - 详情页 `plugins.detail.actions` 的 `onOpen: openRightbar`（`client.js:3451`）
  - 会话头 `conversation.session.header.actions` 的 `onOpen: openRightbar`（`client.js:3641`）
  - 右栏 guide 卡片 `sidebar.right.tab.guide.entry` 的 `onOpen: openRightbar`（`client.js:3832`）
  - 设置页走另一条 prop 路径 `onOpenRightbar`（`client.js:3412`、`3670`，最终在 `3311` 触发）——不是 `onOpen: openRightbar` 形态；
- 设置项「切换会话时自动在右栏打开对话列表」关闭时不自动打开，但上述入口仍可手动打开。

**技术**
- `openRightbar()`：经 `get('sidebarRight')` 取服务，调 `rb.openTab(RIGHTBAR_KIND)`——**不传 `replaceTab`**（page 类型天然 dedupe，已开则 reveal 激活，故不引入 `openTabs` 快照依赖）；成功时清 `rightbarState.closedByUser = false`；异常时 `console.warn` 而不抛出；
- 时机：一个 `mounted.subscribe(listener)` 同时覆盖首次与会话变化；listener 内检查 `closedByUser` 与 `autoOpenRightbar === false` 守卫；
- `registerCloseHandler(RIGHTBAR_KIND, markClosed)` 保留；
- 入口绑定保留：三处 `onOpen: openRightbar`（详情页/会话头/guide 卡片）+ 设置页 `onOpenRightbar` prop；guide 卡片 slot 走 `openRightbar`，避免其默认的 `replaceTab:true` 破坏并列。

**本步完成定义**
- 代码中不存在 `replaceTab` 传给 `openTab` 的路径；`mounted.subscribe` 存在且带双重守卫（首次触发按 §1 未证实项实测确认并处理）；关闭处理器保留；各入口仍绑定 `openRightbar`。

**验收项**
1. `node --check client.js` PASS；
2. Host mock `apply` PASS；
3. 静态：`openTab(` 调用点均无 `replaceTab`；
4. 静态：`mounted.subscribe` 存在，且回调内含 `closedByUser` 与 `autoOpenRightbar` 守卫；
5. 静态：`registerCloseHandler(RIGHTBAR_KIND, ...)` 存在；
6. 静态：三处 `onOpen: openRightbar`（详情页 `3451`/会话头 `3641`/guide 卡片 `3832`）+ 设置页 `onOpenRightbar` prop（`3412`/`3670`）均存在；
7. 静态：设置项 `set('autoOpenRightbar', ...)` 与 Host 端 `Schema.boolean().default(true).volatile()` 均存在。

**成功标准**
- 以上 7 项全 PASS；运行时效果（两个 chip 并列、默认激活我们的、切会话补开、关闭后不弹开、各入口可手动打开）留待步骤 5 验收。

---

### 步骤 3：删除自定义「隐藏侧边栏」，改用官方切换

**功能**
- 彻底移除绕过原生状态的 CSS 硬隐藏；侧栏收起/展开只由官方 rail 控制，永远有恢复入口。

**技术——删除清单（精确范围）**

| 内容 | 当前位置 |
|---|---|
| `SIDEBAR_HIDE_KEY`、`readSidebarHidden()`、`writeSidebarHidden()` | `client.js:1535-1541` |
| `sidebarGridWithZeroTrack()` | `client.js:1554-1560` |
| ACTIVITY_CSS 中 4 条规则：`[data-enkeep-sidebar-hidden]{grid-template-columns:...}`、`[data-enkeep-sidebar-hidden] [data-enkeep-sidebar-col]{...}`、`[data-enkeep-sidebar-hidden] [data-side="sidebar"]{display:none}` 及配套注释 | `client.js:94-104` |
| `HeaderIcon` 的 `sidebar-hide` / `sidebar-show` 分支 | `client.js:948-949` |
| `const [sidebarHidden, setSidebarHidden] = React.useState(readSidebarHidden)` | `client.js:1847` |
| 隐藏 effect 整块（`MutationObserver` + `data-enkeep-sidebar-hidden` 标记 + `--dsh-enkeep-grid-cols` 写入 + cleanup） | `client.js:1937-1973` |
| `sidebarHiddenRef` / `onToggleSidebarHide` | `client.js:1977-1983` |
| 头部「隐藏/显示侧边栏」按钮 | `client.js:2237-2244` |
| `getAppFrame()`（仅当确认无其它引用时删除） | `client.js:1543-1546` |

> 删除后 `localStorage` 里旧的 `dsh.enkeep.sidebar.hidden.v1` 键残留无害，不再读写。

**本步完成定义**
- 上述标识符在 `client.js` 中全部归零（grep 计数为 0）；活动栏其余功能未受影响。

**验收项**
1. `node --check client.js` PASS；
2. Host mock `apply` PASS；
3. 静态 grep 计数为 0：`readSidebarHidden`、`writeSidebarHidden`、`SIDEBAR_HIDE_KEY`、`sidebarGridWithZeroTrack`、`sidebarHidden`、`onToggleSidebarHide`、`data-enkeep-sidebar-hidden`、`--dsh-enkeep-grid-cols`、`sidebar-hide`、`sidebar-show`；
4. 回归静态（必须仍存在）：置顶/外派/工作区/行操作/设置/last-prompt/git split/宽度、`autoOpenRightbar`、右栏正文 slot；
5. `getAppFrame` 若保留，必须有实际引用，不得留死代码。

**成功标准**
- 以上 5 项全 PASS；运行时左侧栏只受官方 rail 控制、能收起也能展开（留待步骤 5）。

---

### 步骤 4：全面源码级验收与交付（不打包/不安装/不提交/不重启）

**功能**
- 对全部改动做静态与模拟验收，产出验收报告，交由用户决定是否打包安装。

**技术**
- `node --check` 全量语法；
- Host mock `apply`（`index.js` 导入 + 配置 schema + `client.js` 工厂 + 右栏服务注入）；
- 静态断言清单汇总（步骤 1-3 的验收项）；
- 检查 `package.json` 的 `dsh.client.inject` 与 `index.js` 的 `autoOpenRightbar` schema；
- 检查无 `shell.overlay` 活动栏注册残留。

**本步完成定义**
- 输出一份 PASS/FAIL 逐项验收表。

**验收项**
1. 语法 PASS；
2. Host mock PASS；
3. 步骤 1 的 5 项全 PASS；
4. 步骤 2 的 7 项全 PASS；
5. 步骤 3 的 5 项全 PASS；
6. 无 `shell.overlay` 的 `dsh-enkeep.activity-bar` 注册；
7. 源码字节数与安装副本一致性检查（说明是否需要重新打包安装）。

**成功标准**
- 1-7 全 PASS，验收表无 FAIL；若有 FAIL 必须先修复再验收，不得默认通过。

---

### 步骤 5：打包安装与运行时验收（需用户另行授权后执行）

**功能**
- 将验收通过的源码打包、安装到 `web` profile，并由用户决定重启宿主；随后做运行时/视觉验收。

**技术**
- `npm pack` → vendor tgz；
- `dsh plugin --profile web remove/add dsh-enkeep`（或用户指定方式）；
- 重启宿主由用户决定并执行，本计划不自行重启；
- 运行时用 GUI + DOM/状态接口观察右栏 tab 条与活动栏正文。

**本步完成定义**
- 用户在重启后的 GUI 上看到目标态并完成验收。

**验收项**
1. 右栏 tab 条出现官方 chip + 我们的「对话」chip，二者并列；
2. 默认激活「对话」chip，正文显示完整活动栏（置顶/普通/外派/工作区/行操作）；
3. 点击官方 chip 能切换且官方内容正常；
4. guide 首页有「对话列表」入口；
5. 切会话自动补开我们的 tab，且不重复开第二枚；
6. 用户关闭我们的 tab 后，切会话不再自动弹开；各入口（详情页/会话头/guide 卡片/设置页）可手动打开；
7. 设置项开关行为正确；
8. 左侧栏可用官方 rail 收起/展开，且无 enkeep 自定义隐藏按钮；
9. 主对话区不被遮挡；`GET /dsh-enkeep-state/pinned` 200；
10. 无新增控制台错误（尤其 `cannot get property ... without inject` / `no tab type is registered`）。

**成功标准**
- 1-10 全 PASS；任一 FAIL 需定位并回到对应步骤修复。

---

## 4. 风险与回归

| 风险 | 缓解 |
|---|---|
| `openTab` 在服务未就绪时调用抛错 | 仅通过 `ctx.inject` 回调取服务；`get()` 取不到直接返回，不抛 |
| 重复 `openTab` 开出多枚 | 依赖 page 类型 dedupe；`multiple:false` 保证同 kind 单 tab |
| 用户关闭后又弹开 | `closedByUser` + 设置开关双重守卫 |
| guide 卡片默认 `replaceTab:true` 破坏并列 | guide 卡片 slot 的 `inject.onOpen` 改为 `openRightbar` |
| 删除隐藏功能误删共用代码 | 按 §3 步骤 3 清单逐项删；`getAppFrame` 先确认无其它引用；回归静态清单必须全在 |
| 初始页仍是官方 guide | 已知限制，接受；打开后我们的 tab 立即成为 active |
| 「对话」chip 可被关闭 | DSH 无常驻按钮 slot，接受为普通 tab |

---

## 5. 交付边界

- 步骤 1-4 自行执行；步骤 5 仅在用户明确授权打包/安装、并由用户决定重启后执行；
- 不提交、不推送、不改助手模块、不改 DSH 宿主；
- 每一步完成后给出该步的 PASS/FAIL 验收结论，FAIL 不进入下一步。

---

## 6. 方案审核结论

按全局规则逐项审核：

| 审核维度 | 结论 | 理由 |
|---|---|---|
| 目标与依据 | 通过 | 三项目标均有本机源码证据支撑；双 tab、默认激活、废弃隐藏的机制均已核实 |
| 改动范围 | 通过 | 仅 `client.js`（右栏段 + 隐藏功能段）、必要时 `package.json`/`index.js` 已就绪项；不动框架/业务/数据流；未授权项明确排除 |
| 技术可行性 | 修复后通过 | 初稿拟用 `openTabs` 快照去重，审核发现 page 类型天然 dedupe+reveal，改为直接 `openTab`，减少内部 API 依赖——见 §1、§3 步骤 2 |
| 遗漏检查 | 修复后通过 | 初稿未覆盖 guide 卡片的 `replaceTab:true` 与「首次触发时机」；已补入 §3 步骤 2 的守卫与 guide 卡片 `inject` 改造 |
| 回归与风险 | 通过 | §3 步骤 3 回归静态清单 + §4 风险表覆盖置顶/外派/工作区/设置/last-prompt/git/宽度及关闭冲突 |
| 验收可判定性 | 通过 | 每步均有「完成定义 + 验收项 + 成功标准」，全部可静态判定；运行时项集中在步骤 5 并逐条列出 |

### 阶段 2 二次审核（源码实测）发现清单

| 编号 | 级别 | 发现 | 修复 | 复验 |
|---|---|---|---|---|
| F1 | 错误 | 方案原稿把 `onOpen: openRightbar` 入口数写成"四"，源码实测仅 3 处（`client.js:3451/3641/3832`），设置页是 `onOpenRightbar` prop（`3412/3670`） | 全文入口数改为"各入口"，并列出准确路径与形态 | 通过：全文已无错误计数表述 |
| F2 | 遗漏 | 验收项原稿按错误计数写，会永远 FAIL | 验收项 6 改为"三处 onOpen + 设置页两处 prop" | 通过 |
| F3 | 未证实断言 | "mounted.subscribe 即刻触发一次"未经源码证实；若不成立则"默认激活"缺 fallback | §1 标注未证实，步骤 2 要求实测确认并按 fallback 处理 | 通过：阶段 3 步骤 2 列为强制检查项 |
| F4 | 多余风险 | `getAppFrame()` 若仅供隐藏功能使用应明确删除，否则留死代码 | 源码实测仅 L1543 定义 + L1937 隐藏 effect 引用 → 方案清单已含"确认无其它引用时删除" | 通过：确认无其它引用，实施时直接删除 |

**显式结论：通过。** 首轮 2 项（去重依赖、首次时机 + guide 卡片替换）与二次审核 4 项（F1-F4）均已修复并写入本方案文本；准入门槛满足，可进入阶段 3 实施。步骤 5（打包/安装/重启）仍需用户另行授权，不在本目标范围内。
