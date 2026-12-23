# 实施进度记录（ACTIVITY-LEFT-COLUMN-PLAN）

> ⚠️ **部分记录已失效（0.2.2 起）**：`+A` 助手对话、外派子树、派生任务计数等
> 记录随 `dsh-assistant` 体系移除。本文档仅作历史记录，**不得作为行为基准**。

目标：左栏覆盖 + 双模式切换；默认 D-2 形态 1、D-3 Enkeep 模式、§2.6 接受 Enkeep 模式下总览页不可达。

| 步骤 | 内容 | 状态 | 验收要点 |
|---|---|---|---|
| Step 0 | 决策与基线快照 | 完成 | 默认值已定；基线以 `node --check` + 旧代码映射记录 |
| Step 1 | 抢占 `sidebar` 单座 + 空壳左栏 | 完成 | `sidebar` 注册只声明 `sidebar.settings`；`priority=freePriority(...,-100)`；模式撤收/重挂 |
| Step 2 | 标题行 + 收窄/显宽 + 模式按钮 | 完成 | 按钮调 `layout.toggleSidebar()`；快捷键提示可选；macOS `shell.leading` 让位 CSS |
| Step 3 | ActivityList 灌入中部 | 完成 | `ActivityBar`→`ActivityList`；去拖拽/定位；空态常驻；动作注入完整 |
| Step 4 | 底部官方设置行 | 完成 | `renderSlot('sidebar.settings',{wide})`；footer 固定、不裁剪 |
| Step 5 | rail 适配 | 完成 | `[data-collapsed]` 只留状态点/图标；tooltip/aria |
| Step 6 | 旧浮层与死配置清理 | 完成 | `shell.overlay`/`showLauncher`/panellist 删除；patch/locale/DETAIL 同步；last-prompt 保留 |
| Step 7 | 模式切换、首帧与 HMR 稳定性 | 完成（静态） | 单一状态源 `Config.sidebarMode`；dispose 顺序；往返逻辑；运行时需宿主刷新验证 |
| Step 8 | 桌面壳适配 | 完成（CSS） | Windows 不重复加标题栏 padding，收起时展开键固定在标题栏；macOS leading 重复入口隐藏 |
| Step 9 | 形态 2（自持宽度 + 让位） | 未启用 | D-2 默认形态 1，本轮不实施 |
| Step 10 | 回归与打包 | 部分 | 静态检查通过；按授权边界不打包/不安装/不重启宿主 |

## 静态检查

- `node --check client.js`：通过（退出码 0）
- `node --check index.js`：通过（退出码 0）
- `client.js` / `index.js` / `cordis.patch.yml` / locale / DETAIL 中 `showLauncher` 引用：0
- Mock smoke（`ctx.slots` + `Config` 桩，不重启宿主）：初始只注册 1 个 `sidebar`（children 仅 `sidebar.settings`，priority -100）；无 `shell.overlay` 浮层、无 `sidebar.panellist`；`settings.section` 与 `conversation.input.dock` 保留；切到 official 时 sidebar 被 dispose，切回 enkeep 重新注册。
- 二次审查修复：移除未使用的 surface 监听器 API / 死 CSS 选择器；修正 Windows 标题栏重复 padding，并为收起态展开键补回固定定位与 `no-drag`；更新过期注释。
- 运行时视觉/交互验收（需宿主刷新后执行）：见计划 §5 回归矩阵

## 未执行项与原因

- `npm pack --dry-run`、`dsh plugin add`、宿主重启：用户授权边界明确禁止，未执行。
- 已安装 profile 的 `cordis.patch.yml` 仍为旧配置（`showLauncher` 等）；本轮只改工作区文件，未改 profile，需在授权安装时同步。

## 修订：改为 shadow 子座位结构（见计划 §9）

- 触发：抢占 `sidebar` 单座导致 `slot "sidebar.settings" is already declared` 启动失败；移除声明后又因官方外壳的 `renderSlot` 不自动注入而崩溃。
- 结论：dsh-bot 从不占 `sidebar` 本体，只 shadow 子座位。实现改为只 shadow `sidebar.workspaces`，官方外壳（收窄/显宽、设置按钮、宽度、动画）全部原生保留，不再移植任何官方按钮。
- 面板行用 `html[data-enkeep-surface] nav[class*="_panelList"]{display:none!important}` 随模式挂/撤；官方模式额外提供 `sidebar.footer.action` 的「E」按钮切回 Enkeep（值写入 profile patch 层，刷新后仍生效）。
- Step 2 / Step 4 / Step 5 / Step 8 的自绘外壳、footer `renderSlot`、rail 与 Windows/macOS 补位代码随本次修订删除。
- 验证：无头 Edge 强刷（不重启宿主）——Enkeep 模式挂载、面板行隐藏、活动列表 313 节点；点「官方」→ 卸载、面板行恢复、出现「E」；点「E」→ 回到 Enkeep；刷新后仍 Enkeep；无 console error / pageerror。
- 注意：实施期曾直接把源码复制到已安装 profile 用于诊断崩溃；最终以 `npm pack` + `dsh plugin` 安装覆盖为准，安装副本必须等同于安装包。

## 修订二：补齐全部子座位（见计划 §10）

- 触发：只 shadow `workspaces` 时，顶部仍是官方 logo/站名、模式键还在自制标题条里，观感像补丁，与 ds-bot「整条侧栏都是自己的」不一致。
- 补齐座位：`sidebar.brand.mark`（`EnkeepMark`，24px，取自 `icon.svg`）、`sidebar.brand.name`（`Enkeep` 600/14px）、`sidebar.workspaces`（活动列表，去掉自制标题条与自制展开键），再加一个常驻的 `sidebar.footer.action`（`id: enkeep-switch`, `order: -300`）双向切换模式。
- 按用户要求保留官方两个按钮：不隐藏官方 `[class*="_toggle"]` 与 `_settingsArea`；只隐藏面板行。官方外壳从此只负责 frame（宽度 clamp、收放动画、顶部开关、底部设置）。
- 删除：`data-enkeep-restore` 的「E」按钮与其 CSS、`data-enkeep-sidebar-header/title/mode/expand` 样式与组件。
- 验证（无头 Edge，安装副本 == 源码 SHA256 `711CE958…` 变更为最新包）：Enkeep→官方→Enkeep→收窄→展开五段均符合预期，无 pageerror。

## 修订三：顶部入口与上下结构

- 官方「新建会话」整行在 Enkeep 模式下隐藏（`html[data-enkeep-surface] [class*="_newSession"]`），位置由我们自己的两个入口取代：`+A 助手对话`（`dsh-assistant-main`）与 `+S 标准对话`（`standard`），各占半宽、32px 高，与官方新建键同高。
- 旧的 `[data-enkeep-activity-toggle]`（会话列表收起键）删除：它与官方顶部收窄键功能重复，收窄交给官方原生键。
- 对话 / 工作区不再用 tab 切换，改为同一滚动容器内的上下两段（`[data-enkeep-section]` + 段标题 + 计数）；工作区段标题右侧保留「新建工作区」「设置」两个小图标入口。
- `activityTab` / `collapsed` 两个 state 随 tab 与收起键一并删除。
- 验证（无头 Edge，强刷）：段结构 `对话 15 个 / 工作区 270 个`；`officialNewSessionVisible=false`；`oldToggle=false`；官方模式两者恢复、我们整块卸载；收窄后新入口 `<0>` 隐藏、rail 仅留状态点；无 pageerror。

## 修订四：去掉侧栏横向滚动条 + 新建按钮对齐官方

- 现象：侧栏底部常驻一条横向滚动条。
- 根因：`[data-enkeep-activity-workspace]` 用 `width:100%` 且默认 `box-sizing:content-box`，`padding:5px 8px` 让它在 244px 容器里撑到 260px；外层 `[data-enkeep-activity-workspace-row]` 又叠 `padding-right:4px`，合计 `scrollWidth 264` 对 `clientWidth 244`，容器是 `overflow:auto` 于是渲染出横向条。
- 修复：滚动容器只留 `overflow-y:auto` + `overflow-x:hidden`；工作区行与行内按钮改 `box-sizing:border-box`；行内工作区按钮由 `width:100%` 改为 `flex:1 1 auto;min-width:0`（右侧 hover 动作按钮从同一行分宽，不再叠加）；`[data-enkeep-section]` 补 `min-width:0`。
- 顺带：两个新建入口换成官方同款样式（38px 高、radius 12、border-l3、elevated 填充、14px/500、官方气泡+加号 SVG 14×14），文案「助手对话」「标准对话」。
- 验证（无头 Edge，安装副本 == 源码）：`scrollWidth 244 == clientWidth 244`、`offenders []`；BASE / HOVER-WS / HOVER-CONV / COLLAPSED / EXPANDED 五种状态均无横向溢出；1024 与 1280 宽度下同样无溢出；按钮 117×38、标签未被截断；无 pageerror。- 滚动条贴分割线（同一轮）：根节点横向 padding 移到内部段落上——`[data-enkeep-sidebar]` 改 `padding:6px 0`，`[data-enkeep-section]` 改 `padding:0 var(--dsh-sidebar-inline-padding, 12px)`，`[data-enkeep-new-row]` 改 `margin:0 calc(var(--dsh-sidebar-inline-padding, 12px) + 2px) 12px`。滚动容器由此铺满官方 `regionArea` 到分割线，纵向滚动条贴住那条竖线；行内容仍内缩 12px。
- 验证：`scrollRight 280 == dividerRight 280`（收窄态 45 == 45），`scrollWidth == clientWidth == 268`，行左/右内缩各 12px，无横向溢出，无 pageerror。

## 修订五：工作区行去掉会话数量 + 删除键对齐对话行

- 需求：每个工作区名后面的会话数量不要显示；删除按钮要和「对话」行里的动作按钮一致，不能影响这一行平时的排版。
- 去掉 `[data-enkeep-workspace-count]` 的渲染与样式（含收窄态选择器），工作区行只剩名称文本。
- 删除键原来走 `data-enkeep-reveal`（常驻占位 + opacity 显隐），会挤压标题；改为与对话行同构的 `[data-enkeep-activity-row-actions]`（`display:none`，`[data-enkeep-activity-workspace-row]:hover/:focus-within` 才 `inline-flex`），并删除 `data-enkeep-workspace-actions` / `data-enkeep-reveal*` 三项 CSS。
- 行容器去掉 `padding-right:4px`（改由动作容器自己留 4px），与对话行像素一致。
- 验证（无头 Edge，安装副本 == 源码 `E446B6D7…`）：`[data-enkeep-workspace-count]` 计数 0；行默认 `actionsDisplay=none`、行宽 244 高 26、标题 228 全宽；hover 后动作出现（20×20）但行宽/行高不变、标题收窄到 204；点删除键弹出「删除工作区」确认且不选中该行；pageerror 0。

## 修订六：工作区行 hover 背景与对话行对齐

- 现象：鼠标移到工作区行上，高亮背景右端比对话行短一截。
- 根因（不是行宽问题）：背景被画在内部按钮 `[data-enkeep-activity-workspace]` 上（`x24 w220`），hover 时按钮要让出 24px 给删除键，背景跟着缩；对话行 `[data-enkeep-activity-item]` 的背景画在行容器上（`x24 w244`），动作键是绝对定位于行内，所以背景始终铺满。实测两侧行容器都是 244×26、radius 6，行宽本来就一致。
- 修复：`data-selected` 上移到 `[data-enkeep-activity-workspace-row]`，hover / selected 背景规则改挂行容器，删除按钮上的两条背景规则；按钮保持 `background:transparent`。
- 曾试过给工作区行补 16px 前导占位以对齐对话行标题的 x48，因工作区行没有状态点、纯空白无意义，已撤销；工作区标题维持 x32（行 24 + 内边距 8）。
- 验证（无头 Edge `enkeep-audit.mjs`）：IDLE `hoverBg transparent`、`convRow {x24,w244,h26}` == `wsRow {x24,w244,h26}`、`overflow sw268 cw268`；HOVER `hoverBg rgb(255,255,255)` 且行仍 244×26、`actionsDisplay flex`；点击某行 `selected:true`、`selectedBg rgb(255,255,255)`、行仍 244×26；收窄 `railW 55`、行高 10；删除键可见；pageerror 0。

## 修订七：工作区列表按最近活跃排序

- 原状：直接吃宿主注册表顺序（`workspaceIds`，新建插到数组头，迁移时按组内最新会话重排），呈现为「新的在上、老的沉底」，`enkeep_trade`（133 会话）排在 `llmdown` 前后、`.dsh` 垫底，看起来是乱的。实测渲染顺序与 `workspace.json` 的 `workspaceIds` 逐项相同，确认插件未做任何排序。
- 新规则：工作区内所有会话取 `sessions.byId[id].updatedAt` 的最大值（与对话列表 `selectActivity` 排序用的是同一字段），倒序；没有可用会话时间时退回工作区 `createdAt`；最后用注册表原序兜底，保证同毫秒也稳定。
- 实现：`workspaceItemsRaw`（过滤 `da-task-`）→ `.map((w, index) => ({ w, index, at }))` → `.sort((a, b) => (b.at - a.at) || (a.index - b.index))` → `.map(entry => entry.w)`；仍随 `useSessions` 订阅实时重排。
- 验证（无头 Edge）：排序前后 DOM 顺序确实变化——旧 `dsh-enkeep, quant_learning, enkeep_trade_rl, …`，新 `dsh-enkeep, enkeep_trade, .dsh, enkeep_trade_tiaojiandan, enkeep_trade_rl, enkeep_ai, fuke, quant_learning, enkeep-web, ek-trade-cxx, ek_im, ek-movie, both-trader, mini_o, llmdown, user, 发票`；`pageerror 0`。用会话目录 mtime 独立复算的顺序与渲染顺序同向（差异来自 `updatedAt` 是会话记录时间、不是文件 mtime）。

## 修订八：外派列表从底部面板改为行内子树

- 触发：外派（派生）会话原本集中在工作区下方的 `DispatchPanel`，与「哪个对话派生的」这层关系断开，翻列表时对不上号。
- 方案：删掉底部面板，把子树挂到派生它的那个助手对话行下面。选中助手行即展开；**再次点击同一行可收起/展开**（不画箭头键，见修订九）；点子树里的外派会话直接打开它，父行保持选中并高亮该子行，避免「打开子会话后树消失」。
- 实现：`WorkerSubtree({ parentId, … })` 取代 `DispatchPanel`，每个实例自带 `seqRef` / `ctrlRef`（`AbortController`）单飞与 5s 轮询，多行展开互不打断；行渲染外层加 `[data-enkeep-activity-group]`，`treeOpen = isAssistantRow && isSelectedRow && collapsedWorkersFor !== it.id`；`data-enkeep-dispatch-*` CSS 整段替换为 `[data-enkeep-worker-*]`（左侧 12px 缩进、无竖线、6px 状态点、当前项 inset 绿条）。
- 随之删除的冗余管线：`lowerCollapsed` / `clearLower` / `registerLowerClear` / `clearLowerRef` 与两处调用、模块级 `dispatchSeq` / `dispatchInFlight` 单例、底部面板的折叠键与 head 计数。
- 验证（无头 Edge，安装副本 == 源码 SHA256 `1AB0352F…`）：共 15 行；选中后子树 `{x39,w229}`、子行 `{x46,w222,h24}`、父行仍 244×26、`scrollWidth 268 == clientWidth 268`；收起 → 子树卸载、再展开恢复；点外派会话（`da-worker-*`）父行保持选中、子行 `current` 高亮；收窄态子树隐藏；无 pageerror。真实接口对现有 4 个助手会话均返回空列表，树渲染用桩数据（真实 `da-worker-*` id）验证。

## 修订九：去掉行首箭头，改为点击整行收起/展开

- 触发：行首箭头（caret）在窄列里占位显眼、影响观感，用户要求「不要显示前面的箭头，只要对话上点击显示和隐藏切换即可」。
- 实现：删除 `[data-enkeep-worker-caret]` 按钮及其 CSS（含收窄态隐藏规则）；`onSelectRow(id, { assistant })` 增加折叠语义——点已选中的助手行时 `collapsedWorkersFor` 在 `id` / `null` 之间切换，点别的行重置为展开；`[data-enkeep-activity-main]` 保留 `aria-expanded`（仅助手行）供读屏与自动化断言。
- 连带清理：`HeaderIcon` 中已无引用的 `collapse` / `expand` / `new` / `sidebar-hide` / `sidebar-show` 五个分支删除，只留实际在用的 workspace / settings / rename / archive / pin / unpin。
- 验证（无头 Edge，安装副本 == 源码 SHA256 `229BB9D2…`）：`[data-enkeep-worker-caret]` 计数 0，行内只剩 3 个动作键图标；选中助手行 `aria-expanded=true`、子树 1 行；再点同一行 → `false`、子树卸载；第三次点 → `true`、子树恢复；点普通会话行 → `aria-expanded` 消失、子树不在；行内标题 x 坐标 48 不变（缩进只作用于子行）；无 pageerror。

## 修订十：子树去掉竖线、缩进收到 12px

- 触发：用户反馈「点开有一个竖线，派生列表感觉前面空的距离有点多」。原样式是 `margin-left:15px + padding-left:6px + border-left 1px`，子行文字落在 x≈68，比父行文字 x=48 右移 20px，在 244px 的列宽里既显远又多一根线。
- 改法：删 `border-left`，`margin-left` 15→12px、`padding-left` 6→0，子行 `gap` 8→6、`padding` 8→6px；子行文字落在 x≈54（比父行多 6px），层级改由「12px 小字 + 状态点 + 轻微缩进」表达。
- 取舍：曾考虑保留竖线（更有从属感）与完全不缩进（更整齐），最终按用户观感选「无线 + 6px」，理由见计划 §12 的方案对比。

## 修订十一：工作区也显示「当前工作区」

- 触发：用户「工作区那边，也要显示当前工作区，具体的显示形式，你参考我们上面对话标识形式」。此前工作区行只有「点选」态（`--dsw-alias-bg-layer-3` 灰底，和 hover 一个颜色），既看不出哪个是当前工作区，也分不清点选与悬停。
- 形式对齐：直接复用对话行的当前项规则——`[data-enkeep-activity-workspace-row][data-enkeep-current]{background:color-mix(in srgb, var(--dsw-alias-state-business-primary,#4c8bf5) 22%, transparent)}`，与 `[data-enkeep-activity-item][data-enkeep-current]` 同色同透明度，实测两者计算值完全相等。
- 判定：`workspaceIdOfSession(sid)` 在可见工作区里找 `sessionIds` 含该会话的那条；`sessionWorkspaceId` 先取当前会话 `groups.current`，没有打开会话时退回最近活跃对话 `items[0].id`；`currentWorkspaceId = selectedWorkspaceId || sessionWorkspaceId`，即「手动点选优先，否则跟随当前会话」。
- 联动：点选工作区即把它设为新建会话落点并高亮；`onSelectRow` 里 `setSelectedWorkspaceId(null)`，打开任意对话后标记立刻交给会话归属推导，不会停留在手动点选的旧值上。
- 边界：外派会话属于 `da-task-*` 隐藏目录，推导不在可见列表里时就不标记；`data-selected` 属性整体改名为 `data-enkeep-current`，与对话行同名。
- 验证（无头 Edge，安装副本 == 源码 SHA256 `55CC7DDB…`）：初始只有 1 条标记 = `dsh-enkeep`，背景 `color(srgb .2549 .4627 .9020 / .22)`；点选 `enkeep_trade` → 标记移动、仍只 1 条；再点 `dsh-enkeep` 的对话 → 标记回到 `dsh-enkeep`，工作区行与对话行背景计算值相等；`pageerror` 0。

## 修订十二：审核问题修复（SIDEBAR-AUDIT-FIX-PLAN 执行）

按 `docs/SIDEBAR-AUDIT-FIX-PLAN.md` 逐条落地，全部改动仍在 `client.js` 与 `docs/`。

1. **当前工作区回退链补一级**（S1）：`workspaceIdOfSession(groups.current) || workspaceIdOfSession(selectedIdRef.current) || items[0]`。此前点开外派会话（不属任何可见工作区）会退到「列表第一行」——而第一行是普通区按 `byIdOrder` 展示的会话，不是最近活跃，于是高亮跳到无关工作区。现在中间插入「侧栏选中的父对话」，外派场景能答对。
2. **座位注册防御**（S2）：`guard(seat, produce)` 把 `try/catch` 放在 `inject()` 回调内（`inject` 是声明等待语义，包在外面抓不到延迟抛错）。单个座位注册失败只损失该座位并打印 `[enkeep] sidebar seat unavailable: <seat>`，不再整条客户端入口失效。
3. **`sidebarMode` 写入失败回滚**（S4）：`setMode` 改为 `Promise.resolve().then(() => form.set(...))`，`accepted === false` 与 Promise 拒绝都走同一个 `rollback()`（带 `mode !== next` 守卫防止覆盖后续切换）；补 `.catch` 消除未处理拒绝。
4. **外派读取三态**（S5）：`fetchDispatchSessions` 返回 `{ ids, failed }`——404（未挂载 dsh-assistant）算「没有外派」，非 2xx/解析失败算失败，`AbortError` 不算失败。`WorkerSubtree` 新增 `failed` 与 `loaded`：首次未取到时不渲染（不再闪「暂无外派对话」），失败显示 `[data-enkeep-worker-error]`「外派列表读取失败，稍后自动重试」，空态与失败态文案分离。收窄态同时隐藏 error/empty。
5. **注释与文案纠错**（S6）：删掉 `client.js` 里重复的两行注释；`12% blue` 改 `22%`（与第 282 行实际值一致）；四处 `+A/+S` 过期表述改为「助手 / 标准两种新建方式」，助手徽标 tooltip 改「助手模式」；提取模块级 `readSidebarMode(form)`，`EnkeepSwitch` / `createSidebarSurface` / `EnkeepSettingsBody` 三处复用（原先三份实现）。
6. **删除死属性**（S7a）：两处 `data-enkeep-section-count` 去掉（全仓无 CSS/JS 消费）。
7. **避免重复打开当前会话**（S7b）：`onSelectRow` 末尾改为 `if (groups.current !== id) openSession(id)`；保留从外派行回到父对话的导航能力。
8. **文档纠错**（S3）：`docs/DETAIL.md` 去掉「行首 caret 收起」，改为「再次点击该行收起（没有独立箭头）」。

9. **（自查补强）座位失败时的降级更完整**：若 `sidebar.workspaces` 座位注册失败，仅靠 `guard` 只会少一块内容，`data-enkeep-surface` 标记仍会把官方「面板行 / 新建会话行」藏着——结果是「官方列表 + 缺入口」的半残状态。现在 `guard` 支持 `onFailure` 回调，workspaces 座位失败时立即摘掉该标记，退化为完整官方侧栏（控制台同时留 `[enkeep] sidebar seat unavailable: sidebar.workspaces`）。

### 决策记录

- **D1（S8）不执行**：`BOOT-FAILURE-DIAGNOSIS.md` 留在仓库根目录。`package.json` 的 `files` 含 `docs`，移入后该诊断文档会随 npm 包发布；它记录的是本机一次启动排障过程，没有对外价值。留在根目录与被审计的「不一致」相比，对外发布面更干净；如需一致性可后续单独决定。
- **D2 执行**（见上第 2 条）、**D3 执行**（见上第 4 条）、**D4 待用户确认**（提交与推送需显式授权）。

### 验证

- `node --check client.js` / `index.js` 退出码均为 0。
- 打包：`npm pack` → `C:\Users\mason\.dsh\profiles\web\vendor\dsh-enkeep-0.1.0.tgz`（289.1 kB，40 个条目，比上一版多一个 `docs/SIDEBAR-AUDIT-FIX-PLAN.md`）。
- 安装：`dsh plugin --profile web remove/add` 成功；源码 / 安装副本 SHA256 均 `870F003512583B3EDF42442DC7CE3B19DD67A4E662465BD507F1B74FA27F958D`；profile `cordis.patch.yml` 六项用户配置未变。
- 浏览器（无头 Edge，`/dsh-assistant-tasks/sessions` 用 fetch 桩模拟三种返回）：
  - Enkeep：对话 15 行、工作区 17 行、品牌 `Enkeep`、切换键「官方侧栏」、官方面板行隐藏、`data-enkeep-section-count` 0 个。
  - 子树列表态：选中助手行后 `[data-enkeep-worker-item]` 1 行；空态：`workerEmpty true`；失败态（桩返回 500）：`workerError true` 且空态不出现。
  - 官方模式：我们的整块卸载、官方面板行恢复、切换键「Enkeep 左栏」；切回正常；刷新后仍 Enkeep。
  - 当前工作区：初始标记 `dsh-enkeep`；选中 `enkeep_ai` 的助手对话并点开其外派会话后，标记仍停在 `enkeep_ai`（修复前会跳走）。
  - `pageerror` / console error 均为空。

## 修订十三：技能段评审问题修复（code-review 后）

- 触发：用户「按照你的建议修复，修复后审核」。上一轮评审结论为「不通过」，含 1 个 Critical、1 个 Important、若干 Minor。
- **C1（Critical）词面板刷新被缓存吞掉**：词面板「↻ 刷新」只 bump 本地计数器，`skillCatalog.fetch` 命中缓存直接返回；唯一清缓存的 `refreshSkills` 只服务侧栏，面板首次加载后再也看不到新技能。
  - 修复：抽出模块级 `refreshSkillsCatalog(sessionId)`（`skillCatalog.clear` + `notify`），侧栏 `refreshSkills` 与词面板刷新键共用；词面板在 `view === 'skills'` 打开时先 `skillCatalog.clear(sessionId)`，把「打开面板」也当成一次真实取数。
- **I1（Important）文档与实现矛盾**：`docs/DETAIL.md` 写了「面板打开时技能段让位」，但方案 §9 明确不做、代码也没有该逻辑。已改为「两个独立展示面，共用同一份官方目录」。
- **M1 跨会话陈旧行**：`skillState` 增加 `sessionId` 字段，只有同一会话才保留旧行；切换会话立即回到 `loading` 空态，不会用新 `cwd` 去分类上一会话的技能。
- **M2 同名去重项目优先**：`SkillsSection` 的 `useMemo` 改两遍扫描（先收项目、再收全局），避免同名时全局版本覆盖项目版本导致「当前项目」少算。
- **M3 重连失效**：失效事件补 `connection/reset`。
- **Nit-1**：删除 `const skillContent = skillContentOf` 别名，`findSkillPrompt` / `insertSkill` / `favoriteSkill` 直接用 `skillContentOf`。
- **Nit-2**：无会话时 `data-enkeep-skills-state` 恒为 `no-session`（不再首帧显示 `loading`）。
- **未采纳 M4（单飞）**：两个展示面各自持有 AbortController，共享 in-flight Promise 会让一方 abort 拖垮另一方，收益（省一次本地 RPC）不抵风险，保持各自取数。
- 验证（无头 Edge，真实后端，`#/session/<id>` 路由；安装副本镜像源码后还原）：
  - 侧栏「刷新」→ `/api/skills/list` 请求 +1（修复前为 0），列表仍 15 条、状态 `ready`。
  - 词面板打开到技能页 → 请求 +1；再点面板「↻ 刷新」→ 请求 +1（同时通知侧栏刷新，故共 2 次，属预期）。
  - `pageerror` / console error 均为空；`node --check client.js`、`index.js` 退出码 0。

### 补充：另一方向的对齐（同一次审核后自查发现）

- **问题**：C1 只修了「面板刷新 → 侧栏看得见」，反方向仍然断链——侧栏点「刷新」会清缓存并通知，但词面板的技能页不订阅 `skillCatalog`，只在打开/切页/自身刷新时才取数，因此「面板开着 + 点侧栏刷新」时面板仍显示旧行；`agent-preset/selected`、`plugin-manager/changed` 失效时同样只刷新侧栏。
- **修复**：`CommonWords` 增加与侧栏对称的订阅 `React.useEffect(() => skillCatalog.subscribe(() => setSkillsRefresh((n) => n + 1)), [])`。任一侧清缓存（含事件失效）都会让另一侧重新取数，两处不再可能显示不同列表。
- **验收**：无头 Edge，`#/session/<id>`，面板停在技能页时点侧栏刷新——`/api/skills/list` 计数 +2（侧栏 1 次 + 面板 1 次），面板行数保持 19、首行 `/code-review` 不变，`pageerror` 空；`node --check client.js` = 0。

## 修订十四：工作区与技能合并为页签（默认工作区）

- 触发：用户「这两个用的比较少，这两个用 tab 叠起来；默认显示工作区」。
- 结构：对话段保持常驻；工作区与技能合并成同一个 `[data-enkeep-section="bottom"]` 页签区，段头变成页签条 `[data-enkeep-bottom-tabs]`，两个页签各自带计数（`工作区 17 个` / `技能 15 个`），当前页签有 `data-enkeep-tab-active` 与 `aria-selected`。段头右侧动作随页签切换：工作区页给「新建工作区 / 设置」，技能页给「刷新技能列表」。
- 拆分：`SkillsSection` 改为 `SkillsPanel`，只渲染 chip 行 + 状态体（根挂 `[data-enkeep-skill-panel]`），标题与刷新键上移到页签条；去重与分桶抽成模块级 `buildSkillBuckets(skills, cwd)`，页签计数与面板共用同一结果（`React.useMemo` 在 `ActivityList` 里算一次）。
- 取舍：不做「记住上次页签」的持久化——默认工作区是明确要求，记上次页签会让默认值形同虚设；也不做技能页懒加载，页签要显示计数就需要数据，缓存命中后成本可忽略。
- 收窄态：段头（页签条）与技能面板一起隐藏，只留工作区行的状态点；展开后页签回到进入收窄前的选择。
- 验证（无头 Edge，安装副本镜像源码后还原）：默认 `active:"workspace"`、工作区 17 行、无技能面板；点「技能」→ `active:"skills"`、技能面板 `ready`、15 行、动作变「刷新技能列表」、工作区行 0；切「当前项目」→ 1 行；切回工作区 → 17 行、技能面板卸载；收窄 → 段头 `display:none`、技能面板不存在；展开 → 回到工作区；`scrollWidth 268 == clientWidth 268`；`pageerror` 与 console error 均为空；`node --check client.js` 退出码 0。
- 审核修复（同日）：①恢复 `[data-enkeep-section-head] strong{font-weight:600;}`（页签化时误删，导致「对话」标题从 600 变 700）；②页签不再伪装 ARIA tabs——`role=tablist/tab` + `aria-selected` 改为 `role=group` + `aria-pressed`（没有独立 tabpanel 容器，不做假关联），并删掉与可见文字重复的 `title`；③`ActivityList` 新增 `collapsed` 入参，收窄态固定渲染工作区行，避免停在技能页收起后 rail 上一条状态点都看不到（展开后仍回到原页签）。
- 复验：`convStrongWeight=600`；页签 `role=null`、容器 `role=group`、`aria-pressed` 随页签正确切换；停在技能页收窄 → 工作区行 17 条、技能面板不渲染，展开 → 回到技能页 15 行；`pageerror`/console error 空；`node --check` 0。
- 修订十五：技能「当前项目」分类改为按项目根上溯（同日，审核反馈）
  - 问题：主机 `dsh-skill-filesystem` 用 `findProjectRoot(cwd)` 向上找项目根，而侧栏原先拿「技能路径是否以 `cwd + \.dsh\skills` 开头」比较；当对话 cwd 位于项目根的子目录（如 `C:\dev\enkeep_trade\enkeep_trade`）时，项目技能会被错归到「全局」，「当前项目」显示 0 条。
  - 修复：新增 `skillProjectRoot(file)` 从技能路径解析出项目根，`classifySkill` 改为「项目根 = cwd 本身或其某个祖先」即算项目；用户级 `~/.dsh`、`~/.agents`、其它项目、无 path 的内置技能仍归全局；`C:\dev\proj2` 不会被 `C:\dev\proj` 前缀误判。
  - 验证：9 组路径用例全部通过（含嵌套 cwd、`.agents`、前缀陷阱、无 cwd）；真机 `#/session/...`（cwd `C:\dev\dsh-enkeep`）全部 15 = 项目 1 + 全局 14，项目页只有 `/dsh-plugin-dev`，`pageerror` 0；`node --check` 0。
  - 范围：仅 `client.js` 内一个函数改写 + 一个辅助函数，未改数据源与接口。

## 修订十六：技能行新增「复制路径 / 查看 / 删除」动作

- 触发：用户「参考工作区的模式，可以有查看、删除的按钮，查看就使用 markdown 显示，删除要弹出对话框，确认才能删除，以防误删」；随后追加「还要增加一个可以复制绝对地址的按钮，方便获取文件地址」。
- Host（`index.js`）：
  - 新增 `GET /dsh-enkeep-skills/body?cwd=…&path=…` 与 `POST /dsh-enkeep-skills/delete { cwd, path }`，与旧的 `/dsh-enkeep-skills` 共用 `x-dsh-enkeep-skills: 1` 头。
  - 安全模型：请求路径必须**等于同一次扫描产出的某个技能文件**（`resolveSkillTarget`），再对 `realpath(root)` 复核 `isInside`；任意文件读不到、删不掉。`cwd` 走严格校验（相对路径 / 不存在 → 400，空值 = 仅用户级根）。
  - 删除语义：bundle（`<name>/SKILL.md`）删整个目录，flat（`<name>.md`）删单文件；`ENOENT` 返回 `{ ok: true, deleted: false }`，其它错误 500 + `console.warn('[enkeep] skill delete failed:', …)`。
  - 正文：读取后剥掉 YAML frontmatter，超过 512 KB 截断并用 `truncated` 标记。
  - 复用既有扫描：`scanSkillsDetailed(cwd)` 让 `scanSkills` 与新路由读同一份条目（含 `file` / `root` / `kind`），项目根仍按 `.git` 上溯（与官方 `dsh-skill-filesystem` 一致）。
  - 三处为可测试性加了 `export`（`resolveSkillTarget` / `handleSkillBody` / `handleSkillDelete`）；新增 `readSkillJsonBody`（与旧的 `readJsonBody` 重名 → 明确区分，旧函数保持原样）。
- Client（`client.js`）：
  - 行内动作区复用 `[data-enkeep-activity-row-actions]` / `[data-enkeep-row-action]`（20×20、hover 与 focus-within 才显示）；`skill.path === ''` 的内置技能不渲染动作区（无文件可读/可删）。
  - 「查看」：`[data-enkeep-modal-wide]` 弹窗，路径 + `MarkdownText` 渲染正文；`MarkdownBoundary`（error boundary）在渲染抛错或 primitives 缺失时退化为 `<pre>` 原文；Esc / 遮罩 / 关闭键均可关，加载与失败各有独立文案。
  - 「删除」：`[data-enkeep-modal-danger]` 二次确认，弹窗里写出绝对路径、影响范围（项目级 / 用户级）、以及「不可撤销」；确认中按钮变「删除中…」且禁用，失败时弹窗保持打开并在弹窗内报错，成功后关闭并 `refreshSkills()`。
  - 「复制路径」：`navigator.clipboard.writeText` → 失败降级 `document.execCommand('copy')`；成功/失败都在底部浮出 `[data-enkeep-copy-hint]`（1.6 s 自动消失），不弹窗、不改草稿。
  - `MarkdownText` 是 memo/forwardRef 包装的对象而非普通函数，探测改成「函数或带 `$$typeof` 的对象」，否则会静默退化成 `<pre>`。
- 验证：
  - Host 直连（`%TEMP%\enkeep-skill-routes.mjs`，进程内调真实 handler，19 项）：扫描含 `.dsh` / `.agents` 两根、嵌套 cwd 上溯到 `.git`、bundle/flat 分类、`file` 指向 `SKILL.md`；相对路径 400、不存在 404、根外 403、相对 cwd 400；body 200 且剥 frontmatter、缺头 403；删除成功且不动兄弟技能、删 bundle 整目录、重复删除 404、根外 403。
  - UI（无头 Edge，body/delete 路由打桩，宿主未重启）：hover 出现三键各 20×20、行高仍 26；复制后剪贴板 `C:\dev\enkeep_trade\.dsh\skills\tdx-http-api\SKILL.md` 且提示「已复制技能路径」；查看弹窗渲染出 `h1` / `strong`（markdown 生效）、关闭与 Esc 均生效；删除弹窗含危险提示与路径，确认后发出 `POST /dsh-enkeep-skills/delete` 并关闭；读取失败显示「读取失败：…」，删除失败弹窗保持打开并显示「删除失败：…」；17 行里 8 行有动作、9 行（内置）无动作；点行本体仍插入 `/tdx-http-api `；收窄态技能面板不渲染；`pageerror` / console error 空。
  - `node --check client.js` / `index.js` 退出码 0。
- 未覆盖：宿主实际路由需重启后才会挂载（授权边界内未重启），故 HTTP 层用进程内直连代替；`MarkdownBoundary` 的渲染期崩溃路径未构造真实崩溃用例。

## 修订十七：技能查看改为「覆盖右侧聊天区」的整块阅读面

- 触发：用户「你这个弹窗为什么不参考 dsh-enkeep 里的设置界面那样覆盖右边全部区域呢」。
- 依据：实测官方设置页（我们自己的 `settings.section` 就渲染在里面）`enkeep-set-root` 的盒子是 `280,0,1000,900`，与布局的 `_centerCol` 完全重合——设置页是**替换中栏**，不是弹小窗；因此技能详情也照这个形态做。
- 实现（`client.js`）：
  - 新增 `measureCenterColumn()`：读 `[class*="_centerCol"]` 的 `getBoundingClientRect()`，拿不到就退化为整个视口。
  - 新增 `SkillViewer({ skill, state, onClose })`：`position:fixed` + 实测边界，`z-index:1000`，白底、左侧 1px 分隔线 + 轻微外阴影；结构为「头部 48px（`/技能名` + 等宽路径 + × 关闭）」+「正文区（`overflow:auto`，内层 `max-width:760px`，14px/1.75）」。
  - 跟随布局：`window.resize` + 对 `_centerCol` 的 `ResizeObserver`（侧栏收窄/展宽不会触发 window resize，必须观察元素本身）。
  - 渲染仍走 `portalToBody`（`position:fixed` 相对视口解析）；`Esc` 关闭沿用既有 effect。
  - 删除不再使用的 `[data-enkeep-modal][data-enkeep-modal-wide]`、`[data-enkeep-modal-head]`、`[data-enkeep-modal-close]`、`[data-enkeep-skill-view-body]` 规则；`[data-enkeep-viewer*]` 12 条新规则。
  - 删除技能仍用居中确认弹窗（危险操作需要「明示 + 阻断」，铺满整块反而不像确认），这是与设置页刻意不同的一处。
- 验证（无头 Edge，`body` 路由打桩）：
  - 侧栏可点：`elementFromPoint(40,120)` 仍命中 `[data-enkeep-sidebar]`。
  - 关闭键与 `Esc` 都能关（关闭后节点数 0）。
  - 侧栏收窄：viewer `x 280 → 56` 且等于 `centerCol.x`；展开回到 `280`；窗口缩到 1080×760 后宽度仍等于中栏宽度。
  - `pageerror` 空；`node --check client.js` = 0。
  - 安装目录验证时镜像源码（`42F250B7…`），验证后已还原为已发布版 `87DD1BD4…`。
- 文档：`docs/DETAIL.md` 第 8 行补充「查看器不是弹窗，而是与设置页同一种整块中栏阅读面」。

## 修订十八：技能查看器崩溃修复 + 排版对齐 dsh-web

- **真实缺陷（线上可见）**：打开技能查看器时控制台报 `TypeError: Cannot read properties of undefined (reading 'code')`，正文一片空白。
  - 根因：官方 `MarkdownText` 的代码块渲染器读 `labels.code.copyLabel` / `labels.code.copiedLabel` / `labels.code.toolbarLabels`（前端 bundle `index-CN7NIWNw.js` 字符 840423 处 `QF(e,t,r)`；`labels.*` 的全部用法是 `code` 与 `footnotes`），我们只传了 `{ text }`，正文里一旦有围栏代码块就抛错。
  - 修法：新增 `MARKDOWN_LABELS`（代码块「复制代码/已复制/自动换行」+ 脚注标题），随 `labels` 传给 `MarkdownText`；`MarkdownBoundary` 的 `<pre>` 兜底保留。
- **排版对齐 dsh-web**：不再自拟 14px/1.75，改用官方 markdown 的设计令牌：
  - 容器 `font:var(--dsw-font-markdown-base)`、`color:var(--dsw-alias-label-primary)`；
  - 标题 `--dsw-font-markdown-h1..h4`、`strong{600}`、`:where(h5,h6)` 用 base-strong；
  - 段落/列表 `margin:16px 0`、`padding-left:18px`、`li::marker` 用 `label-secondary`；
  - 链接 `--dsw-alias-link` + 500 字重 + 虚线 hover；`hr` 用 `--dsw-alias-border-l2`；`blockquote` 左 2px `label-caption`；
  - 行内码 `.875em` + `--dsw-alias-markdown-inline-code` 底 + `--dsw-alias-border-l1` 描边 + `--dsw-radius-sm` + `--ds-font-family-code`；`pre` 同族等宽、`overflow:auto`；
  - `table` 合并边框、单元格用 `--dsw-alias-border-l2`；
  - 首/末子元素去外边距（与官方 `:first-child{margin-top:0!important}` 一致）。
- **内容适配整块区域**：`[data-enkeep-viewer-inner]` 上限 760px → **900px**（居中），正文内边距改 `36px clamp(24px, 4.5vw, 72px) 64px`，宽屏下不再是一条窄柱，窄屏自动收边。
- 验证（无头 Edge，真实后端）：
  - 1280×900：`viewer 280,0,1000,900`；`body padding 36px 57.6px 64px`；`innerW 884`；
  - 计算样式：`inner 15px/25px 400 rgb(15,17,21)`、`p` 同、`h1 22px/31px 700`、`h2 20px/29px 700`、`a rgb(65,118,230) 500`、行内码 `11.375px`（表格单元格上下文）、`pre 13px`；
  - `hasH1/hasH2/hasPre/hasTable` 全部 true、`hasRawFallback false`、正文 5377 字；
  - 1024×800：`viewer 280,0,744,800`、`bodyOverflowX 0`、`innerW 651`、表格与代码块宽度都 651（不溢出）；
  - 代码块工具栏出现「复制代码」按钮文案；`Esc` 关闭后节点数 0；侧栏收窄 `before 280,744 → after 56,968`（边界跟随中栏）；
  - `pageerror` / `console error` / `[enkeep]` 警告全部为空；`node --check client.js` = 0。
- 说明：本轮验证时安装目录镜像源码（SHA `11EA4F2A…`），保持镜像状态便于现场刷新核对；正式安装仍需 `npm pack` + `dsh plugin --profile web remove/add`。

## 修订十九：深色主题正文「压白」可调（darkTextTone）

现象：用户使用 DSH 深色主题时，本插件表面比同屏的 VS Code 刺眼。

澄清后的范围：用户明确「只要改一下着颜色，那个白色即可」——**只改正文文字色**，背景、hover、边框、链接、代码块一律沿用 dsw 令牌。第一版曾整块套用 VS Code 色板（局面、底、边框都换），已按用户要求整体撤回，只留文字色这一项。

根因（实测，不是推断）：官方只有一条规则给 markdown 定色——`._markdown_1ypvv_5{…;color:var(--dsw-alias-label-primary)}`（`dsh-web-frontend/dist/assets/index-BxpfOGf3.css` 偏移 29595，优先级 `(0,1,0)`）。查看器 DOM 是 `[data-enkeep-viewer-inner] > div > div > div._markdown_*`，而官方的这条规则压在中间层，因此只给外层容器设色无效，标题、段落、列表仍是近白 `#f9fafb`。修法是单独命中 `[class*="_markdown_"]`（用属性片段而非带哈希的类名，避免 DSH 升级失效）。

实现：

| 位置 | 改动 |
| --- | --- |
| `index.js` | 新增 `darkTextTone: Schema.union(['default','soft','dim']).default('soft').volatile()` |
| `cordis.patch.yml` | 新增 `darkTextTone: soft` |
| `client.js` | `DARK_TEXT_TONE = { default: '', soft: '#cccccc', dim: '#b9b9b9' }`、`readDarkTextTone(form)`（非法/缺失回落 `soft`）、`bindDarkTextTone(root, form)`（写变量 → `form.subscribe` → 释放时移除变量并退订） |
| `client.js` | apply 内 effect `'enkeep: dark-text-tone'`：把变量写到 `documentElement`（侧栏在 shell 内、查看器是 portal，只有 `:root` 能同时覆盖两者） |
| `client.js` | 三条深色规则都写 `color:var(--enkeep-fg,var(--dsw-alias-label-primary))`：侧栏根、查看器根、查看器内 `[class*="_markdown_"]`；**删除** `[data-enkeep-viewer-inner]` 里那句显式 `color`，让它继承 |
| `client.js` | 设置页「活动左栏」新增「深色文字亮度」三档（跟随 DSH / 柔和 / 更柔和），`choice()` 补 `aria-pressed` |

三档取值（深色实测，无头 Edge + 真实令牌）：

| 档位 | 变量 | 侧栏行 / 页签 | 查看器 markdown（h1/p/行内码） |
| --- | --- | --- | --- |
| 跟随 DSH | 移除（回落令牌） | `rgb(249,250,251)` | `rgb(249,250,251)` |
| 柔和（默认） | `#cccccc` | `rgb(204,204,204)` | `rgb(204,204,204)` |
| 更柔和 | `#b9b9b9` | `rgb(185,185,185)` | `rgb(185,185,185)` |

回归：链接始终 `rgb(122,170,255)`、代码块底未被改动（三条规则只写 `color`，静态核对 `background/opacity` 命中 0）；浅色主题下即使变量存在，文字仍 `rgb(15,17,21)`（规则只挂在 `body[data-ds-dark-theme]` 下）；侧栏收窄 `280→55`、官方模式 `ours=0 / panelNav=1`、切回 Enkeep 均正常；`pageerror`/`console error` 0。

单测（`bindDarkTextTone` + `readDarkTextTone`，假 root / 假 form，12 项全过）：初始写入、随 form 切三档、`default` 移除变量、释放后移除变量且退订、释放后不再写入、旧配置缺字段回落 `soft`、form 为 null 不崩、style 抛错被 `console.warn` 吞掉。

限制：本轮验证时宿主进程仍运行改动前的 `index.js`（未重启），因此**新增配置字段在运行中的宿主里还不在 schema 内**，端到端切档要等宿主重启（或 `dsh plugin` 重装后下次启动）才生效；上述 CSS 契约、设置页与 effect 逻辑均已分别验证。安装目录在验证后已还原为线上版。

范围：`index.js`、`cordis.patch.yml`、`client.js`、`docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`、`docs/DARK-TEXT-TONE-PLAN.md`；未动结构、未动行为、未动其它插件。

## 修订二十：深色文字亮度覆盖聊天区正文（用户反馈补充）

- 反馈：上一版只压了侧栏，聊天记录里的正文仍是近白（`#f9fafb`），左右两块不同步。
- 原因：聊天正文同样由官方 markdown 容器自己声明 `color:var(--dsw-alias-label-primary)`，而上一版只命中了 `[data-enkeep-viewer] [class*="_markdown_"]`，没覆盖聊天区。
- 改动：`C:\dev\dsh-enkeep\client.js:253` 把命中范围从「查看器内的 markdown」放宽为全局 `body[data-ds-dark-theme] [class*="_markdown_"]`，聊天记录、查看器、工具卡片共用一条规则；侧栏与查看器容器规则保留。
- 实测（无头 Edge，深色）：聊天正文 p / strong / inline code 全部 `rgb(204,204,204)`；移除 `--enkeep-fg`（default 档）后回到 `rgb(249,250,251)`；浅色下仍 `rgb(15,17,21)`，不受影响；`pageerror` 0。
- 影响面：只改文字色，背景/引用条/代码块底色不变；`default` 档等于完全恢复官方观感。

## 修订二十一：深色文字三档重定（中间值口径）

- 反馈：柔和档 `#cccccc` 偏暗 → 先提到 `#dcdcdc` → 再改为「官方白与 `#dcdcdc` 的中点」`#ebebeb` → 最终定为「`#ebebeb` 与 `#dcdcdc` 的中点」`#e4e4e4`。
- 计算：`#ebebeb` = (235,235,235)，`#dcdcdc` = (220,220,220)，逐通道算术平均 227.5 → 四舍五入取 228 → `#e4e4e4`。
- 最终梯子：跟随 DSH `#f9fafb` / 柔和 `#e4e4e4`（默认）/ 更柔和 `#dcdcdc`。
- 改动：`C:\dev\dsh-enkeep\client.js` 的 `DARK_TEXT_TONE` = `{ default: '', soft: '#e4e4e4', dim: '#dcdcdc' }`；档位名、默认值与配置键不变。
- 实测（无头 Edge，深色）：柔和 `rgb(228,228,228)`、更柔和 `rgb(220,220,220)`、跟随 DSH `rgb(249,250,251)`；侧栏与聊天区同步；`pageerror` 0。
## 修订二十二：深色文字色全部收归本插件样式表

- 反馈：`#f9fafb` 在别的地方还在出现；且要求写在我们自己的样式里，避免 DSH 升级影响。
- 排查：深色下仍为官方近白 `rgb(249,250,251)` 的位置共四类 —— ①侧栏「助手对话 / 标准对话」按钮（继承官方 `--dsw-alias-label-primary`）；②查看器里的 shiki 代码块（`pre` 带内联 `color:var(--shiki-foreground)`，该变量未定义导致声明失效、回落到继承官方近白）；③代码块外层容器 `md-code-block` / `_bannerWrap_` / `_content_`；④删除确认弹窗的 `strong` / `p` / `仅路径 code`。
- 改法（全部写在 `C:\dev\dsh-enkeep\client.js` 的 `ACTIVITY_CSS` 内）：
  - 深色规则改为覆盖我们全部自有根：`[data-enkeep-sidebar]`、`[data-enkeep-viewer]`、`[data-enkeep-modal]`、`[data-enkeep-copy-hint]`、`[data-enkeep-last-prompt]`。
  - 子元素补漏：`[data-enkeep-new]`、`[class*="md-code-block"]`、`[class*="_bannerWrap_"]`、`[class*="_content_"]`、`pre`、`code`、`[data-enkeep-modal] strong/p/code`。
  - 定义 `--shiki-foreground: var(--enkeep-fg, #f9fafb)`（只在查看器根、只在深色），让内联声明能解析。
  - 所有深色规则的回落值由官方令牌 `var(--dsw-alias-label-primary)` 换成字面量 `#f9fafb`（= 当前官方深色正文色），因此 **不再依赖 DSH 令牌名**；官方 markdown 容器仍用 `[class*="_markdown_"]` 这一 CSS 模块前缀匹配（跨版本稳定）。
- 实测（无头 Edge）：深色 柔和 → 侧栏 / 聊天正文 / 查看器 markdown / 代码块 / 删除弹窗全部 `rgb(228,228,228)`；更柔和 → 全部 `rgb(220,220,220)`；切回「跟随 DSH」（移除变量）→ 全部 `rgb(249,250,251)`；浅色不受影响（全部 `rgb(15,17,21)`）；逐元素扫描我们四个面，命中官方近白的元素数 = 0；`pageerror` 0。
- 结论：「跟随 DSH」现在等价于字面量 `#f9fafb`，若将来 DSH 改了深色正文色，只需改一个常量，不依赖其令牌体系。
## 修订二十三：深色文字覆盖面的审后修补

自查「修订二十二」后发现两处遗漏与两处冗余，已修：

1. **死选择器（Important）**：`[data-enkeep-last-prompt]` 与实际属性 `data-enkeep-lastprompt` 不一致，规则永远不命中。已改为 `data-enkeep-lastprompt`。
2. **漏两处自有内容（Important）**：品牌名 `Enkeep` 与底部模式切换键都渲染在官方座位里（`sidebar.brand.name` / `sidebar.footer.action`），不在任何自有根下，深色下仍是 `#f9fafb`。已给品牌名加 `data-enkeep-brand`，并把两者并入深色规则。
3. **选择器过宽（Minor）**：`[data-enkeep-viewer] [class*="_content_"]` 收窄为 `[data-enkeep-viewer] [class*="md-code-block"] [class*="_content_"]`。
4. **注释重复（Minor）**：中英文两段注释描述同一组规则、且"最后一个选择器"的说法已不成立，合并为一段中文注释并列出四类覆盖范围。

复核数据（无头 Edge）：深色柔和 → 侧栏行 / 品牌名 / 切换键 / 聊天正文 / 查看器 markdown / 代码块 / 删除弹窗全部 `rgb(228,228,228)`；更柔和 → 全部 `rgb(220,220,220)`；跟随 DSH → 全部 `rgb(249,250,251)`；浅色不受影响；扫描自有根与官方座位内的自有元素，命中官方近白 = 0；`pageerror` 0；`node --check` 0。

## 修订二十四：深色文字覆盖设置页与词面板，查看器正文回到满宽

- 触发：用户要求把设置页分区一起压暗（此前只有侧栏/查看器/弹窗），并指出技能查看器正文又变回居中窄柱。
- 根因一：设置页与词面板的样式大量写 `color:var(--dsw-alias-label-primary)`，深色下解析为官方近白 `#f9fafb`；`--enkeep-fg` 当时无条件写入 `:root`，不能直接拿来替换（浅色会被套成深色文字）。
- 根因二：`[data-enkeep-viewer-inner]` 又变回 `max-width:900px;margin:0 auto`（早先的满宽修正被后续改动覆盖），宽屏下正文停在中间一条窄柱。
- 改法：
  - `bindDarkTextTone` 改为**只在深色时**写入 `--enkeep-fg`，并用 `MutationObserver` 观察 `body[data-ds-dark-theme]`，运行时切主题时变量随之出现/移除；浅色下变量不存在，所有 `var(--enkeep-fg, <官方令牌>)` 自动回落。
  - 全量把 18 处 `var(--dsw-alias-label-primary)` 改为 `var(--enkeep-fg, var(--dsw-alias-label-primary))`，覆盖 `.ekeep-set-*`、`.ekeep-p-*`、`.ekeep-w-*`、`[data-enkeep-new]`、上次提问条。
  - 给 `.ekeep-set-root`、`.ekeep-set-body`、`.ekeep-w-root` 补继承色，避免没有显式颜色的文本仍吃官方近白。
  - `[data-enkeep-viewer-inner]` 改 `width:100%;max-width:none;margin:0;box-sizing:border-box`。
- 验证（无头 Edge，1440×900，深色柔和）：
  - 设置页：页签 `rgb(228,228,228)`、`.ekeep-p-kw` 同色、`.ekeep-*` 内近白元素 0 个（修完后）。
  - 查看器：root / `_markdown_` / `md-code-block` / `_content_` / `_bannerWrap_` / `pre` / `code` 全部 `rgb(228,228,228)`，近白 0。
  - 复制提示与删除确认弹窗：`rgb(228,228,228)`，近白 0。
  - 浅色：变量为空，设置页页签 `rgb(15,17,21)`、侧栏行同色。
  - 宽度：查看器 1160、body 1159、inner 1029（仅阅读内边距），横向溢出 0。
  - `pageerror` 0、`node --check` 0。
- 副作用修正：自动化点击曾误触底部切换键把 profile 的 `sidebarMode` 写成 `official`，已还原为 `enkeep`。


## 修订二十五：常用提示词迁入侧栏「提示词」页签

- 背景：输入框底部那一行高频提示词只占很窄一条，长提示词显示不全，也没有新增/修改/删除的入口。
- 现状：`conversation.composer.dock` 只保留一个无渲染的桥组件，负责注册 `wordStore` 的插入器；底部提示词行、`quickPromptCount` 截断、`[data-enkeep-quick*]` 与 `[data-enkeep-composer-current]` 样式全部移除。
- 侧栏底部第三枚页签「提示词」：按使用次数降序、`全部 / 全局 / 当前项目` 三档、行内右侧「修改 / 删除」、页签右侧「＋」新增；点击行把正文插进输入框并累加次数（与词面板同一份存储）。
- 修改：与技能查看器同一套整块阅读面（盖住聊天区，跟随收窄/窗口变化），表单为「关键词 + 正文 + 保存位置（仅新增可选）」；删除：复用居中确认弹窗，明确「只从列表移除，已插入的内容不受影响」。
- 配置：`quickPromptCount` 从 schema、`cordis.patch.yml` 与设置页移除（宿主对未知键静默忽略，已实测）。
- 验证：页签默认「工作区」；提示词 21 条、降序正确；插入累加计数；新增/修改/删除往返生效；Esc 关闭编辑面；收窄隐藏；官方模式卸载；`pageerror` 0。

## 修订二十六：提示词页签的二轮审核修复

- `wordStore` 插入器由单槽改为 `Set` + `runInserter`（后者优先）：此前 `ComposerDock` 与词面板争用同一个槽，最后注册的一方卸载后槽位永久为空，侧栏点击会静默失效。
- `upsert` 返回写入结果，`savePrompt` 据此在失败时保留编辑面并提示，而不是「存不上也关窗」。
- 无会话时点「当前项目」chip 不再写存储（原来视图回落「全部」看着没反应，却把 `mode='current'` 同步进了宿主）。
- 去掉恒为 false 的 `busy` 死分支；行归属改为预计算 `Map`（原为每行 `some()` 的 O(n²)）；「＋」补 1 行 CSS；删掉无样式消费的 `data-enkeep-editor-scope`。
- 统一标签口径：侧栏页签与词面板共用 `promptText`（`关键词：正文`），删除确认弹窗改用 `promptTitle`（截 28 字），不再把整段正文打两遍。
- 清理过期注释：`高频行`/`quick row`/`quick chips` 三类残留、重复的收窄态注释、`遮罩点击同样关闭`（编辑面没有遮罩）。
- 文档：`docs/DETAIL.md` 补第三枚页签与提示词行为，并修掉深色文字条目里 `soft/#cccccc` 与 `soft/#e4e4e4` 自相矛盾的表述。
- 验证：`node --check` 0；三页签、排序、插入、新增/修改/删除、收窄、官方模式、深浅色回归见本轮汇报。
- 第三轮审核追加三处：删掉编辑面调用处残留的 `busy: promptEditor.busy` 死属性；`insert(id)` 改成「插入成功才累加使用次数」（原来插入失败也 +1，会污染「按频率排序」的数据）；无会话时「当前项目」chip 置 `disabled`（原来点了静默无效），并补 `[data-enkeep-skill-filter]:disabled` 样式。
- 追加修正（回归中发现）：dock 桥的座位名写成了 `conversation.composer.dock`，而宿主真正声明的是 `conversation.input.dock`（上次提问条用的就是这个），所以桥从未挂载过——关掉「输入框常用词」后侧栏插入确实失效。改为 `conversation.input.dock` 后，同一套「关掉词面板」条件下侧栏插入恢复正常（实测草稿写入 58 字符），插入器 `Set` 的兜底也才真正生效。

## 修订二十七：对话区与底部页签区各自滚动

- 背景：对话列表和底部页签区原先共用一个滚动盒 `[data-enkeep-activity-scroll]`，页签里的提示词一多，对话列表和页签内容会一起上下滚动，段头和页签条也被卷走。
- 结构：删掉该共用滚动盒，改成两个同级区域——对话段 = `section[data-enkeep-section="conversations"]`（固定段头 + `[data-enkeep-conversations-scroll]` 自滚），底部段 = `section[data-enkeep-section="bottom"]`（固定页签条 + `[data-enkeep-bottom-scroll]` 自滚）。两块地位等同于官方底部的设置行/切换键，谁也不吞谁的空间。
- 尺寸：对话段 `flex:1 1 auto;min-height:96px`（吃掉剩余高度）；底部段 `flex:0 0 auto;max-height:min(45%, 380px)`（被页签内容撑开、到上限自己滚）。两个滚动体都 `overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain`；背景不单独声明，沿用官方侧栏底色（正式实现里没有 `--enkeep-panel` 这个变量）。
- 验证（无头 Edge 1440×900，提示词 22 行）：对话段 `y130 h341`、对话滚动体 `scrollH 319 = clientH 319`；底部段 `y483 h333`（45% 上限）、底部滚动体 `scrollH 599 > clientH 297`；把底部滚到 200px，对话区滚动位仍是 0、段头仍在 `y130`、页签条仍在 `y485`；把对话区滚到 120px，底部滚动位仍是 200；切「技能」页签底部段缩到 `h89`、对话段涨到 `h585`，切回恢复；有会话时对话滚动体 `scrollH 494 > clientH 319` 独立滚动；横向溢出 0；`pageerror` 0。
- 文档：`docs/DETAIL.md` 第 8 行同步说明「两段各自滚动、页签条与段头常驻」。

## 修订二十八：切换键收成 32×32 图标（方案 C）+ 滚动条回到贴线

- 触发：用户选定方案 C（「收成 32×32 图标，与『更多』右侧或设置图标同排，不增加行，失去文字提示靠 tooltip」）；同一轮反馈「竖滚动条又离侧栏右侧竖线远了很多」，并要求参考官方滚动条（又细又暗）。
- 根因一（多一行）：官方 footer 是**两行**——`footerActions`（`sidebar.footer.action` 列表，任何注册项都在这里独占一行 32px）+ `settingsArea`（官方「更多」行，32px）。我们注册的带文字切换键把上面那行撑起来，整条侧栏白多 32px。
- 根因二（滚动条离缝）：修订二十七把 12px 横向内缩放到了外层 `section` 上，滚动体（`[data-enkeep-conversations-scroll]` / `[data-enkeep-bottom-scroll]`）右边缘因此被推进去 12px，滚动条画在 268 而不是 280；共用滚动盒时代滚动体是铺满的（右边缘 = 分割线），所以对比之下「缝变大了」。
- 改法（均在 `client.js` / `ACTIVITY_CSS`）：
  - `[data-enkeep-switch]` 去掉文字，改 32×32（`padding:0`、`justify-content:center`），`title` + `aria-label` 承担提示（文案不变：`切换到官方侧栏` / `切回 Enkeep 左栏`）。
  - 新增 `data-enkeep-switch-seat`（只在 `sidebar.footer.action` 注册成功后挂到 `documentElement`；卸载或注册抛错立即摘除），CSS 用它作作用域：`[class*="_footArea"]{position:relative}` + `[class*="_footerActions"]:has([data-enkeep-switch]):not(:has(button:not([data-enkeep-switch]))){position:absolute;right:-2px;bottom:4px;height:32px;width:auto;z-index:2}` —— 动作行移出文档流（`footArea` 72→40），图标钉在「更多」行右端（右缘 270 = 「更多」行出血后的右缘，`y 858..890` 与「更多」行同带）。`:not(:has(button:not(...)))` 是共存护栏：别的插件也往这个座位注册按钮（如 ds-bot 的 `BotReturn`）时退回普通文档流，两枚按钮各占一行而不是叠在同一位置。
  - 收窄成 56px rail 时该规则回落 `position:static`（栏内放不下并排两个 32px 图标），切换键仍占「更多」图标上方一行；rail 规则的 `:has` 守卫与绝对定位规则同形，否则会因 `:has(button…)` 的类型选择器把特异性反超。
  - 滚动体改回铺满（`padding:0 12px` 放在滚动体内部，`section` 不再设横向内缩），右边缘回到 280；同时**删掉**本地那份 `::-webkit-scrollbar` / `scrollbar-width` / `scrollbar-color` 声明，直接继承官方 theme（`::-webkit-scrollbar{width:var(--dsh-scrollbar-width)}` = 5px、`--dsh-scrollbar-thumb` 由侧栏外壳重绑到更暗的 L2、指针离开时置 `transparent`）。
- 验证（无头 Edge 1440×900；改造后 25 项 + 安装后复验 22 项断言全过）：
  - 切换键 `32×32 @ x238..270 / y858..890`，与「更多」行 `x10..270 / y858..890` 同带且右缘对齐；`footArea` 72→40，`regionArea` h 752→784（多出的 32px 还给列表）。
  - 点图标双向切换正常；点图标**不会**误开「更多」菜单（`aria-expanded` 仍 false），「更多」行左侧 60px 处点击仍能开菜单。
  - 官方模式与刷新后保持：`32×32`、`foot 40`、tooltip 变「切回 Enkeep 左栏」；rail（root 55px）下 `footerActions` 回 `static`，切换键 `y808..840` 与「更多」图标 `y848..884` 不重叠。
  - 滚动条：对话/底部滚动体右缘 = 280 = 侧栏右缘（改前 268），行内容仍从 24 起（内缩 12 不变）；`getComputedStyle(el,'::-webkit-scrollbar').width = 5px`、`--dsh-scrollbar-thumb` 与官方 root 同值（idle 为 `transparent`）、overlay 滚动条 gutter 0（不占布局、不推挤内容）；横向溢出 0。
  - 共存护栏：往动作区临时塞入第二枚按钮后容器立刻回到 `static`（退出文档流规则失效），移除后恢复 `absolute`。
  - `pageerror` / console error 0；`node --check client.js` 0。
- 部署：`npm pack` → `vendor\dsh-enkeep-0.1.0.tgz`（374.0 kB / 44 files，旧包备份 `.bak-before-switch-icon`）→ `dsh plugin --profile web add file:…` 成功；安装副本与源码 SHA256 一致 `762C7BCD…`；`pnpm-lock.yaml` 仅 `dsh-enkeep` 的 integrity 一行变化（安装输出里的 `Packages: -48` 是 pnpm 对未进依赖图的残留做的清理，锁文件无其它变化）；`cordis.patch.yml` 的 `sidebarMode: enkeep` 等用户配置未动；刷新后 18 条会话 / 17 工作区 / 22 提示词 / 15 技能照常，`pageerror` 0、失败请求 0。
- 已知取舍：点图标后 tooltip 文案要等配置写入回环（实测 ~0.8s）才切换，期间仍显示旧文案——与改造前文字键的行为一致，未为此新增乐观状态（写入失败时无法回滚文案，反而更糟）。

## 修订二十九：计数去掉单位；设置入口从工作区页签迁到「对话」段头

- 触发：用户「把对话、提示词、工作区、技能后面的统计只显示数字，不要添加『个』」；「提示词里面每个提示词里的提示，数字后面也不要加『次』」；「把我们 dsh-enkeep 设置的那个入口按钮，从工作区那个 tab 上迁移到对话那里」。
- 计数（只改文案，不动数据）：
  - 对话段头 `${items.length} 个` → `String(items.length)`；
  - 三个页签 `${promptBuckets.all.length} 条` / `${workspaceItems.length} 个` / `${skillBuckets.all} 个` → 纯数字；
  - 提示词行使用次数（侧栏 `[data-enkeep-prompt-count]` 与设置页 `.ekeep-p-uses`）`N 次` → 纯数字。
  - 未动：提示词正文里的「上一条指令」「这条提示词」等散文，以及设置页提示词列表头的 `共 N 条`（用户只点到「次」与四个统计位）。
- 设置入口：`[data-enkeep-section-actions]` 里工作区页签的「新建工作区 + 设置」拆开——设置按钮加 `data-enkeep-settings-entry` 迁到常驻的对话段头右侧（`[data-enkeep-section-actions]` 的 `margin-left:auto` 顶到右缘），工作区页签只剩「新建工作区」。理由：设置不属于任何页签，放在常驻段头不必先切页签；它只存在于 Enkeep 模式（官方模式整块卸载，那里用官方「更多」行）。
- 验证（无头 Edge 1440×900，安装版 16 + 8 项断言全过）：
  - `对话 18`、`提示词 22`、`工作区 17`、`技能 15` 全部是纯数字（`/^\d+$/`）；
  - 提示词行尾 `244 / 102 / 91 …` 无「次」；设置页 `.ekeep-p-uses` 同样纯数字；
  - 对话段头动作区只有「设置」一个按钮，且位于段头右缘内侧 8..20px、垂直在段头带内；点它设置页正常打开（四个页签文案齐全），Esc 返回；
  - 切工作区页签动作区只剩「新建工作区」，切技能页只剩「刷新技能列表」，设置按钮始终在对话段头；收窄成 rail 时段头隐藏、不残留图标，模式切换键仍不与「更多」图标重叠；
  - `pageerror` / console error 0；`node --check client.js` 0。
- 部署：重打包 → `vendor\dsh-enkeep-0.1.0.tgz`（44 files）→ `dsh plugin --profile web add file:…` 成功；安装副本 SHA256 与源码一致 `FF7498CE…`；`sidebarMode: enkeep` 等配置未动。
- 文档：`docs/DETAIL.md` 第 8 行同步「计数为纯数字 / 设置入口在对话段头」。

## 修订三十：非置顶对话改回「最近活动在前」

- 触发：用户「每次创建新的对话，非置顶的，都在这个对话的最下面……这个肯定有问题」。
- 定位（实测，非推断）：
  - 展示排序键是**会话 id**：`take()` 里 `.sort(byUpdatedAtDesc).slice(0, limit).sort(byIdOrder)`，前两步只决定"选谁"，最后一步决定"排在哪"。而 id 是 `session-<UUIDv4>`（纯随机，`docs/ACTIVITY-BAR-PLAN.md:66` 早有记载），于是展示顺序 ≈ 按随机键排，和创建时间/最后活动无关。
  - 首屏实测：非置顶行「id 严格升序」= true、「updatedAt 严格降序」= false；最新的 `session-d43ed320…`（VSCode 多项目切换插件推荐，1796361093316）被排在第 3，最旧的 `session-ed6a1458…`（1796097297631）垫底。
  - 加剧因素一：配置 `activityWindowHours: 99`、`activityItemLimit: 5`，非置顶区只有 5 个位置且整块排在置顶块下方，任何新会话都只能出现在列表底部那一段。
  - 加剧因素二：`/api/session/create` 会复用已有空白会话（连点三次「标准对话」都返回同一个 `session-bb19bd5e…`），"新建"可能带着旧 id 进列表；且 `row.blank` 会被过滤，新建后要先有一轮对话才出现。
- 改动：`take()` 去掉最后一步 `.sort(byIdOrder)`，「选人」与「展示」统一用 `byUpdatedAtDesc`（id 仅作并列兜底）；置顶区仍按 `byPinnedOrder`（置顶先后）不动；`byIdOrder` 因仍是两个比较器的兜底而保留。注释同步改写，并记录历史：`d44a58f` 曾把普通区改成静态 id 序以消除自动重排，本次**不重新引入 `byAttention`/派生任务参与排序**，因此只有会话真的产生新活动（`updatedAt` 变化）才会重排。
- 验证（安装版，无头 Edge 1440×900）：非置顶区顺序 `VSCode 多项目切换插件推荐(1796361093316) → Python 学习路线图(1796306671990) → 交接报告(1796183735433) → dsh-assistant 开发(1796097297631)`，`updatedAt` 严格递减；置顶 11 行顺序与改前逐行一致；总行数仍 15（11 置顶 + 4 非置顶，受 `activityItemLimit: 5` 约束），说明截断语义未变；`pageerror` / console error 0；`node --check client.js` 0。
- 未动：筛选条件、`limit` 截断位置、置顶区、下区外派列表（本就按 `updatedAt` 倒序）、状态圆点、行内动作、切换键与滚动几何。

## 修订三十一：输入区统计行上移到顶栏右区

- 触发：用户「把输入框最下面那行（关于上下文统计的那行）放到对话框最上面一行靠右对齐，排在原来右对齐的几个的左边；能显示就显示，东西多了被临时盖住也没事」，并确认：整行搬、顺序不变、右缘贴「打开方式 ×3」左侧 8px、底部 26px 收紧、窄窗口允许被标题/页签盖住（不截断不换行）。
- 依据（实测 1440×900）：统计行 = `uV2eYG_dock`（`x309..1405`、`h26`、`justify-content:center`，内容 410px），父容器 `uV2eYG_root`（`h124` = 卡片 98 + 统计行 26）；顶栏右组 `wSkVaW_headerUtilities` 左缘 `x1313`、垂直中心 `y29`；右侧栏展开后顶栏 `280..792`、右组左缘 `693`；上下文面板是 body 级 portal（`JObwrW_panel`，`z-index:1100`）。官方节点不能重渲染 → 只能整体迁移视觉位置。
- 改法（`client.js`，新增 `STATS_DOCK_CSS` / `installStatsDockStyle` / `startStatsDockMeasure`，在 `enkeep: stats dock` effect 中安装/卸载）：
  - 定位：`position:fixed`，`top/right` 读 CSS 变量（兜底 16px / 135px），`width:max-content`、`padding:0`、`justify-content:flex-end`、`white-space:nowrap`。
  - 量尺：`window.innerWidth - 右组左缘 + 8px` 写 `--enkeep-stats-right`；`右组中线 - 行高/2` 写 `--enkeep-stats-top`。`window.resize` + 顶栏 `ResizeObserver` + `MutationObserver`（仅在 header/右组/行失联时触发）+ 220ms 沉降复测；元素晚于插件出现时用 rAF 有界重试（600 帧）。
  - 层级与点击：顶栏提到 `z-index:8`（> 输入区 `composerSeat` 的 7，< 官方弹层 20/1100），并让顶栏自身与 `titleRow`/`titleCluster` 命中透明、只恢复页签/面包屑/headerActions/utilities/corner 的命中，使标题能压住统计行、统计行仍可点击。
  - 门控：`data-enkeep-stats-dock="on|off"`。行内容宽 > 右组左缘 - 8 - 顶栏左缘 + 24px（容差）时置 off，统计行退回输入卡片下方（卡片随之回抬 26px），避免窄窗口 + 右栏展开时整行挂到视口左侧外。
- 验证（安装版，无头 Edge，多视口；`pageerror` / console error 0）：
  - 1440：行 `x889..1305 / y18..40`，右缘与右组左缘差 8px、垂直中心差 0；卡片底边 772→798（+26）；`uV2eYG_root` 124→102；横向溢出 0。
  - 右侧栏展开（1440）：右组左缘 693 → 行右缘 685（差 8），行左缘 269（较聊天列左缘 280 出血 11px，属允许的覆盖范围）。
  - 1024 / 900：行右缘 = 右组左缘 - 8（889 / 765），左缘 473 / 349 均在聊天列内；无横向溢出。
  - 900 + 右侧栏展开：门控 off，行回到卡片下方（`static`、`h26`），不出现越界。
  - hero（空会话）：行 `0×0`、无漂浮元素；无 header 右组时不写变量、不报错。
  - 命中：行中心 `elementFromPoint` 返回行内 pill（可点击）；点上下文 pill 正常打开面板；「轨迹」页签切换后行位置不变；深色主题下 pill 文字 `rgb(173,178,184)` 可读。
  - 安装：`npm pack` → `vendor\dsh-enkeep-0.1.0.tgz` → `dsh plugin --profile web add file:…`；安装副本与源码 SHA256 一致 `D50CBF14…`；刷新后行 `x889..1305`、差 8px、无错误。
- 已知取舍：
  - 上下文面板是官方 body portal，锚定在触发按钮上方并被视口夹紧，搬到顶栏后从顶部向下覆盖（实测 `y12..154`，盖住顶栏一行），未干预官方定位逻辑；可见、可关闭、不超出视口。
  - 窄窗口（≤1024）页签/标题会压住行中段（用户已确认允许），被压住的 pill 不可点。
  - 视觉迁移不改 DOM 顺序：Tab 与读屏仍按页面底部顺序访问该行。
  - 右栏展开时行左侧可能出血到侧栏边缘（1440 下 11px），在容差内。
- 文档：`docs/DETAIL.md` 新增「Stats row in the header」条目；本修订记录验收数字与取舍。


## 修订三十二：侧栏上下两区按内容自适应分配

- 触发：用户反馈侧栏只有 14 条对话时，对话区与提示词区之间出现大片空当，提示词没有顶上去；期望「上面少则下面顶上去、下面少则上面顶下来、都多则各一半各自滚动、都少则各按内容」。
- 定位（实测 1440 宽）：对话区 `flex:1 1 auto` 吃满剩余高度，内容只有 392px（26 头 + 2 间距 + 364 列表），1080 高下被撑到 506（空 114）、1200 高下 626（空 234）；底部区 `max-height:min(45%, 380px)` 封顶 380，无法向上补足。
- 改法（纯 CSS，`client.js` 第 333 行之后）：保留旧两条规则作回退，新增 `@supports (max-height: max-content)` 覆盖两 section 为 `flex:1 1 0; min-height:0; max-height:max-content`。flexbox 冻结内容不足一半的一区，剩余空间重分配给另一区；都超一半则各一半、各自滚动。
- 验证（安装副本，无头 Edge 1440 宽，`pageerror`/console error 0，横向溢出 0）：
  - 600 高：203 / 203，两边滚动；900 高：353 / 353，两边滚动；
  - 1080 高：392（内容）/ 494，区内空白 0；1200 高：392 / 601（内容），余 13 落底；
  - 切页签：1200 下工作区 470（余 144）、技能 497；1080 下技能被截断为 494；对话区始终 392；
  - 空态（合成）：对话区 64（26 + 2 + 36「暂无活动会话」）；超长列表（合成 64px/行）：503 / 503，对话体 475 滚动；
  - 两区间距 12；rail 折叠 35px 后展开恢复 392 / 601；右栏/深色不影响高度。
- 已知取舍：两区都短时余量落在底部区下方（不拉满）；`max-content` 依赖 Chromium，`@supports` 不满足时回退旧行为；极端矮窗（< 约 120px）两区各半可能压到内部头以下。
- 部署：重打包 → `vendor\dsh-enkeep-0.1.0.tgz` → 重装；安装副本 SHA256 与源码一致。
- 文档：`docs/DETAIL.md` 更新左栏描述并新增 Content-driven sidebar split 条目；`docs/SIDEBAR-SPLIT-PLAN.md` 为方案留档。

## 修订三十三：新建入口缩成顶栏 +A / +S，收起时清空侧栏

- 触发：用户「现在侧边栏上面得助手对话和标准对话得按钮太大了，占了很多得地方。我们可以把这两个按钮改成小得，放到隐藏和显示侧边栏得那个按钮得左边，使用+A,+S,,当然隐藏侧边栏得时候，这两个按钮也要隐藏，即使鼠标移动过去也不显示」；补充「隐藏侧边栏的时候，我们现在的那个对话。前面的图标等等还是会显示的。这里也要修改」。
- 方案：`docs/SIDEBAR-NEW-BUTTONS-PLAN.md`（审核：修订后通过，12 处修正后进入实施）。
- 改法（`client.js`）：
  - `HEADER_NEW_CSS` + `installHeaderNewStyle`（独立 style `enkeep-header-new`，随挂载/卸载安装/移除）：容器 `[data-enkeep-new-mini]` 48×28（22+4+22）、按钮 22×22、圆角 6、1px `border-l3`、10px/600；`html[data-enkeep-header-new] [data-enkeep-new-row]{display:none}`；`[class*="_collapsed"] [data-enkeep-new-mini]{display:none!important;pointer-events:none}`；`[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-list]{display:none!important}`。
  - `installHeaderNew`：按 aria-label（收起/打开侧边栏）找到官方收起按钮，容器插到其左侧；`MutationObserver`（logo 行 childList）维持紧邻收起按钮（React 重渲染会把它挪到首位）；rAF 轮询（2s 上限）等待 logo 行出现，超时降级（不设属性、大行保留）；点击转发到隐藏的大行按钮 `[data-enkeep-new="assistant|standard"]`，复用 `runAction` / busy / `selectedWorkspaceId` / `newSession`；大行按钮 `disabled` 用 `MutationObserver`（attributeFilter disabled + subtree）镜像到小按钮；卸载移除容器、两个观察器、`data-enkeep-header-new` 与 style。
  - 集成：`createSidebarSurface` 的 `mount` 里 `stopHeaderNew = installHeaderNew()`，`unmount` 里调用并置空；大行渲染与 `[data-enkeep-new-row]` 样式保留（转发目标 + 回退），注释同步改写（大行回退说明、rail 行为说明、官方 newSession 行取代说明）。
- 验证（安装副本，无头 Edge 1440×900；`pageerror` / console error 0）：
  - 顶栏：children `[brand][cluster][toggle]`，cluster `[184,22,48,28]`、toggle `[240,22,28,28]`、brand 216→160、gap 8、横向溢出 0；两按钮 22×22，aria「新建助手模式对话（+A）」/「新建标准模式对话（+S）」；Tab 顺序 brand → +A → +S → 收起。
  - 大行 `display:none`，列表顶 76（上移 54）；3 次折叠/展开后仍 1 个容器且紧邻 toggle。
  - rail：cluster `display:none` 0×0、活动列表 `display:none`、`elementFromPoint(24,77)` 不命中列表、Tab 从「打开侧边栏」直接到「切换到官方侧栏」（不经过隐藏按钮）；模式开关与官方设置/账号仍可见。
  - 行为：+A → `session/create` 请求体 `agentPreset:"dsh-assistant-main"`、+S → `"standard"`，各一次；大行按钮 disabled 置 true/false，小按钮同步 true/false。
  - 模式：切官方 → cluster 0、属性与 style 移除；切回 Enkeep → cluster 1、紧邻、style 恢复。
  - 高度（实施时 17 条对话、20 条提示词）：600 → 230/230；900 → 380/380；1080 → 470/470（底部滚动）；1200 → 470/590（底部滚动，内容 601）；间距 12、横向溢出 0。
- 部署：重打包 → `vendor\dsh-enkeep-0.1.0.tgz` → 重装；安装副本 `client.js` SHA256 与源码一致 `8960FD5A…`。
- 文档：`docs/DETAIL.md` 更新左栏描述并新增 Mini new-session entries in the logo row 条目；`docs/SIDEBAR-NEW-BUTTONS-PLAN.md` 为方案留档（含实施后实测数字）。

## 修订三十四：顶行与「对话」段头之间去除 10px 空白

- 触发：用户「现在对话和上面那一行按钮之间为什么还有很大的空行呢」。
- 定位（实测 1440×900）：+A/+S 底边 y50，logo 行底边 y66；随后是官方 `_logoRow` 的 `margin-bottom:4px` 与根节点 `[data-enkeep-sidebar]` 的 `padding-top:6px`，共 10px，段头 y76..102、首行 y104——按钮到段头 26px、到首行 54px 的空白。
- 改法（`client.js`）：根节点 `padding:6px 0` → `0 0 6px`；`enkeep-header-new` 表新增 `[class*="_logoRow"]{margin-bottom:0}`（该表只在 Enkeep 模式安装，官方模式不受影响）。段头 y66..92、首行 y94；按钮到段头 16px（8px 内容余量 + 8px logo 行内边距），到首行 44px。
- 副作用：可用高度 +10px，两区数值随之变化（17 条对话、20 条提示词）：600 → 235/235、900 → 385/385、1080 → 470/480（底部滚动）、1200 → 470/600（底部滚动，内容 601 > 600）；间距仍 12、横向溢出 0、错误 0；rail 隐藏、模式切换、观察器行为复测不变。
- 部署：重打包 → 重装；安装副本 `client.js` SHA256 与源码一致 `08E47C42…`。
- 文档：方案 S5 数字回填；DETAIL 补「段头直接贴着顶行」。

## 修订三十五：会话级「要求」清单（并入本插件）

- 触发：用户要求「为每个会话维护一份持久的要求清单，显示在输入框上方，默认折叠、可展开/编辑/删除，主要靠 AI 助手解析用户请求维护；**每次发送给大模型前把清单插入上下文**」，并选择并入 dsh-enkeep。方案与审核记录见 `docs/REQUIREMENTS-PLAN.md`（包含实施期修订 1）。
- Host（新文件 `requirements.js`，约 650 行）：
  - 事件 `enkeep/requirements-add|update|remove`（append-only）+ 投影 `enkeep-requirements`（`stateVersion:1`，`init {items:[]}`，`view` 返回同一引用）；上限 20/200/2000、body 32KB，`validateChange` 一处实现，路由与工具共用。
  - 路由（`x-dsh-enkeep-requirements: 1` 守卫）：`GET /dsh-enkeep-requirements/state?sessionId=`、`POST /dsh-enkeep-requirements/apply`（`{sessionId, action, text?, id?}`）；错误 400/403/404/405/409/413 与 `duplicate` 标志按方案。
  - 注入：`ctx.systemPrompt.context({name:'enkeep:requirements', order:900, interpolate:false, required:true})`，按会话血缘取根会话投影；**实施期由 section 改为 context**：dsh-assistant main 预设注册了 `complete:true` 系统段，会丢弃所有全局 section（实测 a46b 的模型请求里没有该段，text provider 即使求值也不进入最终提示词），而动态上下文会合成 loop 拥有的 `runtime-context` 快照，标准/助手预设都生效，压缩移出 surface 后由下一次装配重建。
  - 工具 `requirement`：`action` 枚举 add/update/remove/list，动态 `import('@deepseek-ai/dsh-tools')`，execute 写**根会话**，输出 `{ok, action, duplicate?, error?, count, items}` + `render` 文本；工具可见性受预设工具策略限制——标准预设可见（7a4a / dbc586ed 的 `request/header.tools` 均含 `requirement`），助手 main 预设对继承的全局工具做 `restrict()` 白名单（`skill`/`read`/`read_image`/`job_*`/`todo_write`/`ask_user_question`/`present` + shell），`requirement` 被过滤（该会话仍有面板与注入）。
  - 三个独立 `ctx.inject` 安装器（数据面/注入/工具），任一服务缺失只跳过该块。
- Client（`client.js`）：`REQUIREMENTS_CSS` + `installRequirementsStyle()`；`RequirementsDock` 注册到 `conversation.input.dock`（order 210，压在上一条指令条 200 之上）：折叠条 24px、`要求` + 纯数字计数、展开后 26px 行（编辑/删除 hover 出现）、新增输入（Enter 保存、Esc 取消）、`暂无要求` 空态、`max-height:40vh` 滚动、重复/失败 3s 错误提示；折叠状态存 `localStorage('enkeep.requirements.expanded')`；写操作 `POST apply`，不乐观更新，等投影回推。
- 验收（全部实测，无头 Edge 1440×900；详细数字见方案 §S1–S6 与修订 1）：
  - S1 单元 + HTTP 矩阵全过：403/400/404/405/409（20 条/200 字/2000 字）/413、duplicate 不写事件；日志重放 18 条事件回到同一 `items`（REPLAY MATCH）。复审补测：归档会话仍在 live 注册表时 `GET state` 返回 200 空状态（不存在 id 才是 404），已回写方案 S1-8。
  - S2 注入：标准会话 dbc586ed 第 1 轮 `runtime-context` 快照含标题与两条原文；助手预设 a46b 新一轮快照（seq 141）同样含标题与两条（`items=2 len=459`）；空会话/新 +A 会话快照无标题。补充：条目含 `{{x}}`、反引号、`#`、emoji 时快照按原文逐字保留（`interpolate:false` 生效）；删空后下一轮快照重写为无要求段的 704 字符快照（旧快照仍在历史中，但文本声明 supersedes）。
  - S3 工具：标准测试会话模型连续调用 `list / add / update / remove` 各一次，`GET state` 与预期一致（2 条、文本与 id 正确）；满 20 条后 add 返回可读错误 `too many requirements (max 20)`，重复 add 返回 `Already recorded; 20 requirement(s) total.`，均未写事件。
  - S4 DOM 28 项断言全过：折叠 24px / 与 composer 卡片同宽 1096、计数、键盘 Enter 展开/收起、行高 26、无横向溢出、编辑预填与提交、Esc 取消、新增、重复报错（且保留输入）、删除、刷新保持展开/折叠、两标签页 ≤2s 同步、深浅色两套背景、与上一条指令条不重叠、满 20 条展开后在 40vh（360px）内纵向滚动（scrollHeight 640 / clientHeight 359）、`pageerror`/console error 0。复审补测：满 20 条后 UI 内再新增 → 面板显示 `too many requirements (max 20)`、计数不变、输入保留、按钮恢复可用；浅色主题文字 `rgb(15,17,21)` 对背景 `rgb(255,255,255)` 可读。
  - S5 生命周期：`/compact`（真实 `compaction/start|summary|end`）后再发一轮，最新快照（seq 87）仍含两条、`GET state` 不变；日志重放一致；新建 +A 会话计数 0 且注入无要求段；两种侧栏模式切换后条仍在、切回 `sidebarMode: enkeep`（配置文件最终值已核）。
- 复审（独立复读 diff + 安装态补测）修正：文档数字与实现对齐（断言 28、行数约 650、sessionId ≤128、面板文本 `要求 N`）；a46b 表述改为“模型请求不含该段”而非“provider 从未被调用”；助手预设的限制由 `mainTools` 更正为 `restrict()` 全局工具白名单；重复 add 不再清空输入框；S1-8 归档行为按实测回写。均不影响已验收的数据面/注入/工具路径。
- 复审二（2026-12-10 晚，事故后只读复读 + 离线单测）：发现注入包裹语在“没有 `requirement` 工具”的预设（助手 main 的 `restrict()` 白名单）里仍要求模型调用该工具，属误导性指令；改为条件句 “If the `requirement` tool is available, use it …”，`node` 直接 import `renderRequirements` 复核输出正确。本次只改源码，**未安装、未重载、未重启、未改任何运行配置**；运行副本仍是 18:13 的构建。
- 部署边界：自 2026-12-10 误删 profile 配置事故后，安装/重装/重载/重启一律需用户明确批准（见会话要求第 4 条）；事故与恢复见 `~/.dsh/dsh-profile-config-loss-20261210.md`。
- 部署：`npm pack` → `vendor\dsh-enkeep-0.1.0.tgz` → `dsh plugin --profile web add file:…`；截至 18:13 的安装副本 `requirements.js` SHA256 `5FD245F4…`、`client.js` `A127A638…` 与当时源码一致；复审二后源码 `requirements.js` 为 `73FE49AD…`（未安装，待批准后重打并核验）；诊断代码已删除，`.tmp-section.log` 在重载后不再增长。
- 已知限制/取舍：
  - 要求以 `runtime-context` 用户角色快照下发（DSH 官方机制），每轮请求都在；快照变化才重写（旧快照保留在历史里，但文本声明 "supersedes earlier"）。
  - 助手 main 预设看不到 `requirement` 工具（预设白名单），只能靠面板维护与注入生效；这是预设自身的工具策略，不是插件缺口。
  - fork/子代理继承未实测（本轮未触发 fork）；子代理按 `header.parentSession` 上溯根会话的逻辑由单测覆盖。
- 文档：`docs/DETAIL.md` 新增「Session requirements list」条目；`docs/REQUIREMENTS-PLAN.md` 为方案+审核+实施修订记录。

## 修订三十六：要求清单双域 + 工具栏入口（实现）

- 触发：用户确认方案 A（输入框右侧按钮 + 全宽浮层 + 全局/当前两页签），并定下：全局仅根会话可改、现有 4 条迁移为全局、按钮显示总数。设计见 docs/REQUIREMENTS-SCOPES-PLAN.md，步骤/验收见 docs/REQUIREMENTS-SCOPES-IMPLEMENTATION-PLAN.md。
- Host（requirements.js，约 890 行）：
  - 全局域 createGlobalStore({homeDir, logger})：$DSH_HOME/dsh-enkeep-requirements.json；安装时 readFileSync 同步读入内存（注入是同步函数），损坏/缺失降级空清单并 warn；apply() 复用 validateChange（前缀 g-）→ tmp+rename 原子写 → 串行队列 → 更新快照与 rev；文件权限/写失败抛给路由，旧文件不被破坏。
  - 路由新增 GET /dsh-enkeep-requirements/global（{items,count,rev,updatedAt}）与 POST /global/apply（{action,id?,text?}；403/400/405/409/413/500 与 duplicate 同会话域）；会话路由 /state、/apply 未改。
  - 注入 renderRequirements(global, session)：标题改 ## Requirements (persistent)，两段 Global (all conversations): / This conversation:；同文本去重（会话优先）；两域都空返回空串；优先级「最新用户消息 > 当前 > 全局」写进包裹语。
  - 工具 requirement 增 scope(session|global，默认 session)；list 返回两域（每条带 scope），输出增 globalCount/sessionCount；全局写仅根会话（rootSessionOf===session 且 origin!=='subagent'），子代理返回可读错误；会话写仍落根会话。
  - index.js：新增 showRequirements（volatile，默认 true）；installRequirements(ctx,{homeDir:dshHome()})。
- Client（client.js）：
  - 删除 RequirementsDock（input.dock order 210）与旧 data-enkeep-requirements-* CSS/localStorage('enkeep.requirements.expanded')；新增 RequirementsButton 注册到 conversation.input.right（order 29，28px 要求 + 总数徽标，tooltip 全局/当前）。
  - 浮层复用常用词几何（fixed、card 宽、bottom=input top+8、max-height min(500px,100vh-120px)）；两页签 当前对话 N / 全局 G；行内编辑/删除、常驻添加输入（Enter 保存、Esc 取消）、空态、3s 错误、Esc/外点关闭、关闭回焦；不做乐观更新。
  - 全局：挂载与打开时 GET；写后以响应回填并 BroadcastChannel('enkeep-requirements') 通知其它标签重拉；读取中/失败(可重试)/旧宿主 404（禁用添加）三态；会话：useProjection('enkeep-requirements')。
  - 设置页新增「显示要求按钮（输入框右侧）」；样式前缀 .ekeep-req-*，深/浅色沿用 --enkeep-fg。
- 离线验证（未安装、未重载、未改运行配置）：
  - node --check requirements.js / client.js / index.js 通过。
  - .tmp-req-host-test.mjs 14 项全过：normalize 损坏收敛、add g- 前缀与 rev、重复 no-op、update/remove、409（200 字/20 条/2000 字）、持久化重读、损坏文件恢复、10 并发写串行、validateChange 前缀、renderRequirements 四场景 + 去重 + 特殊字符。
  - 静态检查：无 RequirementsDock / 旧 localStorage / data-expanded 残留；dock 注册已删，last-prompt(200) 未动；右栏注册 order 29。
- 未做/待批准：安装副本重打与 SHA256 核验、HTTP 矩阵实跑、DOM 28 项类断言、模型工具 scope 调用、4 条会话要求迁移（全局写入→读回→删会话副本）、跨标签实测——全部属于 Step 9，需用户明确说「安装」后执行。
- 部署边界：源码已改但运行副本仍是旧构建；不安装、不重载、不重启、不动 profiles/web/cordis.patch.yml。
- 补充离线验证：.tmp-req-route-test.mjs 13 项全过（403 缺头、GET 空、global add/duplicate、GET 回读、400/409/413/405、session 400/404/200、session add 事件、双域隔离、未知路径 404）；与 host 14 项一起在验证后删除。
- 复审修正：移除“关闭时强制回焦按钮”（会抢走用户点外部按钮的焦点）；写操作加 pendingRef，防双击在重渲染前重复提交。
- 健壮性补充：会话数据优先 useProjection；若某个 surface 未向子 slot 提供投影钩子，回退 GET /state?sessionId=（仅钩子缺失时请求）。浮层提示按页签区分（当前对话只在本对话生效 / 全局对所有对话生效 + 仅根会话可改）。

## 修订三十七：要求双域实现复审（D1–D7）

- 触发：用户要求对已提交实现逐项复审「是否有遗漏、错误、重复、多余、逻辑问题，修改是否合理，是否改了/删了不该动的内容」。
- 复审范围：git 2cdac66 / 478a9a5 及工作区复审修订，requirements.js、client.js、index.js、docs/DETAIL.md、docs/IMPLEMENTATION-PROGRESS.md、两份方案文档。
- 发现与修正（均已复测）：
  1. 文档错误：DETAIL 与 PROGRESS 中 $DSH_HOME 被 shell 转义吃成 \/，已改回 $DSH_HOME/dsh-enkeep-requirements.json。
  2. 样式热更新：installRequirementsStyle 遇到同 id 旧 style 时直接 return，HMR/插件重载会保留旧选择器、新面板无样式；改为更新 textContent 并返回移除器。
  3. 全局页签空态：读取中/失败/旧宿主 404 时仍显示「全局还没有要求」；改为「读取中… / 全局读取失败 / 全局要求不可用」。
  4. 未使用代码：移除 triggerRef（关闭回焦已删后无引用）。
  5. 数据健壮性：normalizeGlobalFile 增加 id 去重；全局文件解析失败后首次写入先把不可读字节改名为 .corrupt-<时间戳>（rename 失败则中止写入），避免静默覆盖证据。
  6. 文档一致性：DETAIL settings 条目改英文；实施计划 Step 2 证据改为「离线矩阵已过」。
- 明确未改：会话事件名/投影 key/字段、现有 4 条数据、index.js 既有配置、运行 profile、任何配置层；旧 dock 组件/旧 CSS/旧 localStorage 展开态属按方案删除，已在 DETAIL 记录。
- 复审结论：D1–D7 均逐项核对；无 Critical / Important 代码缺陷；其余为 Minor（全局与会话路由的 JSON+action 解析有小段重复；首开面板会并发两次 GET；跨标签并发全局写为最后写入者胜，已在方案风险中注明）。代码/离线范围**通过**；安装态 DOM/HTTP 矩阵/模型 scope 调用/迁移仍属 Step 9，需明确批准。

## 修订三十八：安装到 web profile（2026-12-10 20:29，待手动重启）

- 授权：用户明确要求「打包安装更新」，并说明重启由用户手动执行。
- 备份（安装前）：~/.dsh/profiles/web/.backups/20261210-202859/，含 cordis.patch.yml、package.json、pnpm-lock.yaml、旧 dsh-enkeep/；配置备份与原件 SHA256 均为 33ABD32795171F280645E8C057C8E6009D6F5C488E53E9207280C914CCC4238C。
- tarball：`vendor/dsh-enkeep-0.1.0.tgz`，455,568 B，SHA256 `36442062…CEAF0`，51 files。
- 安装：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/dsh-enkeep-0.1.0.tgz`；pnpm 完成，`dsh plugin list` 19 个直接依赖齐全；pnpm 输出 `+1 -48` 为清理 lockfile 之外的冗余包，lockfile 仅 dsh-enkeep 依赖行变化 5 行。
- 校验：安装副本 `requirements.js 8854EAB4…`、`client.js 08AEC505…`、`index.js 9CEC67E8…` 与仓库一致；`cordis.patch.yml` 哈希不变（17 个 id），`dsh --profile web --dump-config` exit 0。
- 运行态：web PID 11520 仍为 08:54 启动的旧构建；`GET /dsh-enkeep-requirements/global` 404、旧 `/state` 200，证明**未自动重载**；需用户手动重启后新按钮/新路由才生效。
- 回滚：停 web → 备份 `dsh-enkeep/` 复制回 `node_modules/dsh-enkeep`；或重新安装旧包 `C:/Users/mason/.dsh/profiles/web/vendor/dsh-enkeep-0.1.0.tgz`（SHA256 `CBC16B01…4D2B`）。配置无需回滚。
- 未做：重启、安装态 DOM/HTTP 矩阵、现有 4 条迁移（待重启后执行）。

## 修订三十九：清理测试产物与重新打包安装（2026-12-10 23:01）

- 清理：删除 `C:/Users/mason/.dsh/tmp/enkeep-fix-20261210`（E2E/patch/validation 临时脚本与输出）；保留 `~/.dsh/backups/session-patch-20261210-221355/`（6 份会话备份）、`~/.dsh/dsh-incident-review-20261210.md`（复盘报告）和运行日志。
- 重新打包：`vendor/install-20261210-230108/dsh-enkeep-0.1.0.tgz`，458,835 B，SHA256 `0B2BDCB1…72F2D`；与上一包内容一致，新路径用于绕开 pnpm 对 `file:` 同 specifier 不重建的问题。
- 安装：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/install-20261210-230108/dsh-enkeep-0.1.0.tgz`；安装副本 `requirements.js/client.js/index.js/state.js/package.json` 与仓库 `4d9f349` 哈希全部一致；`cordis.patch.yml` 仍 12,268 B / `33ABD327…4238C`。
- 运行：web PID 31308 未重启，`GET /dsh-enkeep-requirements/global` 200；安装内容与已加载版本相同，无需重启。
- 备份：`~/.dsh/profiles/web/.backups/20261210-230108/`（配置/package/lock/旧安装目录）；回滚可用 `profiles/web/vendor/dsh-enkeep-0.1.0.tgz` 旧包。

## 修订四十：要求注入从 context 迁移到 systemPrompt.section（离线）

- 触发：用户要求把要求清单放进系统提示词，避免 runtime-context 快照随要求变化重复累积；按 `docs/REQUIREMENTS-SECTION-MIGRATION-PLAN.md` 实施。
- 代码（`requirements.js`）：
  - `CONTEXT_NAME` / `CONTEXT_ORDER` → `SECTION_NAME` / `SECTION_ORDER`；值分别为 `enkeep:requirements` / `9500`。
  - `installRequirementsContext()` → `installRequirementsSection()`；`ctx.systemPrompt.context({...})` → `ctx.systemPrompt.section({...})`。
  - 删除 `required: true`，保留 `interpolate: false` 和原有同步 `text(context)` 链路。
  - 更新文件头/注册器注释、安装调用与错误日志。
- 测试：
  - 新增 `test/requirements-section.test.mjs`，11 项全过：注册参数、无 agent、global-only、session-only、both、去重、空、特殊字符、子代理根会话、父会话缺失回退、动态更新。
  - 用真实 DSH `renderPrompt` 做临时集成检查：标题恰好 1 次、特殊字符原样保留、空场景为 0 长度、无 runtime-context 前缀；临时脚本已删除。
- 文档：`DETAIL.md` 的注入描述改为 section/order 9500；本记录；旧要求计划加历史标注。
- 离线审查：D1–D7 逐项核对通过，无 Critical / Important；已知 Minor：`DETAIL.md` 的 CRLF 提示为既有问题，order 9500 由注册参数与测试字面断言覆盖，未单独驱动真实 `SystemPrompt.assemble` 做排序测试。
- 安装：已按用户“全部任务”指令打包并安装到 web profile；未重载、未重启。
  - 备份：`C:/Users/mason/.dsh/profiles/web/.backups/20261211-155621/`（`cordis.patch.yml`、`package.json`、`pnpm-lock.yaml`、旧 `dsh-enkeep/`）。
  - tarball：`C:/dev/dsh-enkeep/vendor/install-20261211-155632/dsh-enkeep-0.1.0.tgz`，423,813 B，SHA256 `5AB1AC6A…CAFCB`。
  - 安装命令：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/install-20261211-155632/dsh-enkeep-0.1.0.tgz`；pnpm 完成。
  - 安装副本 `requirements.js/index.js/client.js/state.js` 与源码 SHA256 全部一致；`cordis.patch.yml` 哈希仍为 `E207D2D9…46632`；`dsh --profile web --dump-config` exit 0。
  - 运行中的 web 仍是重启前构建；安装态冒烟、模型标记、日志快照检查待用户手动重启后执行。
  - 安装副本静态加载检查：以 fake context 导入已安装的 `requirements.js`，注册到 `systemPrompt.section`，name `enkeep:requirements`、order `9500`、无 `required`，文本含测试标记；`installed-section-check=ok`。
- Step 7 回滚预演（临时环境，不触碰用户 profile）：
  - 旧包 `vendor/install-20261211-143500/dsh-enkeep-0.1.0.tgz`，414,577 B，SHA256 `8D021DB1…43F66F`。
  - 解包后旧 `requirements.js` 仍注册 `systemPrompt.context`，order `900`、`required: true`；fake context 渲染 `ROLLBACK-OK` 成功。
  - 在独立临时前缀执行 `npm install`，旧包可安装，安装副本 `requirements.js` SHA256 `C1328499…4CD33` 与安装前一致。
- 自检修正：临时回滚测试中的 `npm init -y --prefix` 误改了仓库根 `package.json`；已用 `git restore -- package.json` 回滚，`git status` 不再显示该文件；该误改发生在打包之后，未进入 tarball，也未影响已安装副本。
- 临时目录与临时检查脚本已清理；待办：重启后按计划 Step 6 做测试会话冒烟，随后完成 Step 7 收尾与最终全面检查。

## 修订四十一：安装态冒烟通过（2026-12-11 16:06 重启后）

- 重启确认：`dsh web` 新进程 PID `29428`，启动时间 `2026-12-11 16:06:45`，已加载新安装副本。
- 测试会话：`session-4d7ca20d-1d7d-4cd8-9938-8e8afb9621c8`，通过 `session/create` 新建，不使用用户当前会话。
- 测试要求：`r-mxipnpab-5k42`，文本“每次回复第一行只写 `REQUIREMENTS-OK`，不要解释”；经插件 HTTP `apply` 写入，随后 update 为 `REQUIREMENTS-UPDATED`，最后 remove，测试会话当前 state 为 0 项。
- 注入证据（`session/follow` 快照）：
  - 最新 `system/message` 的 `system-prompt` 文本中 `## Requirements (persistent)` 恰好 1 次，并包含测试标记；证明要求进入模型可见的系统提示词，而不是 runtime-context。
  - 同会话 `runtime-context` 的 sections 仅为 `working-directory:current`、`sandbox:policy`、`approval:policy`、`harness:source`、`app:web-surface`，没有 Requirements 块或测试标记。
  - add 后模型首行 `REQUIREMENTS-OK`；update 后模型首行 `REQUIREMENTS-UPDATED`。
  - remove 后最新 system prompt 的 Requirements 标题计数为 0、无旧标记；模型回复仍复述旧标记，这是会话历史影响，不作为注入验收依据。
- 当前用户会话 `session-7a4a4963-ccf0-4795-80ac-4a6a06db24d1` 的 enkeep state 为 0 项；全局 requirements 仍为 0 项；`cordis.patch.yml` 哈希仍为 `E207D2D9…46632`。
- 测试会话保留作为证据；测试要求已删除；临时 WebSocket/检查脚本已清理。
- 最终审查（安装态后）：D1–D7 逐项核对通过，无 Critical / Important；Minor 为 `DETAIL.md` 的既有 CRLF 提示，以及安装包内文档停留在打包时版本（代码/测试与源码哈希一致）。结论：**通过**。

## 修订四十二：清理、提交、推送与最终安装（2026-12-11 16:36）

- 清理：测试会话 `session-4d7ca20d-1d7d-4cd8-9938-8e8afb9621c8` 的 session 目录与 projcache 已删除；临时 WebSocket/检查脚本、回滚临时目录均已清理；用户当前会话与全局要求保持 0 项。
- 提交：`62fe424 feat(requirements): inject via systemPrompt.section`，只包含本任务文件；`docs/DETAIL.md` 仅暂存迁移行，此前任务的未提交改动保留在工作区。
- 推送：`origin/main` 已更新，`595f2a4..62fe424`。
- 最终打包安装：
  - tarball `vendor/install-20261211-163557/dsh-enkeep-0.1.0.tgz`，425,500 B，SHA256 `FEAC40A2…98E162`。
  - 备份 `profiles/web/.backups/20261211-163552/`。
  - 安装副本 `requirements.js/index.js/client.js/state.js` 与源码 SHA256 全部一致；`cordis.patch.yml` 仍为 `E207D2D9…46632`；`dsh --profile web --dump-config` exit 0。
- 运行中的 web 仍为 PID `29428`；本次只更新包内文档与安装路径，代码与已通过 live smoke 的构建一致，无需为本次安装重启。

## 修订四十三：要求清单「带到新对话 / 复制到全局」（实现、联调、复审、安装）

- 触发：按 `docs/REQUIREMENTS-TRANSFER-PLAN.md` 实现当前对话要求的两种迁移动作；计划首轮审核不通过后修正并复核通过。
- 改动范围：`requirements.js`、`client.js`、新增 `test/requirements-carry.test.mjs`，以及计划/说明/进度文档；不改要求事件类型、全局文件格式、系统提示词 section 逻辑与模型工具动作。
- Host（`requirements.js`）：
  - 新增并导出 `buildCarryPlan()`、`buildAddEvents()`、`appendRequirementEvents()`、`handleCarryRequest()`；`buildAddEvents()` 在逐条更新的中间状态上校验累计上限。
  - `createGlobalStore().addMany()` 在既有串行写队列内执行：全部校验通过后单次写文件、rev 只增一次；全部重复不写；任一条超限整批失败且旧数据不变。
  - 新增 `POST /dsh-enkeep-requirements/carry`（owner Peer + `x-dsh-enkeep-requirements: 1`）。`new-session` 预检后创建空白会话并追加事件；`global` 调用 `addMany()` 并按队列内实际结果返回 `copied/skipped`。
  - 目标落位：先匹配包含来源会话的工作区，再匹配 `path` 等于来源 `header.cwd` 的工作区，仍无才回退 `cwd`；preset 通过 `agentPresets.presetForSession(source)` 读取，服务缺失才回退 `header.agentPreset`。来源必须为存活根会话且来源要求非空；目标非空拒绝；追加失败 best-effort 移除已追加条目并返回含目标 id 的错误。
- Client（`client.js`）：
  - 「当前对话」页签新增 `带到新对话（N）` 与 `复制到全局（N）`，带稳定 `data-enkeep-requirements-carry` 标记；无当前要求、加载中、全局不可用或读取失败时禁用对应按钮。
  - 严格 `openSession` 回调：缺失/抛错返回明确失败；打开前刷新会话目录，遇 `unknown session` 最多重试 3 次、每次 100ms；最终失败保留浮层并报含目标 id 的错误。新会话成功后才关闭浮层并 toast；全局复制保留浮层、更新列表并发送既有 `BroadcastChannel` 通知。
  - 成功/失败文案为 `已创建新对话：复制 N 条，跳过 M 条`、`已复制 N 条到全局，跳过 M 条`；toast 为独立 body 节点，`textContent` 写入，自动移除并在插件卸载时清理。
  - 待处理期间禁用按钮与编辑/添加输入；补充全局列表未加载时禁用复制到全局。
- 离线验证：
  - `node --test test/requirements-carry.test.mjs test/requirements-section.test.mjs`：28 项全过（新增 16 项、既有 12 项）。
  - `node --check requirements.js`、`node --check client.js`、`git diff --check` 通过。
  - 新增测试覆盖：规划顺序/去重、累计上限、追加清理、全局批量原子写与串行化、路由成功/失败/权限/根会话/预检/目标非空、按 cwd 匹配工作区等。
- live smoke（同一 profile/DSH_HOME 的临时第二个 Web 实例，端口 5987，不影响当前 3080）：
  - 创建临时来源/目标会话并写入测试要求；`new-session` 实际复制 2 条、跳过 0 条，来源保持 2 条、目标得到 2 条；向目标发送 prompt 后 `session/wait` 返回 idle，`session/events` 的 `system/message` 包含两条测试要求，且目标产生 `plugin:enkeep/requirements-add` 事件。
  - `global` 实际复制 2 条，再次调用返回复制 0/跳过 2；全局随后恢复为原有 3 条，原有要求 id 不变。
  - 浏览器 DOM 验收：要求浮层显示两个按钮（各 2 条、可用）；点击「带到新对话」后 toast 出现、浮层关闭并进入新空白对话，再次打开浮层可见复制来的 2 条；点击「复制到全局」后 toast 出现、全局列表更新。临时工作区、临时会话/projcache、Edge 配置目录和脚本全部清理。
- 复审发现并修正：
  - live UI 发现来源会话只有 `cwd`、不在工作区成员表时，若存在同路径工作区仍会创建孤儿目标会话；已改为先按工作区 `path` 匹配来源 `cwd`，并补单测。真实工作区路径（来源属于工作区）的 UI 流程通过。
  - 补全 pending 期间编辑按钮/输入禁用、未加载全局列表时禁用复制到全局。
- 安装：备份 `profiles/web/.backups/20261221-121812/`；新 tarball 见「修订四十四」的最终安装记录。当前运行中的 3080 Web 仍是安装前的旧进程，需重启后加载本次 Host/Client 更新；临时 5987 实例已停止。

## 修订四十四：要求清单迁移功能最终打包安装与验收（2026-12-21）

- 最终 tarball：`vendor/install-20261221-121828/dsh-enkeep-0.3.2.tgz`（457,496 B；SHA256 `CE867E9E34B4B0676DF17DA6FBAFA8E28157988FB0C4FDEDE6EC81D1E13F429E`）；未覆盖旧 tarball。
- 安装：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/install-20261221-121828/dsh-enkeep-0.3.2.tgz` exit 0；安装副本 `requirements.js/client.js/index.js/state.js` 与源码 SHA256 全部一致；`cordis.patch.yml` SHA256 `1A861EAE1F6E9CB0BF7372D55FD250804F4274E23ABA384DD07283712947ABBA` 未变；`dsh --profile web --dump-config` exit 0。
- 最终安装副本的定向 live smoke（临时第二个 Web 实例，端口 5856）：创建临时工作区（不加入来源会话）、来源会话仅带同路径 `cwd`，写入 1 条要求后调用 `/carry`；返回 `copied=1`，目标要求正确，并在工作区表的 `sessionIds` 中确认目标会话已加入该工作区；随后删除临时工作区。
- 清理：最终定向测试的 6 个临时会话目录与 projcache 已删除；3 个临时工作区目录已删除；`workspace.json` 中无临时工作区引用；全局要求恢复为原有 3 条（`g-mxiqhmb6-3zlp`、`g-mxiqm6ok-1jhb`、`g-mxpkqfno-sh6x`），无测试文本；临时 Web 实例与脚本目录已清理。
- 当前 3080 Web 进程仍运行旧构建；本次不重启用户宿主会话。重启 Web 后加载已安装的 Host/Client 代码即可使用新按钮与 `/carry` 路由。

## 修订四十五：复审问题修复与回归（2026-12-21）

- 触发：对修订四十三/四十四进行复审，结论为「修复后通过」，发现创建会话错误详情的真实字段读取、`/carry` 路由级测试缺口，以及全局复制提示未说明跳过原因。
- Host：`handleCarryRequest()` 创建会话失败时优先读取 `error.details.sessionId`（DSH `RemoteError` 的实际结构），并保留 `error.data` / `error.sessionId` 兼容分支。
- Client：`carryToNew()` 仅在错误 message 未包含目标会话 id 时追加「（新对话 id）」；全局复制提示改为「已复制 N 条到全局，跳过 M 条（重复或全局已有）」。
- 测试：新增 4 项 `/carry` 路由级测试，覆盖 owner/header 鉴权、方法/413/JSON 校验、global 成功转发与计数、`RemoteError.details` 目标 id 返回；测试总数 28 → 32。
- 离线验证：`node --test test/requirements-carry.test.mjs test/requirements-section.test.mjs` 32/32；`node --check requirements.js`、`node --check client.js`、`git diff --check` 通过。
- 最终安装与打包记录见「修订四十六」。

## 修订四十六：复审修复后的打包安装（2026-12-21）

- 最终 tarball：`vendor/install-20261221-131810/dsh-enkeep-0.3.2.tgz`（458,768 B；SHA256 `9F8961E92173A9CBD7011EC067EC0A7D2924B3D88BBB2D3B52CD3CE434A73BD7`）；未覆盖旧 tarball。
- 备份：`C:\Users\mason\.dsh\profiles\web\.backups\20261221-131810\`（`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`node_modules/dsh-enkeep`）。
- 安装：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/install-20261221-131810/dsh-enkeep-0.3.2.tgz` exit 0；安装副本 `requirements.js/client.js/index.js/state.js` 与源码 SHA256 全部一致；`cordis.patch.yml` SHA256 仍为 `1A861EAE1F6E9CB0BF7372D55FD250804F4274E23ABA384DD07283712947ABBA`；`dsh --profile web --dump-config` exit 0；profile 的 `dsh-enkeep` 依赖指向新 tarball。
- 测试：复审修复后 `node --test test/requirements-carry.test.mjs test/requirements-section.test.mjs` 32/32；语法检查与 `git diff --check` 通过。
- 本次修复未重跑浏览器 DOM；客户端改动限于错误中的目标 id 去重与全局复制 toast 文案，字段提取由新增 `/carry` 路由级测试覆盖。
- 当前 3080 Web 进程仍为 PID `12188`（启动于 09:52 的旧构建）；未擅自重启用户宿主会话。重启后加载本次安装的代码，再刷新页面复核按钮、toast 与新会话打开流程。

## 修订四十七：要求列表每行增加「复制」按钮（2026-12-22）

- 触发：要求在「当前对话 / 全局」要求列表的每行编辑、删除之外增加复制按钮。
- Client：`RequirementsButton` 的行内操作新增 `复制`（带 `data-enkeep-requirements-copy`），位于编辑之前；点击调用现有 `copyTextToClipboard(item.text)`，成功 toast「已复制这条要求」，失败显示行内错误「复制要求失败」。按钮在待处理或无编辑能力时与编辑/删除同样禁用。
- 作用域：沿用当前页签的 `activeItems`，当前对话与全局要求行都显示复制按钮；编辑态行仍只显示输入框与保存。
- 文档：`docs/DETAIL.md` 的行操作说明更新为 copy/edit/delete；`README.md` 持久要求条目补充行内复制说明。
- 验证：`node --check client.js`、`git diff --check` 通过；既有 32 项测试未改动。
- 生效方式：本次仅改客户端，`client-hmr` 已启用；打包安装后由 HMR 轮询重建客户端模块，刷新页面即可，无需重启 DSH。最终安装记录见修订四十八。

## 修订四十八：要求行「复制」按钮打包安装与免重启验证（2026-12-22）

- 最终 tarball：`vendor/install-20261222-091608/dsh-enkeep-0.3.2.tgz`（459,796 B；SHA256 `78D0157198CC44E9BEDD878B8D7715F3A0C02434525262E82F4B3BB804144E3D`）；未覆盖旧 tarball。
- 备份：`C:\Users\mason\.dsh\profiles\web\.backups\20261222-091608\`（`package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`node_modules/dsh-enkeep`）。
- 安装：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/install-20261222-091608/dsh-enkeep-0.3.2.tgz` exit 0；安装副本 `requirements.js/client.js/index.js/state.js` 与源码 SHA256 全部一致（`client.js` = `D6AC89A19A6D44060329AF63842EEDF77B4B5FF2E2AE7F4BE4366FCDE78B3C3F`）；`dsh --profile web --dump-config` exit 0。
- 配置：安装前后 `cordis.patch.yml` SHA256 均为 `2AD8855C47766B7F79417FE54CE9D2199DAA8C8DC8903EBD1C4C7E51FE3631D8`（该文件在 09:05 已有用户侧改动，非本次安装造成）。
- 免重启生效：当前 3080 为 PID `15280`（启动于 2026-12-21 16:19:53），安装期间未重启；`client-hmr` 轮询后页面加载新客户端。实际页面要求面板可见行按钮「复制 / 编辑 / 删除」；全局页签 3 行均显示且可用，点击第 1 行「复制」后剪贴板内容与全局第 1 条要求原文完全一致（86 字符），随后已恢复原剪贴板并切回当前对话页签、收起面板；全局要求仍为 3 条。
- 测试：`node --test test/*.test.mjs` 32/32；`node --check client.js`、`node --check requirements.js`、`git diff --check` 通过。

## 修订四十九：上一条指令条加入工作目录/对话标题/Git 分支与两段式背景（2026-12-23）

- 触发：批准 `docs/LASTPROMPT-CONTEXT-METADATA-PLAN.md`，在 composer 上方「上一条指令」条加入上下文元信息；按用户多轮展示要求收敛为「一行前后两段不同背景」，不加字段标签、标题文字或冒号。
- Client（`client.js`）：
  - 槽位注册向条传入 `sessionId`、`useProjection`、`useSessions`、`useWorkspaces`、`loadBranch`。工作目录按 `useProjection('workingDirectory')` → Session row `cwd` → 所属 Workspace `path` 优先并取 basename；标题取真实 `title`，否则仅在 `displayTitle` 既非目录名也非 sessionId 时使用；分支经懒加载 `remote.forgePanel` 调用 `worktreeBases(sessionId, '', signal)` 读取 `current.name`，Forge 缺失、非 git 目录或 detached 时省略。
  - 分支在 session+cwd、新指令、窗口 focus 与 visibility 可见时刷新；AbortController + 请求序号避免旧响应写回；不订阅 Forge 面板流。各字段独立省略，空会话不渲染条，复制按钮只复制指令正文，仍为不挤压文字的 absolute 浮层。
  - 最终外观：去掉「上一条指令」标签/冒号/逐字段标签与分隔线；前段元信息为整高淡色背景（`--dsw-alias-interactive-bg-hover`），后段指令段沿用卡片背景，两段无间隙并由内层圆角裁剪；元信息与指令文字同色；前段上限 46%，字段各自截断，复制不挤压文字。
- 文档：`README.md` 的 Last-prompt bar、`docs/DETAIL.md` 对应条目、计划 §8 记录方案演化与最终设计。
- 浏览器验收（最终 162311 包加载后的 3080 页面，headless Edge，1440 与 400/500/640/900/1600 宽度）：两段背景分别为 `rgba(38, 49, 72, 0.06)` 与 `rgb(255, 255, 255)`、相邻无缝且整高；无 label/冒号/逐字段标签/分隔线；元信息与指令文字色均 `rgb(15, 17, 21)`；目录/标题/分支正确，非 git 会话 `.dsh` 不带分支，切回 git 会话恢复 `main`；400/500 截断、640+ 不溢出，各宽度无页面水平滚动；复制只复制指令（68/68 字符）且 hover 不移动文字；样式表含新背景规则、无旧 label 规则。该次运行控制台出现 1 次官方 `dsh-client-ui-sidebar-right` 的 `Session reference ... is released` 竞态错误（非 enkeep 代码路径），已按官方既有问题记录，其余意外错误为 0。
- 说明：功能初版曾用临时 tarball `install-20261223-155610` 加载验证；此后仅叠加统计行修复，上一条指令条代码未再改变。

## 修订五十：顶部统计行与顶栏重叠修复、最终打包安装与验收（2026-12-23）

- 触发：用户反馈顶部统计行被「后台任务」等顶栏内容挡在后面可以接受，但前层没有背景色，两层文字叠在一起看不清，希望前层有背景色。
- 根因：统计行 `z-index:0`、header `z-index:8`，顶栏前层块背景透明；旧量尺只观察 `header` 盒子，后台任务岛使右侧按钮组横向变宽后 header 自身尺寸未变，`--enkeep-stats-right` 停留在旧值 `120px`（实测正确值 `192.7px`），右侧「后台任务 1 会话面板 后台任务 1」按钮压到统计行造成叠字。
- 修复：
  1. `startStatsDockMeasure()` 增加 header 子树 `MutationObserver`（`childList/subtree/characterData`）与顶栏右组 `ResizeObserver`（观察 `border-box`）；在 header/右组替换时对称断开重建，卸载时与既有观察器一起清理。保留窗口 `resize` 与 `requestAnimationFrame` 合并逻辑。
  2. `STATS_DOCK_ON` 作用域内给顶栏前层 `crumbs`、`headerActions`、`headerUtilities`、`headerCorner` 以及页签容器内 `button` 加 `background:var(--dsw-alias-bg-base)`（与对话根面板同色）；页签容器本身（300px 居中带）不整块铺背景，避免空白页签区遮住统计行。层级和交互不变，官方弹层仍在上层。
- 最终 tarball：`vendor/install-20261223-162311/dsh-enkeep-0.3.2.tgz`（464,900 B；SHA256 `BE6188C8806E65575BC56AF5D6F1AF540818FFF33259B0E0830CD77900A20D55`）；未覆盖旧 tarball。安装后源码与 `profiles/web/node_modules/dsh-enkeep/client.js` SHA256 均为 `3AA9F0A11E31E39F0776D0E19C0C1A7A3B0E150042CAE24433D6824F65D17A9C`；profile 依赖指向该 tarball，`cordis.patch.yml` 仍为 `statsInHeader: true`。
- 离线验证：`node --check client.js`、`node --test test/*.test.mjs` 32/32、`git diff --check` 通过。
- 统计行浏览器验收（headless Edge，最终安装包）：1440 下 `data-enkeep-stats-dock="on"` 且唯一官方 dock 行固定定位；`--enkeep-stats-right` 为 `192.7px`，与当前右组左缘 `1255.34` 对应的 `192.66px` 一致；dock 右缘 `1247.31` 等于右组左缘 − 8px；与「后台任务/会话面板」无重叠。header 仍为 z-index 8、dock 为 0；`crumbs/headerActions/headerUtilities/headerCorner` 与页签按钮计算背景均为不透明 `rgb(255,255,255)`，页签容器保持透明，统计行自身透明背景保留；无水平滚动、标题未塌缩。将右组临时设为 300px 宽后，量尺随 `border-box` 重测，dock 右缘更新为 `1084`（新左缘 1092 − 8），恢复后回到 `1247.31`。1024 与 900 宽度下标题、标准模式、对话/轨迹页签文字与统计行重叠时，均被前层不透明背景覆盖（无未覆盖文本）。该次运行无任何控制台错误。
- 上一条指令条在最终包上复跑通过，详情见修订四十九；仍记录到 1 次官方右侧栏会话引用竞态错误。PS：`verify-two-tone` 的宽度循环中已先将鼠标移开，修复了上一轮复制按钮被 hover 残留误判为未隐藏的测试假失败。
- DSH 3080 进程检查：PID `15280`（`node.exe`），启动 2026-12-21 16:19:53，安装与验收期间未重启；仅通过 HMR/刷新加载新客户端。
- 文档：`docs/DETAIL.md` 统计行条目、`docs/DOCK-STATS-TO-HEADER-PLAN.md` §12 记录根因、修复与验收；`README.md` 上一条指令条说明同步。
- 清理：临时验证脚本与输出目录 `C:\Users\mason\AppData\Local\Temp\dsh-enkeep-verify-20261223` 已删除；未 commit/push。

## 修订五十一：收尾清理、提交推送与按提交树重新打包安装（2026-12-23）

- 触发：用户要求「清理测试与临时产物 → 提交 → 推送；打包安装更新」。
- 清理：将已批准计划 `plans/LASTPROMPT-CONTEXT-METADATA-PLAN.md` 移入仓库既有计划目录 `docs/LASTPROMPT-CONTEXT-METADATA-PLAN.md`，同步修订四十九中的引用，并删除空的 `plans/`；删除本次功能迭代产生的中间 tarball 目录 `install-20261223-153615`、`154044`、`155610`、`160942`、`161312`；保留本次验收包 `install-20261223-162311` 与提交后安装包。临时浏览器验证目录已在前一轮删除，仓库无其他未提交测试产物。
- 提交与推送：提交 `3490f12`（`feat(last-prompt): add context metadata and fix header stats overlap`），包含 `client.js`、`README.md`、`docs/DETAIL.md`、`docs/DOCK-STATS-TO-HEADER-PLAN.md`、`docs/IMPLEMENTATION-PROGRESS.md` 与迁移后的计划文档；`git push origin main` 成功（`707eb11..3490f12`）。
- 打包与安装（提交后从 `3490f12` 工作树执行）：`vendor/install-20261223-163623/dsh-enkeep-0.3.2.tgz`（473,648 B；SHA256 `64D826AD1A73ED57B60BAFF196DFDC568D3E69D21C04F769D4AA8DC14B40B008`）；未覆盖旧 tarball。执行 `dsh plugin --profile web remove/add` 成功，profile 依赖改为该 tarball；源码与安装副本 `client.js` SHA256 仍均为 `3AA9F0A11E31E39F0776D0E19C0C1A7A3B0E150042CAE24433D6824F65D17A9C`。安装包内已包含迁移后的计划文档与修订五十。
- 生效与回归：DSH 3080 仍为 PID `15280`（启动于 2026-12-21 16:19:53），未重启；`cordis.patch.yml` 仍为 `statsInHeader: true`；本修订前 `node --test test/*.test.mjs` 32/32、`node --check client.js`、`git diff --check` 通过。修订五十一本身在 `163623` 打包之后追加，故该安装包内进度文档止于修订五十；仓库随后提交本修订并推送。

## 修订五十二：上一条指令条两行截断在窄宽度下露出第三行（2026-12-23）

- 触发：用户反馈页面较窄时，上一条指令条本应只显示 2 行，却能看到第三行的部分文字。
- 根因：`[data-enkeep-lastprompt-text]` 原先用 `padding:6px 12px` 提供纵向间距。`-webkit-line-clamp:2` 把内容盒高度裁到 2 行（33.6px），但 `overflow:hidden` 的裁剪边是 **padding 盒**，第三行文字从内容盒溢出后恰好画进底部 6px padding，导致第三行露出 6px；`1.4` 行高下 `Range.getClientRects()` 在 640/500/400/360 宽度测得 `visibleThirdPx=6`，1440 宽度只有 2 行、没有溢出。
- 修复（`client.js`）：文字区改为 `padding:0 12px; margin:6px 0`，把纵向间距移出截断盒；内容盒、margin 盒总高和卡片高度保持不变，第三行在文字区边界被裁掉，hover 复制浮层仍以整条为定位基准。
- 验证：在真实 3080 页面（当前会话的长指令）测试 1440/640/500/400/360 宽度，`visibleThirdPx` 均为 0，`inner` 高度保持 47.59px、首行位置不变；400 宽度下 hover 复制按钮显示在条内（`x=323..365`），不移动文字，剪贴板内容与 68 字符指令完全一致。静态复现页与真实页面结论一致；`node --check client.js`、`node --test test/*.test.mjs` 32/32、`git diff --check` 通过。
- 打包安装：`vendor/install-20261223-164504/dsh-enkeep-0.3.2.tgz`（474,433 B；SHA256 `9CA7C873AF625E4FE473A6AF542B915FAA6B80A3B7B28F1548CECC67A25D04DB`）；源码与安装副本 `client.js` SHA256 均为 `43A06DAA33B58AE298FBA854AC3CAB1EC4574FCA4944982AB3B8D0ED42D2080E`，profile 依赖已指向该 tarball；DSH 仍为 PID `15280`，未重启。临时复现脚本与截图目录 `C:\Users\mason\AppData\Local\Temp\dsh-enkeep-lineclamp-20261223` 已删除。本轮改动未 commit/push。

## 修订五十三：两行截断修复的清理、提交推送与最终安装（2026-12-23）

- 触发：用户要求「清理测试与临时产物 → 提交 → 推送；打包安装；」。
- 清理：本轮复现脚本与 Edge 临时目录已删除，仓库无未跟踪测试文件或额外中间 tarball；保留修复验收包 `install-20261223-164504` 与提交后的最终安装包。
- 提交与推送：提交 `fd51987`（`fix(last-prompt): prevent third-line bleed in narrow two-line clamp`），包含 `client.js`、`docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`（修订五十二）；`git push origin main` 成功（`a8292df..fd51987`）。提交前 `node --test test/*.test.mjs` 32/32、`node --check client.js`、`git diff --check` 通过。
- 打包与安装（从提交树执行）：`vendor/install-20261223-165106/dsh-enkeep-0.3.2.tgz`（475,250 B；SHA256 `4EE729B711CB57702B270803A9EE9B3A9771AFA2F488515F2ECE7003CDB23FFE`）；未覆盖旧 tarball。`dsh plugin --profile web remove/add` 成功，profile 依赖指向该 tarball；源码与安装副本 `client.js` SHA256 均仍为 `43A06DAA33B58AE298FBA854AC3CAB1EC4574FCA4944982AB3B8D0ED42D2080E`（与已做真实页面验收的 164504 包一致）。安装包内已包含修订五十二的进度记录与 `docs/DETAIL.md` 的 margin 说明。
- 生效：DSH 3080 仍为 PID `15280`（启动于 2026-12-21 16:19:53），未重启；`cordis.patch.yml` 仍为 `statsInHeader: true`。修订五十三在 `165106` 打包之后追加，故该安装包内进度文档止于修订五十二；仓库随后提交本修订并推送。
