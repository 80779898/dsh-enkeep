# dsh-enkeep 右栏双 Tab 实施执行报告

> 按 `RIGHTBAR-DUAL-TAB-PLAN.md` 四阶段协议执行。本报告记录阶段 3（实施）与阶段 4（全面检查）的结果。
> 未提交、未推送、未打包安装、未重启宿主。

---

## 一、阶段状态

| 阶段 | 结论 | 理由 |
|---|---|---|
| 阶段 1 方案规划 | 通过 | `RIGHTBAR-DUAL-TAB-PLAN.md` 已落盘，含 5 步、功能/技术/完成定义/验收项/成功标准，无时间估算 |
| 阶段 2 方案审核（硬 Gate） | 通过 | 首轮 2 项 + 二次审核 F1-F4 共 6 项已修复并复验，结论写入方案 §6 |
| 阶段 3 目标钉死 + 按步骤实施 | 通过 | 步骤 1-4 全部成功标准满足，逐步验收 PASS |
| 阶段 4 全面检查（硬 Gate） | 通过 | 目标/越界/悬空引用/回归/遗漏逐项检查 PASS |

---

## 二、阶段 3 实施记录

### 步骤 1：补全右栏 tab 定义（guide 入口）— PASS

- 改动：`client.js` `tabs.register` 增加
  `guide: [{ id: 'activities', order: 40, title: () => '对话列表' }]`。
- 依据：guide 卡片 slot 仅为声明了 `guide[]` 的定义渲染；无此字段则该 slot 不触发。
- 验收：`node --check` PASS；guide 字段 1 处、order:40 1 处；正文 slot key=ID 一致。

### 步骤 2：改造打开逻辑 — PASS

- 改动：把 `mounted.subscribe` 的回调提取为 `tryAutoOpen()`，并在订阅之外立即调用一次。
- 依据：`openTab(kind)` 不传 `replaceTab` → 新增 chip 并置为 active（并列 + 默认显示）；
  page 类型天然 dedupe + reveal，无需 `openTabs` 快照；`getSnapshot()` 补一次覆盖
  "订阅前已挂载"场景（ObservableSnapshot 即刻触发语义未证实，故不依赖）。
- 保留：`closedByUser` / `autoOpenRightbar` 双重守卫、`registerCloseHandler`、三处
  `onOpen: openRightbar` + 设置页两处 `onOpenRightbar` prop。
- 验收：`node --check` PASS；10 项静态断言全 PASS（见下表）。

### 步骤 3：删除自定义隐藏侧边栏 — PASS

- 删除内容（12 类标识符全部归零）：
  `SIDEBAR_HIDE_KEY`、`readSidebarHidden`、`writeSidebarHidden`、`sidebarGridWithZeroTrack`、
  `getAppFrame`、`sidebarHidden`/`setSidebarHidden`/`sidebarHiddenRef`、`onToggleSidebarHide`、
  头部隐藏按钮、`sidebar-hide`/`sidebar-show` 图标、CSS 三条 `[data-enkeep-sidebar-hidden]`
  规则与 `--dsh-enkeep-grid-cols`、隐藏 effect（含 MutationObserver）整块。
- 结果：左侧栏收起/展开完全由官方 rail 控制。
- 验收：`node --check` PASS；12 项删除断言全 0；11 项回归断言全在。

### 步骤 4：源码级验收 — PASS

| 检查项 | 结果 |
|---|---|
| `node --check client.js` / `index.js` | PASS |
| Host mock apply（真实 schemastery 加载 index.js） | PASS（10/10） |
| 步骤 1-3 全部静态断言（21 项） | PASS |
| 无 `shell.overlay` activity-bar 注册残留 | PASS |
| 安装副本与源码一致性 | INFO：不一致（未授权打包安装，符合预期） |

---

## 三、阶段 4 全面检查记录

| 检查维度 | 项数 | 结果 |
|---|---|---|
| 目标达成（双 tab / 默认激活 / 删除隐藏） | 3 | PASS |
| 改动范围（git diff 仅 `client.js`/`index.js`/`package.json` 本轮改动） | 1 | PASS |
| 悬空引用（12 个已删标识符） | 12 | PASS（全 0） |
| 活动栏按钮容器完好（5 个按钮，无隐藏按钮） | 1 | PASS |
| 功能回归（置顶/归档/重命名/外派/工作区/新建×2/设置/常用词/git/last-prompt/guide 入口） | 12 | PASS |
| 语法 / Host mock | 2 | PASS |
| 跨 slot 同名 id `enkeep-open-rightbar` | 1 | INFO（既有设计，非本轮引入） |

**显式结论：通过。**

---

## 四、变更文件清单（本轮）

| 文件 | 改动 |
|---|---|
| `client.js` | +190 / -228（右栏 guide 与打开逻辑、删除隐藏功能） |
| `index.js` | +4 / -1（本轮未改，历史改动；`autoOpenRightbar` schema 已在位） |
| `package.json` | +2 / -1（本轮未改，历史改动；sidebar-right inject 已在位） |
| `RIGHTBAR-DUAL-TAB-PLAN.md` | 方案文档（阶段 2 审核修复已写入） |
| `RIGHTBAR-DUAL-TAB-EXECUTION-REPORT.md` | 本报告 |

> `docs/douyin/2026-10-22-hot.md` 的删除是进入本任务前就存在的工作区状态，本轮未触碰 `docs/`。

---

## 五、未完成项（需用户授权，不在本目标内）

- 步骤 5：打包 / 安装 / 重启宿主 / 运行时验收（10 项）。
- 提交 / 推送。
- 按总原则第 5 条，以上均须用户明确说"可以/执行"后才进行。
