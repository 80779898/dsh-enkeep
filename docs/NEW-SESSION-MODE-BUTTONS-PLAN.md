# 浮动窗口新建对话双模式按钮（+A / +S）开发计划

> ⛔ **整份已废弃（0.2.2 起）**：`+A`（助手对话）随 `dsh-assistant` 体系移除，
> 顶栏与侧栏现在只有 `+S` 一个新建入口。本文档仅作历史记录，**不得作为行为基准**。

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**（不写天数、工时、日期、排期）。本文档不改任何代码；实施须用户另行明确授权。
> **依据**：用户对浮动窗口"+"按钮当前只启动 dsh 默认模式、希望同时支持"助手模式 / 标准模式"的需求；`+A` / `+S` 命名由用户指定。

---

## 1. 目标与范围

**做什么（唯一目标）**：把活动区上区头部的单个"新建对话"按钮（`+`）拆成两个按钮 `+A`、`+S`，分别以"助手模式"（`agentPreset: dsh-assistant-main`）和"标准模式"（`agentPreset: standard`）启动新会话；用户无需进入预设选择器即可一键按模式新建。

**不做什么**：
- 不改任何 preset 定义（`dsh-assistant-main` / `dsh-assistant-worker` / `standard` 的配置均不动）；
- 不改 dsh 核心、会话控制器、任务引擎；
- 不改活动区之外的 UI（侧边栏、工作区、设置按钮保持原样）；
- 不改上区会话列表的筛选 / 排序 / 截断 / 状态显示逻辑；
- 不新增依赖、不改 package.json、不碰错误记录那一路（已搁置）。

**承诺边界**：只承诺"两个按钮分别以指定 preset 启动新会话"；不承诺改变 dsh 默认模式配置、不承诺预设不存在时的特殊兜底（由 dsh 侧既有逻辑处理）。

---

## 2. 证据与可行性依据（file:line，实施前按本机安装版本复核）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 当前"+"按钮调用 `newSession()`，无参数 → `uiWorkspace.startSession()` 无参 → 走 dsh 默认 preset | `client.js:3079-3083`（`newSession` 实现）、`client.js:1918-1925`（按钮渲染，`HeaderIcon kind:'new'`） |
| 2 | `startSession(workspaceId, options)` 的 `options` 支持 `agentPreset`，透传到会话创建 | dsh 安装版 `dsh-client-ui-workspace/lib/client.js:1499-1524`：`const { agentPreset, ...draft } = options ?? {}`，并在 `:1524` 以 `openWorkspace(..., { agentPreset })` 传入 |
| 3 | dsh 官方自身即用字符串传 preset id 启动会话 | dsh 安装版 `dsh-client-ui-agent-preset/lib/client.js:2395-2398`：`startSession(void 0, { agentPreset: "cordis" })` |
| 4 | 两个目标 preset id 均真实存在 | `dsh --profile web --dump-config`：`id: dsh-assistant-main`、`id: standard` |
| 5 | ActivityBar 已通过 props 拿到 `newSession`，无需改注入链 | `client.js:1539`（props 解构）、`client.js:3143`（`newSession: props.newSession`） |
| 6 | 助手会话会被活动区现有判定识别为助手模式（联动下区外派面板） | `client.js:1838`：`agentPreset === 'dsh-assistant-main'` → `isAssistant` |

**可行性结论**：技术路径完全成立，改动仅限 enkeep 自身 UI + 一个参数透传，不涉及任何 preset / dsh 核心改动。

---

## 3. 步骤清单

### 步骤 1｜服务层：参数化 `newSession`

**① 做什么（功能）**
把 `newSession` 从无参函数改为接受一个可选的 preset id 参数；有参数时以 `{ agentPreset: preset }` 调用 `uiWorkspace.startSession`，无参数时保持原行为（不传 options）。

**② 用什么技术**
- 修改 `client.js:3079-3083` 的 `newSession` 实现：
  ```js
  const newSession = (preset) => {
    const uiWorkspace = get('uiWorkspace')
    if (uiWorkspace && typeof uiWorkspace.startSession === 'function') {
      if (preset) uiWorkspace.startSession(undefined, { agentPreset: preset })
      else uiWorkspace.startSession()
    } else console.warn('[enkeep] uiWorkspace.startSession unavailable')
  }
  ```
- 复用 dsh 既有的 `startSession` options 契约（`agentPreset` 字段，见证据 2/3），不引入新 API。

**③ 完成什么（交付物）**
参数化的 `newSession(preset)`；无参调用行为逐字不变（向后兼容）。

**④ 验收什么 / 成功标准**
1. `node --check client.js` exit=0；
2. 源码断言：`newSession` 定义含 `preset` 形参、含 `agentPreset: preset`、保留无参分支 `uiWorkspace.startSession()`；
3. 无参调用路径与改动前逐字一致（diff 中旧行完整保留）；
4. 不改变其它调用点（ActivityBar 之外无 `newSession()` 调用）。

---

### 步骤 2｜UI 层：把单个"+"按钮替换为 `+A` / `+S` 两个按钮

**① 做什么（功能）**
把 `client.js:1918-1925` 的单个"新建对话"图标按钮替换为两个紧凑的**文字按钮** `+A`、`+S`：
- `+A`：中文 title/aria-label「新建助手模式对话」，点击 `runAction(() => newSession('dsh-assistant-main'))`；
- `+S`：中文 title/aria-label「新建标准模式对话」，点击 `runAction(() => newSession('standard'))`；
- 两者均保留 `type:'button'`、`data-enkeep-activity-action`、`disabled: busy`（沿用原按钮的 busy 守卫与样式类）；
- 侧边栏、工作区、设置三个按钮不动。

**② 用什么技术**
- 沿用现有 `h()` 渲染与 `data-enkeep-activity-action` CSS 类，不新增样式文件、不新增图标资源；
- 文字按钮直接以字符串子节点渲染（`h('button', {...}, '+A')`）；
- 复用 `runAction` 包装（与现有一致的错误/忙碌处理）。

**③ 完成什么（交付物）**
上区头部操作区出现两个模式按钮，原单一"+"按钮移除；两个按钮的 title / aria-label / onClick 均正确接线。

**④ 验收什么 / 成功标准**
1. 源码断言：操作区内存在 `'+A'`、`'+S'` 两个按钮节点；不再存在 `HeaderIcon { kind: 'new' }`；
2. 两个按钮的 onClick 分别传 `'dsh-assistant-main'`、`'standard'`；
3. 两个按钮均带中文 title 与 aria-label，且 `disabled: busy` 保留；
4. 其它三个按钮（sidebar / workspace / settings）的 diff 为 0；
5. `node --check client.js` exit=0。

---

### 步骤 3｜真机验收（在实施阶段执行，此处定义标准）

**① 做什么（功能）**
打包安装后，在 web GUI 浮动窗口实测两个按钮。

**② 用什么技术**
真机 GUI 操作 + `dsh --profile web --dump-config` 核对 + 会话 projection 字段核对。

**③ 完成什么（交付物）**
真机验收记录（每项 commands / 观察 + 结论）。

**④ 验收什么 / 成功标准**

| # | 场景 | 成功标准 |
|---|---|---|
| 1 | 点 `+A` | 新建会话的 `agentPreset` 投影为 `dsh-assistant-main`；会话被活动区识别为助手模式（可打开下区外派面板）；助手工具（assistant_dispatch 等）可用 |
| 2 | 点 `+S` | 新建会话的 `agentPreset` 投影为 `standard`；不出现助手专属工具；下区外派面板不启用 |
| 3 | busy 状态 | 忙碌中两个按钮均 disabled |
| 4 | 既有功能回归 | 上区对话列表状态显示（derived active / awaiting / unread）正常；dispatch 下区自动刷新正常；旧会话不受影响 |
| 5 | 无 JS 错误 | 控制台无新增报错；`dump-config` 无 PENDING/FAILED |

---

## 4. Gate（阶段门禁）

| Gate | 进入条件 | 通过标准 |
|---|---|---|
| G1（方案审核） | 本文档完成 | 方案审核显式"通过"后，才允许进入实施 |
| G2（代码验收） | 步骤 1、2 完成 | 两条的④验收项全部满足；`node --check` 通过 |
| G3（真机验收） | 步骤 3 打包安装后 | 步骤 3 的 5 项全部满足 |
| G4（交付） | G2、G3 通过 | 全面检查（遗漏/错误/重复/多余/越界/误删）显式通过 |

**任一 Gate 不通过 → 回退对应步骤修复后重验，不得跳级。**

---

## 5. 改动清单（精确边界）

| 文件 | 改动 | 预估规模 |
|---|---|---|
| `client.js:3079-3083` | `newSession` 参数化（新增 preset 分支，保留无参分支） | +3 ~ -1 行 |
| `client.js:1918-1925` | 单个"+"按钮 → `+A` / `+S` 两个文字按钮 | +8 ~ -2 行 |
| 其它 | 无 | 0 |

**冻结清单（零 diff 要求）**：`cordis.patch.yml`、两个 preset 定义、`src/task-stats.js`、`index.js`、dsh 核心、`prompt/*`、错误记录那一路（已搁置）。

---

## 6. 风险与边界

| # | 项 | 评估 / 对策 |
|---|---|---|
| 1 | preset id 拼错 | 两个 id 已由 dump-config 实证；按钮传值固定字符串，无用户输入 |
| 2 | preset 不存在 | dsh 侧 `openWorkspace` 有既有处理；非本方案责任，但需真机验收场景 1/2 覆盖 |
| 3 | 工作区未选中 | `startSession` 内部已处理 target 解析（证据 2），无参/带参行为一致 |
| 4 | 向后兼容 | `newSession()` 无参分支逐字保留；现有其它调用点不受影响 |
| 5 | 样式冲突 | 复用既有 `data-enkeep-activity-action` 类，不加新 CSS |

---

## 7. 红线自检

- [x] 只规划步骤 / 内容 / 技术 / 验收，**无时间估算**
- [x] 不规划框架改动、不改 preset / dsh 核心 / 任务引擎
- [x] 不改业务流程 / 数据流 / 模块职责（仍由 enkeep 只做 UI，dsh 负责会话创建）
- [x] 不动错误记录那一路（已搁置）
- [x] 不含提交 / 推送 / 打包 / 发布 / 重启动作（实施须另行授权）

---

## 8. 审核结论（方案审核）

- **verdict**：**通过**
- **理由**：
  1. 目标/依据/证据链完整且可复核——`startSession(undefined, {agentPreset})` 契约由 dsh 安装版源码（`dsh-client-ui-workspace:1499-1524`）与官方用法（`:2395-2398`）双证，`id: standard` / `id: dsh-assistant-main` 经 dump-config 实证存在；
  2. 步骤 1/2 的每步都给出"做什么/用什么技术/完成什么/验收什么"，验收标准是可执行的源码断言 + 真机场景，无时间估算；
  3. `runAction(() => newSession(preset))` 的写法经核实与 `runAction` 实现（`client.js:1599-1604`，内部 `await fn()` 无参调用）一致，接线正确；
  4. 改动边界最小（仅 client.js 两处、约 11 行），冻结清单明确，无框架/preset/引擎/错误记录那一路的越界；
  5. 向后兼容：`newSession()` 无参分支逐字保留。
- **未决项**：无（设计选择 `+A`/`+S` 与两个 preset 均由用户指定并经实证）。
- **实施后微调**：初版用小写 `+a`/`+s`，用户反馈与相邻图标按钮视觉不对齐；改为大写 `+A`/`+S`（大写字面在大写字母高度与视觉重量上与图标更一致）。仅按钮字面变化，逻辑/接线/验收标准不变。
- **未覆盖范围**：dsh 侧 `openWorkspace` 对"preset 不存在"的兜底细节未深入（本方案两个 id 已实证存在，风险可忽略）；真机场景须在实施后按步骤 3 验证，方案阶段无法覆盖。
- **审核方式**：独立逐段复核本文档 + 复核所有 file:line 证据 + 核实 `runAction` 契约，未默认通过。
