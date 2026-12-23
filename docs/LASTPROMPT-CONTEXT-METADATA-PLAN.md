# 「上一条指令」前增加工作目录 / 对话标题 / Git 分支——评估与实施计划

> **状态**：已批准实施；用户实施中追加的展示细化见 §8（以 §8 为准）。
> **目标位置**：`client.js` 的 `LastPromptDockBar`（`conversation.input.dock`，order 200）——输入卡片上方、现有的「上一条指令」条。
> **用户约束**：三项信息直接并入「上一条指令」条，排在「上一条指令」之前，项间只用空白分隔；**不做成独立标签 / chip / 胶囊**；复制按钮仍只复制指令正文。

---

## 1. 评估结论（推荐方案）

**结论：可行，纯 Client 扩展即可完成，不需要改 DSH 核心，也不需要新增 Host 路由。**

推荐做法：

1. **工作目录、对话标题**：复用会话面板同一套 Client 数据源。`conversation.input.dock` 的运行时 props 已提供 `sessionId`、`useProjection`、`useSessions`、`useWorkspaces`（当前插槽目录已确认）；`ProjectRow` 的取值顺序是
   `useProjection('workingDirectory') ?? useSessions(byId[sessionId].cwd) ?? useWorkspaces(该会话工作区.path)`。
2. **Git 分支**：复用官方 Forge 面板的 Host 检查结果，但**不要**订阅它完整的 `forgePanel.follow` 流；改用一次性远程调用 `forgePanel.worktreeBases(sessionId, '', signal)`，读取 `value.current.name`。通过懒加载 `remote.forgePanel` 获得，插件缺失时只隐藏分支，不影响其他信息。
3. **展示**：三项都作为纯文本并入现有条目的 `inner`，排在「上一条指令」之前；无边框、无底色、无分隔符（不是标签），项间及与「上一条指令」之间只留空白。目录显示目录名、标题显示真实标题、分支显示当前分支；完整目录路径放在悬停提示中。取不到某一项就省略该项，不显示占位符。
4. **刷新**：分支只在会话/目录变化、窗口重新聚焦/页面重新可见、出现新的「上一条指令」时拉取；不设定时器、不跟随每次 DOM 变更请求。目录/标题随官方 hooks 同步更新。

**为什么这样选**：目录与标题已经能随会话实时更新，没有必要另行请求；分支的来源与会话面板一致，避免自己执行 Git 造成结果不一致或绕过会话沙箱。一次性 `worktreeBases` 比 `follow` 轻，不需要一直维持面板流和 PR 轮询；比新增 Host Git 路由改动面小、权限面小。

### 已比较的分支来源

| 方案 | 优点 | 代价 / 风险 | 结论 |
|---|---|---|---|
| **A. `remote.forgePanel.worktreeBases`（推荐）** | 和会话面板同一套 Forge Host 检查；无持续流、无 PR 轮询；懒加载，可降级 | 方法语义是「工作树可用基分支」，会列出 refs，超大仓库可能较慢或超过 `maxDiffBytes`；detached HEAD 时 `current` 为空，拿不到短 commit | **首选**：事件驱动调用，失败只隐藏分支 |
| B. `remote.forgePanel.follow` 流 | 与面板状态完全一致，可显示 detached commit 和面板级刷新 | 会为一个只读标签维持完整面板流，面板关闭时也可能继续 PR 轮询；生命周期更复杂 | 不推荐：超出本需求 |
| C. enkeep Host 新增 `git rev-parse` 路由 | 调用次数少、结果独立于 Forge、可取 detached 短 SHA | 复制 Git / 沙箱逻辑，新增路由、鉴权与测试面，可能与官方面板表现分叉 | 不推荐（后续若有明确需求再评估） |
| D. 读取会话面板 DOM | 无需额外接口 | 面板收起时不挂载环境行；DOM 选择器脆弱 | 不采用 |

---

## 2. 现状证据

| 事实 | 证据 |
|---|---|
| 「上一条指令」条目前无 props，仅从 chat flow 的 `user` / `steering` 节点取最后一条文本；无文本时 `return null` | `client.js:1875-1975` |
| 现有 DOM 为 `inner > label + text + copy`；顺序固定，label 文本「上一条指令」 | `client.js:1963-1974` |
| 现有布局：`inner` 为 flex、gap 10px；label 不收缩；text `flex:1;min-width:0`；复制按钮绝对定位浮层 | `client.js:634-659` |
| 插槽注册目前丢弃运行时 props：`() => h(LastPromptDockBar)` | `client.js:5371-5375` |
| `conversation.input.dock` 是 session 作用域 list 插槽，owner 为 `InputZone`；标准 props 含 `useSession/useProjection/useAccess`、`useSessions/useWorkspaces` | `dsh-client-ui-conversation/src/client/contract/slots.ts:309,463`；`dsh-cordis-client-runner/src/client/slot-catalog.ts:1824-1880` |
| 工作目录的权威优先级 | `dsh-client-ui-session-panel/src/client/ProjectRow.tsx:24-29` |
| 会话标题：`SessionSummary.title` 为可选真实标题，`displayTitle` 为兜底；`displayTitle` 无标题时可能等于目录名 | `dsh-api-session-controller/src/client/sessions/service.ts` 的 `SessionSummary` / `displayTitleOf` |
| Forge 面板的工作树入口通过同一 Host 检查取分支；`ForgeWorktreeBases.current` 是当前分支或 detached 时的 `null` | `dsh-experimental-client-ui-forge/src/index.ts:813-822`；`src/types.ts:342-355`；`src/client/mount.ts:504` |
| Forge 的远程返回为 `RemoteResult<T>`，调用方需处理 `result.ok` | `dsh-experimental-client-ui-forge/src/client/WorktreeToggle.tsx:44,144` |

---

## 3. 显示规格（默认，推荐）

以如下文本顺序示例，三项在前，**不叫「工作目录」「对话标题」「分支」这类标签**：

```text
dsh-enkeep 修复复制按钮布局 main 上一条指令 请把复制按钮改成浮层
```

- **工作目录**：目录名（如 `dsh-enkeep`）；`title` 悬停提示给完整路径。默认不在内联位置显示父级路径或 `~` 缩写——会话面板里有完整信息，本条追求一行紧凑，避免挤占指令正文。
- **对话标题**：`row.title` 去首尾空白；没有真实标题时，仅当 `displayTitle` 既不是目录名也不是 `sessionId` 才作为兜底，否则省略（避免目录名重复或显示裸 ID）。
- **Git 分支**：`current.name`（含 `/` 的完整短名）；无分支时省略。分支和标题也提供悬停完整值，便于截断后查看。
- **省略规则**：目录未知 / 无标题 / 无分支 / 不在 Git 仓库 / Forge 不可用时，逐项省略，不留空占位、不用「未知」「无」等文字；「上一条指令」和正文仍正常显示。
- **位置**：所有信息都在现有 `[data-enkeep-lastprompt-inner]` 内、「上一条指令」之前；继续使用同一套 flex 行与既有外框，不是另外一行，也不是浮层。
- **复制**：行为、按钮显隐、复制内容完全不变——只复制上一条指令正文，不复制目录/标题/分支。

**推荐理由**：与顶部标题现有的 `目录名` / `标题` 简洁风格一致；不把三项做成标签响应了「不是单独一个标签」；长内容放悬停提示可避免一行被路径/标题占满。

---

## 4. 实施步骤（获批后执行）

### 步骤 1｜接通插槽 props 与同步信息

**做什么**
- `LastPromptDockBar` 接收 `conversation.input.dock` 的标准 props（至少 `sessionId`、`useProjection`、`useSessions`、`useWorkspaces`）；注册回调原样转交 props，不能再以 `() => h(LastPromptDockBar)` 丢弃它们。
- 在组件顶层用 hooks 计算 `cwd`、`dirLabel`、`title`。取值严格按会话面板优先级；路径、标题选择的 selector 返回原始字符串，避免每次导出新对象造成多余渲染。
- 仅当上一条指令非空时渲染；`text` 为空继续保持 `return null`。

**验收**
- 切换会话后目录与标题跟随，不显示上一个会话的值。
- 无真实标题的新会话不出现「目录名 目录名」重复；无目录时对应字段省略。
- 空白会话、没有上一条指令时整条不渲染，布局不留空。

### 步骤 2｜分支查询与生命周期

**做什么**
- 通过 `ctx.inject(['remote.forgePanel'], scope => ...)` 懒获取 Forge 远程接口；不要把 `remote.forgePanel` 加进 enkeep 顶层 `inject`，否则 Forge 缺失时整插件不可用。
- 调用 `worktreeBases(sessionId, '', signal)`，只取 `result.ok && result.value.current?.name`；任何失败、非 checkout 或 `current` 为空都按「分支不可用」处理。
- 触发点：`sessionId` / 实际目录变化、`text` 从有内容到变化（新的最后指令）、窗口 `focus`、`visibilitychange` 恢复可见。仅在已有上一条指令且目录已知时请求。
- 监听与请求在组件 effect 内管理：新一轮先 `abort` 旧请求，用请求序号 / 所对应的 session+目录校验异步结果；卸载或切换会话时撤销，避免旧分支写回新会话。
- 目录或会话变化时先清空旧分支，待新结果返回再显示；失败保持隐藏，不显示占位。

**验收**
- 分支与打开会话面板时看到的分支一致；`git checkout` 后通过新指令或窗口重新聚焦能更新。
- 非 Git 仓库、detached HEAD、Forge 缺失、接口报错都不影响其他字段。
- 不因 DOM 每次变化而发请求；离开会话或卸载后无残余请求 / 状态写入。

### 步骤 3｜DOM 与样式

**做什么**
- 在 `inner` 中、label 前增加 `[data-enkeep-lastprompt-meta]`，内含目录、标题、分支三个文本节点；值之间及与 label 之间只用空白（可用 flex gap 实现），不加边框/底色/圆点/竖线。
- 扩展 `LASTPROMPT_CSS`：meta 整体限宽并优先截断，字段各自 `white-space:nowrap` + ellipsis；label 不收缩，text 保持 `flex:1;min-width:0`，复制按钮保持绝对定位、不参与 flow。
- 目录 / 标题 / 分支分别设置悬停完整文本（`title` 属性）；确保已有复制按钮仍只出现在 hover/focus-within 时。

**验收**
- 三项确实排在「上一条指令」前面，不是独立容器行；视觉上与指令正文同属一行。
- 400 / 500 / 640 / 900 / 1600 宽度下，目录/标题/分支过长时先截断，不遮「上一条指令」、不把复制按钮挤出、不产生横向滚动。
- 复制按钮显现仍不改变正文断行/截断位置；复制内容不含元信息。

### 步骤 4｜回归与真实页面验证

**做什么 / 验收**
- `node --check client.js`；现有测试全部通过；如测试 mock 的标准 props 不完整，只补齐真实插槽应提供的 hooks，不削弱断言。
- 真实页面逐项核对：位置与间距、无标签底框、字段省略、标题/目录随会话变化、分支与面板一致、更新触发、复制不变、悬停完整路径。
- 核对失败路径：Forge 未加载、非 Git 会话、detached HEAD、请求被取消/报错、快速切换会话和两个并排会话，无旧值串台、无控制台错误。
- 未获准不改代码，不提交、不打包安装；本阶段只产出本文档。

### 步骤 5｜文档与后续交付（获批并实现后）

- 更新 `docs/DETAIL.md`、`README.md` 中「上一条指令」条的功能说明，记录数据来源、分支可选依赖与省略规则。
- 需要交付安装时，沿用既有 `npm pack` → `vendor/install-...` → `dsh plugin --profile web` 的安装流程；该项是 Client 改动，验证若 HMR 生效则无需重启 DSH。
- 提交前按项目惯例做代码审查，修复后复审；未解决 Critical / Important 不进入提交。

---

## 5. 风险与边界

| 风险 / 边界 | 处理 |
|---|---|
| Forge 插件未启用或版本改成不提供 `worktreeBases` | 分支逐项隐藏；目录、标题、指令条不受影响；升级适配时复查 `forgePanel.worktreeBases` 与返回结构 |
| 大仓库 refs 很多，`worktreeBases` 超过输出上限或变慢 | 只在事件点调用，不轮询；失败隐藏；若实际体验成为问题，再评估独立 Host 分支查询（本计划不预先扩大改动面） |
| detached HEAD 拿不到分支名 | 省略分支，不显示「不在分支上」占位；需要分支外 commit 时再考虑 `follow` 或 Host 路由 |
| 目录/标题/分支过长挤掉正文 | meta 整体设上限，标题/截断优先；label 与正文区保持最小可视宽度 |
| 新会话暂无标题、首条指令刚发出 | 标题由 `useSessions` 后续推送；在真实标题出现前目录已能标识会话；分支在新指令、聚焦时获取 |
| 切换工作目录 / 切换会话时异步旧结果回写 | 以 session+目录作为请求键，取消旧请求并用序号校验结果 |
| 官方标准 props 或 slot 合同后续升级变化 | 已在项目升级适配文档中保留 `conversation.input.dock` 检查项；本次依赖均来自公开标准 props，避免读取其他组件私有数据 |
| 复制内容被元信息污染 | 只改动展示；`textRef` 和 `copy` 函数保持只处理指令文本 |

---

## 6. 需要你确认的默认项（均已有推荐）

1. **目录显示**：显示目录名，悬停显示完整路径（推荐）。不内联显示父级路径 / `~` 缩写，以便一行内容紧凑。
2. **未命名会话**：没有真实标题时省略标题，不用目录名重复充当标题（推荐）。
3. **detached HEAD / 非仓库**：隐藏分支，不放「不在分支上」等占位（推荐）。
4. **分支刷新**：按事件驱动（会话/目录变化、聚焦/可见、新的上一条指令），不加定时轮询（推荐）。

以上按推荐默认实施；如任一项要改，在实施前指出即可。方案本身已自审通过，**推荐交给 `zoo-code` 实施**，实施前需你明确授权；本阶段未改动任何源码或配置。

---

## 7. 方案自审（显式结论）

| 审核项 | 结论 |
|---|---|
| 目标与用户约束 | 通过：信息位于「上一条指令」前，空白分隔，无独立标签；复制行为不变 |
| 数据来源与可行性 | 通过：目录/标题来自当前 slot 已公开的标准 props；分支有已确认的 Forge 远程接口与降级路径 |
| 改动范围 | 通过：仅在 enkeep 的 `client.js`（组件、slot 注册转发 props、CSS）及说明文档范围内；不改 DSH 核心、不新增 Host 路由 |
| 性能与生命周期 | 通过：分支按事件查询，取消旧请求，失败隐藏；无定时器、无逐 DOM 变更请求 |
| 边界与回归 | 通过：空白会话、无标题、非仓库、detached HEAD、Forge 缺失、切换会话/双栏均有处理；现有测试与真实页面验收已列入 |
| 风险记录 | 通过：大仓库 refs 成本和 Forge 可选依赖已明确，并给出不扩大本期的兜底 |
| 未决项 | 无；只有需用户确认的默认展示偏好，已给推荐 |

**审核结论：通过。** 可按本计划进入实现；实现前仍需用户明确批准，实现后按步骤 4、5 复核。

---

## 8. 实施中用户追加项（覆盖前文对应展示描述）

1. 用户要求「上一条指令」后的分隔改为冒号，并让元信息与指令正文同色。实现为首版：`目录 标题 分支 上一条指令： 指令`，元信息、`上一条指令：` 标签与正文统一使用正文色（暗色下跟随 `--enkeep-fg`）。
2. 用户进一步要求「『上一条指令：』这个整体只留冒号，相当于 git 分支后面：」。曾按此实现为只留全角冒号 `：`（已由下面第 3 条取代）。
3. 用户明确改选「一行前面和后面的背景色不一样，不是每个内容为标签」。最终实现：
   - 删掉冒号标签及任何逐项标签；目录 / 标题 / 分支仍只是纯文本。
   - 同一行分前后两段：前段元信息区使用主题自适应淡色背景（`--dsw-alias-interactive-bg-hover`），后段指令区沿用卡片背景；前段拉伸为整行高，两段无间隙，由内层圆角裁剪；不加分隔线/边框、不做逐个 chip。
   - 元信息文字与指令正文仍同色（暗色下跟随 `--enkeep-fg`）；空间不足时只截断元信息各字段，指令保持 flex:1 与两行截断。
   - 无元信息时不渲染前段背景，只保留指令段；复制按钮仍只复制正文，仍走 absolute 浮层，不挤压文字。
   - `README.md`、`docs/DETAIL.md` 已同步为最终描述。
