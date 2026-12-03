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
