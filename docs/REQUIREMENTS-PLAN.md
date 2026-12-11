# 会话级「要求」清单（并入 dsh-enkeep）开发方案

> **已被取代（2026-12-10）**：入口从 dock 独立行改为输入框右侧按钮 + 浮层，数据升级为
> 全局 / 当前对话双域。现行设计见 `docs/REQUIREMENTS-SCOPES-PLAN.md`，实施步骤见
> `docs/REQUIREMENTS-SCOPES-IMPLEMENTATION-PLAN.md`；本文件保留为第一版（单域）方案与
> 审核记录。
>
> **注入通道再次更新**：现行方案见 `docs/REQUIREMENTS-SECTION-MIGRATION-PLAN.md`，要求注入已从 `systemPrompt.context` 迁移为 `systemPrompt.section`；本文件的 context 设计仅作历史记录。

> 目标：给每个会话维护一份持久的「要求」清单。助手把用户提出的长期约束、偏好、
> 格式规则逐条记进去；清单显示在输入框上方，默认折叠，用户可展开、修改、删除；
> **每次模型请求都把清单注入上下文**（`systemPrompt.context` 的动态运行时上下文
> 快照），因此不随对话历史被压缩、摘要或截断：快照被压缩掉后，下一次装配会重新生成。
>
> **状态：已实施完成并验收通过（S1–S6，见 §11 实施修订 1 与 IMPLEMENTATION-PROGRESS 修订三十五）。**

## 1. 背景与问题

- 用户在多轮对话中提出的长期要求（措辞、格式、边界、禁令等）写在普通消息里，
  压缩（compaction）把历史区间替换成摘要后就会丢失，之后还要重复说。
- 本机 DSH 0.2.1-rc.2 的会话日志里已能观察到 `compaction/summary`；压缩只替换
  **历史消息**，不删除日志事件，也不改系统提示词——这正是本方案的立足点。
- 现有 `goal`（单目标、带生命周期）和 `todo_write`（每轮 `turn/start` 清空）语义
  都不对；需要一份独立、可增删改、跨轮持续的清单。

## 2. 决策清单（已冻结）

| # | 决策 | 说明 |
|---|---|---|
| D1 | **并入 `dsh-enkeep`** | 不新建插件；Host 逻辑放新文件 `requirements.js`，Client 逻辑进 `client.js`；沿用同一 bundle、同一安装/版本/回退路径 |
| D2 | 作用域 = **单个会话** | 会话间隔离；新会话从空清单开始；fork 预期继承（事件随 fork 复制，S5 可选验证，不作为阻塞项） |
| D3 | 存储 = **会话事件 + 会话投影** | 不写文件、不引 `storageDomain`；投影带 `wire` 推给客户端；事件在日志里可回放 |
| D4 | 注入 = **动态运行时上下文** | `ctx.systemPrompt.context`，每次装配求值，合成 loop 拥有的 runtime-context 快照；**不用 section**：dsh-assistant main 预设注册了 `complete: true` 的系统段，会丢弃所有全局 section（实测 a46b 的模型请求里没有该段）。详见 §4.3 与「修订记录」 |
| D5 | 助手入口 = **工具 `requirement`** | 单工具 + `action` 枚举（add/update/remove/list），逐条事件，不做整表替换 |
| D6 | 用户入口 = **输入框上方面板** | `conversation.input.dock` 条目，默认折叠，可展开、编辑、删除、新增；写入走 Host 路由 |
| D7 | 上限 | 20 条；单条 ≤200 字；全部文本合计 ≤2000 字；超限拒绝并给出可读错误 |
| D8 | 子代理继承 | 注入时按会话血缘上溯：`session.header.origin === 'subagent'` 时沿 `header.parentSession` 找到根会话（`ctx.sessions.get`），取根会话的清单；fork 会话因为事件 seed 已自带清单，不再上溯 |
| D9 | 命名 | 事件 `enkeep/requirements-add|update|remove`；投影 key `enkeep-requirements`；工具名 `requirement`；路由前缀 `/dsh-enkeep-requirements`；客户端样式 id `enkeep-requirements` |
| D10 | 无新增配置项 | 功能常开；回退 = 移除插件行 / `git revert`；不扩 `Config`、不改设置页 |
| D11 | 面板空态也渲染 | 折叠条始终显示（含 0 条），否则用户没有手动新增入口；空态展开显示「暂无要求」+ 输入框 |
| D12 | 注入文本语言 | 包裹语用英文（与系统提示词一致），条目原文照录；`interpolate: false` 防止条目里的 `{{…}}` 被当变量解析 |

## 3. 目标与非目标

### 3.1 目标

1. 助手能把用户的要求逐条加入当前会话，能按 id 修改/删除。
2. 面板显示在输入框上方，默认折叠；展开后可读、可改、可删、可新增；折叠状态跨刷新保留。
3. 每次模型请求（含工具循环的每一步）上下文里都带当前清单；压缩、重启、刷新后仍在
   （快照被压缩后由下一次装配重建）。
4. 两个浏览器标签页看到同一份清单（投影推送）。
5. 不破坏 enkeep 现有任何功能，不向用户会话写入测试数据。

### 3.2 非目标

- 不做跨会话/工作区的全局要求、模板库、导入导出。
- 不做每条要求的状态、优先级、截止时间（那是任务/目标语义）。
- 不做模型自动总结历史消息来“提取”要求；只记录用户显式表达、由助手主动写入的条目。
- 不改 DSH 本体的压缩/投影/提示词机制。
- 不做英文以外的 UI 文案（面板文案用中文，与 enkeep 现有界面一致）。

## 4. 总体架构

### 4.1 分层与数据流

```
用户 / 助手
   │  (助手) requirement 工具            (用户) 面板按钮
   ▼                                     ▼
Host: 校验 + 上限 ──► session.append('enkeep/requirements-*') ──► 会话日志（append-only）
   │                                     │
   │                                     └─► Host 路由 POST /dsh-enkeep-requirements/apply
   ▼
sessionProjections 'enkeep-requirements'（由事件折叠）
   ├─ wire → 客户端 useProjection → 面板实时刷新
   └─ stateOf(session) → systemPrompt.context 文本（每次装配求值）
                         └─ runtime-context 用户角色快照（变化时重写；压缩后重建）
                            └─ 下一次模型请求（压缩不影响）
```

涉及的本机 DSH 机制（0.2.1-rc.2，均为现有能力）：

| 机制 | 位置 | 用途 |
|---|---|---|
| `ctx.tools.register(defineTool(...))` | `@deepseek-ai/dsh-tools`；`dsh-free-search/lib/index.js` 同款用法 | 注册 `requirement` 工具 |
| `session.append(type, data)` | `dsh-session/lib/index.js:1517`；`dsh-tool-todo/lib/index.js:173` 先例 | 写入要求事件 |
| `ctx.sessionProjections.register({key, stateSchema, init, apply, wire, stateVersion})` | `dsh-session-projection`；`dsh-tool-todo/lib/index.js:80-94` 先例 | 事件→状态，推客户端 |
| `stateOf(session, key)`（同步） | `dsh-session-projection/lib/types/index.d.ts:175` | 注入文本时同步读取 |
| `ctx.systemPrompt.context({name, order, text, required})` | `dsh-system-prompt/lib/types/index.d.ts`（`PromptContext`）；`dsh-agent-loop` 的 `RuntimeContextProjection` | 每次装配注入运行时上下文，变化时重写快照 |
| `conversation.input.dock` | `dsh-client-ui-conversation` 的 slots 契约；`dsh-client-ui-goal/lib/client.js:604-651` 先例 | 输入框上方面板 |
| `ctx.webServer.register({kind:'prefix', path, handler})` | enkeep `index.js:307-325` 已用 | 面板写入/读取数据面 |
| `ctx.sessions.get(id)` | `dsh-session/lib/index.js:1980` | 路由里定位活会话 |
| `ctx.inject(deps, cb)` | cordis `context.d.ts:111` | 可选安装，避免服务缺失时拖垮 enkeep 主体 |

### 4.2 数据模型

事件数据（`data`，全部纯 JSON）：

```js
// enkeep/requirements-add    { id: string, text: string, createdAt: number }
// enkeep/requirements-update { id: string, text: string }
// enkeep/requirements-remove { id: string }
```

投影状态（`stateVersion: 1`）：

```js
{ items: [{ id: string, text: string, createdAt: number }] }   // init: { items: [] }
```

- `apply` 只处理上述事件；其余事件返回**同一引用**（零下游工作）。
- `view(state)` 必须返回**同一个 state 引用**（不要复制/重建对象）；投影服务用
  `Object.is` 比较最近两次 view，引用复用才不会有每次事件都推送的多余 wire。
- apply 的 add 只防同 id；重复文本由写路径的 `validateChange` 提前拒绝（不会进日志）。
- 去重规则：同一会话内**归一化文本完全相同**视为重复；重复 add 返回 `duplicate: true`，
  不写事件（大小写敏感，中文不受影响）；update 也不允许改成与**另一条**相同。
- 上限按**变更后的完整清单**计算（update 先减去旧文本再加新文本），add/update/remove
  共用同一个检查。
- id 生成：`r-<base36 时间戳>-<4 位 base36 随机>`，总长 ≤ 24，字符集 `[a-z0-9-]`；
  同一会话内重复则重试。
- 文本归一化：`trim()`、把连续空白（含换行）折叠为单个空格、去控制字符；空串拒绝；
  `createdAt` 取 `Date.now()`。

### 4.3 注入格式（动态运行时上下文）

- name：`enkeep:requirements`；order：`900`（runtime context 按 order 升序拼接，放最后，
  离用户最新消息最近）；`interpolate: false`；`required: true`。
- `text(context)`：无 `agent` 返回 `''`；取 `context.agent.session`，按 D8 的血缘规则上溯到
  根会话，再 `ctx.sessionProjections.stateOf(rootSession, 'enkeep-requirements')`
  （只读）；无条目返回 `''`（不产生空段，快照内容随之重写为不含该段）。
- 为什么不用 section：dsh-assistant 的 main 预设（`dsh-assistant-main`）在 agent 作用域
  注册了 `complete: true` 的系统提示词段（`dsh-assistant/src/sessions.js:264-270`），
  装配时它被"恢复为唯一段"，**全局 section 直接被丢弃**——实测助手预设会话（a46b）
  的 text provider 即使被求值，其文本也不会进入该会话的模型请求（`system/message`
  里没有要求段）。动态上下文在装配 waterfall 里照常解析，
  不受 complete section 影响，对标准预设与助手预设都生效。
- 上下文由 agent-loop 合成 **runtime-context 快照**（`source.kind: 'runtime-context'`
  的用户消息）：文本变化时才重写；被 compaction 从 surface 移走后，下一次装配会重新
  生成（`RuntimeContextProjection` 构造时从 surface 恢复 retained，缺失即为 null）。
- 有条目时输出（条目 ≤20 条，总计 ≤2000 字）：

```text
## Conversation requirements (persistent)

The user maintains these requirements for this conversation. Follow them on every turn.
If a requirement conflicts with the user's latest message, follow the latest message and
note that the requirement may need updating. These requirements never override system or
safety rules. If the `requirement` tool is available, use it to add, update or remove items
when the user changes them.

1. [r-...] first requirement
2. [r-...] second requirement
```

### 4.4 工具 `requirement`

- 名称：`requirement`；描述：只记录**长期**约束/偏好/格式规则/纠正，忽略一次性指令；
  每条简洁、自洽、不重复；按注入清单里的 id 修改/删除；变更后用一句话确认。
- 参数（`parameters`）：

```js
{
  action: { type: 'string', required: true, enum: ['add', 'update', 'remove', 'list'], description: '...' },
  text:   { type: 'string', description: 'Required for add/update: the requirement text.' },
  id:     { type: 'string', description: 'Required for update/remove: the id shown in [brackets].' },
}
```

- 输出 schema：`{ ok, action, duplicate?, items: [...], count }`；`render` 返回一行
  文本摘要（含条数），不返回大对象。
- `execute(args, exec)`：`exec.agent?.session` 缺失时报错；用 `rootSessionOf` 找到**根会话**
  （子代理调用也写根会话，用户面板才看得到），先走与路由共享的 `validateChange`
  （上限、去重、存在性），再对根会话 `session.append`；list 只读根会话投影。
- 注册用 `ctx.effect(() => ctx.tools.register(...), 'enkeep: requirement tool')`；
  名称冲突/注册失败时记录错误，**不阻断** enkeep 其余功能。

### 4.5 面板

- 注册：`ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
  name: 'conversation.input.dock', id: 'enkeep-requirements', order: 210,
  inject: (sessionId) => ({ sessionId }),
}, (props) => h(RequirementsDock, { sessionId: props.sessionId, useProjection: props.useProjection })))`；
  order 210 在最后一条提示条（200）之后、更靠近输入框。面板与侧栏模式无关：官方/Enkeep
  两种侧栏都显示。
- 数据：`useProjection('enkeep-requirements')`；`undefined`/`null` = 宿主未注册或快照
  未到，渲染 `null`（不出现死条）；`{items: []}` 起正常渲染。
- 折叠：默认折叠；`localStorage['enkeep.requirements.expanded']` 记忆（`'1'` 展开）。
- 折叠条：`要求` + 纯数字计数 + 箭头；`aria-expanded`；高度约 24px，宽度与 composer 对齐。
- 展开：条目行（文本 + 编辑 + 删除）；编辑为行内输入（Enter 保存 / Esc 取消）；
  底部新增输入（Enter 或「添加」）；空态显示「暂无要求」；`max-height: 40vh` 内滚动。
- 写入：`POST /dsh-enkeep-requirements/apply`，自定义头 `x-dsh-enkeep-requirements: 1`，
  `content-type: application/json`；不做乐观更新（等投影回来），请求中按钮禁用，
  失败显示行内错误 3 秒。
- 样式：新样式表 id `enkeep-requirements`，沿用 `--enkeep-fg` 与 DSH 边框 token；
  hover/focus-visible 可见；深色主题可读；不覆盖官方样式。
- 键盘：面板输入框的 Enter/Esc `stopPropagation`，避免触发 composer 发送。

### 4.6 HTTP 数据面

- `GET /dsh-enkeep-requirements/state?sessionId=...` → `{ ok, items, count }`
  （验收/调试用；`stateOf` 同步读；同样要求自定义头）。
- `POST /dsh-enkeep-requirements/apply`，body `{ sessionId, action, id?, text? }` →
  `{ ok, items, count }`；action 只接受 `add`/`update`/`remove`。
- 校验：自定义头（403）；body ≤32KB（413）；JSON（400）；`sessionId` 形如
  `session-[A-Za-z0-9-]+` 且 ≤128 字（400）；action 枚举（400）；文本/上限（409）；
  `ctx.sessions.get(sessionId)` 不存在（404）；重复 add 返回 200 + `duplicate: true`；
  其余（500，带 message）。
- 安全：自定义头 + JSON content-type 使跨站请求必须预检；只允许本机同源页面调用。
- 路由用 `ctx.effect(() => ctx.webServer.register(...), 'enkeep: requirement routes')`。

### 4.7 上限与安全

- 常量：`MAX_ITEMS = 20`、`MAX_ITEM_CHARS = 200`、`MAX_TOTAL_CHARS = 2000`、
  `MAX_BODY = 32 * 1024`。
- 所有写路径（工具与路由）共用同一套校验，禁止只在前端限制。
- 注入包裹语明确：要求不得覆盖系统与安全规则；与最新用户消息冲突时以最新为准。
- 条目文本是用户数据：只做纯文本渲染（React 自动转义），不拼接 HTML/脚本。
- 事件本身很小（每次一条），不会明显膨胀会话日志；上限同时约束了提示词体积。

## 5. 步骤与验收

> 依赖顺序：S1 → S2 → S3 → S4 → S5 → S6。S2、S3 可并行实现，但 S4 依赖 S1 的数据面。
> 三个安装器彼此独立（数据面 / 注入 / 工具），各自用 `ctx.inject` 等待所需服务；
> 缺哪个就只缺那一块，不拖垮 enkeep 主体。
> 测试会话策略：所有写操作只发生在**新建的空白测试会话**里（点 `+A` 新建，用
> `[data-conversation-session]` 读取 sessionId）；不向用户当前会话写入测试要求；
> 测试会话在 S5 结束前删除/归档（优先用官方会话菜单的归档；若本版本无入口，保留
> 空白测试会话并在记录里注明「无要求事件、无残留」）。

### S1 Host 数据层：事件、投影、HTTP 数据面

**完成内容**

- 新增 `requirements.js`：常量（事件名、投影 key、上限）、`normalizeText`、
  `validateChange`（add/update/remove 的存在性、去重、上限）、`createId`、
  `fold(state, event)`、`view(state)`、极简 schema 适配器（含 `parse`/`safeParse`，
  供投影注册使用，避免新增 `zod` 依赖）。
- 本步**不引入** `@deepseek-ai/dsh-tools`（工具在 S3 才需要），保持 S1 无新增依赖。
- 注册投影 `enkeep-requirements`（`stateVersion: 1`、`wire`）。
- 挂载 `GET /state` 与 `POST /apply`，复用 enkeep 现有路由风格（自定义头、体积上限、
  JSON 错误）。
- `index.js` 增加独立的 `ctx.inject(['sessions', 'sessionProjections', 'webServer'], (ctx) => installRequirementsData(ctx))`
  安装；服务缺失时只记日志、不抛错。
- `package.json` 的 `files` 增加 `requirements.js`。

**验收**

1. `node --check index.js requirements.js` 通过；纯函数单测（node 直接 import
   `requirements.js` 的 `fold`/`view`/`validateChange`/`normalizeText`）覆盖：
   add 折叠、update 替换、remove 删除、无关事件同一引用、空文本拒绝、上限拒绝、
   去重判定。
2. 安装后 enkeep 正常加载（侧栏与既有功能不变，无 boot 失败）；安装/重载后刷新页面
   复验；若 Host 未热载，用插件管理器的重新加载/重新 add 触发，不重启整个 web 进程
   （会中断当前会话）。
3. 在测试会话上（带自定义头）：`POST apply {action:'add', text:'回答先给结论'}` → 200，
   返回 `items` 长度 1；`GET state` 返回同一条；会话日志出现
   `enkeep/requirements-add`（用日志解码脚本核对 seq 与 data）。
4. 再 add 一条、update 第一条、remove 第二条 → `GET state` 依次正确；日志事件类型与
   data 一一对应。
5. 负例：缺头 → 403；坏 JSON → 400；未知 action → 400；不存在的 sessionId → 404；
   超过 20 条 → 409；单条 >200 字 → 409；总长 >2000 字 → 409；body >32KB → 413。
6. 重复 add 相同文本 → 200 且 `duplicate: true`，不新增事件。
7. 投影 `init` 在**新会话**为 `{items: []}`；无关事件不改变状态（同一引用）。
8. 不存在的 sessionId → 404，不影响其他会话；归档会话是否 404 取决于其是否仍在
   live 注册表——实测本版本归档后 `ctx.sessions.get` 仍可拿到该会话（`GET state`
   返回 200 与空状态），重启/清理后才变 404。数据只属于该会话，无越权读取。

**成功标准**：事件、投影、读/写路由三者的数据一致，错误路径齐全，enkeep 主体无回归。

### S2 动态运行时上下文注入

**完成内容**

- `requirements.js` 增加 `rootSessionOf(ctx, session)`（`origin === 'subagent'` 时沿
  `header.parentSession` 上溯，防环；父会话不在注册表时停在当前会话）与
  `renderRequirements(items)`。
- 注册 `ctx.systemPrompt.context({ name: 'enkeep:requirements', order: 900,
  interpolate: false, required: true, text: (context) => ... })`；无 agent/无条目返回 `''`。
- 新增独立安装器 `ctx.inject(['systemPrompt', 'sessionProjections', 'sessions'], (ctx) => installRequirementsContext(ctx))`；
  该服务缺失时只跳过注入并记日志。

**验收**

1. 测试会话 add 两条后，发送一条短消息（如「收到」），等该轮结束；读取会话日志**最新**
   `user/message` 且 `source.kind === 'runtime-context'`，包含两条原文与包裹语，编号从 1 开始
   （混合在其他运行时上下文后的同一快照里即可）。
2. 新建空白会话，发一条消息后读最新 runtime-context 快照：不含
   `## Conversation requirements` 段。
3. update 一条文本后发一轮：最新 runtime-context 快照只含新文本，不含旧文本。
4. remove 最后一条后发一轮：最新 runtime-context 快照不再含要求段（快照可被清为
   `Current runtime context: none...`）。
5. 条目含 `{{`、反引号、`#` 等字符时不被变量插值（`interpolate:false`），注入文本
   原样出现，且不报错。
6. `rootSessionOf` 纯函数单测（假 sessions 表）：A(subagent,父 B) → B(subagent,父 C) → C(root)
   解析到 C；fork 会话（无 `origin`）返回自身；父会话缺失时停在自身；自环不死循环。
7. 标题生成/无 agent 的装配不报错（该轮日志无异常、无 console error）。
8. **助手预设会话（a46b）** 同一测试：最新 runtime-context 快照同样含要求段，证明
   绕过 complete section 的注入有效；标准预设会话同验（8 与 1 可合并）。
9. 子代理（可选、非阻塞）：若本轮触发子代理，读取子会话最新 runtime-context 快照应含
   根会话要求；未触发则在记录里注明「未实测」，不据此判失败。

**成功标准**：清单在每次请求的运行时上下文里可见、可更新、可删空，且不产生无效段；
标准预设与助手预设都生效。

### S3 模型工具 `requirement`

**完成内容**

- `requirements.js` 增加异步安装器：`await import('@deepseek-ai/dsh-tools')` 取
  `defineTool`，注册 `requirement`（参数/输出/描述按 §4.4）；`execute` 复用
  `validateChange` 后写**根会话**；`list` 只读根会话投影。
- 动态 import + try/catch：即使工具包解析失败，也只缺工具并记录错误，不阻断 enkeep。
- 注册包 `ctx.effect`；名称冲突等注册失败同样只记录、不抛出。
- 新增独立安装器 `ctx.inject(['tools', 'sessions', 'sessionProjections'], (ctx) => installRequirementsTool(ctx))`。

**验收**

> 工具可见性：标准预设会话（`standard`，用户当前 7a4a 会话即此类）的
> `request/header.tools` 里能看到 `requirement`；dsh-assistant 的 main 预设
> （a46b）对继承的全局工具做 `restrict()` 白名单（`skill` / `read` / `read_image` /
> `job_*` / `todo_write` / `ask_user_question` / `present` + shell），**看不到**
> `requirement`——这是该预设自身的工具策略，不是本插件缺陷。S3 的模型调用验收在
> **标准预设测试会话**里做；助手预设会话只验注入（S2-8）。

1. 标准预设测试会话最新 `request/header` 的 `tools` 数组包含 `requirement`
   （日志级证据，不依赖模型）。
2. 测试会话里发「请把这条记为要求：以后回答用中文，先给结论」→ 出现
   `tool/call`（name=`requirement`，action=`add`）与成功的 `tool/result`；`GET state`
   出现该条；下一轮最新 runtime-context 快照含它。若模型未调用：先确认 S3-1 通过，再用
   更明确的指令重试一次；两次仍不调用则本项失败（需改工具描述/加提示）。
3. 发「把刚才那条改成：先给结论，再给细节」→ `action=update`，id 与上一步一致，
   文本被替换（条数不变）。
4. 发「删掉那条要求」→ `action=remove`，`GET state` 为空，面板计数归零、下一轮快照
   不再含要求段。
5. 超过 20 条时工具调用返回可读错误（不是未捕获异常），不写入事件。
6. 重复文本 add → 返回 `duplicate: true`，不重复写入。
7. `list` 调用不产生新事件（日志事件数不变）。

**成功标准**：助手能可靠地增/改/删；工具与路由共享同一套校验；失败路径可读。

### S4 输入框上方面板

**完成内容**

- `client.js` 增加 `installRequirementsStyle()`（id `enkeep-requirements`）与
  `RequirementsDock` 组件；注册 dock 条目（order 210，`inject` 拿 sessionId）。
- 读写：`useProjection('enkeep-requirements')` 渲染；写操作 `POST apply`；
  折叠状态 localStorage；编辑/删除/新增交互与错误提示；空态与最大高度滚动。
- 不新增依赖、不改 composer 结构。

**验收**（Playwright，1440×900，测试会话）

1. 折叠态：条高 24±2px，宽度与 composer 差 ≤2px；文本「要求 N」；`aria-expanded=false`；
   条目行未渲染。
2. 展开：`aria-expanded=true`；行数 = N；行高 26±3px；文本与投影一致；无横向溢出
   （`scrollWidth ≤ clientWidth+1`）；`max-height: 40vh` 生效（20 条时出现纵向滚动）。
3. 折叠状态跨刷新：展开后 reload，仍展开；再点折叠后 reload，仍折叠。
4. 编辑：点编辑 → 输入框值 = 原文；改成新文本 + Enter → 网络请求 body 为
   `{sessionId, action:'update', id, text}`；投影更新后行内文本变化；Esc 取消不写。
5. 删除：点删除 → `action:'remove'`；行消失、计数 -1；删到 0 → 显示「要求 0」，
   展开显示「暂无要求」+ 输入框（面板不消失）。
6. 新增：展开后输入并 Enter → `action:'add'`；行出现；重复文本不新增且提示。
7. 实时性：另一处（S3 的工具或第二个标签页）添加后，面板 ≤2s 自动出现新行（无刷新）。
8. 失败：构造 409（第 21 条）或 404（用不存在的 sessionId 写入）→ 行内错误可见、
   无未捕获异常、按钮恢复可用。
9. 键盘：面板输入框 Enter 只保存/新增，不触发 composer 发送；Esc 取消编辑。
10. 共存：最后一条提示条仍显示；要求条位于其下方（更靠近输入框），两者无重叠
    （`requirements.top ≥ lastPrompt.bottom`）。
11. 深色主题：文字与按钮颜色可读（计算色与背景不同，无透明文字）。
12. 无 React key 警告、无 console error。

**成功标准**：面板可折叠、可编辑、可删除、可新增，实时反映助手与用户的改动，且不干扰输入框。

### S5 生命周期、压缩与回归

**完成内容**

- 不新增代码；若验收发现问题，按最小改动修复并回到对应步骤复验。

**验收**

1. **压缩**：测试会话 add 一条 → 执行 `/compact`（等 `compaction/end`；若会话太短被
   拒绝，先把会话聊到有可压缩历史再执行）→ 再发一轮；最新 runtime-context 快照仍含该条
   （快照被压缩后应由本轮重新生成）；`GET state` 不变；面板不变。
2. **刷新**：reload 页面后面板与计数恢复（投影快照）；折叠状态保持。
3. **切换会话**：切到另一会话，面板显示该会话的清单（空/各自独立），无串会话。
4. **新建**：点 `+A` 新建空白会话 → 面板「要求 0」，注入无要求段。
5. **fork**：若界面提供 fork/分支，fork 后新会话继承清单（读投影/最新 runtime-context 快照）。
   若本版本无入口，记录「未实测」，不据此判失败。
6. **多标签**：同一会话两个页面，A 页 add → B 页 ≤2s 出现；反之亦然。
7. **回放**：用临时脚本（不提交）从会话日志重放 `enkeep/requirements-*` 事件，得到的
   items 与 `GET state` 完全一致（证明重启后可从日志重建）。
8. **回归**：enkeep 既有验收项（按上一轮验收记录复跑：侧栏两模式、+A/+S、最后一条
   提示条、统计行、设置页）全部通过；`cordis.patch.yml` 未变（`sidebarMode: enkeep`）；
   无 boot 失败、无新增 console error；官方会话列表/侧栏功能不受影响。
9. **清理**：删除/归档测试会话；确认用户当前会话没有测试要求事件。
10. **两种侧栏模式**：切到官方侧栏模式，面板仍显示、可折叠/展开/新增；切回 enkeep 模式
    同样正常，且 `cordis.patch.yml` 的 `sidebarMode: enkeep` 未被改动。

**成功标准**：压缩、刷新、切换、新建、多标签、回放、两种侧栏模式全部正确；enkeep 无回归。

### S6 文档与交付

**完成内容**

- `docs/DETAIL.md` 增加「Conversation requirements」特性条目（含注入机制、面板、
  上限、与压缩的关系）。
- `docs/IMPLEMENTATION-PROGRESS.md` 增加本次修订：实现、验收证据、安装哈希。
- `README.md` 当前仍是骨架说明（Status 写着 "Skeleton only"），本次不扩写 README，
  只在修订记录里注明该文档已过期、不属本次范围。
- 清理临时脚本/截图/测试会话；提交并推送；`npm pack` → 复制 vendor → 重装
  （`Remove-Item node_modules/dsh-enkeep` + `dsh plugin --profile web add file:...`）。

> **部署边界（2026-12-10 起）**：安装/重装/重载/重启运行中的 profile 必须由用户**明确批准**；
> 默认只提交代码与文档，不触碰运行环境。2026-12-10 18:20 曾因开发期误删
> `profiles/web/cordis.patch.yml` 触发覆盖，事故记录见
> `~/.dsh/dsh-profile-config-loss-20261210.md`；此后禁止用配置层追加/删除注释触发重载。

- 安装后复验：页面刷新、面板出现、工具在 `request/header` 里、注入生效（**仅经批准安装后执行**）。

**验收**

1. `git status` 干净；HEAD 与 `origin/main` 同步；提交信息准确。
2. tarball 内容包含 `index.js`、`client.js`、`requirements.js`、`state.js`、
   `cordis.patch.yml`、`locale/*` 与 `docs`；安装副本的 `index.js`、`client.js`、
   `requirements.js` 三个 SHA256 与源码一致（安装经批准后核验）。
3. 安装态（非开发态）复跑 S4 的 1/2/4/6 与 S5 的 1/2，全部通过（安装经批准后执行）。
4. 文档间的描述与实测一致（上限、order、事件名、路由、面板位置）。

**成功标准**：文档与代码一致、安装副本可复现、刷新即生效。

## 6. 全量验收矩阵

| 维度 | 检查 | 证据 | 通过标准 |
|---|---|---|---|
| 数据 | 事件写入/投影折叠 | 会话日志 + `GET state` | 类型、data、顺序一致 |
| 注入 | 每次请求带清单 | 最新 runtime-context 快照 | 条目、编号、包裹语齐全 |
| 注入 | 空清单/删到 0 | 最新 runtime-context 快照 | 无要求段 |
| 注入 | 助手预设（complete section） | a46b 最新 runtime-context 快照 | 要求段可见（不被丢弃） |
| 工具 | 增/改/删/list | `tool/call`/`tool/result` + `GET state` | 成功且幂等 |
| 面板 | 折叠/展开/编辑/删除/新增 | DOM + 网络 body | 交互与投影一致 |
| 持久 | 压缩/刷新/重启回放/多标签 | 日志重放 + DOM | 全部保留 |
| 边界 | 上限/坏输入/坏会话 | HTTP 状态 + UI 错误 | 拒绝且不写事件 |
| 回归 | enkeep 既有功能 | 既有验收记录复跑 | 无变化、无报错 |
| 清理 | 测试数据 | `git status` + 会话列表 | 无残留 |

## 7. 风险与缓解

| # | 风险 | 处理 |
|---|---|---|
| 1 | `session.append` 在流式进行中被外部路由调用 | 只 append 一条小事件；捕获异常并返回带 message 的 409/500，提示稍后重试；S5 覆盖“轮次中编辑” |
| 2 | 上下文快照变化导致缓存失效 | 只在清单变化时发生；属预期成本，记录在 DETAIL |
| 3 | 模型不主动记录或记录过多 | 工具描述明确“长期 vs 一次性”；清单可视、可删；观察后必要时加常驻小段提示 |
| 4 | 上下文体积 | 20 条 ×200 字 + 2000 字总上限；注入有固定上限 |
| 5 | 投影 schema 需要 Zod 形态 | 用极简 `parse`/`safeParse` 适配器；S1 启动即验证注册/折叠，不新增依赖 |
| 6 | 工具/投影/段名与别的插件冲突 | 唯一命名（§D9）；注册失败捕获并记录，不阻断 enkeep |
| 7 | 面板与最后一条提示条/其他 dock 条目重叠 | order 210 + 文档化顺序；S4 用几何断言验证 |
| 8 | 自定义事件影响其他消费者 | 事件类型带 `enkeep/` 前缀；无关消费者忽略；日志回放脚本验证 |
| 9 | 路由被跨站调用 | 自定义头 + JSON content-type（预检拦截）；仅同源页面可发 |
| 10 | 测试污染用户会话 | 只在新建测试会话写入；S5 清理并检查当前会话无测试事件 |
| 11 | DSH 升级改 API | 全部机制都有官方先例；安装时 `engines` 已锁 `^0.2.1-rc.2`；失败只影响本功能并记录日志 |
| 12 | fork/子代理继承不如预期 | fork 依赖事件 seed（自带清单）；子代理依赖 `header.parentSession` 血缘上溯；都列入验收（未触发则记录，不阻塞） |
| 13 | 两个标签页同时改同一条 | 事件串行提交，后写覆盖先写；面板以投影为准；S5 记录该行为，不做冲突合并 |
| 14 | 事件形状变化 | 改形状时递增 `stateVersion`；旧 checkpoint 因版本不匹配被丢弃并重放 |
| 15 | 要求文本可含提示注入 | 包裹语声明：要求只是数据，与系统/安全规则冲突时以系统规则为准；条目纯文本展示；不据此放宽权限 |

## 8. 回退

- 功能级：移除 `requirements.js` 的三个安装调用（或只保留数据面、去掉注入与工具），
  面板因投影缺失自动渲染 `null`；事件留在日志里，对其他消费者无影响。
- 提交级：`git revert` 本次提交。
- 安装级：`dsh plugin --profile web remove dsh-enkeep` 后重装上一版 tarball。

## 9. 变更文件清单

| 文件 | 变更 |
|---|---|
| `requirements.js` | 新增：常量、校验、id、fold/view、schema 适配器、投影/注入/工具/路由安装 |
| `index.js` | 增加一次 `installRequirements(ctx)` 调用（内部三块独立 `ctx.inject`：数据面/注入/工具）；不改既有安装顺序 |
| `client.js` | 新增样式安装器、`RequirementsDock`、dock 注册（order 210）；不改既有条目 |
| `package.json` | `files` 增加 `requirements.js` |
| `docs/REQUIREMENTS-PLAN.md` | 本方案 |
| `docs/DETAIL.md` | 新特性条目 |
| `docs/IMPLEMENTATION-PROGRESS.md` | 修订记录 |

## 10. 审核记录

- 审核对象：本方案（§1–§9）。
- 审核方式：逐条对照本机 0.2.1-rc.2 的 API 契约与官方先例，检查目标/改动范围/验收
  可测性/回归与回退/遗漏。
- 审核发现与修正（写入本文时已处理）：
  1. 注入段若按默认插值，条目里的 `{{…}}` 会抛变量错误 → 固定 `interpolate: false`（D12）。
  2. 面板“空清单隐藏”会让用户没有手动新增入口 → 改为始终渲染折叠条（D11）。
  3. 工具/路由若各自实现上限，容易出现两边不一致 → 共用 `validateChange`（§4.6、§4.7）。
  4. 投影 `stateSchema` 需要 Zod 形态，直接引 `zod` 会增加安装依赖 → 用最小
     `parse`/`safeParse` 适配器（§4.1、S1）。
  5. 注册失败不能拖垮 enkeep 主体 → 可选 `ctx.inject` + try/catch + 日志（S1–S3）。
  6. 测试若写进用户会话会污染上下文 → 固定测试会话策略（§5 开头）。
  7. “重启后仍在”若强制重启会打断当前会话 → 改为日志回放验证 + 自然重启复验（S5）。
  8. 子代理/fork 可能无入口 → 标为可选验收，不阻塞（S2、S5）。
  9. 事件模型里有 `clear` 但工具/路由都没有消费方 → 删除该事件，避免死代码（§2 D9、§4.2）。
  10. `defineTool` 若用静态 import，解析失败会连累整个 enkeep → S3 改为动态 import + try/catch。
  11. 一个 `ctx.inject` 依赖全部服务时，任一缺失整块不装 → 拆成数据面/注入/工具三个独立
      安装器（S1–S3、§5 开头）。
  12. 只读 `GET state` 也需要自定义头，否则可被跨站探测 → §4.6 已写明。
  13. README 仍是骨架说明，扩写超出本次范围 → S6 只记录其过期，不修改。
  14. “关闭会话后写入”在验收里不可控 → S4-8 改为用不存在的 sessionId 触发 404。
  15. 并发覆盖与事件形状演进未写 → 增加风险 13/14（后写覆盖、`stateVersion` 递增）。
  16. 子代理血缘不能用 `agent.parentAgent`（运行时 Agent 不暴露该字段）→ 改为
      `header.origin === 'subagent'` + `header.parentSession` + `ctx.sessions.get`，
      与 `dsh-tool-subagent` 的模型继承逻辑一致（D8、§4.3、S2）。
  17. `view` 若每次新建对象，投影服务会按 `Object.is` 判定为“变了”并推送 → 明确要求
      返回同一 state 引用（§4.2）。
  18. 子代理调用工具若写自己的会话，用户面板看不到 → 工具统一写根会话（§4.4、S3）。
- 显式结论：**通过（修订后）**。可进入实施；实施中任何一步验收不通过则回到该步修复，
  不得跳过。

## 11. 实施中修订记录

### 修订 1（S2 实施期）：注入机制从 section 改为动态运行时上下文

- **触发**：S2 在标准预设会话（7a4a）里能看到 section text 求值并进入模型请求；但在
  dsh-assistant 助手预设会话（a46b）里，该会话最新 `system/message` 不含要求段
  （text provider 即使求值也不会进入最终提示词）。
- **根因**：dsh-assistant 的 main 预设 per-agent 注册了 `complete: true` 的系统
  提示词段（`dsh-assistant/src/sessions.js:264-270`）。DSH 装配语义是"有 complete
  section 时把它恢复为唯一段"，所有全局 section 被丢弃——这是预设自身的设计，
  不是插件注册问题。
- **改法**：D4 改为 `systemPrompt.context`（动态运行时上下文）。该机制在装配
  waterfall 里解析，不受 complete section 影响；由 agent-loop 合成
  `source.kind='runtime-context'` 的用户角色快照，文本变化时才重写，compaction
  把快照移出 surface 后下一次装配会重建。标准预设与助手预设统一走这一条路，
  不重复注入。
- **影响**：S2 验收证据从"最新 `system/message`"改为"最新 runtime-context 快照"；
  §4.3、D4、§4.1 表、S2、S3-2、S5-1/5、矩阵、风险 2/4 同步更新。
- **附加发现（S3 验收边界）**：助手 main 会话对继承的全局工具做 `restrict()` 白名单
  （`skill` / `read` / `read_image` / `job_*` / `todo_write` / `ask_user_question` /
  `present` + shell），`requirement` 被过滤；标准预设会话（用户当前 7a4a）的
  `request/header.tools` 含 `requirement`。因此 S3 的"模型调用"验收只在标准预设测试
  会话执行；助手预设只验注入（S2-8）。用户面板入口在两个预设下都可用。
