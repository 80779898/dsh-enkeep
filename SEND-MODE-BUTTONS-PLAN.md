# dsh-enkeep 输入框双发送按钮方案（排队发送 / 插话发送）

> 状态：**实施中（用户二次修订：改为单个互补按钮，放到原生发送按钮旁；已落盘待实施）**
> 适用范围：`C:\dev\dsh-enkeep`（Host `index.js` + Client `client.js` + `cordis.patch.yml`）
> 规则：只写步骤、内容、功能、技术、每步验收与成功标准；**不规划时间**。

---

## 0. 需求与范围

### 0.1 需求

用户反馈：DSH 默认对话追加有两种方式（用户称"插话"和"判断"），当前输入框只有一个按钮，用哪个取决于设置里选了哪个，切换不便。希望在输入框处做成两个按钮或等价的方便方式。

### 0.2 术语澄清（已确认，不再作为未决项）

用户已明确："判断"就是指这两种发送方式里的另一种，不必纠结命名；**需求就是把这两种方式做成两个按钮**。本方案固定按下面的官方术语实现，按钮文案用「排队发送」和「插话发送」。

本机 DSH **0.2.1-rc.2** 源码里只有两种发送模式：

| 官方模式 | 中文文案 | 源码位置 |
|---|---|---|
| `queue` | 排队发送 | `dsh-client-ui-conversation/lib/client.js:16039`、`16084` |
| `steer` | 插话发送 | 同文件 `:16040`、`:16085` |

**没有名为"判断"的模式名**，但用户所指就是这两种发送方式。本方案不再就此追问，按上表两种模式实现两个按钮。

### 0.3 范围边界

- **改**：`C:\dev\dsh-enkeep` 内的 `client.js`、`index.js`（Config）、`cordis.patch.yml`（默认值）、`README.md`（使用说明，可选）。
- **不改**：DSH 宿主源码与任何 `@deepseek-ai/*` 包、`dsh-assistant`、其它插件、profile 手工配置、用户数据。
- **不做**：不提交、不推送、不打包安装、不重启 DSH、不写安装后自动重启逻辑。
- 用户确认方案后才进入实施；实施后按本文件逐条验收。

**勿与现有文档混淆**：`docs/NEW-SESSION-MODE-BUTTONS-PLAN.md` 是「浮动窗口新建对话 `+A`/`+S` 双按钮」（按 preset 新建会话），与本方案的「输入框发送方式双按钮」（queue/steer 提交当前草稿）是**不同需求、不同落点、不同代码路径**，不要互相套用或同时实施。

---

## 1. 已核实的事实（规划依据）

| # | 事实 | 依据 |
|---|---|---|
| F1 | 官方有「繁忙时的发送行为」设置（`busyEnter`），描述明确写着"Cmd/Ctrl+Enter 使用另一行为" | `client.js:16082-16085`（中文 locale） |
| F2 | `resolveSubmitMode(preferred, running, gesture, steeringAvailable)`：普通 Enter 用配置值，加速键取相反值；非运行/不支持 steer 一律 queue | `client.js:15961-15965` |
| F3 | 主按钮只有一个，标签随配置显示，点击调用 `keyboard.submit(primarySubmitMode, 'click')` | `client.js:18948-18962` |
| F4 | 可指定模式的底层 API 是 `keyboard.submit(mode, source)`，定义在 shell（`:15164`），并由 `conversation.composer.bar` 的 `inject` 暴露为 `keyboard` | `client.js:15164`、`19880-19944` |
| F5 | enkeep 已注册 `conversation.composer.dock`（additive list，scope=session），现有 factory 收到标准注入 props：`useSessions`/`sessionId`/`useInput`/`inputActions`，并自带 `inject: () => ({ form })` | `dsh-enkeep/client.js:3430-3445`；官方 `client.js:19916-19919` |
| F6 | **`inputActions.submit()` 硬编码 `queue`**，不能指定 steer | `client.js:14912-14937` |
| F7 | 官方 keymap 在 `accelerated && canSteerQueue` 时直接走 `keyboard.steerQueue()`；否则 `keyboard.submit(互补模式)` | `client.js:18360-18370` |
| F8 | enkeep 的 Config 全部是 volatile 字段，设置页通过 `ctx.configForms.get('enkeep')` 读写；client 用 `window.__ModuleLoader__.load({ id, factory(require) })` + React `require('react')`；样式用幂等 `<style>` + disposer | `dsh-enkeep/index.js:29-58`、`client.js:20-33`、多处 `installXStyle` |
| F9 | enkeep 现有 composer dock 行、快速提示词、常用词按钮均用 `onMouseDown={e => e.preventDefault()}` 保持输入焦点 | `dsh-enkeep/client.js:2816`、`2933`、`2649` |
| F10 | 官方 UI 插件文档推荐 `conversation.composer.dock` 作为输入框附近带分配空间的槽位；要求 React 从浏览器模块表取、资源在 `apply` 内用 `ctx.effect` 注册并返回清理函数 | `~/.dsh/skills/dsh-doc/references/ui-plugin.md:3-13` |

### 未决事实（Step 0 探针解决）

- **U1**：`conversation.composer.dock` 的 factory 是否还能收到父级 `conversation.composer.bar` inject 的 `keyboard` / `hooks.busyEnter`？源码只确认标准注入 4 项（F5），父级 inject 是否合并给 children **未验证**。
- **U2**：运行态（`running` / `steeringAvailable`）从哪个 prop 读取最可靠（候选：`useSessionStatus`、`useSessions` 派生）？未验证。

---

## 2. 总体设计

### 2.1 目标

在输入框下方 enkeep 已有的 composer dock 行内，增加两个可见按钮：

- **[排队发送]** → 以 `queue` 模式提交当前草稿；
- **[插话发送]** → 以 `steer` 模式提交当前草稿。

两者不改变官方「繁忙时的发送行为」设置；官方主按钮、Enter、Ctrl/Cmd+Enter 行为全部保持原样。按钮仅在适度条件下可用（见 2.3）。

**快捷键决策（已定）**：用户指定默认回车 = 插话，故「繁忙时的发送行为」固定设为 `steer`，于是：

| 操作 | 模式 | 依据 |
|---|---|---|
| Enter / 主按钮 | 插话（steer） | `client.js:18246` + `15961-15965` |
| **Ctrl/Cmd + Enter** | **排队（queue）** | 同上，官方唯一的"互补提交"加速键 |
| Shift + Enter | 换行（已占用，不改） | `client.js:18237` |
| Alt+Enter / Ctrl+Shift+Enter | 官方不识别为提交 | `client.js:18236` |

两个按钮的 `title` / `aria-label` 直接标出对应快捷键（「插话发送 Enter」「排队发送 Ctrl/Cmd+Enter」），给键盘用户一条与按钮等效的路径；按钮自身仍走 2.4 的显式 mode 提交，不依赖快捷键。

**调查补充 ① —— 为什么不是别的键**：官方 Enter 命令（`client.js:18235-18247`）逐条判定：`altKey` / `AltGraph` / `ctrl+meta` / `shift+(ctrl|meta)` 一律放行给浏览器；`shiftKey` 交给换行；仅 `ctrlKey` 或 `metaKey` **单独**按下才把 `accelerated=true` 传给 submit。因此 Ctrl/Cmd+Enter 是**唯一**被官方识别的"互补提交"键，Alt+Enter、Ctrl+Shift+Enter、Ctrl+Cmd+Enter 都不触发提交。

**调查补充 ② —— 为什么不注册新快捷键**：本机确有 `@deepseek-ai/dsh-client-shortcuts` 提供 `ctx.shortcuts.register()` / `registerFixed()`（`lib/types/client/index.d.ts:31-32`、`types.d.ts:89-144`），但 `ShortcutCommand.resolve(context)` 只能拿到 DOM 区域（`page`/`editable`/`terminal`）和目标元素，**拿不到某个 session 的 composer shell**，无法可靠地"以 queue 模式提交当前草稿"；要做到得让 enkeep 额外 inject shortcuts 并自行维护 session→shell 映射，复杂度高、收益为零。**结论：不注册新快捷键，沿用官方 Ctrl/Cmd+Enter。**

**调查补充 ③ —— 按钮比快捷键更可靠**：`canSteerQueue` 为真（队列里有消息）时，加速键被官方截获为 `keyboard.steerQueue()`（§2.4），此刻 Ctrl/Cmd+Enter **不再等于"排队当前草稿"**；而路径 A 按钮走显式 `submit('queue')`，不受截获影响。这正是做按钮的核心价值——按钮是快捷键在边界场景下的可靠替代，不是简单重复。

### 2.2 落点选择

**推荐**：把两个按钮**合并进现有 `ComposerDock` 组件**（`client.js:2890-2940` 一带），作为同一行右端的两个小按钮，而不是新注册一个 slot 条目。

理由：

- 已有 dock 行、CSS 宽度对齐、`form` 注入、disposer 都在，复用可避免重复样式和第二个 slot id 冲突；
- 官方 dock 是 additive list，新增条目会多占一行，视觉更拥挤。

若 Step 0 探针发现现有组件结构不便插入，备选为注册新条目 `id: 'enkeep-send-mode'`、`order: 0`（排在现有 `enkeep-composer-dock` 的 `order:-1` 之后）。

### 2.3 按钮状态规则（与官方一致）

| 条件 | 两个按钮 | 依据 |
|---|---|---|
| 草稿为空 / 会话不可用 / 上传中 / 机器忙 | 都禁用 | 对齐官方 `primaryDisabled`（`client.js:18949`） |
| 未在运行 或 会话不支持 steer | 插话按钮禁用；排队按钮按普通规则 | F2、F7 |
| 运行中且支持 steer | 两个都可用；当前配置对应的那个高亮 | F1、F2、F8 |
| **有排队消息（`canSteerQueue` 为真）** | 路径 A：按正常规则；**路径 B：两个按钮都禁用**并提示用官方主按钮（见 2.4 审核修正） | `client.js:18362-18365` |
| 用户点任一按钮 | 用**显式模式**提交，不读写配置 | F4 |

高亮只读 `hooks.busyEnter`（若 U1 不可用则从宿主配置 form 读取同名设置），**不修改**它。

### 2.4 发送实现路径（Step 0 二选一）

| 路径 | 条件 | 做法 | 评价 |
|---|---|---|---|
| **A（首选）** | U1 探针确认 `props.keyboard` 可用 | 直接调用 `props.keyboard.submit('queue'/'steer', 'click')` | 与官方主按钮完全同路径，最稳 |
| **B（备选）** | U1 不可用，但能拿到官方 composer 编辑区 DOM | 派发合成 `keydown` 到 `[data-composer-card] [contenteditable]`，由官方 keymap 走 F7 的互补逻辑。**按钮文案固定（排队/插话），但派发的事件类型必须按当前 `busyEnter` 配置动态映射**（见下方映射表） | 依赖 DOM 与 keymap 细节，较脆弱；需浏览器实测 |
| **C（兜底，不自动采用）** | A/B 都不可行 | 不实施双按钮，改为设置项 + 快捷键提示文案（零风险降级） | 需用户再次确认 |

**路径 B 的事件映射（审核修正）**：合成事件只能产生 `preferred`（普通 Enter）或 `opposite`（加速 Enter）二者之一，所以两个按钮的**事件类型**必须随配置互换，文案保持不变：

**场景已收敛为 `busyEnter = steer`**（默认插话），故映射固定为：

| 当前 `busyEnter` | [排队发送] 按钮派发 | [插话发送] 按钮派发 |
|---|---|---|
| `steer`（本案固定） | 加速 Enter（opposite=queue） | 普通 Enter（preferred=steer） |
| `queue`（仅兼容，非本案场景） | 普通 Enter（preferred=queue） | 加速 Enter（opposite=steer） |

> 审核发现初稿写成"文案按配置动态互换"是错的：文案必须固定，互换的是事件类型，否则用户看到的标签与实际模式会相反。

**路径 B 的硬限制（二次审核补）**：官方 keymap 在 `accelerated && canSteerQueue`（队列里已有消息）时**直接调用 `keyboard.steerQueue()` 并 return**（`client.js:18362-18365`），不会走到 `resolveSubmitMode`。因此上表在"有排队消息"时失效——若此时点"排队发送"且配置为 `steer`，会错误地触发「插话发送全部排队消息」。处理：**路径 B 必须在 `canSteerQueue` 为真时禁用两个按钮**（或引导用户用官方主按钮），不能偷偷退化。路径 A 不受影响，因为它直接传显式 mode。

**禁止**：直接改宿主 `lib/client.js`；绕过 draft/附件流程调用 session append API。

### 2.5 阶段4审查修正 —— 「keyboard 不可达」改用会话服务拿 shell（覆盖 2.4 路径 A）

阶段4逐行审查（读官方 slot 渲染链）发现并实证：**`props.keyboard` / `props.hooks` 在 `conversation.composer.dock` factory 中恒为 undefined**。证据链：

1. `keyboard` 与 `hooks.busyEnter` 是 `conversation.composer.bar` **entry 自己的 inject**（`dsh-client-ui-conversation/lib/client.js:19921-20019`）。
2. `InputBar`（bar entry 组件）渲染子槽时传空 owner props：`renderSlot("conversation.composer.dock", {})`（同文件 `:19164`）。
3. 渲染器 props 组装为 `{...kit, ...entryInject, ...slotInject, ...ownerProps}`（`dsh-client-ui-renderer/lib/client.js:784-790`），**父 inject 不向子槽透传**。
4. enkeep 的 dock entry inject 仅 `() => ({ form })`（`client.js:3489`）。

后果：初版实现 `if (!keyboard) return null`（`client.js:1428`）导致两个按钮**永不渲染**，且因"优雅降级"无报错——功能完全失效，Critical。

**修正后的唯一实现路径（替换 2.4 的路径 A）**：走官方会话服务拿 shell。证据：

- 官方 `queueDockEntry` 用 `ctx.inject(['conversation','sessions','uiConversation'])`，在 slot `inject(sessionId)` 中 `ctx.sessions.scope(sessionId).get('conversation')` 拿到会话级 conversation 服务（`lib/client.js:17196-17224`）。
- `conversation.input.for(actx)` 返回该会话的 shell（`:15739-15745`），shell 有 `submit(mode, source)`（`:15164`），**与官方主按钮同一 API**，接受显式 `queue`/`steer`。
- `conversation` 是 Cordis client ctx 已注册服务名（`:4643 super(ctx,"conversation")`），enkeep 的 client 模块可 `ctx.inject(['conversation','sessions'])` 获取。

**做法**：
1. enkeep client 模块 `inject` 数组新增 `conversation`、`sessions`（与 `slots`、`configForms` 并列）。
2. composer.dock 的 entry `inject(sessionId)` 改为解析 shell 并作为 prop 暴露：`const actx = ctx.sessions.scope(sessionId); const conv = actx?.get('conversation'); const shell = conv?.input?.for(actx); return { form, shell }`。取不到时 `shell` 为 undefined，按钮降级不渲染（与旧降级一致，但本次有源码保证可达）。
3. `ComposerDock` 增加 `shell` prop 并转发给 `SendModeButtons`；`SendModeButtons` 用 `shell.submit(mode, 'click')` 提交，**不再依赖 `props.keyboard`、`props.hooks`**。
4. 高亮 `current`：改用 `conversation.input.for(actx)` 所在会话的 `busyEnter` 不可从 shell 直接读，故**取消只读高亮**（删除 `hooks.busyEnter.getSnapshot()` 读取与 `aria-pressed` 高亮逻辑）——高亮属增强项，取消不影响 queue/steer 核心功能，避免为拿一个展示值扩大改动面。
5. 移除工厂转发中无用的 `keyboard` / `hooks` props。
6. 按钮守卫改为：草稿为空 / phase 非 plain / 会话不可用 → 禁用；非运行态插话按钮禁用（running 仍由 `useSessionStatus` 标准 hook 提供，已确认 `sessionStatus` 是 root 标准 hook，`client-ui-session/lib/client.js:1104-1108`，可达）。

**为何不走路径 B**：用户已要求"快捷键先放一放"；路径 B 依赖合成 keydown + keymap + `canSteerQueue` 边界，脆弱且与用户意图冲突。会话服务路径是官方 queue dock 同款公开 API，最稳且不碰快捷键。

---

## 3. 分步实施、验收与成功标准

### Step 0 · 只读探针（不写任何文件）

**内容**
1. 用**源码静态审查**（本会话已执行）替代运行时探针：追 `conversation.composer.dock` 的 props 组装链，确认 U1（`keyboard`/`hooks` 不可达）与 U2（`useSessionStatus` 可达），并找到替代路径（§2.5 会话服务 shell）。
2. 记录探针结论：走 §2.5 会话服务路径（经源码实证可达）。

**技术/方法**：只读源码检查 + 调用链推演；不改配置、不改代码。原运行时探针（浏览器控制台 `Object.keys(props)`）作为**可选补充**，不作为准入前置——因为源码证据链已足以判定，且浏览器交互需用户参与（属其手动验证范畴，见 Step 4）。

**验收**
- 得到明确结论：`keyboard`/`hooks` 属 bar entry 私有 inject 不向子槽透传（已列证据链）；`sessionStatus` 是 root 标准 hook 可达。
- 找到并实证可达的替代提交路径（§2.5），写明理由。

**成功标准**：U1、U2 不再是未决；选定路径有源码证据支撑。若既无 `keyboard` 也无会话服务路径，才降级 C 并收口（本案已找到会话服务路径，不降级）。

---

### 2.6 用户二次修订 —— 单按钮互补方案（覆盖 2.5 的双按钮落点）

**用户新需求（原话要点）**：按钮不要放输入框下方，要放到**原生发送按钮旁边并排**；并且**只添加一个按钮**支持"另外一个方式"，**判断当前设置里配置的默认发送方式**——这样充分利用原生主按钮、与配置不冲突。

**为什么合理**：官方主按钮的 mode 由 `resolveSubmitMode(busyEnter, running, "enter", steeringAvailable)` 决定（`:18951`），即普通 Enter 跟随配置 `busyEnter`；加速键走互补模式。因此"另一个方式"= 配置的相反模式，正好由官方主按钮之外的**一个**补充按钮承担，既不重复也不改配置。

**配置读取（已实证可达）**：`busyEnter` 存在官方 settings 命名空间 `ui-conversation`（`dsh-client-ui-conversation/lib/client.js:15932-15940`），字段 `busyEnter`，取值 `queue`/`steer`，默认 `queue`。enkeep client 已 inject `configForms`，可用 `ctx.configForms.get('ui-conversation')` 读取并 `subscribe`。

**按钮落点（已实证）**：`conversation.input.right` slot 位于 trailing 区、紧邻原生发送按钮（`lib/client.js:19074-19131`），是 session-scope list slot；enkeep 已有该 slot 的 common-words entry（order 30）。补充按钮作为该 slot 的新 entry（order 31）插入，与发送按钮并排。

**单按钮语义**：

| 配置 `busyEnter` | 原生主按钮（普通 Enter 语义） | 补充按钮（本方案） |
|---|---|---|
| `queue`（默认） | 排队发送 | **插话发送**（`steer`） |
| `steer` | 插话发送 | **排队发送**（`queue`） |

- 补充按钮 mode = `busyEnter === 'steer' ? 'queue' : 'steer'`，标签随配置动态显示（「插话发送」/「排队发送」），**不写配置**。
- 点击调 `shell.submit(补充mode, 'click')`（shell 来源同 §2.5，会话服务 `conversation.input.for(actx)`，已实证可达）。
- 非运行态：`steer` 不可用（官方 `resolveSubmitMode` 在 `!running` 时强制 queue），故当补充按钮为 steer 且会话非 running 时**禁用**；为 queue 时按普通规则（空草稿/上传中禁用）。
- 配置变化时按钮标签/mode 实时更新（订阅 configForms）。

**相对 2.5 的简化**：移除 composer dock 的双按钮（`SendModeButtons` 两个按钮、`ComposerDock` 的 sendModes 渲染、dock CSS）；保留 `showSendModeButtons` 开关，改为控制这个单按钮的显隐。`useSessionStatus`（running）改从 input.right 的 props 取（标准 hook，已实证可达）。

**验收**：配置 queue → 出现「插话发送」按钮，点击产生 steer；配置 steer → 出现「排队发送」按钮，点击产生 queue；原生主按钮行为不变；非运行态 steer 按钮禁用；开关可隐藏；无 dock 残留。

---

### 2.7 阶段4审核修正（单按钮实施后的复查）

单按钮实施后按 code-review 标准复查，发现 1 处 Important + 2 处 Minor，登记为钉死任务，逐条修复：

| 编号 | 级别 | 问题 | 修复 | 验收 |
|---|---|---|---|---|
| R1 | Important | 设置页文案仍是「显示排队发送 / 插话发送双按钮（输入框下方）」，与单按钮+发送按钮旁不符 | 改为「在发送按钮旁显示互补发送按钮（插话/排队）」 | 设置页显示新文案，语义与实现一致 |
| R2 | Minor | `AlternateSendButton` 只用 `running` 判 steer 可用性，未检查 `steeringAvailable`（官方还看 `subagent === null || subagent.address.mode === 'continuable'`，`:18827`） | 从 `useSession` 取 subagent 派生 `steeringAvailable`，steer 按钮在其为 false 时禁用 | subagent 非 continuable 会话里，mode=steer 的按钮禁用 |
| R3 | Minor | apply 时 `ctx.configForms.get('ui-conversation')` 若早于官方模块注册，mode 固定 queue | 保持现状：`AlternateSendSlot` 已订阅 convForm 实时更新 + 默认 queue 兜底，加载顺序风险由订阅消除，不改代码 | 配置变化后按钮实时更新（Step 4 用例已覆盖） |

R1/R2 为本次修复范围（局部实现，不扩大）；R3 判定为无需改动（已有兜底），记录理由不删。

---

### 2.8 用户三次修订 —— 按钮贴着原生发送按钮、仿照其样式

**用户新需求（原话要点）**：按钮要贴着默认发送按钮；仿照默认发送按钮写一个；现在两个按钮之间隔着 model selector。

**问题证据**：`InputBar` DOM（`lib/client.js:19074-19131`）——
- `.trailing`（flex, gap:12px）含：`.standardControls` → `[input.right slot][input.model slot]`、`.activity`、stop 按钮、primary 发送按钮（`.primary`）。
- 我的按钮在 `input.right`，model selector 在 `input.model`，二者是 `.standardControls` 的直接 flex 子项（slot wrapper `display:contents`，renderer `:1116`），所以中间隔着 model selector。
- primary 在 `.trailing` 更后面，**跨 DOM 层级**，`order` 无法跨越 `.standardControls` 边界。

**方案**：保留按钮渲染在 `input.right`（session props 可达），但用 CSS `position:absolute` 把它定位到 composer row 右下角、紧贴 primary 左侧；样式仿照 `.primary`：
- 蓝圆按钮：`width:34px;height:34px;border-radius:999px;background:var(--dsw-alias-button-info-fill);color:#fff;transform:translateY(-2px)`，hover 用 `--dsw-alias-button-info-hover`，disabled `opacity:.4`。
- 改用图标（inline SVG，16x16，viewBox 0 0 16 16，fill=currentColor），仿原生按钮；用 `title` 承载「插话发送」/「排队发送」文案。
- 定位：相对 `.row`（`container-type:inline-size` 建立 containing block，`:18703` CSS）。primary 距 row 右边缘约 8px（row padding-right）+ 34px（自身宽），留 6px 间隙 → `right:48px`；当官方 stop 按钮出现时（其宽 34px + gap 12px）左移 → `right:94px`；垂直用 `bottom:6px` 配合 `translateY(-2px)` 与 primary 对齐。
- 仅用主题变量与相对定位，不引入固定像素宽度写入 DOM。

**落点不变**：仍注册在 `conversation.input.right`（order 31，list slot，session props 齐全）。CSS 只改视觉位置。

**验收**：按钮视觉紧贴 primary 左侧、中间无 model selector；蓝圆图标样式与 primary 一致；点击仍提交互补 mode；model selector 位置不受影响；开关/禁用态沿用。

**风险与降级**：绝对定位偏移量依赖官方 row padding(8px)/primary 宽(34px)/gap(12px)，若官方改这些值需同步；相对 `.row` 定位稳定（container-type 建立 containing block）。

### 2.9 code-review 修复 —— shift 触发条件

§2.8 实施后 code-review 发现 Important：`data-enkeep-send-shift` 原用 `running && steeringAvailable` 判断，但 stop 按钮的实际渲染条件是官方 `interruptible = running && continuable`（`:18950`/`:19089`），其中 `continuable = subagent?.address.mode === "continuable"`（`:18818`）——主会话 `subagent=null` 时 `continuable=false`，即**主会话不渲染 stop 按钮**。用 `steeringAvailable` 会让主会话运行态错误左移到 `right:94px`，破坏"贴着 primary"的核心需求。

**修复**：新增 `continuable = !!(subagent && subagent.address && subagent.address.mode === 'continuable')`（对齐官方取值），shift 改用 `running && continuable`。`steeringAvailable` 仅保留用于 steer 禁用判断，职责分离。

**验收**：主会话运行态 → shift=0 → `right:48px` 贴 primary；subagent continuable 运行态 → shift=1 → `right:94px` 贴 stop；非 continuable → shift=0。文档 §2.8 的参照/偏移同步修正。

---

### 2.10 用户四次反馈 —— 按钮遮挡模型选择组件

**用户反馈**：按钮遮挡了模型选择组件（trigger）本身。

**根因**：按钮 `position:absolute; right:48px` 浮在 row 右下角，占据 row 右边缘往左 48~82px；而 model selector（在 `.standardControls` 的 `[data-slot="conversation.input.model"]`）右端延伸到此区域（窄屏/长模型名时尤其明显），被按钮盖住。下拉菜单本身是 `z-index:1100` 的 portal，不受影响（上次误判为下拉，实为 trigger）。

**方案**：给 model selector 的 root（`[data-slot="conversation.input.model"]` 的直接子元素 `.root`）加 `margin-right`，把 trigger 右端左移，腾出按钮宽度。用 `!important` 覆盖 CSS module 同级特异性。仅当按钮存在时生效（用 `:has()` 关联，避免按钮隐藏时留白）。

**验收**：model trigger 右端不再被按钮覆盖；下拉仍可正常打开且不被遮挡；按钮仍贴着 primary；关闭开关（按钮消失）后 model 布局恢复原状。

**风险**：`:has()` 需较新浏览器（DSH Web 基于 Chromium，支持）；若不支持则退化为基础 `margin-right`（始终留白）。偏移量仍依赖官方常量。

---

### Step 1 · 功能开关配置（Host + patch）

**内容**
1. `index.js` 的 `Config` 新增 `showSendModeButtons: Schema.boolean().default(true).volatile()`，并加入 `loader/volatile-update` 日志（与现有字段同风格）。
2. `cordis.patch.yml` 的 `enkeep.config` 增加 `showSendModeButtons: true`。
3. `client.js` 的 EnkeepSettings（`:3026` 一带）新增一个 checkbox「显示双发送按钮」，走 `form.set('showSendModeButtons', ...)`。
4. 使用说明写入 `README.md`（可选，但建议）。

**技术**：Schemastery volatile 字段；Client configForms；与现有 `showCommonWords` 开关同构。

**验收**
- Host 启动日志能看到新字段；设置页 checkbox 可勾选/取消并即时生效（无需重启宿主）。
- 关闭开关后按钮消失，重新打开后恢复；刷新页面后状态保持（Host 配置为准）。
- `cordis.patch.yml` 只加一个键，未改动其它键（patch 是整行替换，重述了原有全部键）。

**成功标准**：开关可双向切换、即时生效、可回退；无新增非 volatile 配置。

---

### Step 2 · 双按钮组件与发送路径

**内容**

按 §2.6 单按钮互补方案实现（覆盖 §2.5 的双按钮落点）：

1. 新增 `AlternateSendButton` 组件，注册到 `conversation.input.right` slot（order 31，与常用词按钮同 slot、紧邻原生发送按钮）：
   - `busyEnter`：由 `ctx.configForms.get('ui-conversation')` 读取（inject configForms 已有），`form.subscribe` 实时更新；`mode = busyEnter === 'steer' ? 'queue' : 'steer'`，标签为「排队发送」/「插话发送」。
   - `shell`：由该 slot entry 的 `inject(sessionId)` 经 `ctx.sessions.scope(id).get('conversation').input.for(actx)` 解析（§2.5 同款，官方可达 API）。
   - 状态：`useInput` 拿 draft/phase/attachmentIds；`useSessionStatus` 派生 running。
   - 点击：`shell.submit(mode, 'click')`，不写配置、不改草稿。
2. 禁用规则：空草稿/上传中/phase 非 plain → 禁用；mode 为 steer 且非 running → 禁用（官方 `!running` 强制 queue，steer 不可用）。
3. 交互细节：`onMouseDown={e.preventDefault()}` 保焦点；`type="button"`、`data-enkeep-send-mode`、`aria-label`、原生 `disabled`。
4. **移除** composer dock 的 `SendModeButtons` 双按钮、`ComposerDock` 的 sendModes 渲染与转发；保留 `showSendModeButtons` 开关，改控这个单按钮的显隐。
5. 注册与清理：在 `ctx.effect` 内注册 slot entry，返回 disposer，与现有 common-words effect 同构，避免 HMR 重复注册。

**技术**：React（浏览器模块表）、官方会话服务 shell 显式 mode 提交、Cordis `ctx.inject(['conversation','sessions','configForms'])`；全部逻辑在组件内，无模块顶层副作用。

**文案语言（审核补）**：沿用 enkeep 现有硬编码中文风格，不引入 locale 资源（有意决策，非遗漏）。

**验收**
- 配置 `queue`（默认）→ 出现「插话发送」按钮；点它 → 消息以 steer 注入当前 turn。
- 配置 `steer` → 出现「排队发送」按钮；点它 → 消息以 queue 入队。
- 切换官方设置里的"繁忙时发送行为"后，按钮标签与模式实时随之变化。
- 原生主按钮、Enter、Ctrl/Cmd+Enter 行为不变；设置页值不被按钮修改。
- 非运行态：mode 为 steer 时按钮禁用；mode 为 queue 时空草稿禁用。
- 连续快速点击不重复提交（phase 非 plain 时禁用）。
- 输入框下方 dock 行不再有 enkeep 的双按钮残留。

**成功标准**：单按钮按配置为原生主按钮提供互补模式，点击产生正确 queue/steer，对官方行为零回归。

---

### Step 3 · 样式与主题

**内容**

1. 复用现有 `CURRENT_CSS` 里的 `[data-enkeep-send-mode]` 样式（原双按钮样式），作用域已限定该属性，单按钮继续使用；按钮在 `conversation.input.right` 内与常用词按钮并排。
2. 样式与原生发送按钮协调：小尺寸、圆角、主题变量（`--dsw-alias-*`），不新增固定像素宽度、不改官方 dock/stats 行。
3. 移除 composer dock 专用的 `[data-enkeep-send-modes]` 容器样式（单按钮不再用该容器）。
4. 幂等 `<style>` + disposer 沿用 `installCurrentStyle`，组件卸载后无残留 DOM。

**技术**：与现有 `installCurrentStyle` / `installWordsStyle` 同模式；不读取其它插件的 DOM/样式。

**验收**
- 亮/暗主题下按钮颜色、边框、hover 态与原生按钮一致。
- 宽屏/窄屏、侧栏展开/收起时按钮不溢出、不遮挡官方 stats 行。
- HMR 卸载/重新组合后 `<style>` 无重复、无残留。

**成功标准**：视觉与布局无回归；dispose 可验证。

---

### Step 4 · 浏览器实测与回归

**内容**

1. 前端刷新（client.js 改动**刷新页面即可**，不重启宿主；若改了 Config/patch 则需要重新组合插件或重启宿主 —— **这两者都必须由用户显式确认后执行，助手不得自动执行**，遵守既有红线"安装后不要自动重启，要等待我来"）。
2. 覆盖用例：
   - 默认配置（queue）：出现「插话发送」按钮；空闲禁用、运行中点它产生 steer；
   - 切配置到 steer：按钮变「排队发送」，点它产生 queue；
   - 有附件/上传中：按钮禁用；
   - 设置开关关闭/打开（showSendModeButtons）；
   - 官方主按钮 + Enter + Ctrl/Cmd+Enter 各一次，确认未被改变；
   - 按钮与原生发送按钮并排、与常用词按钮同排共存，输入框下方无残留双按钮。
3. 检查浏览器控制台无报错、无重复 slot 注册告警。

**验收**：逐用例记录实际现象；与官方行为对照。

**成功标准**：所有用例通过，控制台干净；未验证项必须显式列出，不得默认通过。

---

### Step 5 · 全面检查与收口

**内容**

1. 改动范围核对：`git status` / `git diff --stat` 只含 plan 允许的文件。
2. 逐行复查：漏项、误改、误删、重复、多余、逻辑问题（含 Step 0 选定路径的正确性）。
3. 给出显式审核结论（通过 / 不通过 / 修复后通过 + 理由 + 未决项 + 未覆盖范围）。
4. 确认未提交、未推送、未打包安装、未重启。

**验收**：审核结论明确；工作树只有预期改动。

**成功标准**：D1–D7（改动本身核查）全部核实通过，无未解决的 Critical/Important。

---

## 4. 功能与技术汇总

| 项 | 内容 |
|---|---|
| 功能 | 原生发送按钮旁**一个**互补按钮：配置为 queue 时显示「插话发送」、配置为 steer 时显示「排队发送」；点击提交相反模式；可按开关隐藏；官方设置与快捷键不变 |
| 技术 | Schemastery volatile Config；Client `window.__ModuleLoader__` + React；`conversation.input.right` additive slot（与原生发送按钮并排）；`ctx.configForms.get('ui-conversation')` 读 busyEnter；`ctx.sessions.scope(id).get('conversation').input.for(actx).submit(mode, 'click')`（官方 queue dock 同款 shell API）；幂等 style + disposer；`onMouseDown.preventDefault()` 保焦点 |
| 不采用 | 改宿主源码；`inputActions.submit()`（只能 queue）；绕过 draft 直接 append |
| 依赖 | 仅现有 enkeep bundle 与官方已挂载服务；无新 npm 依赖 |

---

## 5. 风险与未决项

| 项 | 说明 | 处理 |
|---|---|---|
| ~~U1：`keyboard` prop 是否可达~~ | 已实证**不可达**：属 bar entry 私有 inject 不向子槽透传（§2.5 证据链） | 已改走会话服务 shell（§2.5），不再依赖 keyboard |
| ~~U2：running 状态来源~~ | 已实证：`sessionStatus` 是 root 标准 hook，`useSessionStatus` 可达（§2.5 第6点） | 已定，用 `useSessionStatus` 派生 running |
| ~~路径 B 脆弱性~~ | 合成事件路径不再采用 | 已删除 |
| `canSteerQueue` 边界 | 队列有消息时加速键被 `steerQueue()` 截获 | §2.5 路径调显式 `submit(mode)`，不经 keymap，不受截获影响；按钮无此边界问题 |
| 快捷键占用 | Shift+Enter 是换行、Alt/Ctrl+Shift 不识别 | 已定：排队用 Ctrl/Cmd+Enter（官方唯一互补提交键），不新造键 |
| HMR 安全 | 新增 slot 条目/style 必须随 fiber dispose 清理 | Step 3 验收 |
| 术语"判断" | ~~本机无此模式名~~ | **已由用户确认：就是指这两种方式，固定按 queue/steer 做两个按钮，不再追问** |

---

## 6. 成功标准（整体）

1. 两个按钮能让用户**不改设置**就分别使用 queue 与 steer。
2. 官方主按钮、Enter、Ctrl/Cmd+Enter、设置页行为**零回归**。
3. enkeep 现有 UI（dock 行、快捷提示词、常用词、活动条、设置页）**零回归**。
4. 全部改动可开关、可卸载、可回退；无宿主源码改动。
5. 全量实测逐项有显式结论；未验证项如实声明。

---

## 7. 明确不做

- 不规划时间。
- 不在本方案中改任何代码、配置、profile。
- 不提交、推送、打包、安装、重启。
- 不改 `dsh-assistant`、不改 DSH 宿主、不改其它插件。
- 不把"判断"当作模式名写进代码或文案；按钮文案只用官方的「排队发送」「插话发送」。
