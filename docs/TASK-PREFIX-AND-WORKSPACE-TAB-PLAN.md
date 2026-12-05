# 派任务目录前缀、有意义标题与工作区 Tab 开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**（不写天数、工时、日期、排期）。本文档不改任何代码；实施须用户另行明确授权。
> **依据**：用户四项需求——① 助手派任务目录加固定前缀；② 派任务会话起有实际意义的名字（派发时从 `task.description` 取第一句即可，非事后改名）；③ enkeep 活动区增加第二 tab「工作区」，排除带前缀的任务目录；④ 选中工作区后 `+A`/`+S` 自动切到该工作区。
> **已拍板决策**：前缀 `da-task-`；标题取 description 首句（30 字上限、空回退 task.id）；tab 放活动区头部；旧任务目录不迁移；选中只影响新会话目录；前缀两处硬编码 + 文档约定。

---

## 1. 目标与范围

**做什么（四项唯一目标）**：
1. dsh-assistant 派任务的执行目录名统一加固定前缀 `da-task-`；
2. dsh-assistant 派任务的 worker 会话标题在派发时从 `task.description` 提取有意义的一句话；
3. dsh-enkeep 浮动窗口活动区头部新增第二个 tab「工作区」，列出 dsh 工作区，排除带 `da-task-` 前缀的任务目录，并支持新增工作区；
4. 在「工作区」tab 选中一个工作区后，头部 `+A` / `+S` 按钮新建会话时自动使用该工作区目录。

**不做什么**：
- 不改 preset 定义（`dsh-assistant-main` / `dsh-assistant-worker` / `standard`）、不改 dsh 核心 / 任务引擎 / 会话控制器；
- 不改 `sourceSessionId`、worker id（`da-worker-*`）、worktreeName 字段的传递链（内部保留字段全部维持原样）；
- 不迁移旧任务目录（历史数据保持原样）；
- 不改上区对话列表的筛选 / 排序 / 截断 / 状态显示、不改下区外派列表；
- 不改 `+A`/`+S` 的 preset 语义（仍分别是助手 / 标准模式）；
- 不碰错误记录那一路（已搁置）；
- 不新增依赖、不改 package.json、不提交 / 推送 / 发布 / 重启。

**承诺边界**：只承诺上述四项；不承诺旧任务目录改名、不承诺 LLM 润色标题、不承诺"选中工作区"会切换当前打开的会话。

---

## 2. 依赖顺序与证据

**依赖顺序（不可颠倒）**：步骤 1/2（assistant 侧，定义前缀与标题）→ 打包安装验证 → 步骤 3/4（enkeep 侧，按前缀过滤并联动）。原因：enkeep 的过滤规则依赖 assistant 侧确定的前缀字符串。

| # | 事实 | 证据 |
|---|---|---|
| 1 | 任务目录唯一来源：`worktreeName()` = `${slug||'task'}-${suffix}`，`taskExecution()` = `path.join(executionRoot, name)` | `src/execution-env.js:43-57` |
| 2 | 派发时 `title: '任务 ' + task.id` 硬编码；`ensureAgent` 内已有 `sessionController.rename` | `index.js:737-742`、`src/sessions.js:356` |
| 3 | `task.description` 是派发时固定的任务内容 | `src/engine.js:270-302` |
| 4 | 命名测试钉死了当前格式 | `tests/worktree.test.cjs:71-85`、`:91-98` |
| 5 | enkeep 已注入 `useWorkspaces`，当前只用了 `archivedSessionIds` | `client.js:1826-1827` |
| 6 | dsh 工作区项有 `workspaceId / path / title / sessionIds / createdAt`（无 `label` 字段）；`startSession(workspaceId, options)` 支持指定工作区与 `agentPreset` | dsh 安装版 `dsh-client-ui-workspace/lib/client.js:1041,1178,1404,1423,1499-1524` |
| 7 | enkeep 当前活动区头部无 tab（`对话` 为纯标题）；操作区与按钮 CSS 在 `client.js:167-175,1909` | `client.js:1907-1934` |
| 8 | 新增工作区已有可用公开调用：`uiWorkspace.pickDirectory()` + `workspaces.create({path})` | `client.js:3098-3105` |
| 9 | dsh 标题规范化：去控制字符、压空白、UTF-8 80 字节截断；空标题抛错且 `sessions.js:356` 吞异常 | dsh 安装版 `dsh-session-title/lib/index.js:24-54,298`、`dsh-api-session-controller/lib/types/commands.js:203-205` |

---

## 3. 步骤清单

### 步骤 1｜dsh-assistant：执行目录加固定前缀 `da-task-`

**① 做什么（功能）**
让新派发任务的隔离工作目录名统一带 `da-task-` 前缀，形如 `da-task-<slug>-<12hex>`；旧任务已持久化的目录不变。

**② 用什么技术**
- 修改 `src/execution-env.js:43-46` `worktreeName()`：`return 'da-task-' + `${slug(raw)||'task'}-${suffix(taskId)}``；
- 不改 `executionRoot()`（`:21-25`），即根目录仍为配置值或 `<stateDir>/work`；
- 前缀常量在该文件顶部定义为 `TASK_DIR_PREFIX = 'da-task-'`，供测试与文档引用。

**③ 完成什么（交付物）**
新的 `worktreeName()` 输出带前缀；`taskExecution().directory` 随之带前缀；`DSH_ASSISTANT_NAME` 环境变量的值也带前缀（因 `name` 同源，属预期变化）。

**④ 验收什么 / 成功标准**
1. `node --check src/execution-env.js` exit=0；
2. 单测 `tests/worktree.test.cjs` 全过（按新格式更新断言：`worktreeName('my-widgets', id)` 形如 `/^da-task-my-widgets-[0-9a-f]{12}$/`，fallback 形如 `/^da-task-task-[0-9a-f]{12}$/`）；
3. 稳定性 / 唯一性断言仍成立（同名同 id 稳定、不同 id 不同）；
4. `taskExecution()` 的目录 = `executionRoot/da-task-<slug>-<suffix>`，父目录断言（`:94`）仍通过；
5. 旧任务目录前缀检查：已持久化的任务 `execution.directory` 不被改写（_load 回填逻辑不变）。

---

### 步骤 2｜dsh-assistant：派发时生成有意义的 worker 标题

**① 做什么（功能）**
把 worker 会话标题从 `'任务 <UUID>'` 改为 `'任务 <任务描述第一句>'`：派发时从 `task.description` 提取第一句、截断到 30 字、空则回退 `task.id`。该值在派发那一刻确定并传给 `ensureAgent`，不是会话创建后再改；`sourceSessionId` 等内部字段不动。

**② 用什么技术**
- 修改 `index.js:740` 的 `title` 表达式，例如：
  ```js
  title: '任务 ' + (
    String(task.description || '').trim().split(/[。！？.!?\n]/)[0].slice(0, 30) || task.id
  ),
  ```
- 复用既有 `src/sessions.js:356` 的 `sessionController.rename({sessionId, title})`，不新增 API 接线；
- 不改 `task.description` 本身、不改 `engine.js` 的传参链。

**③ 完成什么（交付物）**
worker 会话标题有实际语义；标题值确定（同一任务每次计算一致）；空描述有兜底。

**④ 验收什么 / 成功标准**
1. `node --check index.js` exit=0；全量测试通过；
2. 源码断言：`index.js:740` 不再出现 `'任务 ' + task.id` 作为唯一来源；含 `task.description`、首句切分、30 字截断、`|| task.id` 兜底；
3. 边界用例（用脚本或单测验证）：中文句号/问号、英文句号 `.`/`!`/`?`、换行切分正确；超长描述截到 30 字；空 / 纯空白描述回退 `task.id`；
4. dsh 规范化兼容：标题经压空白与 80 字节截断后非空（中文 30 字 ≈ 90 字节，可能再截，但不会变空）；
5. 内部字段零 diff：`sourceSessionId`（`index.js:389`→`engine.js:304`）、`WORKER_PREFIX`（`index.js:43`）、`worktreeName` 字段传递链未改。

---

### 步骤 3｜dsh-enkeep：活动区第二 tab「工作区」

**① 做什么（功能）**
活动区头部从单一「对话」标题改为两个 tab：`对话`（默认，现有列表不变）与 `工作区`。工作区 tab 显示 dsh 工作区列表，**排除目录名以 `da-task-` 开头的任务工作区**；提供"新增工作区"按钮（沿用现有 pickDirectory + create 流程）。

**② 用什么技术**
- 在 `ActivityBar` 内新增 `useState('conversations' | 'workspaces')` 作为当前 tab；
- 头部 `client.js:1907-1908` 的纯标题改为 tab 条（`h('button', {'data-enkeep-activity-tab': true, ...}, '对话' / '工作区')`），`data-enkeep-activity-actions` 按钮行保持原样；
- 工作区数据源用已注入的 `useWorkspaces((s)=>s)`（`client.js:1826`）的 `items`（每项 `workspaceId / path / title / sessionIds / createdAt`，无 `label`）；
- 过滤规则：`path` 的 basename 以 `TASK_DIR_PREFIX`（`'da-task-'`，与步骤 1 常量一致，文档约定同步）开头则排除；
- 新增工作区**直接复用活动区头部已有的「新增工作区」按钮**（`client.js:1936-1944` → `addWorkspace`，`client.js:3098-3105`），不在工作区 tab 内另加入口，避免两个重复入口；
- 新增 CSS：`[data-enkeep-activity-tab]` 选中态 / 悬停态，沿用现有 `data-enkeep-activity-*` 视觉变量（不新增依赖）；
- 旧任务目录无前缀 → 仍显示（已拍板不迁移，不额外处理）。

**③ 完成什么（交付物）**
两个 tab 可切换；工作区 tab 正确列出/排除目录；可新增工作区；对话 tab 行为与改动前逐字一致。

**④ 验收什么 / 成功标准**
1. `node --check client.js` exit=0；
2. 默认 tab = `对话`，切换后列表为工作区；切回对话后，筛选/排序/截断/状态/外派下区行为零变化（对比 diff = 0）；
3. 工作区行显示 `title`（无则 basename），tooltip 显示完整 `path`，可显示会话数；
4. 过滤断言：构造含 `da-task-xxx` 与普通目录的工作区列表，前者不显示、后者显示；
5. 头部的「新增工作区」按钮在两个 tab 下都可用，调用既有 `pickDirectory` + `workspaces.create`，新增后工作区 tab 列表中出现该工作区；无第二个重复入口；
6. `+A`/`+S` 按钮与侧边栏/设置按钮的 diff = 0。

---

### 步骤 4｜dsh-enkeep：选中工作区后 `+A`/`+S` 自动切目录

**① 做什么（功能）**
在「工作区」tab 点击某工作区后，将其 `workspaceId` 记为选中态；此后点 `+A`/`+S` 新建会话时，以该工作区为目录启动。未选中时保持现有行为（不传 workspaceId）。

**② 用什么技术**
- `ActivityBar` 内新增 `selectedWorkspaceId` state（初值 `null`）；
- `newSession` 签名扩展为 `newSession(preset, workspaceId)`：有 workspaceId 时 `uiWorkspace.startSession(workspaceId, { agentPreset: preset })`，无则沿用当前 `startSession(undefined, { agentPreset: preset })`（步骤 1/2 已实现的双分支不破坏）；
- 工作区行 onClick 只设置选中态（高亮），**不调用 openSession / openWorkspace**（已拍板：不改变当前会话）；
- `newSession` 的注入链（`client.js:3151/3155`）不变。

**③ 完成什么（交付物）**
工作区选中态可见；`+A`/`+S` 带选中 workspaceId 启动；无选中时行为不变。

**④ 验收什么 / 成功标准**
1. `node --check client.js` exit=0；
2. 源码断言：`newSession` 含 `workspaceId` 形参且 `startSession(workspaceId, ...)` 分支存在；原无参分支仍在；
3. 选中行高亮可见；点击工作区不改变当前打开的会话（无 openSession 调用）；
4. 真机场景：选中工作区 W → 点 `+A` → 新会话 cwd = W 的 path 且 preset=`dsh-assistant-main`；点 `+S` → 同目录且 preset=`standard`；未选中时行为与改动前一致；
5. 切回「对话」tab 后，选中态保留（不影响列表显示）。

---

### 步骤 5｜分阶段打包安装与真机验收

**① 做什么（功能）**
先打包安装 dsh-assistant 验证步骤 1/2，再打包安装 dsh-enkeep 验证步骤 3/4（依赖顺序）。

**② 用什么技术**
- 从干净 worktree 打包（不提交），`npm pack` → tarball → `dsh plugin --profile web remove <pkg>` + `dsh plugin --profile web add <tarball>`；
- 用源码/安装态断言、`node --check`、dump-config、GUI 真机操作验证。

**③ 完成什么（交付物）**
两阶段 tarball 与安装记录；真机验收记录。

**④ 验收什么 / 成功标准**（按阶段）

| 阶段 | 场景 | 成功标准 |
|---|---|---|
| assistant | 新派任务目录 | 目录名形如 `da-task-<slug>-<12hex>`；`DSH_ASSISTANT_DIR` 一致；prepare 幂等（已有目录不重建） |
| assistant | worker 标题 | 会话列表标题为「任务 <描述首句>」，非 UUID；空描述回退可见；旧 worker 不受影响 |
| assistant | 回归 | 全量测试通过；`?all=1` 统计正常；助手工具可用 |
| enkeep | tab 切换 | 对话 tab 行为零变化；工作区 tab 排除 `da-task-` 目录 |
| enkeep | 选中联动 | 选中 W 后 `+A`/`+S` 新会话 cwd=W；未选中走原行为 |
| 通用 | 无报错 | GUI 可达、控制台无新增报错、dump-config 无 PENDING/FAILED |

---

## 4. Gate（阶段门禁）

| Gate | 进入条件 | 通过标准 |
|---|---|---|
| G1（方案审核） | 本文档完成 | 方案审核显式"通过"后才进入实施 |
| G2（assistant 验收） | 步骤 1/2 完成 | 两步骤④全部满足，全量测试通过 |
| G3（enkeep 验收） | 步骤 3/4 完成 | 两步骤④全部满足，对话 tab 零回归 |
| G4（真机交付） | 步骤 5 完成 | 各阶段场景全部满足 |
| G5（终检） | G2–G4 通过 | 全面检查（遗漏/错误/重复/多余/越界/误删）显式通过 |

**任一 Gate 不通过 → 回退修复重验，不得跳级。**

---

## 5. 改动清单（精确边界）

| 文件 | 改动 | 规模 |
|---|---|---|
| `dsh-assistant/src/execution-env.js:43-46` | `worktreeName()` 加前缀 + 常量 | ~3 行 |
| `dsh-assistant/index.js:740` | title 表达式替换 | ~4 行 |
| `dsh-assistant/tests/worktree.test.cjs:71-85` | 命名断言更新 | ~4 行 |
| `dsh-enkeep/client.js:1907-1934` | tab 条 + 工作区列表 + 新增入口（含新 state） | ~60-100 行 |
| `dsh-enkeep/client.js:167-175` | tab CSS | ~6 行 |
| `dsh-enkeep/client.js:3089-3099` | `newSession(preset, workspaceId)` 扩展 | ~3 行 |
| 本方案文档 | 新增 | 1 文件 |

**冻结清单（零 diff 要求）**：两个 preset 定义、`dsh-api-session-controller` / `dsh-session-title` 等 dsh 核心、`engine.js` 的 `sourceSessionId` 传递链、`index.js:389`、`src/sessions.js:364`（消息 kind）、上区对话筛选/排序/状态逻辑、下区外派逻辑、`+A`/`+S` 的 preset 值、错误记录那一路（已搁置）。

---

## 6. 风险与边界

| # | 项 | 评估 / 对策 |
|---|---|---|
| 1 | 旧任务目录无前缀 | 不迁移（已拍板）；会显示在工作区 tab，属预期 |
| 2 | `name` 是 `DSH_ASSISTANT_NAME` 对外契约 | 加前缀是用户明确需求；prepare 脚本若解析短名需自行适配（文档约定） |
| 3 | 测试钉死命名 | 步骤 1 同步更新断言，全量测试验证 |
| 4 | 标题被 dsh 截断/空值报错 | 30 字上限 + `|| task.id` 兜底；`sessions.js:356` 吞异常已知，兜底保证非空 |
| 5 | 标题重启一致性 | title 在派发时由固定的 `task.description` 算出，确定性，不怕重连重写 |
| 6 | 前缀两处硬编码 | 两项目各写 `da-task-` 常量 + 本文档约定；不引入跨包依赖 |
| 7 | 工作区 title 缺失 | 用 basename 兜底显示，tooltip 显示完整 path |
| 8 | 选中态与当前会话混淆 | 已拍板：选中只影响新会话目录，不调用 openSession / openWorkspace |

---

## 7. 红线自检

- [x] 只规划步骤 / 内容 / 技术 / 验收，**无时间估算**
- [x] 不改框架、不改 preset / dsh 核心 / 任务引擎
- [x] 不改业务流 / 数据流 / 模块职责（仍由 assistant 管任务、enkeep 管 UI、dsh 管会话）
- [x] 不动 `sourceSessionId` / worker id / worktreeName 传递链（内部字段保留）
- [x] 不动错误记录那一路（已搁置）
- [x] 不含提交 / 推送 / 打包 / 发布 / 重启动作（实施须另行授权）

---

## 8. 审核结论（方案审核）

- **verdict**：**通过**
- **理由**：
  1. 四项需求与用户拍板决策逐条对应（前缀 `da-task-`、首句标题、活动区 tab、选中联动），步骤 1–4 各有"做什么/用什么技术/完成什么/验收什么"，步骤 5 定义分阶段真机验收；无时间估算；
  2. 证据链完整且经复核：`ws.items` 已实证存在（dsh 安装版 `client.js:1404,1550`），`startSession(workspaceId, {agentPreset})`、既有 rename/新增工作区调用均定位到 file:line；
  3. 依赖顺序正确（assistant 定前缀 → enkeep 按前缀过滤），避免 enkeep 先做时不知道前缀；
  4. 冻结清单明确（内部字段链/dsh 核心/preset/错误记录那一路），红线自检全过。
- **审核中发现并修复的问题**：
  1. 原步骤 3 拟在工作区 tab 内新增"新增工作区"入口，与活动区头部已有按钮（`client.js:1936-1944`）重复 → 已改为直接复用头部按钮，验收项同步修正；
  2. 证据表与步骤 3 曾写工作区项含 `label` 字段——复核 dsh 源码（`client.js:1041,1178,1404,1423`）证实**无此字段**（`label` 属于 session-tree group，不属于 workspace 项）→ 已改为 `workspaceId/path/title/sessionIds/createdAt`；
  3. 步骤 2 标题正则原只切中文标点，`task.description` 可能为英文 → 已补英文句号 `.`/`!`/`?`，验收项同步。
- **未决项**：无（7 项决策用户已确认，标题方案 B2/LLM 润色已撤回）。
- **未覆盖范围**：真机 GUI 点击与工作区实际目录切换需在步骤 5 验证；enkeep 无自动化测试套件，以源码断言 + 安装态校验替代；旧任务目录不迁移，仍会显示在工作区 tab，属已拍板行为。
- **审核方式**：独立逐段复核本文档 + 复核全部 file:line 证据（含 `ws.items` 实证）+ 检查需求-步骤-验收的覆盖关系，未默认通过。
