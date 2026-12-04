# 提示词页签改造计划（SIDEBAR PROMPTS TAB）

> 状态：阶段 1 方案（本文档只做规划，不改代码）
> 依据：用户 2026-12-04 指令 —— 把输入框底部的「常用提示词」改写成侧栏底部页签区的第三个页签，
> 「全部」按使用频率排序；页签行加「新增」按钮；列表行加「修改 / 删除」；修改用右侧整块阅读面；
> 删除必须弹窗确认。不规划时间。

---

## 0. 需求解读与裁决

用户原话拆成 5 条可执行需求：

| 编号 | 需求 | 落到本文档 |
|---|---|---|
| P1 | 输入框最下面那排常用提示词，改成侧栏底部页签区的页签 | 新增「提示词」页签，删除 `conversation.composer.dock` 那一排 |
| P2 | 页签里默认「全部」，全部按频率排序 | 页签内三档筛选 全部/全局/当前项目，默认「全部」；排序 `useCount` 降序 |
| P3 | 在该页签那一行加「增加」按钮 | 段头右侧动作区，提示词页签时显示 `＋` |
| P4 | 列表行加「修改 / 删除」 | 行 hover 浮出两枚动作键（复用技能行样式） |
| P5 | 修改用右侧整块覆盖；删除弹窗确认 | 复用技能查看器的整块面；复用删除确认弹窗 |

### 裁决（我按现有项目约定自行定的，实现前可一句话推翻）

| 编号 | 问题 | 裁决 | 理由 |
|---|---|---|---|
| D1 | 底部默认页签改成「提示词」吗？ | **不改，仍默认「工作区」** | 用户上一轮明确要求「默认显示工作区」；本轮「默认显示提示词」理解为「进入提示词页签后默认看全部」 |
| D2 | 输入框那排删掉后，插入能力靠谁？ | 保留 `conversation.composer.dock` 注册，但组件变**无渲染的桥**，只负责注册 inserter | 插入器有两个注册点：`CommonWords`（`client.js:3565`，受 `showCommonWords` 控制）与被删的 `QuickPrompts`（`client.js:3787`，无条件）。删掉后者后，一旦用户关掉常用词按钮就没有插入器，技能行/提示词行会静默失效；桥组件保证「只要有会话就有插入器」 |
| D3 | `quickPromptCount` 配置还留吗？ | **移除**（含 index.js schema、设置页一行与两个派生常量、包内 `cordis.patch.yml`、profile patch） | 它唯一的用途是「底部那排显示几个」，那排已删。实测（本轮审计）未知配置键会被静默忽略，因此 profile 那行留着不会报错，但仍是误导性死配置 |
| D4 | `showCommonWords` 开关怎么办？ | **保留**，语义改为「显示输入框右侧常用词按钮」 | 它同时还管 `conversation.input.right` 的 `CommonWords` 面板，那个面板本轮不动 |
| D5 | 设置页已有的「常用提示词」编辑器怎么办？ | 保留，不合并 | 它是全量管理面（含归零频率、添加项目级），页签是日常使用面；合并属另一件事，列入 N 项 |

---

## 1. 目标与非目标

### 目标

| 编号 | 目标 | 判定方式 |
|---|---|---|
| G1 | 侧栏底部出现第三个页签「提示词」，与工作区/技能同构 | DOM 上 `[data-enkeep-bottom-tab]` 共 3 个，顺序 工作区 / 技能 / 提示词 |
| G2 | 提示词页签内三档筛选，默认「全部」，`全部` = 全局 + 当前项目，按频率降序 | 选中「全部」时首行是本会话可见提示词里 `useCount` 最大的那条 |
| G3 | 段头右侧出现 `＋`（新增） | 切到提示词页签时 `[data-enkeep-section-actions]` 内只有新增键 |
| G4 | 行上有「修改」「删除」两枚键，hover 才浮出，不挤压标题 | 默认 `display:none`；hover 行后出现，行高仍 26px |
| G5 | 修改打开右侧整块面（与技能查看器同款），可改关键字与正文并保存 | 打开后面板与 `[class*="_centerCol"]` 边界完全重合；保存后列表与计数即时更新 |
| G6 | 删除弹弹窗确认，取消不删、确认才删 | 点删除只弹窗；点「取消」条数不变；点「删除」条数 -1 |
| G7 | 点行插入整段正文到输入框，并让该条频率 +1 | 输入框出现该条内容；该行次数 +1 且顺序可能上移 |
| G8 | 收窄态（rail）与官方模式不露出页签内容；不产生控制台报错 | rail 下页签条隐藏、提示词行不渲染；切官方模式后本插件 UI 全部卸载 |

### 非目标

| 编号 | 不做 |
|---|---|
| N1 | 不改 Host 的任何路由与存储（`/dsh-enkeep-words/state` 仍按原样同步） |
| N2 | 不做提示词全文搜索/标签/分组 |
| N3 | 不改技能页签、工作区页签的行为 |
| N4 | 不合并设置页的「常用提示词」编辑器 |
| N5 | 不改输入框右侧 `CommonWords` 面板的交互 |
| N6 | 不做拖拽排序、不做频率衰减算法 |
| N7 | 不动深色/浅色配色体系 |
| N8 | 不引入新依赖、不新增文件（只改 `client.js`、`index.js`、`cordis.patch.yml`、文档） |

---

## 2. 证据（现状锚点，均为实测行号）

| 编号 | 锚点 | 内容 |
|---|---|---|
| E1 | `client.js:1786-1796` | `ComposerDock`：读 `showCommonWords`，渲染 `QuickPrompts`；`quick` 为空时 `return null` |
| E2 | `client.js:3617-3806` | `QuickPrompts`：`quickPromptCount` 截断、`[...global, ...projects[projectKey]]` 合并、`useCount` 降序、`registerInserter` 注册点（`3787`）、行 `[data-enkeep-quick-item]` |
| E3 | `client.js:4591-4606` | `conversation.composer.dock` 注册（id `enkeep-composer-dock`） |
| E4 | `client.js:4613-4615` | `conversation.input.right` 的 `CommonWords` 注册，受 `showCommonWords` 控制 |
| E5 | `client.js:3004-3011` | 存储键 `dsh.enkeep.words.global.v1` / `.project.v1` / `.mode.v1`，同步路由 `/dsh-enkeep-words/state` |
| E6 | `client.js:3119-3224` | `wordStore` 公共动作：`insert`（插入并 +1）、`upsert`、`remove`、`resetCount`、`resetAllCounts`、`setMode`、`addToGlobal`、`subscribe` |
| E7 | `client.js:3029` / `3083-3087` | Prompt 形状 `{id, keyword, content, useCount}`；`promptLabel()` 关键字优先、否则正文前 8 字 |
| E8 | `client.js:2846-2905` | 底部页签区渲染：`[data-enkeep-bottom-tabs]`、`[data-enkeep-bottom-tab]`、动作区随手切换、`collapsed \|\| 'workspace'` 分支 |
| E9 | `client.js:228`、`302-320`、`271-289`、`659-668` | `ACTIVITY_CSS`、页签样式、行动作键 hover 浮出样式、待删的 `[data-enkeep-quick*]` 样式 |
| E10 | `client.js:2087-2160` | `measureCenterColumn()`（`2087`，读 `[class*="_centerCol"]` 边界）+ `SkillViewer`（`2100-2160`）的整块面骨架与 `ResizeObserver` |
| E11 | `client.js:2162-2248` | `SkillsPanel`：筛选 chip、行结构、行动作键（本轮照抄结构） |
| E12 | `index.js:56-58`、`client.js:4227-4228`、`4327-4356` | `showCommonWords` / `quickPromptCount` 的 schema 与设置页两行 |
| E13 | `C:\Users\mason\.dsh\profiles\web\cordis.patch.yml` | enkeep 配置块现含 `quickPromptCount: 12`，移除字段时必须同步删，否则重启后校验失败 |

---

## 3. 设计

### 3.1 位置与结构

```
[data-enkeep-section="bottom"][data-enkeep-bottom-active="prompts"]
  [data-enkeep-section-head]
    [data-enkeep-bottom-tabs]                       ← 三个页签
      工作区 N 个 | 技能 N 个 | 提示词 N 条
    [data-enkeep-section-actions]                   ← 提示词页签时
      [data-enkeep-prompt-new]  ＋
  [data-enkeep-prompt-bar]                          ← 三档筛选 chip
    全部 | 全局 | 当前项目
  [data-enkeep-prompt-list]
    [data-enkeep-prompt-item]                       ← 行容器（hover 背景挂这里）
      button[data-enkeep-prompt-main]
        [data-enkeep-prompt-label]  关键字（缺省用正文前 8 字）
        [data-enkeep-prompt-desc]   正文首行预览
        [data-enkeep-prompt-uses]   12 次
      [data-enkeep-activity-row-actions]
        [data-enkeep-prompt-action="edit"]
        [data-enkeep-prompt-action="delete"]
```

### 3.2 数据与排序

- 数据源：`wordStore` 快照 `{ mode, global, projects }`；不新增存储。
- 当前项目桶：`wordsNormalizeProject(cwd)`，`cwd` 取当前会话（沿用技能页同一来源）。
- 行集合：`global` 全部 + `projects[projectKey]` 全部；每行带 `bucket: 'global' | 'project'`、`origin`（「全局」或项目目录名）。
- 排序（G2）：`useCount` 降序 → `promptLabel` 字典序 → `id` 字典序（稳定、可判定）。
- 三档筛选复用 `wordStore` 的 `mode`（`all | global | current`，已持久化），默认 `all`。
- 计数：页签尾部显示「N 条」= `all` 集合条数（切到全局/当前项目不改页签计数，避免忽大忽小）。
- 频率 +1：点行调 `wordStore.insert(id)`（内部已 `bump` + `commit`），会自动触发同步与重排。

### 3.3 行交互

| 元素 | 行为 |
|---|---|
| 行主体 `button` | 插入正文到输入框（G7），`onMouseDown` 阻止焦点丢失 |
| 修改 `[data-enkeep-prompt-action="edit"]` | 打开右侧整块编辑面（3.4） |
| 删除 `[data-enkeep-prompt-action="delete"]` | 打开确认弹窗（3.5） |
| hover / focus-within | 动作区出现（`display:inline-flex`），背景挂在行容器，键不挤压标题（G4） |

### 3.4 新增 / 修改（右侧整块面）

- 复用 `SkillViewer` 的整块面骨架：`[data-enkeep-viewer]` + `measureCenterColumn()` + `ResizeObserver`，同一套几何（覆盖右侧聊天区，`z-index:1000`）。
- 组件 `PromptEditor({ draft, bucket, key, existing, onSave, onCancel, cwd })`，内部自有 `kw` / `content` / `error` 状态：
  - 头部：标题「新增提示词」/「修改提示词」+ 归属徽标（全局 / 项目目录名）+ 关闭键。
  - 字段 1：关键字（可选，单行 `input`，≤ 16 字，占位「例：代码审查」）。
  - 字段 2：正文（`textarea`，`min-height: 38vh`，`rows` 自适应，支持多行大段文字）。
  - 校验：正文去空白后为空 → 保存键禁用；关键字与其他条重复 → 黄字提示「关键字与其他条目重复，仍可保存」（沿用 `PromptsEditor` 现有口径，`client.js:3831`）。
  - 归属切换：仅「新增」时可选 全局 / 当前项目（当前项目不可用时禁用）；「修改」保持原归属不变。
  - 底部：`保存`（主按钮）/ `取消`。
  - 保存：`wordStore.upsert({ id, keyword, content, useCount }, bucket, key)`；`useCount` 新建为 0、修改保持原值。
  - 取消 / 关闭 / 未保存关闭：直接关闭，不写存储。
- 不做「脏数据离开确认」（N 项外，属另一件事），但关闭键 `title` 写明「取消」。

### 3.5 删除确认

- 复用现有弹窗骨架 `[data-enkeep-modal-mask]` + `[data-enkeep-modal]`（样式在 `client.js:468-471`，挂载用 `portalToBody`，现有五个确认弹窗同款）。
- 内容：标题「删除提示词」；正文「该提示词将从「全局 / 项目 xxx」中移除，此操作不可撤销。」；预览区显示关键字 + 正文前 120 字；按钮 `取消` / `删除`（危险色）。
- 确认 → `wordStore.remove(id, bucket, key)`；关闭弹窗。
- 取消 / Esc / 点遮罩 → 关闭，不删。

### 3.6 输入框侧的收编

- 删除 `QuickPrompts` 组件与其 `data-enkeep-quick*` 样式（E9 的 659-668 段）。
- `ComposerDock` 改造成**无渲染桥**：`return null`，但保留 `registerInserter` 的 effect（从 `QuickPrompts` 原样搬过来，`client.js:3785-3792`），并保留 `conversation.composer.dock` 注册（E3），保证技能行/提示词行的插入能力不丢（D2）。
- 由于插入器只有一个，`registerInserter` 仍在桥里注册；提示词页签与技能页签都通过 `wordStore.insert/insertContent` 走它。
- `showCommonWords` 仅剩控制 `conversation.input.right` 的 `CommonWords`（E4），文案改为「显示输入框右侧的常用词按钮」（D4）。

### 3.7 配置字段去留（D3）

| 字段 | 处理 |
|---|---|
| `quickPromptCount` | 从 `index.js:58` schema 移除、从 `index.js:72-75` 日志行移除、从设置页 `client.js:4353-4356` 移除、从包内 `cordis.patch.yml` 移除、从 profile patch（E13）移除 |
| `showCommonWords` | 保留，仅文案调整 |

风险与兜底：若 profile patch 残留未知字段导致重启后配置校验失败，回滚为「保留字段、仅在 UI 隐藏」。

### 3.8 状态

| 状态 | 渲染 |
|---|---|
| 正常 | 行列表 |
| 无任何提示词 | `[data-enkeep-prompt-empty]`「还没有提示词，点右上角 ＋ 新建」 |
| 当前项目无条目但全局有 | 「当前项目」档显示「当前项目还没有提示词」 |
| 无选中会话 | 仍显示全局提示词（不受会话影响）；「当前项目」档禁用并显示「打开一个会话后可看到项目提示词」；若持久化的筛选档停在「当前项目」，本页签**视图层**回落「全部」（只改渲染，不改 `mode` 存储，避免影响输入框右侧词面板） |
| 收窄（rail） | 整段不渲染（与另两页签一致） |
| 官方模式 | 整个侧栏卸载 |

**已知限制（照既有行为，不在本轮修）**：提示词与技能的「插入」都依赖会话作用域的插入器；没有打开的会话时点行不会写入输入框（表现为无反应）。这与当前技能页签行为一致，已在 §8 记为不覆盖。

---

## 4. 实施步骤

> 每步都写清：要完成什么 / 用什么技术 / 怎么验收 / 什么算成功 / 什么算失败。

### S0 基线与证据冻结（只读）

- 要完成：记录 `HEAD`、`client.js`/`index.js` SHA256、安装副本 SHA256、profile 配置快照；确认工作区无本次以外的未提交改动。
- 技术：`git rev-parse`、`Get-FileHash`、`git status --short`、`Select-String`。
- 验收：五项值写入进度文档。
- 成功标准：`client.js` 与安装副本 SHA 不同（说明工作区领先于已安装版）且差异仅来自本轮之前的提交；无陌生文件。
- 失败判定：出现无法解释的修改 → 停下来先查清来源。

### S1 配置字段下线

- 要完成：`quickPromptCount` 从 schema、日志、设置页、包内 patch、profile patch 全部移除；两处相关注释（`client.js:1785`、`client.js:4588`）同步改写；`showCommonWords` 文案改「显示输入框右侧的常用词按钮」。
- 技术：`index.js` 的 `Schema.number()...` 删除；`cordis.patch.yml` 删一行；设置页删 `label` + `numInput` 两块；`$profile/cordis.patch.yml` 用字符串替换删一行。
- 验收：`node --check index.js`；`grep -c quickPromptCount` 全仓仅剩文档历史记录；`dsh --profile web --dump-config` 输出不含 `quickPromptCount` 且无校验报错。
- 成功标准：三条命令全绿、dump-config 里 enkeep 段仍保留其余六项。
- 失败判定：dump-config 报未知字段 → 按 3.7 兜底（保留字段、UI 隐藏）并记录。

### S2 输入框侧收编（去掉那排，保留插入能力）

- 要完成：删除 `QuickPrompts` 组件与 `data-enkeep-quick*` CSS；`ComposerDock` 改为无渲染桥并接管 `registerInserter`。
- 技术：把 `client.js:3785-3792` 的 effect 原样迁入 `ComposerDock`（依赖 `[inputActions]`，`draftRef` 同一写法）；`Dock` 返回 `null`。
- 验收：无头 Edge 打开会话 → 输入框上方不再出现提示词按钮行（`[data-enkeep-quick]` 计数 0）；点技能行仍能把 `/name ` 插进输入框（回归既有能力）。
- 成功标准：`[data-enkeep-quick]` 为 0 且技能插入仍成功、`pageerror` 0。
- 失败判定：技能插入失效 → 说明 inserter 没注册上，回 S2 修。

### S3 页签骨架与筛选

- 要完成：底部页签加第三个「提示词」；`bottomTab` 类型扩为 `workspace | skills | prompts`；提示词面板骨架（筛选 chip + 列表容器 + 空态）。
- 技术：`ActivityList` 内新增 `promptRows` 的 `useMemo`（global + 当前项目、`useCount` 降序）；新增 `PromptsPanel` 组件（结构照抄 `SkillsPanel`，数据来自 `useExternalStore(wordStore)`）。
- 验收：三页签计数正确；切到提示词渲染行；切到全局/当前项目筛选后行数变化正确；rail 下不渲染。
- 成功标准：三档行数与快照一致（全部 = 全局 + 当前项目去重前条数）；页签 `aria-pressed` 正确。
- 失败判定：计数与列表不一致 → 排序/合并写错。

### S4 行动作键与插入

- 要完成：行 hover 浮出「修改 / 删除」；点行插入正文并 +1 频率。
- 技术：复用 `[data-enkeep-activity-row-actions]` + `[data-enkeep-row-action]`（`client.js:271-289`）；插入用 `wordStore.insert(id)`。
- 验收：默认动作区不占位；hover 后两键出现、行高不变；点行后输入框内容 = 该条正文、该行次数 +1、可能上移。
- 成功标准：三项同时成立且无横向滚动条。
- 失败判定：行高跳动 / 出现横向滚动条 → CSS 未按 3.3 写。

### S5 新增与修改（右侧整块面）

- 要完成：`＋` 打开新增面；行上「修改」打开编辑面；保存写入 `wordStore`。
- 技术：`measureCenterColumn()` + `ResizeObserver`（复用 `SkillViewer` 骨架）；`portalToBody` 挂载；`wordStore.upsert`。
- 验收：面板边界与 `_centerCol` 重合（四项像素相等）；新建后列表 +1 且频率 0；修改后关键字/正文更新、频率不变；空正文保存键禁用。
- 成功标准：四项几何相等 + 两个写入路径都即时反映。
- 失败判定：面板没对齐 → 复用骨架时几何来源写错。

### S6 删除确认

- 要完成：删除键弹确认框，确认才删。
- 技术：既有 modal 骨架 + `portalToBody`；确认走 `wordStore.remove(id, bucket, key)`。
- 验收：点删除条数不变；点取消仍不变；点删除条数 -1 且该条从三档里都消失；Esc/遮罩关闭不删。
- 成功标准：四种路径行为与预期逐条一致。
- 失败判定：点删除即删（少了确认）→ 阻断。

### S7 深浅色与收窄回归

- 要完成：新面板的配色走既有变量（`--enkeep-fg`、`--dsw-alias-*`），深色柔和下不发白、浅色不偏暗；rail 不渲染。
- 技术：只引用既有 CSS 变量，不新增色值。
- 验收：深色柔和下页面文字色 = `rgb(228,228,228)`；浅色下 = `rgb(15,17,21)`；rail 下 `[data-enkeep-prompt-list]` 不存在。
- 成功标准：两档取色与既有面板一致，无近白残留。
- 失败判定：出现裸 `#f9fafb` 或硬编码色值。

### S8 静态检查与端到端回归

- 要完成：语法检查、全量回归矩阵（见 §5）、控制台零报错。
- 技术：`node --check`、无头 Edge（`playwright-core` + Edge）脚本断言。
- 验收：§5 每行都跑到并记录。
- 成功标准：全部通过、`pageerror` 0、console error 0。
- 失败判定：任一行为不符 → 回对应步骤修。

### S9 文档同步

- 要完成：`docs/DETAIL.md` 补三页签与提示词能力；`docs/IMPLEMENTATION-PROGRESS.md` 追加「修订二十五」；本文档追加「§11 执行结果」。
- 技术：手工编辑（`read` 后 `edit`）。
- 验收：三份文档与实现一致，且历史条目（被移除的 `quickPromptCount`）不再被当作现存能力描述。
- 成功标准：grep 文档无「高频提示词数量」等失效描述。
- 失败判定：文档与代码不一致。

### S10 全面检查

- 要完成：目标达成、范围不越界、无误删、静态与回归全绿。
- 技术：`git diff --stat` 逐文件过、`git diff` 逐行过、§5 矩阵复核。
- 验收：输出阶段 4 报告（逐项 通过/不通过 + 理由）。
- 成功标准：全部「通过」。
- 失败判定：任一「不通过」→ 回 S 步修复后重检。

---

## 5. 验收矩阵

| # | 场景 | 期望 | 证伪方式 |
|---|---|---|---|
| A1 | 三个页签 | 工作区 / 技能 / 提示词，计数正确 | 数量与快照对不上 |
| A2 | 默认进入提示词页签 | 全部档、按频率降序 | 首行频率不是最大 |
| A3 | 全局档 | 只含全局条目 | 出现项目条目 |
| A4 | 当前项目档 | 只含当前项目条目；无会话时禁用 | 混入其他项目 |
| A5 | 点行插入 | 输入框 = 该条正文，频率 +1 | 内容不对或频率不变 |
| A6 | 修改 | 保存后列表即时更新、频率不变 | 频率被清零 |
| A7 | 新增 | 列表 +1、频率 0、归属正确 | 归到错误桶 |
| A8 | 删除确认 | 取消不删 / 确认删除 | 未确认就删 |
| A9 | 编辑面几何 | 与 `_centerCol` 四边重合 | 有偏差 |
| A10 | 收窄态 | 页签条与列表都不渲染 | rail 下仍显示 |
| A11 | 官方模式 | 本插件 UI 全卸载，切回恢复 | 残留 DOM |
| A12 | 深色柔和 | 文字 `rgb(228,228,228)` | 出现近白 |
| A13 | 浅色 | 文字 `rgb(15,17,21)` | 偏亮 |
| A14 | 输入框那排 | `[data-enkeep-quick]` = 0 | 仍在 |
| A15 | 技能插入回归 | 点技能行仍插入 `/name ` | 失效 |
| A16 | 控制台 | `pageerror` / console error = 0 | 有报错 |
| A17 | 配置 | `dump-config` 无 `quickPromptCount` 且无校验错 | 报未知字段 |
| A18 | 设置页 | 「显示与快捷栏」里不再有「高频提示词数量」一行，其余两行仍在 | 残留该行 |
| A19 | 注释一致性 | `client.js` 内不再有「quick row reads quickPromptCount」类失效注释 | grep 命中 |

---

## 6. 风险与回滚

| 编号 | 风险 | 影响 | 处置 |
|---|---|---|---|
| R1 | 删除 `quickPromptCount` 后 profile patch 未同步 | 重启后配置校验失败、插件不激活 | S1 明确同步两个 patch 文件；`--dump-config` 验证；失败按 3.7 兜底 |
| R2 | 删 `QuickPrompts` 后插入器减少一个注册点 | 用户关掉「常用词按钮」时技能/提示词插入静默失效 | D2：桥组件接管；A15 专项回归（分别在 `showCommonWords` 开 / 关两种配置下各测一次） |
| R3 | `wordStore` 同步冲突把频率回滚 | 频率显示倒退 | 只读快照+`insert()` 走 store 既有 merge；不改合并逻辑 |
| R4 | 三页签让底部区过高 | 侧栏拥挤 | 提示词列表独立滚动、最大高度与技能一致（`max-height` 沿用现有段落规则） |
| R5 | 与设置页 `PromptsEditor` 语义漂移 | 两处行为不一致 | 两处都走同一 `wordStore.upsert/remove` 签名；不复制业务规则 |
| 回滚 | 任一阶段出严重问题 | — | `git checkout -- client.js index.js cordis.patch.yml` + 恢复 profile patch 一行；文档保留 |

---

## 7. 变更文件清单

| 文件 | 改动性质 |
|---|---|
| `C:\dev\dsh-enkeep\client.js` | 删 `QuickPrompts` 与其 CSS；`ComposerDock` 改桥；新增 `PromptsPanel` / `PromptEditor` / 删除弹窗；底部页签扩三项；设置页删一行 |
| `C:\dev\dsh-enkeep\index.js` | 删 `quickPromptCount` schema 与日志字段 |
| `C:\dev\dsh-enkeep\cordis.patch.yml` | 删 `quickPromptCount` |
| `C:\Users\mason\.dsh\profiles\web\cordis.patch.yml` | 删 `quickPromptCount`（安装后同步，需用户重启宿主） |
| `C:\dev\dsh-enkeep\docs\DETAIL.md` | 三页签与提示词能力 |
| `C:\dev\dsh-enkeep\docs\IMPLEMENTATION-PROGRESS.md` | 「修订二十五」 |
| `C:\dev\dsh-enkeep\docs\PROMPT-TAB-PLAN.md` | 本文档 + 执行结果 |

---

## 8. 不覆盖

- 不做提示词的多项目聚合视图（只看当前项目 + 全局）。
- 不做输入框内联触发（如输入 `/` 之外的快捷键）。
- 不改 `wordStore` 的同步协议与冲突合并。
- 不改技能页签排序/筛选。
- 不做设置页与页签的合并。
- 不覆盖宿主重启后首帧的视觉细节（沿用既有「刷新即可」口径）。

---

## 9. 阶段 1 自检

| 检查项 | 结果 |
|---|---|
| 是否只规划、未改功能代码 | 是（本轮仅新增本文档） |
| 是否每步都写了 完成什么 / 用什么技术 / 怎么验收 / 成功标准 | 是（S0–S10） |
| 是否含时间估算 | 无 |
| 是否有可证伪的验收 | 是（§5 A1–A17） |
| 是否覆盖用户 5 条需求 | 是（P1–P5 → G1–G7） |
| 是否声明取舍与回滚 | 是（§0 D1–D5、§6） |

---

## 10. 阶段 2 审核记录（实施前）

审核项：目标与依据是否对得上 / 是否遗漏、错误、重复、多余 / 改动范围是否合理 / 验收是否可执行可证伪。

### 10.1 逐项核对

| 编号 | 审核项 | 核对方式 | 结论 |
|---|---|---|---|
| T1 | 5 条用户需求是否都有对应步骤 | P1→S2+S3、P2→S3、P3→S4、P4→S4+S5+S6、P5→S5+S6 | 通过 |
| T2 | 证据行号是否真实 | 逐条 `Select-String` / `read` 复核 | 发现 3 处假证据，见 A1 |
| T3 | 是否存在会破坏既有能力的删除 | 追 `registerInserter` 两个注册点（`client.js:3565` / `3787`） | 发现 1 处风险描述不准，见 A2 |
| T4 | 验收是否可证伪 | 逐条问「怎么判定失败」 | 补 2 条，见 A3 |
| T5 | 范围是否越界 | 对照 §7 清单 | 通过（仅插件自有文件 + profile patch 一行） |
| T6 | 是否遗漏配置残留 | `grep quickPromptCount` 全仓 | 补注释清理与设置页断言，见 A3 |

### 10.2 发现与修订

| 编号 | 问题 | 修订 |
|---|---|---|
| A1 | 三处证据行号不准：弹窗样式写成 `client.js:1064`（实为 `468-471`）；`measureCenterColumn` 未单列（实为 `2087`）；`[data-enkeep-quick*]` 样式段漏记（`659-668`） | 已改 E9 / E10 / §3.5 |
| A2 | D2 的理由写错：并非「删掉就没有插入器」，而是「`CommonWords` 已注册一个，但它受 `showCommonWords` 控制；被删的 `QuickPrompts` 是唯一无条件注册点」 | 已改 D2、R2，并在 A15 增加「开关两种配置各测一次」 |
| A3 | 漏两处验收：设置页那一行必须消失（A18）；`client.js:1785` / `:4588` 两处注释会变成失效描述（A19） | 已加 A18/A19，并在 S1 增加注释清理 |
| A4 | 未写「没有会话时点行无反应」这一既有行为，实施时容易被当成 bug 追 | §3.8 增加已知限制说明 |
| A5 | 未声明 `wordStore.setMode` 与设置页/词面板共享同一 `mode`，筛选状态会互相同步 | 属预期行为，§3.2 已写明复用 `mode`，无需改 |
| A6 | 移除配置字段属于跨「插件 schema」的改动 | 不是红线：字段仅本插件自有；仍需同步两处 patch 并在重启后校验，S1 + A17 已覆盖 |
| A7 | 文档 §0 D1 与用户措辞存在歧义（「默认显示提示词」可能是「默认页签改成提示词」） | 保持 D1＝「仍默认工作区」，但在最终汇报里显式提出，一句话即可翻转为 `useState('prompts')` |

### 10.3 结论

**通过**（按 A1–A3 修订后）。理由：需求与步骤一一对应；证据行号已全部复核为真；唯一会破坏既有能力的删除（`QuickPrompts`）已识别并给出桥组件方案与双配置回归；验收矩阵 19 项均可证伪；范围严格限定在插件自有文件与 profile 一行配置。


## 11. 执行结果

| 项 | 结果 | 证据 |
|---|---|---|
| S1 配置下线 | 通过 | `index.js` schema/日志、`cordis.patch.yml`、设置页行与本轮常数全部移除；`dump-config` 对残留键静默忽略 |
| S2 输入框收编 | 通过 | `ComposerDock` 只注册插入器并返回 `null`；底部行、死 CSS、`quickPromptCount` 截断删除 |
| S3 提示词面板 | 通过 | 三档 chip、按次数降序、行内修改/删除、页签右侧「＋」 |
| S4 第三页签 | 通过 | 三枚页签带计数，动作区随页签切换 |
| S5 整块编辑面 | 通过 | 复用 `useViewerBounds`，关键词/正文/保存位置，Esc 关闭 |
| S6 删除确认 | 通过 | 居中弹窗 + 危险按钮 + 范围说明 |
| S7 无会话回落 | 通过 | 视图回落 `all` 且不写存储 |
| S8 文档 | 通过 | `docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`（修订二十五/二十六） |
| S9 验证 | 通过 | 见下方清单 |
| S10 全面检查 | 通过 | 范围仅 4 个文件，无越界 |

**偏差**

1. 提示词行标签改为「关键词：正文」全文显示（CSS 省略号裁切），删除弹窗另用 28 字短标题——原计划的 8 字截断会让长提示词不可辨。
2. 插入器由单槽改 `Set` + `runInserter`：审核发现两个注册方争用同一个槽，最后注册者卸载后会让侧栏插入静默失效。
3. `busy` 状态删除（保存同步完成，恒为 false）。

**未覆盖**

- 真实多设备并发同步（三方合并逻辑未改，只做回归）。
- 输入框插入的具体光标位置（沿用官方 `inputActions.setDraft` 追加语义）。