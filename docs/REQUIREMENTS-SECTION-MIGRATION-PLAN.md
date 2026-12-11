# 要求注入迁移到 systemPrompt.section 开发计划

> 状态：Step 0–7 已完成；安装态冒烟、add/update/remove 回归与回滚预演均通过；最终全面检查见 `IMPLEMENTATION-PROGRESS.md` 修订四十一。
> 范围：只规划步骤、内容、技术、验收与成功标准，不含时间估算。
> 决策：要求块从 `systemPrompt.context` 改为 `systemPrompt.section`。
> 按用户决定，不设计 `complete: true` 的兼容、自检或回退；该边界见 §7。
> 安装、重载、重启不自动执行，必须等用户明确批准。

## 1. 目标

把「要求」清单的注入通道从运行时上下文快照改为系统提示词 section，达到以下结果：

1. 每次模型请求的系统提示词里只出现一份 `## Requirements (persistent)`。
2. 新会话、新请求不再因为要求变化而新增 `runtime-context` 快照；同一要求不再产生多份新副本。已有会话的历史快照按 §4.3 处理。
3. 新注入的要求内容不进入 compaction 摘要，不被折叠后重建。
4. 现有数据面、合并规则、去重规则、优先级、工具和客户端行为全部不变。
5. 新会话、子代理、全局域、当前对话域的行为与改造前一致，只改变注入位置。

## 2. 非目标

- 不改 `renderRequirements()` 的文本格式、段落顺序、去重和优先级。
- 不改全局文件、会话事件、投影、HTTP 路由、`requirement` 工具。
- 不改 `client.js`、面板、按钮、CSS。
- 不改 `index.js` 的配置 schema 和安装入口。
- 不新增 npm 依赖。
- 不处理 `complete: true` 场景，不增加启动自检或 context 回退。
- 不清理历史会话里已经存在的旧 `runtime-context` 快照；迁移边界见 §4.3。

## 3. 现状与依据

### 3.1 当前实现

- `requirements.js` 用 `CONTEXT_NAME = 'enkeep:requirements'`、`CONTEXT_ORDER = 900`。
- `installRequirementsContext()` 调用 `ctx.systemPrompt.context({...})`，参数包含 `interpolate: false`、`required: true` 和同步 `text(context)`。
- `text(context)` 的链路是：`context.agent` → `rootSessionOf()` → `sessionProjections.stateOf(root, REQUIREMENTS_KEY)` → `store.getItems()` → `renderRequirements(global, session)`。
- `installRequirements()` 通过 `ctx.inject(['systemPrompt', 'sessionProjections', 'sessions'], ...)` 安装该注册器。
- 当前注入块由 `SECTION_PREAMBLE` 固定开头，标题为 `## Requirements (persistent)`；两域都空时返回空串。

### 3.2 DSH API 事实

- `ctx.systemPrompt.section()` 注册的是系统提示词 section，参与每次 `assemble()`；`text` 可以是字符串或函数，函数接收装配上下文。
- `ctx.systemPrompt.context()` 注册的是运行时上下文，最终渲染为 `runtime-context` 消息；它与 section 是两套独立 registry。
- section 支持 `interpolate: false`；不支持 `required`（`required` 是 context 的字段）。
- `renderPrompt()` 会过滤空 section；空串不会留下空标题或空段。
- section 的 `order` 是系统提示词内的排序，不是 context 的排序；两者数值含义不同。
- `complete: true` 的 section 会把最终系统提示词收窄为它自己；本计划按用户决定不处理该场景。

### 3.3 迁移后的行为契约

| 场景 | 期望 |
|---|---|
| 两域都空 | section 文本为空，装配结果不出现 Requirements 标题 |
| 只有全局 | 只出现 `Global (all conversations):` 段 |
| 只有当前对话 | 只出现 `This conversation:` 段 |
| 两域都有 | 两段都出现；同一文本按现有规则去重，当前对话优先 |
| 子代理 | 仍通过 `rootSessionOf()` 读取根会话要求，并叠加全局要求 |
| 无 agent（标题生成等） | 返回空串，不注入 |
| 要求 add/update/remove 后 | 下一次装配反映新内容；不新增 runtime-context 快照 |
| 已有历史会话 | 旧的 runtime-context 快照可能仍在，直到下一次 compaction；见 §4.3 |

## 4. 技术方案

### 4.1 注册形态

在 `requirements.js` 内：

- 用 `SECTION_NAME = 'enkeep:requirements'` 替代 `CONTEXT_NAME`。
- 用 `SECTION_ORDER = 9500` 替代 `CONTEXT_ORDER`。
- 用 `installRequirementsSection()` 替代 `installRequirementsContext()`。
- 注册参数：

```js
ctx.systemPrompt.section({
  name: SECTION_NAME,
  order: SECTION_ORDER,
  interpolate: false,
  text: (context) => {
    // 与现有 text(context) 完全相同的同步链路
  },
})
```

要点：

- 删除 `required: true`；section 不接受该字段。
- 保留 `interpolate: false`，防止要求文本里的 `{{...}}` 被当成提示词变量。
- 保留 `ctx.effect(...)` 和现有 `ctx.inject([...])` 注入列表。
- 保留 `renderRequirements()`、`SECTION_PREAMBLE`、标题和两域段落不变。
- 更新安装失败日志与 effect label，避免继续出现 “context” 字样。

### 4.2 顺序

`SECTION_ORDER = 9500`，理由：

- 系统提示词里 900 附近是 `FILE_REFERENCE`，后面紧跟 1000+ 的工具说明；放在 900 会让要求块埋在工具说明之前，长提示词里更靠前、更容易被稀释。
- 9500 位于工具说明之后、`STRUCTURED_OUTPUT`（9900）、`HARNESS_SOURCE`（10000）、`WEB_SURFACE`（10100）、`DEPLOYMENT_PERSONA_SUFFIX`（10200）之前，属于系统提示词尾部。
- 要求变化时，系统提示词缓存从 9500 之后失效，影响范围比放在 900 更小。
- 这是自定义 order；若未来与其他 section 撞号，现有排序按 `order` 再按 `name` 决定，行为可预测。

### 4.3 历史快照与迁移边界

- 新请求不再注册 context，因此不会新增带 Requirements 的 `runtime-context` 快照。
- **已有会话**里旧的 `runtime-context` 快照是历史消息，不能通过本次改动删除；在下一次 compaction 之前，模型可能同时看到旧快照和新的 section。
- 这是过渡态，不是数据丢失，也不是新注入逻辑重复；新会话从第一条请求起就只有 section。
- 本计划不实现历史快照清理；如果后续要求“升级后旧会话也立刻只保留一份”，另立会话迁移方案。

## 5. 实施步骤

### Step 0：基线冻结

**完成内容**

- 记录当前 `requirements.js` 的注入注册参数、`renderRequirements()` 的四类输出（global-only、session-only、both、empty）。
- 记录当前工作区 `git status --short`、`git diff --stat`，并把当前未提交改动保存为基线 patch（如 `.tmp-enkeep-baseline.diff`）；后续用基线与新 diff 对照，区分本任务改动和此前任务的未提交改动。不要求工作区干净，也不得覆盖或回退已有改动。
- 按仓库现有测试入口跑一遍测试，记录通过数；若没有统一入口，记录实际运行的测试文件与命令。本次不修改任何生产文件。

**产出**

- 基线记录（命令输出、基线 patch、临时 Markdown；基线 patch 保留到 Step 5 对照后删除，其余验证后删除）。
- 当前测试通过清单。

**验收**

1. 四类渲染输出与当前代码一致，作为后续对比基线。
2. 现有测试全部通过，且没有新增失败。
3. `git status` 与开始时一致，Step 0 没有改文件。

**成功标准**

基线可复现；后续任何行为差异都能归因到本次改动，而不是环境漂移。

### Step 1：Host 注册切换

**完成内容**

- 修改 `requirements.js`：
  - `CONTEXT_NAME` → `SECTION_NAME`，值保持 `'enkeep:requirements'`。
  - `CONTEXT_ORDER` → `SECTION_ORDER`，值改为 `9500`。
  - `installRequirementsContext()` → `installRequirementsSection()`。
  - `ctx.systemPrompt.context({...})` → `ctx.systemPrompt.section({...})`。
  - 删除 `required: true`。
  - 保留 `interpolate: false` 和原 `text(context)` 实现。
  - 更新文件头与注册器注释，说明“系统提示词 section、每次装配渲染、不产生 runtime-context 快照”。
  - 更新 `installRequirements()` 内的调用、`ctx.inject` 回调和错误日志。
- 不改 `renderRequirements()`、`SECTION_PREAMBLE`、数据面、工具、客户端。

**产出**

- 修改后的 `requirements.js`。
- 新旧代码差异只包含注入注册和对应注释/日志。

**验收**

1. `node --check requirements.js` 通过。
2. `grep` 检查 `requirements.js` 中不再存在 `systemPrompt.context`、`CONTEXT_NAME`、`CONTEXT_ORDER`、`installRequirementsContext`。
3. 静态捕获注册调用，确认恰好一次 section 注册，且参数为：
   - `name === 'enkeep:requirements'`
   - `order === 9500`
   - `interpolate === false`
   - `text` 是函数
   - 不含 `required`
4. 确认没有 context 注册调用；`ctx.effect` 和 `ctx.inject` 的服务列表未变。
5. 与 Step 0 的基线 patch 对照，本任务新增 diff 只涉及 `requirements.js`（Step 4 的文档除外）；此前任务的未提交改动保持原样。

**成功标准**

代码层面完成“只换通道、不换内容”；静态检查能证明没有残留 context 注册。

### Step 2：单元与回归测试

**完成内容**

- 新增 `test/requirements-section.test.mjs`，使用 Node 内置 `node:test` 和 `node:assert/strict`。
- 用 fake `systemPrompt` 捕获注册参数，用 fake `ctx.effect`（直接执行回调）和 fake `sessions` / `sessionProjections` 构造 agent 上下文。
- 覆盖以下用例：
  1. 注册恰好一次 section，参数完整，未调用 context。
  2. 无 agent → `text()` 返回 `''`。
  3. 只有全局项 → 含标题和 `Global (all conversations):`，不含 `This conversation:`。
  4. 只有会话项 → 含标题和 `This conversation:`，不含全局段。
  5. 两域都有 → 两段顺序正确。
  6. 同一文本两域重复 → 只保留会话项。
  7. 两域都空 → 返回 `''`。
  8. 特殊字符（`{{name}}`、反引号、`#`、emoji）原样保留，验证 `interpolate:false` 的意图。
  9. 子代理 → 通过父链取到根会话要求。
  10. 父会话不可用 → 使用当前会话自身状态，全局项仍叠加。
  11. 同一注册器捕获的 `text` 在投影或全局 store 变化后返回更新内容，不需要重新注册。
- 保留并复跑现有 `renderRequirements` 相关测试，确认纯函数未回归。

**产出**

- `test/requirements-section.test.mjs`。
- 测试运行命令与结果记录。

**验收**

1. `node --test test/requirements-section.test.mjs` 全部通过。
2. 每个用例都有明确断言；失败时能定位是注册参数、合并规则还是空值处理。
3. 人为改坏一个关键点（例如删除 `interpolate:false` 或把 order 改回 900）时，至少一个用例失败，证明测试有效。
4. 现有测试仍全部通过。

**成功标准**

测试能证明“section 注册正确、文本行为不变、context 不再注册”，且对关键回归有防护。

### Step 3：真实渲染器集成验证

**完成内容**

- 写一个临时脚本（如 `.tmp-requirements-render-check.mjs`），从当前 DSH 安装目录动态 import 真实的 `renderPrompt`。
- 从 Step 2 捕获的 section 定义中取出 `text` 函数，用 fake assembly context 调用，得到字符串；再构造 `{ name, text: rendered, interpolate: false }`，并放入含 `variables: {}` 的 assembly。不要直接把 `text` 函数传给 `renderPrompt`：它按已解析的字符串处理 section，不会替你调用函数。
- 调用真实 `renderPrompt()` 验证：
  - 非空场景：输出中 `## Requirements (persistent)` 恰好出现 1 次。
  - 空场景：输出中不出现标题。
  - 特殊字符（`{{name}}`、反引号、`#`、emoji）在 `interpolate:false` 下原样保留。
  - 输出中不出现 `Current runtime context.` 前缀（辅助证据：证明没有走 context 快照路径）。
- 脚本通过环境变量接收 DSH 包路径；路径缺失时直接失败并给出可操作错误，不静默跳过。
- 验证后删除临时脚本。

**产出**

- 临时脚本与运行输出；不提交临时文件。

**验收**

1. 脚本退出码为 0。
2. 非空/空两个场景断言全过。
3. 输出记录标题出现次数、特殊字符是否原样保留、是否含 runtime-context 前缀、使用的 section order。
4. 临时文件已删除，`git status` 无残留。

**成功标准**

不仅验证“我们传了什么”，还验证真实 DSH 渲染器确实把 section 渲染成一份系统提示词文本，且没有退化成 context 快照。

### Step 4：文档同步

**完成内容**

- 更新 `docs/DETAIL.md` 中要求注入的描述：`systemPrompt.context` → `systemPrompt.section`，order 900 → 9500，删除 `required:true` 的表述，补充“不再产生 runtime-context 快照”。
- 更新 `docs/IMPLEMENTATION-PROGRESS.md`，新增本次迁移记录；旧记录保留，不篡改历史。
- 在旧计划 `docs/REQUIREMENTS-PLAN.md`、`docs/REQUIREMENTS-SCOPES-PLAN.md`、`docs/REQUIREMENTS-SCOPES-IMPLEMENTATION-PLAN.md` 中涉及 context 注入的段落加“历史方案，已被本计划取代”的标注，避免后续读者按旧方案实施。
- 本计划文件作为当前方案文档。

**产出**

- 更新后的 Markdown 文档。
- 文档之间的互相引用。

**验收**

1. `grep` 当前实现文档（`DETAIL.md` 与 `IMPLEMENTATION-PROGRESS.md` 的当前条目），不再把要求注入描述为 `systemPrompt.context` 或 `required:true`；历史文档允许保留旧描述，但必须有取代标注。
2. 历史文档有明确的“已被取代”标注，不会被误读为当前实现。
3. 文档中的 order、注册名、函数名与代码一致。
4. 所有链接指向存在的文件。

**成功标准**

代码、当前文档、历史文档三者关系清楚；新读者不会按旧 context 方案理解现状。

### Step 5：离线全量验收与代码审查

**完成内容**

- 运行：
  - `node --check requirements.js`
  - `node --check index.js`
  - `node --check client.js`
  - `node --test test/requirements-section.test.mjs`
  - 现有测试（按仓库实际入口运行）
  - `git diff --check`
  - `git status --short`
- 审查与 Step 0 基线 patch 的差异：
  - 本任务是否只新增预期文件/预期 hunk；
  - 是否覆盖或回退了此前任务的未提交改动；
  - 是否误删数据面/工具/客户端代码；
  - 是否有重复注册、旧常量残留、错误日志不一致；
  - 是否有临时文件、调试输出、密钥。
- 按 `code-review` 标准给出显式结论：通过 / 不通过 + 理由；重点看目标、范围、运行验证、回归与遗漏。
- 对照完成后删除 Step 0 的基线 patch。

**产出**

- 命令输出与审查结论。
- 必要时修正后的 diff。

**验收**

1. 三个 `node --check` 全过。
2. 新增测试和现有测试全过。
3. `git diff --check` 无错误；对照完成后 `git status` 无临时文件（含基线 patch）。
4. 代码审查无 Critical/Important 未决问题；若有，修复后重跑。
5. 审查结论明确写“通过”或“不通过”，不得默认通过。

**成功标准**

离线门禁通过，代码可进入安装态验证；没有已知回归或未解释的改动。

### Step 6：安装态冒烟与回归（需用户明确批准）

**前提**

- 用户明确说“安装/可以安装”；未获批准不得打包、安装或重启。
- 先给出备份与回滚方案。

**完成内容**

1. 备份：
   - profile 的 `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`；
   - 已安装的 `node_modules/dsh-enkeep`；
   - 当前使用的 tarball；
   - 记录 `cordis.patch.yml` 哈希；`package.json` / `pnpm-lock.yaml` 的安装变更属预期。
2. `npm pack` 生成新 tarball，放到独立 `vendor/install-*` 目录，避免覆盖旧包。
3. 用 `dsh plugin --profile web add file:<新 tarball>` 安装；不自行重载/重启，告知用户手动重启。
4. 用户重启后：
   - 新建一个测试会话（不使用用户当前会话），写入一条可观察的测试要求，例如“每次回复第一行只写 `REQUIREMENTS-OK`，不要解释”；
   - 发一条简单消息，确认模型回复中出现该标记，证明要求已进入模型可见的提示词；
   - 检查该会话日志：不应出现包含 Requirements 块的 `runtime-context` 快照；
   - 再 add/update/remove 一次，确认下一轮请求反映新内容；验证后删除测试要求。
5. 检查已有会话：允许旧快照暂时存在；确认没有数据丢失、没有报错；旧快照可能已过期，不作为关键验收依据。
6. 检查用户当前会话未被写入测试要求；`cordis.patch.yml` 未被修改。

**产出**

- 备份目录、备份哈希与回滚说明。
- 新 tarball 路径、大小与哈希。
- 安装命令与安装副本哈希。
- 测试会话 id、日志证据（无 Requirements runtime-context 快照）与模型标记回复。
- 用户当前会话未写入测试要求的检查记录。

**验收**

1. 安装副本的 `requirements.js`、`index.js`、`client.js` 哈希与源码一致。
2. 测试会话的模型回复中出现约定的可观察标记（如 `REQUIREMENTS-OK`），且日志中没有带 Requirements 的 `runtime-context` 快照。
3. add/update/remove 后下一轮请求内容正确，没有重复块。
4. 新会话没有旧快照；已有会话的旧快照只作为历史存在，不导致报错。
5. 用户当前会话无测试数据；`cordis.patch.yml` 哈希不变；`package.json` / `pnpm-lock.yaml` 的安装变更属预期。
6. 失败时可回滚到旧 tarball。

**成功标准**

安装态下功能可用、注入位置符合预期、无回归；所有测试数据只落在测试会话。

### Step 7：回滚演练与收尾

**完成内容**

- 保留旧 tarball 与备份路径，写清回滚命令。
- 在测试环境验证回滚包可安装、插件可加载；不实际破坏用户当前环境，除非用户要求。
- 清理临时测试文件、基线 patch（若仍存在）、测试会话标记、未使用的调试代码。
- 更新计划状态与执行记录。

**预演记录（2026-12-11，临时环境）**

- 旧包 `vendor/install-20261211-143500/dsh-enkeep-0.1.0.tgz` 存在，414,577 B，SHA256 `8D021DB1…43F66F`。
- 解包后旧 `requirements.js` 仍注册 `systemPrompt.context`（order 900、`required: true`）；fake context 渲染 `ROLLBACK-OK` 成功。
- 独立临时前缀 `npm install` 成功；安装副本 `requirements.js` SHA256 `C1328499…4CD33`，与旧安装副本一致。
- 以上均在临时目录执行，未改用户 profile；live 收尾与临时目录清理待 Step 6 完成后执行。

**产出**

- 回滚说明；
- 最终执行记录；
- 无本任务临时文件的 `git status` 记录（此前任务的未提交改动保留）。

**验收**

1. 回滚步骤可执行，旧包哈希可核对。
2. 回滚后旧 context 注入仍能工作（仅在测试环境验证）。
3. 无临时文件、无调试输出；测试会话中的测试要求已删除，测试会话本身作为证据保留或按需删除。
4. 计划文档状态与实际一致。

**成功标准**

迁移可逆；本任务临时文件已清理；测试要求已删除；此前任务的未提交改动未被覆盖或回退。

## 6. 验收矩阵

| 步骤 | 关键验收 | 证据 |
|---|---|---|
| Step 0 基线 | 四类渲染输出、现有测试、工作区状态 | 命令输出 + diff |
| Step 1 注册切换 | section 参数正确、无 context 残留、语法通过 | 静态捕获 + grep + `node --check` |
| Step 2 测试 | 11 类用例全过、现有测试不回归 | `node --test` 输出 |
| Step 3 真实渲染 | 标题恰好 1 次、空场景无标题、特殊字符保留 | 临时脚本输出 |
| Step 4 文档 | 当前文档无旧说法、历史文档有取代标注 | grep + 文档链接 |
| Step 5 离线门禁 | 语法、测试、diff、审查全过 | 命令输出 + 审查结论 |
| Step 6 安装态 | 哈希一致、模型输出标记、日志无快照、增删改正确 | 安装记录 + 会话日志 |
| Step 7 回滚 | 旧包可回滚、无残留 | 回滚记录 + `git status` |

## 7. 风险与取舍

1. **`complete: true` 边界**
   - 按用户决定不处理；如果将来某个预设注册了 complete section，要求 section 会被丢弃。
   - 这是已知边界，不作为本计划的验收项；出现时另立方案。

2. **已有会话的旧快照**
   - 升级后旧 `runtime-context` 快照不会自动删除，下一次 compaction 前可能和新 section 并存。
   - 旧快照可能已经过期；关键操作建议开新会话，已有会话不作为语义验收依据。
   - 新会话不受影响；本计划不实现历史清理。

3. **order 9500 是自定义位置**
   - 未来若新增同 order 的 section，按 `order` + `name` 排序；不会静默覆盖。
   - 如果产品上要求更靠后，可再调整，但需同步测试和文档。

4. **系统提示词缓存**
   - 要求变化会使系统提示词从 9500 之后失效；比放在 900 影响小，但仍不是零成本。
   - 要求变化频率低，可接受。

5. **语义升级**
   - 要求从运行时上下文升为系统提示词；`SECTION_PREAMBLE` 已写明“不覆盖系统/安全规则”，优先级声明保留。
   - 不新增“系统级硬规则”措辞，避免改变模型对要求的理解。

6. **安装风险**
   - 安装、重载、重启均需用户明确批准；先备份，保留旧 tarball，失败可回滚。
   - 不在用户当前会话写测试数据。

## 8. 审核记录

### 自审清单

- [x] 目标明确：只改注入通道，不改数据和 UI。
- [x] 依据可核验：`requirements.js` 现状、DSH `systemPrompt.section` API、`renderPrompt` 行为。
- [x] 范围最小：生产代码只改 `requirements.js`；测试、文档按步骤增加。
- [x] 行为契约完整：空值、单域、双域、去重、子代理、无 agent 都有定义。
- [x] 迁移边界明确：历史快照、`complete:true`、order 自定义都已说明。
- [x] 验收可执行：每步都有命令、断言或日志证据。
- [x] 安装与回滚 gated：未获批准不安装，不自动重启。
- [x] 无时间估算。
- [x] 无新增依赖。
- [x] 未把“计划”写成“已实施”。

### 复审发现与修正

1. **Step 3 的 `renderPrompt` 用法错误**：`renderPrompt` 接收的是已解析的 section 文本，不会调用 `text` 函数。原计划直接把 section 定义传进去，会得到函数而不是文本。已改为先用 fake context 调用 `text`，再构造字符串 section。
2. **order 断言无效**：`renderPrompt` 只按传入顺序拼接，不负责排序；原计划用 900/9900 标记验证 9500 的位置，实际验证不了 DSH 排序。已删除该断言；order 由 Step 1/2 的注册参数断言覆盖。
3. **旧计划覆盖不全**：不只 `REQUIREMENTS-SCOPES-IMPLEMENTATION-PLAN.md`，`REQUIREMENTS-PLAN.md` 和 `REQUIREMENTS-SCOPES-PLAN.md` 也描述了 context 注入。Step 4 已列出三个历史文档。
4. **基线 diff 不干净**：当前工作区已有此前任务的未提交改动，不能要求 `git diff` 只出现本任务文件。Step 0 改为保存基线 patch，Step 5 与基线对照。
5. **“不进入摘要”表述过宽**：已有历史快照仍可能被压缩摘要。Goal 3 已限定为“新注入的要求内容”。
6. **安装态验收过于依赖模型逐字复述**：改为可观察标记（如 `REQUIREMENTS-OK`），降低模型措辞波动导致的假失败。
7. **Step 7 的“干净 git status”与基线冲突**：工作区保留此前任务改动，不能要求全干净。已改为“无本任务临时文件”，并保留此前改动。
8. **Step 6 缺少产出段**：已补备份、tarball、安装哈希、测试会话证据与当前会话检查记录。
9. **Step 4 与 Step 1 重复改源码注释**：已从 Step 4 移除，注释只在 Step 1 改。
10. **Step 6 把“profile 配置哈希”写成整体不变**：安装会改 `package.json` / lock，已限定为 `cordis.patch.yml` 哈希不变，其余属预期变更。
11. **旧快照可能过期**：已在风险与 Step 6 中注明，关键操作使用新会话，已有会话不作为语义验收依据。
12. **本轮只新增计划文档**：没有修改、删除任何代码或既有文档；计划中的改动均未实施。

### 结论

**计划审核：通过。**

复审后未发现未决 Critical/Important 问题；上述修正已写入本计划。改动范围收敛在 Host 注入注册；section API 的 `text` 函数、`interpolate` 和空值过滤均已核对；数据面与客户端不受影响；验收覆盖静态注册、纯函数、真实渲染器、安装态和回滚。已知边界（历史快照、`complete:true`）已显式记录，不隐藏。

待用户批准后，按 Step 0 → Step 7 顺序实施；安装态步骤需再次获得明确批准。

## 9. 执行清单

- [x] Step 0 基线冻结
- [x] Step 1 Host 注册切换
- [x] Step 2 单元与回归测试
- [x] Step 3 真实渲染器集成验证
- [x] Step 4 文档同步
- [x] Step 5 离线全量验收与代码审查
- [x] Step 6 安装态冒烟与回归（已重启验证）
- [x] Step 7 回滚演练与收尾（预演通过，临时脚本已清理）

## 10. 交接

本计划已按用户批准执行完毕；实施与验收记录见 `docs/IMPLEMENTATION-PROGRESS.md` 修订四十、四十一。后续若调整 section 名称/order 或 DSH 的 `systemPrompt` 契约，需同步更新本计划、测试和文档。
