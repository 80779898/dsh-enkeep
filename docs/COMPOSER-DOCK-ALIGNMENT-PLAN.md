# 输入框上方 dock 条宽度对齐修复计划

> 状态：**已复审修订，待用户确认后实施**。本文档只规划步骤与内容（功能、使用技术、验收、成功标准），不含任何时间估算；尚未修改源码。
>
> 依据：本轮只读审计实测——宽屏模式下任务条在 1600/900/700/500 四档均比输入框卡片窄 32px（左右各 16px）；1600 目标条比卡片窄 64px（比任务条再窄 32px）；页面内只读注入 `--dsh-composer-dock-inset:0px!important` 探针后，四档任务条与 1600 目标 dock/bar 均与卡片齐平，卡片与 last-prompt 宽度不变。
>
> 范围结论：本计划只修复「输入框上方官方 composer dock 卡片与输入框卡片等宽」。聊天文字列仍比输入框窄 7–32px（独立问题）不在本计划内，见 §7。

---

## 1. 目标与范围

### 1.1 目标（功能）

1. 宽屏模式（`chatWidth = 'wide'`）下，以下输入框上方官方 dock 卡片的外框左右边缘与输入框卡片（`[data-composer-card]`）左右边缘一致：
   - 任务条 `TodoPanel`
   - 目标条 `GoalBar`
   - 排队面板 `QueueDock`
   - `dsh-timeline` 的 dock 条
   - forge 工作树进度卡片 `WorktreeProgress`
2. 任务条不再比输入框窄 32px；目标条不再比输入框窄 64px，目标条与任务条之间不再相差 32px。
3. 宽度之外保持原状：输入框卡片自身宽度、last-prompt 条宽度与位置、各卡片垂直顺序与交互、聊天文字列宽度、窄屏模式（`chatWidth = 'narrow'`）原生布局。
4. 窄屏模式下保持官方原生 32px 关系，不强行让 dock 条与输入框等宽。

### 1.2 要改的文件与位置

- `client.js`：`WIDE_CSS`（当前 175-180 行）的 `[data-conversation-content]` 规则新增一个变量覆盖。
- 版本发布所需：`package.json` 的 `version` 与 `README.md` 的 Plugin version（0.3.1 → 0.3.2）。
- 方案文档：`package.json.files` 通过 `"docs"` 收录整个 `docs/`，`npm pack` 会带入本方案文档。推荐将本方案文档随实现纳入 git（可单独一个 `docs:` 提交），使安装包与提交态一致；若选择不跟踪，则必须在打包前把该文档移出 `docs/` 或从干净 worktree 打包，确保 0.3.2 tarball 不含未提交文档。
- 不新增文件级 CSS/JS 模块，不改官方 DSH 包源码，不改 Host（`index.js`、`requirements.js`、`state.js`）。

### 1.3 成功定义（总）

- 宽屏模式下，所有实际显示的目标 dock 条（任务、目标、排队；可见的时间线、工作树进度）与输入框卡片左右齐平。
- 仅本计划明确范围内的宽度发生变化；卡片、last-prompt、窄屏模式、既有功能无回归。
- 代码审查、静态检查、打包安装、真实页面多宽度验收全部通过；不可触发/不可显示的组件必须如实记录为未实测，不得用静态推理冒充运行验证。

---

## 2. 现状与可行性依据

### 2.1 基线实测（px；宽屏模式；数值为元素宽度）

| 视口宽 | 输入框卡片 | 任务条 | 目标条 | last-prompt 条 | 聊天文字列 |
|---|---|---|---|---|---|
| 1600 | 1053 | 1021（−32） | 989（−64；dock 1021） | 1053 | 1021 |
| 900 | 780 | 748（−32） | 未显示 | 780 | 773 |
| 700 | 640 | 608（−32） | 未显示 | 640 | 629 |
| 500 | 461 | 429（−32） | 未显示 | 461 | 429 |

> 目标条仅在 1600 的测试会话中出现；900/700/500 的测试会话当时没有目标条，故标「未显示」。这是所选会话的差异，不代表目标条在窄宽度不可用；步骤 5 必须固定含目标条的会话，在四档视口复测。
> 探针：只在页面里临时注入 `[data-conversation-content]{--dsh-composer-dock-inset:0px!important;}`，不改源码；注入后四档任务条分别为 1053/780/640/461，1600 目标 dock/bar 均为 1053，与卡片一致；卡片与 last-prompt 宽度不变。

### 2.2 根因与技术依据

- 官方原生宽度关系：聊天文字列宽 = X；任务/目标/排队等 dock 条 = X；输入框卡片 = X + 32px（左右各多 16px）。因此官方 dock 条公式都带 `cardMax - 4×inset`（QueueDock 为 `- 2×inset` 外加内层 padding）。
- enkeep 的 `WIDE_CSS` 在 `[data-conversation-content]` 上把 `--dsh-composer-card-max-width` 设为 `--dsh-chat-content-width`，令输入框不再比文字列宽；但官方 dock 卡片仍按 `4×inset` 内缩，于是任务条比输入框稳定窄 32px。
- 目标条更窄一层：`.nLMEza_bar` 的 `max-width` 含 `clamp(..., 100%)`，该百分比在已缩窄的 `.nLMEza_dock` 中求值后再减 32px，1600 时得到 989px。
- 变量使用面（DSH 0.3）：`--dsh-composer-dock-inset`（默认 8px，定义在官方 `ConversationRoot` 的 `.body` / `.embeddedBody`）只被上述 5 类组件使用；`--dsh-composer-dock-inset` 归零即可统一消除这些组件的额外内缩。
- 宽屏样式只在 `chatWidth === 'wide'` 时安装（`client.js:5144-5146`），窄屏模式不会加载 `WIDE_CSS`。

---

## 3. 技术方案总览

### 3.1 改动内容

在 `WIDE_CSS` 的 `[data-conversation-content]` 规则中新增一行：

```diff
   '[data-conversation-content]{',
   '--dsh-chat-content-width:clamp(640px,calc(var(--dsh-conversation-column-width,100%) - 64px),100%)!important;',
   '--dsh-composer-card-max-width:var(--dsh-chat-content-width)!important;',
+  '--dsh-composer-dock-inset:0px!important;',
   '}',
```

### 3.2 原理与预期效果

- 官方 dock 卡片的宽度、max-width 或内层 padding 都读取 `--dsh-composer-dock-inset`；置为 0 后，在同一宽屏模式下：
  - 任务条宽度 = 可用宽 = 输入框卡片宽；
  - 目标条 dock 宽 = 输入框卡片可用宽，bar 的 `max-width - 0` 不再二次内缩，bar 宽 = 卡片宽；
  - 排队面板外层 padding 归零、面板宽 = 卡片宽；
  - 时间线 dock/bar、forge 工作树进度卡片同样等于卡片宽。
- 不修改 `--dsh-chat-content-width` 与 `--dsh-composer-card-max-width` 的取值，因此输入框卡片与 last-prompt 条宽度不变。
- 不直接改任何官方组件的哈希类名，不新增选择器、不写 JS、不改 DOM、不新增依赖。

### 3.3 生效范围与回滚

- 生效范围：宽屏模式下的 `[data-conversation-content]` 子树（包括当前 DSH 官方 5 类 dock 组件；嵌入式对话实例同样携带该属性，需在验收中单独确认，见 §6）。
- 回滚：删除该新增行后重新打包安装（或恢复 0.3.1 tarball）；无数据、配置或 schema 变更。

---

## 4. 实施步骤

### 步骤 1｜基线与作用域冻结（只读）

**① 完成内容**
- 固定测试环境并记录：当前 profile、插件版本、`chatWidth = 'wide'`、测试会话（含任务条；目标条使用出现目标条的会话）、视口矩阵 `500 / 700 / 900 / 1600`、页面 URL。
- 采集并记录以下元素的 `x / right / width`：输入框卡片（`[data-composer-card]`）、任务条（`.lXshSW_root`）、目标条 dock（`.nLMEza_dock`）与 bar（`.nLMEza_bar`）、last-prompt（`[data-enkeep-lastprompt]`）、聊天文字列（`[class*="_column"]` 内包含 `conversation.chat.flow` 的列）。
- 记录 `--dsh-composer-dock-inset` 的 computed 值（当前应为 8px）及 `style[data-plugin-css="enkeep-wide"]` 是否存在。
- 统计 `[data-conversation-content]` 实例数量；若存在嵌入式对话（如子智能体侧栏、forge 评审页内嵌聊天），记录其当前宽度状态作为回归基线。
- 固定测量脚本/截图存放位置，确保后续步骤可重复执行。

**② 使用技术**
- 无头 Edge + Node 脚本（沿用本轮审计的 DOM 几何测量方式）；页面内 `getBoundingClientRect()`、`getComputedStyle()` 只读读取；不改源码、不改 profile、不安装包。

**③ 验收什么**
- 任务条在 500/700/900/1600 四档均比输入框卡片窄 32px（左右各 16px）；目标条在 1600 为 dock 1021 / bar 989（比卡片窄 64px）；last-prompt 四档均与卡片一致；聊天文字列宽度记录在案。
- 若目标条在当前会话未显示，必须记录并切换到有目标条的会话；不得用其他会话的数据代填目标条基线。
- `[data-conversation-content]` 实例清单完成，含嵌入式实例的有无及状态。

**④ 什么标准算成功**
- 基线测量可重复，且与本文 §2.1 一致；环境、会话、视口矩阵固定并写入实施记录。
- 无任何源码变更（`git diff -- client.js` 为空）。

---

### 步骤 2｜源码与版本号修改

**① 完成内容**
- `client.js` 的 `WIDE_CSS` 新增 `--dsh-composer-dock-inset:0px!important;`（位置见 §3.1）。
- `package.json` 的 `version` 由 `0.3.1` 改为 `0.3.2`。
- `README.md` 的 `Plugin version: 0.3.1` 改为 `0.3.2`。

**② 使用技术**
- CSS 自定义属性覆盖（同一规则内的 `!important`）；仅宽屏模式加载；不改 JS 逻辑。
- 补丁级版本号递增（0.3.1 → 0.3.2），配合 `README.md` 的本地打包/安装约定使用新版本与新 tarball 文件名。

**③ 验收什么**
- 已跟踪文件的 diff 只包含 `client.js`、`package.json`、`README.md` 三个文件，且只有上述预期行发生变化；方案文档按 §1.2 单独处理，不混入上述三文件的 diff。
- `client.js` 的 `[data-conversation-content]` 规则中确实包含 `--dsh-composer-dock-inset:0px!important;`；没有新增其他 CSS 选择器或 JS 逻辑。
- `node --check client.js` 退出码为 0；`git diff --check` 无输出（退出码 0）。

**④ 什么标准算成功**
- 变更范围最小且与 §3 技术方案逐项一致；语法检查通过；不存在误改、误删或多余改动。

---

### 步骤 3｜静态检查与代码审查

**① 完成内容**
- 执行项目现有静态门禁：逐文件执行 `node --check index.js`、`node --check requirements.js`、`node --check client.js`、`node --check state.js`（本机实测多文件一次传入时 Node 只检查第一个文件）、`node --test test/requirements-section.test.mjs`、`npm pack --dry-run`、`git diff --check`。
- 对完整 diff 做代码审查（Critical / Important / Minor + file:line + 显式结论），重点核对：
  - 是否只有宽屏模式会生效；
  - 是否只改目标变量、未改卡片/last-prompt/聊天列规则；
  - `!important` 是否必要、是否会压过预期外的声明；
  - 官方 5 个组件对 `--dsh-composer-dock-inset` 的使用是否与改动一致；
  - 嵌入式 `[data-conversation-content]` 实例是否会受影响；
  - 版本号两处是否同步。
- 若审查发现 Critical/Important，修正后重新执行本步骤。

**② 使用技术**
- Node CLI、`npm pack --dry-run`、`git diff --check`、`git diff` 逐行核对；`code-review` skill（只读）；对官方 DSH 已安装包内 CSS 做只读 grep 核对变量使用面。

**③ 验收什么**
- 上述命令全部退出码 0；`npm pack --dry-run` 的文件清单仍包含 `client.js`、`index.js`、`requirements.js`、`state.js`、`cordis.patch.yml` 等运行时文件；除 §1.2 文档处置方案预期的新增文档外，无其他缺失或新增。
- 代码审查给出显式结论「通过」或「修复后通过」，无未解决的 Critical / Important。
- 审查记录中写明：`[data-conversation-content]` 嵌入式实例的处理结论（保留同规则或限定作用域）。

**④ 什么标准算成功**
- 静态门禁全部通过，审查通过且有记录；审查发现的问题全部修正并复验；没有未解释的改动。

---

### 步骤 4｜打包、备份与安装到 profile

**① 完成内容**
- 备份当前 web profile 的配置与已安装的 0.3.1 包/旧 tarball（用于回滚）；记录备份路径与 SHA256。
- `npm pack` 生成新的 `dsh-enkeep-0.3.2.tgz`，放在新的临时/发布路径（不覆盖旧 tarball）。
- 通过 `dsh plugin --profile web` 将 0.3.2 安装/替换到当前 profile；安装后核对：
  - `package.json` / `README.md` 版本为 0.3.2；
  - 安装态 `client.js` 的 SHA256 与工作区一致；
  - profile 的用户配置（如 `sidebarMode`、`chatWidth`、`statsInHeader` 等）在安装前后未变；
  - `dsh plugin list` 显示 `dsh-enkeep@0.3.2`；
  - 刷新 GUI 后，实际服务的插件 `client.js` 含 `--dsh-composer-dock-inset:0px!important;`；
  - 记录页面加载无异常（`pageerror` / 失败请求为空）。
- 本次只改 `client.js`，不改宿主；沿用现有约定：刷新页面加载新前端，不重启宿主。若刷新后运行态仍未提供新脚本，则按 DSH 当前 profile 重载流程处理并记录。

**② 使用技术**
- `npm pack`（新版本、新文件名，规避 pnpm 旧解压缓存）；`dsh plugin --profile web` 安装/替换；`Get-FileHash`/Node crypto 做三方哈希核对；备份与恢复使用文件复制；通过浏览器/HTTP 读取运行态插件脚本核对标记。

**③ 验收什么**
- 0.3.2 新 tarball 存在且文件名/版本正确，tarball 内容与 §1.2 文档处置方案一致；安装命令成功；安装态 `client.js` 哈希 = 工作区 `client.js` 哈希；profile 配置与安装前一致；旧 0.3.1 备份可用；GUI 实际服务脚本包含新声明；刷新后无页面错误。
- 未覆盖或删除任何旧版本备份/旧 tarball。

**④ 什么标准算成功**
- 安装版本、源码哈希、profile 配置、运行态脚本、回滚备份五项全部通过；若任一项不匹配，停止后续页面验收，先修复安装/打包问题。

---

### 步骤 5｜真实页面多宽度验收（核心功能验收）

**① 完成内容**
- 用步骤 4 安装后的版本，刷新真实 GUI，保持 `chatWidth = 'wide'`，不注入任何临时探针样式。
- 在 500 / 700 / 900 / 1600 四档视口，固定含任务条的会话测量：输入框卡片、任务条、last-prompt、聊天列；再固定一个含目标条的会话，在同样四档视口测量目标 dock/bar（四档都应显示；若某档不显示，先查明会话/显示状态，不得跳过）。
- 若当前会话能触发排队态，测量 `QueueDock`；若能触发时间线或 forge 工作树进度条，分别测量；若无法触发，记录「未实测」及原因，不得用静态结论代替。
- 若存在可见的嵌入式对话实例，测量其 composer dock 条与卡片的关系并记录。
- 保存 1600 与 500 两档的截图用于视觉核对；核对左右边缘、遮挡、溢出、垂直顺序。

**② 使用技术**
- 无头 Edge + DOM 几何测量（同步骤 1 的脚本，不再注入探针）；截图对比；读取 computed `--dsh-composer-dock-inset`（应为 0px）；真实浏览器中检查控制台/页面错误。

**③ 验收什么**
- 每一档目标视口：任务条与输入框卡片的 `left`、`right` 差绝对值 ≤ 0.5px；宽度差 ≤ 1px；last-prompt 与卡片仍齐平；`--dsh-composer-dock-inset` computed 值为 `0px`。
- 目标条：四档视口下 `dock` 与 `bar` 左右边缘均与卡片齐平（左右差 ≤ 0.5px），且 bar 不再比任务条窄；若目标条在任一所测宽度不显示，须查明原因并作为未完成项处理，不得降级为部分验证。
- 排队面板：如可见且可测，按「左右差 ≤ 0.5px」验收；不可触发时标注未实测。
- 视觉核对：所有可见条左右边缘齐平、无新增遮挡/裁切、垂直顺序与卡片宽度与步骤 1 基线一致；目标条不再比任务条窄。
- 若存在可见的嵌入式对话实例，其 composer dock 条也按同一几何标准验收；若出现非预期变化，须在本次内收窄/调整作用域并重新验证。
- 页面错误/失败请求为 0。

**④ 什么标准算成功**
- 所有实际显示的目标 dock 条（任务、目标、排队；可见的时间线/工作树进度）100% 通过几何与视觉验收；卡片与 last-prompt 与基线一致；不可触发的组件有明确未实测记录；可见的嵌入式实例无异常；不存在未解释的视觉差异或错误。

---

### 步骤 6｜回归检查与环境还原

**① 完成内容**
- 切到窄屏模式（`chatWidth = 'narrow'`），刷新页面，检查 `WIDE_CSS` 未安装/未生效（无 `--dsh-composer-dock-inset:0px` 覆盖，computed 值仍为 8px），原生布局与修复前一致。
- 回归冒烟：last-prompt 条、输入框、聊天列、侧栏/页签、设置页、统计行（`statsInHeader` 开关两种状态）、发送/常用词入口等既有功能抽查无新增异常。
- 恢复测试前的用户状态：`chatWidth`（若测试中改过）、当前会话、侧栏展开状态、测试用排队/目标状态；清理临时测量脚本、截图、测试 tarball（保留用于回滚的 0.3.1 备份与 0.3.2 发布包）。
- 确认工作区只包含本次预期改动及本方案文档。

**② 使用技术**
- 通过真实页面/设置页切换 `chatWidth` 并刷新；重复执行 DOM 测量与页面错误采集；`git status` / 文件清理核对；配置前后对比。

**③ 验收什么**
- 窄屏模式：原生卡片与任务条的宽度关系与步骤 1 的窄屏基线一致；不存在 `--dsh-composer-dock-inset:0px` 的宽屏覆盖生效；页面错误/失败请求为 0。
- 既有功能抽查无回归；last-prompt 和卡片宽度与修复前一致。
- 用户配置与测试会话已恢复；临时脚本/截图已清理；仓库无多余临时文件。

**④ 什么标准算成功**
- 窄屏和既有功能零回归；测试状态与临时产物清理完毕；工作区仅剩本次预期改动与方案文档。

---

### 步骤 7｜提交、推送与最终交付审核

**① 完成内容**
- 复核最终 diff，仅暂存并提交本次实现与版本文件：`client.js`、`package.json`、`README.md`；方案文档按 §1.2 的规则处置（推荐随本次入库，可单独 `docs:` 提交；若不入库，0.3.2 tarball 不得包含该未提交文档）。
- 提交信息建议：`fix(composer): align composer dock bars with input card`。
- 推送后核对 `HEAD == origin/main`；工作区无未提交改动（若选择不跟踪方案文档，则该方案文档是唯一允许的未跟踪文件，且 0.3.2 tarball 不得包含它）。
- 核对已安装的 0.3.2 包与提交后的源码哈希一致；确认最终 GUI 运行态仍为新代码。
- 输出最终交付报告：改动摘要、验收矩阵结果、静态/审查记录、未实测项、回滚方法，并给出显式审核结论（通过/不通过 + 理由）。

**② 使用技术**
- `git add` / `git commit` / `git push`；`git status`、远端哈希核对；文件哈希对比；验收记录汇总。

**③ 验收什么**
- 提交只包含预期文件与预期改动；远端 `HEAD` 与本地一致；工作区无未提交改动（不跟踪方案文档时以该文档为唯一例外，且与 tarball 内容一致）。
- 安装的 0.3.2 与源码哈希一致；运行态 GUI 提供新规则；最终报告列明所有实测与未实测项，无未解决 Critical/Important。
- 最终审核给出显式「通过」或有明确阻断理由的「不通过」。

**④ 什么标准算成功**
- 代码已提交推送、远端一致、工作区无未提交改动（或仅余按 §1.2 选择不跟踪的方案文档）、安装态与源码一致；所有技术验收通过；未实测项已如实披露；用户在实际界面查看无异议。

---

## 5. 最终验收清单

| 编号 | 验收项 | 成功标准 |
|---|---|---|
| A1 | 宽屏任务条 | 500/700/900/1600 四档左右边缘与卡片差 ≤ 0.5px |
| A2 | 宽屏目标条 | 500/700/900/1600 四档（固定含目标条的会话）dock/bar 与卡片左右边缘差 ≤ 0.5px；比任务条窄的问题消失；任一档不显示须查明原因 |
| A3 | 输入框卡片 / last-prompt | 宽度、位置与步骤 1 基线一致；last-prompt 继续与卡片齐平 |
| A4 | 同源与嵌入组件 | 可见的 Queue 按同一标准验收；timeline / forge 工作树进度不可见时记录未实测并保留静态公式核对；可见的嵌入式实例无异常 |
| A5 | 窄屏回归 | 窄屏原生布局与修复前一致；无 `dock-inset:0` 覆盖生效 |
| A6 | 静态与审查 | Node 检查、现有测试、`npm pack --dry-run`、`git diff --check` 全绿；代码审查显式通过 |
| A7 | 发布与安装 | 0.3.2 打包安装成功；安装态与源码哈希一致；profile 配置不变；服务脚本含新规则；HEAD 与 origin 一致；回滚备份齐全 |
| A8 | 范围与未决 | 无未解决 Critical/Important；聊天文字列等范围外项明确记录；所有未实测项有原因说明 |

---

## 6. 风险、边界与回滚

| 风险 / 边界 | 影响 | 处理 / 兜底 |
|---|---|---|
| 官方后续新增使用 `--dsh-composer-dock-inset` 的组件 | 宽屏下会自动被置 0，外观可能改变 | DSH 升级时重新 grep 该变量使用面并复跑步骤 1/5；本次只覆盖已确认的 5 类组件 |
| 嵌入式对话 `embeddedBody` 也带 `[data-conversation-content]` 且本地声明 inset 8px | 宽屏下新规则可能作用于子智能体侧栏 / forge 评审内嵌聊天 | 步骤 1 记录实例清单，步骤 5 如存在则实测；若确认异常，把新规则限定到主对话的选择器后重跑验收，并在报告中说明 |
| QueueDock 外层 `padding: 0 var(--inset)` 随 inset 归零 | 排队面板在宽屏下比原生更宽、外层 8px 内缩消失 | 这是「外框与输入框卡片对齐」的预期结果（与任务/目标条口径一致）；可见时截图核对内部 header padding 与文字无裁切 |
| GoalBar 的 `clamp(..., 100%)` 依赖嵌套 dock 宽度 | 上游改公式后目标条可能再次偏离 | 已在 1600 探针实测归零；步骤 5 必须在目标条出现时重测；上游升级后重新评估 |
| 排队 / 时间线 / 工作树进度当前不可见或不可触发 | 无法做运行态验收 | 记录「未实测」及原因；只保留同一变量公式的静态核对；不以静态结论冒充通过。目标条属于必须实测项，改用固定含目标条的会话在四档复测 |
| pnpm 复用旧解压 / 旧 tarball | 装了旧代码或旧版本 | 递增版本号 + 新 tarball 文件名 + 安装后哈希核对；保留旧包备份 |
| 改宿主或需重启的误操作 | 不必要的运行中断 | 本次只改 `client.js`；刷新页面加载新前端，不重启宿主；若运行态仍为旧脚本，按当前 profile 重载流程处理并记录 |

**回滚方法**：删除 `client.js` 新增行并重新提交/安装；或直接恢复 0.3.1 的旧 tarball 并重新安装。不涉及配置、数据或 schema 回滚。

---

## 7. 范围外：聊天文字列与输入框的 7–32px 差异

- 现状：在 1600/900/700/500 视口，聊天文字列分别比输入框窄 32 / 7 / 11 / 32px；原因是聊天滚动区左右内边距为 `clearance + 16px = 32px`，而输入框为 16px，且 `clamp(640px, ...)` 下限与右侧面板预留区会影响上限是否命中。
- 本计划的 `--dsh-composer-dock-inset:0` 不改变聊天文字列宽度，因此修复后该差异仍存在（输入框上方横条对齐，但文字列与输入框不等宽）。
- 推荐另案：宽屏模式下把聊天滚动区左右内边距各减少 16px（保留当前输入框宽度），使文字列与输入框等宽；需要单独验证 ChatView 滚动容器、横向溢出与滚动行为。该项未纳入本计划，不计入本次成功标准。

---

## 8. 方案复审（显式结论）

| 检查项 | 结论 |
|---|---|
| 目标与依据 | ✅ 直接对应用户反馈与可复现实测；宽屏任务条 −32px、目标条 −64px 已量化 |
| 改动范围 | ✅ 仅 `client.js` 一行 + `package.json` / `README.md` 版本号；方案文档按 §1.2 处理；不改官方代码、不改宿主 |
| 技术可行性 | ✅ 官方 5 处以同一变量计算内缩；探针已在四档宽度验证任务条归零、1600 目标条归零 |
| 验收可操作性 | ✅ 固定视口矩阵、DOM 几何阈值、目标条四档强制复测、逐文件语法检查、打包文档一致性、未实测披露规则 |
| 回归与回滚 | ✅ 卡片/last-prompt/窄屏/聊天列保持；单行可回滚；旧 0.3.1 备份保留 |
| 重复/多余 | ✅ 不新增依赖、不新增 CSS 文件、不新增 JS/DOM 逻辑；复用既有宽屏样式注入 |
| 范围外与未决 | ✅ 聊天文字列另案；不可触发/不可见组件明确记录未实测；嵌入式实例纳入回归检查 |

**复审后方案审核结论：通过（范围＝输入框上方 composer dock 卡片对齐）。** 本轮复审已补入：目标条四档强制复测、逐文件 `node --check`、`npm pack` 文档一致性、嵌入式实例回归检查。本方案仍为待确认状态，未改任何源码；确认后按步骤 1 → 7 实施。本方案不含任何时间估算。
