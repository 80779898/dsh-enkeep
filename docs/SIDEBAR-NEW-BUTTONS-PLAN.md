# 侧栏新建入口（+A / +S）迁到顶栏方案

> ⛔ **整份已废弃（0.2.2 起）**：`+A`（助手对话）随 `dsh-assistant` 体系移除，
> 顶栏与侧栏现在只有 `+S` 一个新建入口。本文档仅作历史记录，**不得作为行为基准**。

> 目标：视觉上去掉侧栏顶部占 54px 的「助手对话 / 标准对话」大按钮行（DOM 与样式保留作
> 转发与回退）；把两个入口缩成 22×22 的「+A」「+S」，放到顶栏「收起/展开侧边栏」按钮的
> 左边；侧栏收起（rail）时两个按钮连同 hover、以及活动列表全部隐藏。

## 1. 现状（1440 宽实测）

```
侧栏顶栏 logo 行 .hHd-Xa_logoRow [12,6,256,60]
  padding 8px 0 8px 4px; gap 8px; justify-content: flex-end
├─ 官方 brand 按钮（aria-label="新建会话"）216×24
│   └─ 内含本插件的 mark / name 槽（显示的 Logo + "Enkeep"）
└─ 收起/展开按钮（aria-label 收起侧边栏 / 打开侧边栏）28×28 @ [240,22]

活动列表顶部：
[data-enkeep-new-row] [26,76,240,38] + margin-bottom 12px + gap 4px → 占 54px
  ├─ [data-enkeep-new=assistant] 117×38「助手对话」
  └─ [data-enkeep-new=standard]  117×38「标准对话」
```

- 两个大按钮各占 117×38，加 12px 底边距与 4px 区间距共 54px 纵向空间；用户反馈
  「占太多地方」。
- 官方 newSession 行在 Enkeep 模式已被隐藏，这两个自建入口是唯一的新建入口。
- 当前 rail（收起）状态：活动列表仍渲染状态点（`[data-enkeep-dot]`，8×8 一列）、
  会话行（11×18 透明按钮）与工作区行（11×10），视觉上是一列小点；用户要求收起时
  这些图标/状态点也隐藏（原型实测 rail 内列表项仍可见，见附录）。
- 点击逻辑：`runAction(() => newSession('dsh-assistant-main' | 'standard', selectedWorkspaceId))`，
  busy 期间禁用，工作区取当前选中值。

## 2. 目标与不变量

### 2.1 目标

- 顶栏出现两个 22×22 的小按钮「+A」「+S」，两按钮间距 4px，集群与收起/展开按钮
  之间为行 gap 8px；标题仍可读、无横向溢出。
- +A 新建助手模式会话；+S 新建标准模式会话（与旧入口完全一致）。
- 侧栏收起（rail 35px）时两个按钮 `display:none`：不可见、不可点、不参与 Tab，
  **鼠标移过也不出现**。
- 侧栏收起时，活动列表内容（状态点、会话行、工作区行、空态、底部页签区）**全部隐藏**：
  rail 只保留官方 logo 行（展开按钮）、插件模式开关、官方设置/账号入口，不再显示
  对话前的图标/状态点。
- 移除大行后，对话列表上移 54px，上下两区按内容自适应重新分配。

### 2.2 不变量（不得改动）

- 官方 brand 按钮（aria 新建会话）仍保留、仍可点；
- 收起/展开按钮的位置与行为不变；
- 两区 section 结构、26px 内部头、2px 间距、5px 滚动条、12px 间距不变；
- 不新增配置项；不改 `newSession`/`runAction` 业务逻辑；
- 官方模式（非 Enkeep）不出现这两个按钮。

## 3. 方案

### 3.1 结构

- 新建容器 `<div data-enkeep-new-mini>`（`display:flex; gap:4px; align-items:center;
  height:28px`），内含两个 22×22 按钮（`type="button"`）：
  - `<button data-enkeep-new-mini="assistant" title="新建助手模式对话"
    aria-label="新建助手模式对话（+A）">+A</button>`
  - `<button data-enkeep-new-mini="standard" title="新建标准模式对话"
    aria-label="新建标准模式对话（+S）">+S</button>`
- 插件在 mount 时把容器插入 `.hHd-Xa_logoRow` 的收起/展开按钮之前；mount 前若已有
  旧容器先移除（防重复）。
- `MutationObserver`（logo 行 childList）保证：容器存在、且始终紧邻收起按钮
  （React 重渲染可能把它移到首位或移除，原型已验证会重排）；若整个 logo 行被替换，
  观察器需重绑到新行（同统计行量尺的 rebind 做法）。
- logo 行可能晚于插件挂载才渲染：未找到时用 rAF 轮询（上限约 2s），超时即降级
  （不设 `data-enkeep-header-new`，大行保留）；unmount 取消轮询。

### 3.2 点击逻辑（转发，不复制业务）

- 集群按钮点击 → 调用隐藏的大行按钮
  `[data-enkeep-new="assistant" | "standard"].click()`，
  复用 `runAction` / `busy` / `selectedWorkspaceId` / `newSession`。
- 大行按钮的 `disabled`（busy）通过属性观察镜像到集群按钮；按钮被 React 替换时
  属性观察器重绑，unmount 一并断开。
- 视觉：22×22、圆角 6px、1px `--dsw-alias-border-l3`、10px/600 字、hover
  `--dsw-alias-button-floating-hover`、`:focus-visible` 描边；文字色继承侧栏主题。

### 3.3 显隐门控

- `html[data-enkeep-header-new] [data-enkeep-new-row]{display:none}`：
  只有集群挂载成功才隐藏大行；挂载失败则不设该属性，大行保留（天然回退）。
- `[data-enkeep-sidebar][data-collapsed] [data-enkeep-new-mini]{display:none!important;
  pointer-events:none;}`：rail 下彻底隐藏，无 hover 例外。
- `[data-enkeep-sidebar][data-collapsed] [data-enkeep-activity-list]{display:none!important;}`：
  rail 下连状态点/会话行/工作区行/空态/底部页签区一起隐藏，删掉旧注释里
  「只保留状态点与紧凑图标」的描述。

### 3.4 清理

- unmount：移除容器、观察器、`data-enkeep-header-new` 属性；
- 官方模式：不挂载集群。

## 4. 步骤与验收

### S1 集群注入 + 样式

**完成内容**：创建 `[data-enkeep-new-mini]` 容器与两个按钮，插入 logo 行收起按钮
之前；加 CSS；`node --check`；临时部署。

**验收**：
- 顶栏出现 +A / +S，容器右缘距收起按钮 = logo 行 gap 8px（±1），无横向溢出；
- brand 按钮宽度从 216 缩到 160（±2），标题「Enkeep」仍完整显示；
- 收起/展开按钮位置不变（[240,22,28,28]），垂直居中对齐（容器 y22..50）；
- 官方 brand 按钮仍可命中（`elementFromPoint` 命中 brand 自身）；
- Tab 顺序：brand → +A → +S → 收起按钮，`:focus-visible` 可见；
- 深色主题下文字与边框可读，无报错。

**成功标准**：按钮存在、位置正确、可点可聚焦、无报错。

### S2 观察器 + 大行隐藏

**完成内容**：`MutationObserver` 维持容器紧邻收起按钮；集群挂载成功后设置
`data-enkeep-header-new` 隐藏大行；挂载失败保留大行。

**验收**：
- 大行视觉隐藏（`display:none`，DOM 保留），活动列表上移 54px；
- 连续 3 次折叠/展开后仍只有 1 个容器，且紧跟收起按钮；
- 大行按钮仍在 DOM（供点击转发）；把大行按钮 `disabled` 置 true/false，集群按钮
  同步 disabled（DOM 级验证，不依赖网络时序）。

**成功标准**：无重复、无错位、无残留。

### S3 rail 隐藏

**完成内容**：`[data-collapsed]` 下两个按钮与整个活动列表 `display:none!important`
（按钮另加 `pointer-events:none`）。

**验收**：
- rail 35px 时两个按钮 computed `display:none`，`getBoundingClientRect()` 0×0；
- 活动列表 `[data-enkeep-activity-list]` computed `display:none`，rail 内不再有
  状态点（`[data-enkeep-dot]`）、会话行、工作区行；
- 鼠标移到原坐标，`elementFromPoint` 不命中这两个按钮或列表项（hover 不出现）；
- 模式开关（`[data-enkeep-switch]`）与官方设置/账号入口仍可见、可点；
- 展开后恢复显示、位置不变，列表与两区分配恢复到收起前的数值。

**成功标准**：收起时不可见、不可点、不占位；rail 只剩官方 logo 行与底部入口。

### S4 行为验证

**完成内容**：点击 +A 新建助手模式会话、+S 新建标准模式会话；busy 期间镜像禁用。

**验收**（用 Playwright 抓 `/api/session/create` 请求体，不依赖界面文案）：
- +A → 请求体 preset 为 `dsh-assistant-main`；+S → `standard`；
- 两次点击各只触发一次请求（无重复触发）；
- busy 期间集群按钮 `disabled`；
- 失败时 console 无未捕获错误；测试创建的空白会话按需归档/删除。

**成功标准**：两种新建都成功，preset 正确，无重复请求。

### S5 两区数值重测 + 文档

**完成内容**：移除大行后重测 600/900/1080/1200 两区高度；更新 DETAIL /
PROGRESS 修订三十三。

**验收**（通式：区高 = min(内容, 可用高度 − 另一区)；可用高度 = 父容器 − 12；
对话内容 = 26+2+列表，底部内容 = 26+2+列表；条数会变，以通式为准）：
- 实施后（顶行与段头间距收紧、17 条对话、20 条提示词）实测：对话内容 470、底部内容 601；
- 600：可用 470 → 235 / 235（各半、各自滚动）；
- 900：可用 770 → 385 / 385（各半、各自滚动）；
- 1080：可用 950 → 对话 470、底部 min(601,480)=480（底部滚动）；
- 1200：可用 1070 → 对话 470、底部 600（底部滚动，内容 601 > 600）；
- 间距 12、横向溢出 0、错误 0。

**成功标准**：数字与实测一致，文档无矛盾。

### S6 交付

**完成内容**：清理 → 提交 → 推送 → 打包 → 重装 → 哈希校验 → 安装态复验。

**成功标准**：工作区干净、HEAD 与 origin 同步、安装副本哈希一致、刷新后生效。

## 5. 风险与边界

| # | 风险 | 处理 |
|---|---|---|
| 1 | logo 行是官方 DOM，DSH 升级可能改类名/结构，或收起按钮缺失 | 找不到行/按钮时不设 `data-enkeep-header-new`，大行保留（旧入口可用），并在注释记录降级 |
| 2 | React 重渲染可能移除/重排集群 | MutationObserver 重插；3 次折叠循环验收无重复 |
| 3 | rail 下集群不隐藏会溢出 35px 行（原型已见 48px 宽）；活动列表的状态点仍成列显示 | 集群与整个活动列表都 `display:none!important`，用 elementFromPoint 验证 hover/状态点不命中；同步改写旧注释「只保留状态点与紧凑图标」 |
| 4 | 转发点击依赖隐藏的大行按钮存在 | 大行始终渲染、仅 CSS 隐藏；卸载/官方模式下一起消失 |
| 5 | 新建会话不可逆 | 测试后归档/删除测试新建的空白会话 |
| 6 | 顶栏变窄时标题被压缩 | brand 216→约 160，标题「Enkeep」仍完整；更窄窗口允许省略号 |

## 6. 回退

- 本方案不涉及 `@supports`；移除集群注入、两个 rail 门控与 `data-enkeep-header-new`
  属性 → 回到大行（大行渲染与 `[data-enkeep-new-row]` 样式保留，未删除）。
- 或 `git revert` 本次提交。

## 7. 附录：原型数据（本轮实测）

| 项 | 插入前 | 插入后 |
|---|---|---|
| logo 行 | 256 宽 | 256 宽 |
| brand 按钮 | 216×24 | 160×24 |
| 集群 | — | [184,22,48,28] |
| 收起按钮 | [240,22,28,28] | [240,22,28,28] |
| 横向溢出 | 0 | 0 |

- rail 35px：集群若不加门控仍在 [10,22,48,28]（比侧栏还宽）→ 必须 `display:none`。
- rail 35px（现状）：活动列表仍渲染状态点一列（`[data-enkeep-dot]` 8×8，x24，y77/95/113…）、
  会话行（11×18）与工作区行（11×10），实测 rail 内 100+ 个可见元素（随会话数增加）→
  本次连列表一起 `display:none`，只留官方 logo 行、模式开关、官方设置/账号。
- 折叠/展开一次后：集群存活但顺序变为首个子节点（brand 移到其后）→ 观察器必须
  重新插到收起按钮之前。
- 移除大行后两区实测（实施后含顶行间距收紧，17 条对话、20 条提示词）：600 → 235/235；
  900 → 385/385；1080 → 470/480（底部滚动）；1200 → 470/600（底部滚动）；条数变化时按通式重测。
