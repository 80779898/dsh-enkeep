# 会话要求清单：双域 + 工具栏入口 实施计划

> **历史方案（已取代）**：要求注入已在 `docs/REQUIREMENTS-SECTION-MIGRATION-PLAN.md` 中迁移为 `systemPrompt.section`；本文件保留当时的 context 设计记录，不再作为当前实现依据。

> 设计依据：`docs/REQUIREMENTS-SCOPES-PLAN.md`（入口 A：输入框右侧按钮 + 全宽浮层 + 全局/当前对话两页签）。
> 本文件只规划**步骤、内容、技术与验收标准**，不含时间估算。
> 实施门禁：**2026-12-10 20:29 已按用户明确指令安装到 web profile**；安装前已做备份；未自行重载/重启，未修改任何运行配置（安装后配置哈希不变）。用户手动重启后再执行 Step 9 的安装态验收与数据迁移。
> 安装与端到端验证只在用户明确说「安装」后执行；本次安装已获授权，但**重启由用户手动完成**，不自行重载。
> 实施状态：Step 1–8 已完成（代码/文档在仓库，离线验收通过）；Step 9 已完成安装，待手动重启后做安装态验收与迁移。

## 0. 基线与约束

- 基线提交：`449ac70`（方案决定已记录）；设计文档同目录。
- 现有数据：4 条会话要求（`enkeep-requirements` 投影 + `enkeep/requirements-*` 事件）保持不变；全局域为空起步。
- 技术栈：Host = Node ESM（`node:fs` / `node:fs/promises` / `node:path`，无新增依赖）；Client = React（`h`）+ DSH slots + CSS 变量；不引入 npm 包。
- 不改：`profiles/web/cordis.patch.yml`、运行中的 `dsh web`、会话事件格式（会话域事件名与字段不变）。
- 回滚：全局域是纯增量；入口改造可整体回退到 dock 注册（旧代码在 git 历史里）。

## 1. 目标结构

### 1.1 文件清单

| 文件 | 变更 |
|---|---|
| `requirements.js` | 扩展：全局存储、全局路由、注入合并、工具 `scope`、`createId` 前缀 |
| `index.js` | 传 `homeDir` 给 `installRequirements`；新增 `showRequirements` 配置（volatile，默认 true） |
| `client.js` | 新增 `RequirementsButton` + 浮层面板；删除 `RequirementsDock` 的 dock 注册与旧 CSS |
| `docs/*` | DETAIL / PROGRESS / PLAN 同步 |
| `package.json` | 若新增独立模块则加入 `files`；本计划不新增文件 |

### 1.2 数据格式

- 全局文件 `$DSH_HOME/dsh-enkeep-requirements.json`：
  ```json
  { "version": 1, "rev": 1, "updatedAt": 1796900000000,
    "items": [ { "id": "g-...", "text": "...", "createdAt": 1796900000000 } ] }
  ```
- 会话事件：`enkeep/requirements-add|update|remove`，字段不变（`{id, text, createdAt}` / `{id}`）。
- 全局 id 前缀 `g-`；会话沿用 `r-`。跨域 id 视为 not found。

### 1.3 注入格式（单 context，order 900）

```text
## Requirements (persistent)

Global (all conversations):
1. [g-...] ...

This conversation:
1. [r-...] ...
```

- 优先级：**最新用户消息 > 当前对话 > 全局**；同归一化文本去重，当前对话优先。
- 两域都空 → `''`（不产生段）。
- 子代理：全局 + 根会话要求（沿用 `rootSessionOf`）。

### 1.4 工具 `requirement`

- 参数增加 `scope: 'session' | 'global'`（默认 `session`）。
- `list` 无 scope 返回两域（每条带 `scope`）；有 scope 只返回该域。
- 全局域仅根会话可改；子代理改全局 → 可读错误。
- 输出 schema 增加 `scope`，计数分域；上限仍为 20/200/2000 每域、body 32KB。

## 2. 实施步骤

### Step 1：全局存储核心（Host）

**内容**
- `createGlobalStore({ homeDir, logger })`：
  - 同步 `load()`：`readFileSync` 读取并 `normalizeGlobalState`；文件缺失/损坏 → `{items:[]}` + 一次 warn，绝不抛；
  - 异步 `apply(change)`：用现有 `validateChange(state, change)` 校验（复用上限/去重），生成 `g-` id；
  - 写：tmp + `rename` 原子写，`mkdir -p`，单 promise 链串行；写后 `rev+1`、`updatedAt` 更新；
  - `getItems()` 返回内存快照供注入同步读取。
- 纯函数：`normalizeGlobalState`、`withGlobalItem`/`removeGlobalItem`（或直接复用 `validateChange` + `fold`）。
- 不接路由、不接工具。

**产出**
- `requirements.js` 内新增导出（`createGlobalStore` 或等价）；无新依赖。
- 临时离线测试脚本（`.tmp-*`，验证后删除，不提交）。

**验收**
1. `node --check requirements.js` 通过。
2. 单测覆盖：空文件/损坏 JSON/错误结构 → 空清单且不抛；add 合法/超 200 字/超 20 条/重复文本；update 替换与不存在 id；remove 删除与不存在 id；rev 单调递增。
3. 写失败（模拟目录不可写或 rename 失败）不破坏旧文件，错误向上抛出。
4. 写入后重新 `load()` 得到同一清单（可回放）。

**成功标准**：以上全过；纯函数无副作用；旧览（会话）代码未改。

### Step 2：全局 HTTP 路由（Host）

**内容**
- `GET /dsh-enkeep-requirements/global`：header 守卫、返回 `{ok, items, count, rev}`。
- `POST /dsh-enkeep-requirements/global/apply`：header 守卫、body ≤32KB、JSON 校验、`action` 枚举、复用 `validateChange`；成功 `200`，错误沿用 `400/403/405/409/413`。
- 写成功后更新内存快照；路由与工具共用同一 store 实例（由 `installRequirements` 创建并下发）。
- 会话路由 `/state`、`/apply` 保持不变。

**产出**
- `installRequirementsData` 拆出 `installRequirementsGlobalData`（或等价分组），注册投影/会话路由/全局路由。
- 路由处理函数与 `validateChange` 复用，不复制校验逻辑。

**验收**
1. 未装运行态时用离线单测直接调 `store.apply`；安装后（Step 9）再跑 HTTP 矩阵。
2. 矩阵：缺头 403；坏 JSON 400；未知 action 400；缺 text 400；重复 200+`duplicate:true` 且不写；超过 20 条 409；单条 >200 字 409；总量 >2000 字 409；body >32KB 413；正常 200 且 `GET` 一致。
3. 会话路由未受影响（旧测试用例回归）。

**成功标准**：矩阵全过；全局路由无 sessionId 依赖；错误可读。

### Step 3：注入合并（Host）

**内容**
- `renderRequirements(globalItems, sessionItems)` 改为两段渲染；标题改为 `## Requirements (persistent)`（同步更新文档与验收断言）。
- 去重：归一化文本相同 → 跳过全局项（会话项保留）；空两域返回 `''`。
- `installRequirementsContext` 的 `text()`：`agent → rootSession → session state`，再取 store 快照；纯同步。
- 包裹语更新优先级说明。

**产出**
- 纯函数 `renderRequirements(...)`；旧的单域调用改为双域。

**验收**
1. 离线单测：global-only / session-only / both / both-empty / 重复文本 / 特殊字符（`{{}}`、反引号、`#`、emoji）/ 优先级文案。
2. 两域合计 ≤4000 字（每域 2000）。
3. 上下文注册仍 `order:900`、`interpolate:false`、`required:true`；无 agent 返回 `''`。

**成功标准**：输出与设计文档 1.3 一致；无空段；无异常。

### Step 4：工具 `requirement` 支持 scope（Host）

**内容**
- 参数 schema 增加 `scope`（enum，默认 session）。
- execute：`session` 走原逻辑（写根会话）；`global` 调 store（仅根会话；子代理返回错误）。
- `list`：两域合并返回，每条带 `scope`；`count` 分域（`globalCount`/`sessionCount`）。
- 输出 schema 增加 `scope`、计数；`render` 文本对应。
- 工具描述补充两域用途与优先级。

**产出**
- `installRequirementsTool` 更新；`TOOL_DESCRIPTION` 更新。

**验收**
1. `node --check`；不安装时用离线单测校验 `validateChange` 的域内行为。
2. 安装后（Step 9）模型调用：`add scope:global`、`add scope:session`、`list`、`update`、`remove`；子代理改全局返回错误；上限/重复错误可读。
3. 输出严格符合 schema（`additionalProperties:false`）。

**成功标准**：工具行为与设计 1.4 一致；无跨域写。

### Step 5：Client 入口与浮层面板

**内容**
- 新增 `RequirementsButton`（`conversation.input.right`，order 29，28px）：
  - `要求` + 总数徽标；tooltip `全局 G / 当前 S`；`aria-haspopup="dialog"`、`aria-expanded`；`onMouseDown preventDefault`。
- 浮层 `RequirementsPanel`（沿用常用词几何）：
  - `position:fixed`，`left/width` = composer 卡片，`bottom = innerHeight - card.top + 8`，`max-height: min(500px, 100vh - 120px)`，`z-index:40`；`role="dialog"`，打开时焦点进入面板；关闭不强制回焦（避免抢走用户点外部按钮的焦点）。
  - 页签：`全局 G` / `当前对话 S`（`role="tab"` + `aria-selected`）；列表行（编辑/删除 hover）、添加行、空态、3s 错误提示；Esc/外点关闭；写操作不做乐观更新。
  - 全局数据：打开时 `GET /global`；写后回读；`BroadcastChannel('enkeep-requirements')` 通知其它标签重拉；加载/失败态（旧宿主 404 → 全局页签禁用并提示）。
  - 会话数据：`useProjection('enkeep-requirements')`。
- 配置开关：`showRequirements`（默认 true），客户端按 `form` 快照条件注册（与 `showCommonWords` 同模式）。
- 样式：新增 `.ekeep-req-*`，视觉与 `.ekeep-w-*` 对齐；不新增全局 CSS 污染。

**产出**
- `client.js` 组件 + 样式 + 注册；删除 `RequirementsDock` 的 dock 注册与旧样式/`localStorage` 使用（保留 key 不影响）。

**验收**
1. 离线：`node --check client.js`。
2. 安装后（Step 9）DOM 断言：按钮 28px、与常用词同排、无 dock 要求行；浮层宽度=卡片、贴输入框上方；两页签计数；增删改；重复/满额错误；编辑预填/Enter/Esc；空态；Esc/外点关闭；刷新后会话要求仍在、全局重开可见；两标签页写全局后另一页可见；深浅色可读；与上一条指令条不重叠；console 0 error。
3. `showRequirements=false` 时按钮消失（面板不可达），改回 true 恢复。

**成功标准**：所有 DOM 断言通过；无 console/pageerror；交互不干扰输入框。

### Step 6：移除旧入口与清理

**内容**
- 删除 `conversation.input.dock` 的 `enkeep-requirements` 注册（order 210）与 `REQUIREMENTS_CSS` 中 dock 条样式。
- 移除 `localStorage('enkeep.requirements.expanded')` 的读写（保留无害，但不再使用）。
- 确认「上一条指令」条（order 200）不受影响。

**验收**
1. DOM 中不存在 `[data-enkeep-requirements]` 的独立行；last-prompt 条仍在。
2. 旧 CSS 选择器不残留（grep）。
3. 卸载/重载后无残留 slot 注册（安装后验证）。

**成功标准**：输入框上方只剩 last-prompt 条；无重复入口。

### Step 7：文档更新与提交

**内容**
- `docs/DETAIL.md`：入口改为工具栏按钮 + 双域；更新 order/交互/上限/注入格式。
- `docs/REQUIREMENTS-SCOPES-PLAN.md`：把实施状态、偏差记录进 §8/§9 或新增修订。
- `docs/IMPLEMENTATION-PROGRESS.md`：新增本修订记录（实现、验收、安装状态）。
- `docs/REQUIREMENTS-PLAN.md`：如与新方案冲突（旧条目/旧标题）加注指向新方案。

**验收**
1. 文档间无矛盾（入口、order、事件名、路由、注入标题、上限）。
2. `git status` 干净；提交信息准确；推送 `origin/main`。
3. 未安装、未重载、未改运行配置（可用 `git diff` 与只读哈希证明）。

**成功标准**：文档与代码一致；HEAD=origin。

### Step 8：离线验证与代码审查（不安装）

**内容**
- `node --check requirements.js client.js index.js`。
- 临时离线单测脚本：Step 1/3/4 的纯函数与 store；跑完删除。
- 自查 D1–D7（遗漏/误改/误删/重复/合理性/逻辑/可读），给出显式结论。
- 检查 `git diff` 仅涉及预期文件；无调试代码、无临时文件、无密钥。

**验收**
1. 全部语法检查通过；单测全过。
2. 审查清单逐项结论；无 Critical/Important 未决。
3. 工作区干净，无 `.tmp-*` 残留。

**成功标准**：**离线验收通过**，代码可进入安装态验收（等待批准）。

### Step 9：安装态验收 + 数据迁移（需用户明确批准）

**前提**：用户明确说「安装」；先给出备份与回滚方案。

**内容**
1. 备份：profile 配置、`package.json`、`pnpm-lock.yaml`、旧 `node_modules/dsh-enkeep` 复制到 `~/.dsh/profiles/web/.backups/<时间戳>/`；记录配置与安装副本哈希；旧 tarball 保留（`profiles/web/vendor/dsh-enkeep-0.1.0.tgz`）。
2. `npm pack` → `vendor/` → `dsh plugin --profile web add file:...`；**安装后不自行重载/重启**，只告知用户手动重启。
3. 校验安装副本哈希；重启后 `GET` 路由 200（重启前旧构建为 404，属预期）。
4. 用测试会话（非用户当前会话）跑 S1–S5 安装态验收；DOM 断言列表；注入快照检查。
5. 迁移现有 4 条（按设计 §4.7）：写全局 → 读回 → 删会话副本 → 双方复核。
6. 确认用户当前会话数据未被写入测试要求；运行配置未改。

**验收**
1. 安装副本三个文件 SHA256 与源码一致。
2. S1 路由矩阵、S2 注入、S3 工具、S4 DOM、S5 生命周期全过（用测试会话）。
3. 迁移后：全局 4、当前 0；任意会话注入含全局段；会话副本删除后无残留。
4. 用户当前会话（7a4a）无测试数据；profile 配置哈希不变（安装前记录 vs 安装后）。
5. 回滚演练：用 `.bak` tgz 可恢复旧版本（仅演练步骤，不实际执行除非用户要求）。

**成功标准**：全部通过；用户确认界面符合预期；失败可一键回滚。

**安装记录（2026-12-10 20:29）**
- 备份：`~/.dsh/profiles/web/.backups/20261210-202859/`（`cordis.patch.yml`、`package.json`、`pnpm-lock.yaml`、旧 `dsh-enkeep/`）；配置备份哈希与安装前一致 `33ABD327…4238C`。
- tarball：`vendor/dsh-enkeep-0.1.0.tgz`（455,568 B，SHA256 `36442062…CEAF0`）。
- 安装命令：`dsh plugin --profile web add file:C:/dev/dsh-enkeep/vendor/dsh-enkeep-0.1.0.tgz`；pnpm 完成，19 个直接依赖均在。
- 安装副本哈希与源码一致：`requirements.js 8854EAB4…`、`client.js 08AEC505…`、`index.js 9CEC67E8…`。
- 配置哈希安装后仍为 `33ABD327…4238C`（未改）；`dsh --profile web --dump-config` exit 0。
- 运行中的 web（PID 11520，08:54 启动）仍是旧构建：`/dsh-enkeep-requirements/global` 返回 404、旧 `/state` 返回 200；**未重启**，等待用户手动重启。
- 回滚：停 web 后把备份 `dsh-enkeep/` 复制回 `node_modules/dsh-enkeep`，或 `dsh plugin --profile web add file:C:/Users/mason/.dsh/profiles/web/vendor/dsh-enkeep-0.1.0.tgz`（旧包 SHA256 `CBC16B01…4D2B`）；配置无需回滚（哈希未变）。

**重新打包安装（2026-12-10 23:01）**
- 目的：用新路径绕开 pnpm `file:` 同 specifier 不重建的问题；版本仍 0.1.0。
- 新包：`vendor/install-20261210-230108/dsh-enkeep-0.1.0.tgz`（458,835 B，SHA256 `0B2BDCB1…72F2D`），内容与仓库 `4d9f349` 一致。
- 安装副本五个文件与仓库哈希一致；配置仍 12,268 B / `33ABD327…4238C`；web PID 31308 未重启，`/global` 200。
- 备份：`~/.dsh/profiles/web/.backups/20261210-230108/`；旧包保留在 `profiles/web/vendor/dsh-enkeep-0.1.0.tgz` 供回滚。

## 3. 验收矩阵（总表）

| 步骤 | 关键验收 | 证据 |
|---|---|---|
| S1 全局存储 | 单测全过、损坏降级、原子写、rev | 临时测试输出 |
| S2 全局路由 | HTTP 矩阵、header 守卫、上限 | 路由响应 + 文件 |
| S3 注入 | 四场景文本、去重、优先级、特殊字符 | 快照/单测 |
| S4 工具 | scope 行为、子代理拒绝、schema | `tool/call`/`tool/result` |
| S5 面板 | DOM 断言全过、双标签同步、深浅色 | Playwright |
| S6 清理 | 无 dock 行、无残留 CSS | DOM + grep |
| S7 文档 | 一致、已提交推送 | git |
| S8 离线 | 语法/单测/审查通过 | 命令输出 |
| S9 安装态 | 哈希、S1–S5 重跑、迁移、配置未动 | 哈希 + DOM + 快照 |

## 4. 风险与应对

1. **全局写并发**：多标签同时写以最后一次为准；可后续加 rev 冲突重试（v1 接受）。
2. **浮层定位**：窗口缩放/右栏开合需重算（沿用常用词 resize 监听）；极窄窗口受 composer 卡片宽度约束。
3. **注入缓存**：启动同步读；写后先落盘再更新缓存；异常时下次路由读文件纠正。
4. **旧客户端兼容**：会话路由/事件不变；旧客户端只显示会话域；新宿主全局注入对旧客户端无影响。
5. **安装风险**：此前发生过误删 profile 配置；本轮严格不碰配置，安装只用插件管理器与 tarball，并先备份。

## 5. 自审记录

- [x] 每步都有「内容 / 产出 / 验收 / 成功标准」四段。
- [x] 注入同步性、双域上限、去重与优先级明确。
- [x] 子代理/助手预设/压缩/fork/多标签/旧客户端 都有行为定义。
- [x] 安装与迁移显式 gated；未承诺时间。
- [x] 无新依赖；文件清单完整。
- [ ] 待用户一句「开始」进入 Step 1（仍在仓库内）。

## 6. 执行清单（勾选用）

- [x] Step 1 全局存储核心 + 单测（14 项离线检查通过）
- [x] Step 2 全局路由 + 矩阵（代码完成；离线矩阵已过，安装态 HTTP 待 Step 9）
- [x] Step 3 注入合并 + 单测（global-only / session-only / both / 去重 / 特殊字符通过）
- [x] Step 4 工具 scope + 单测（代码与 schema 完成；模型调用待 Step 9）
- [x] Step 5 按钮 + 浮层 + 配置开关（代码完成；DOM 断言待 Step 9）
- [x] Step 6 移除旧入口（grep/DOM 静态检查：无 dock 注册与旧选择器）
- [x] Step 7 文档 + 提交
- [x] Step 8 离线验证 + 审查
- [ ] Step 9 安装态验收 + 迁移（需批准）

## 7. 实施记录（与计划的偏差）

1. 添加要求使用**常驻输入行**（不是「＋ 添加」按钮切换），仍满足「底部添加行」；少一次点击。
2. 注入标题改为 `## Requirements (persistent)`，两段为 `Global (all conversations):` / `This conversation:`；去重规则为「会话优先」。
3. 全局页签在读取中显示「读取中…」，失败显示可点「重试」；旧宿主 404 时显示「宿主未启用全局要求」并禁用添加。
4. 全局写入后通过 `BroadcastChannel('enkeep-requirements')` 让其它标签页重拉；跨浏览器重开面板即最新。
5. 工具输出新增 `scope`、`globalCount`、`sessionCount`；`list` 不带 scope 返回两域。
6. 打开面板只把焦点移入面板；**关闭时不强制回焦按钮**（避免用户点外部按钮关闭时被抢焦点）。
7. 离线验证：`.tmp-req-host-test.mjs` 14 项 + `.tmp-req-route-test.mjs` 13 项（403/400/405/409/413、add/duplicate、双域隔离、session 事件）全过；两脚本验证后删除。
8. 安装态 HTTP/DOM/模型验收留到 Step 9。
9. 会话数据优先用 `useProjection`；若某个 surface 未把投影钩子传给子 slot，则回退到 `GET /state?sessionId=`（仅在钩子缺失时请求，避免双轮询）。
10. 全局文件解析失败后的首次写入会先把不可读文件改名为 `.corrupt-<时间戳>`（rename 失败则中止写入），避免静默覆盖证据。
