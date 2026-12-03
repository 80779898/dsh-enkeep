# 实施进度记录（ACTIVITY-LEFT-COLUMN-PLAN）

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
