# 技能行「查看 / 删除」按钮 — 开发计划

> 需求来源：用户 2026-12-04（m03904）
> 「另外参考工作区的模式，可以有查看、删除的按钮，查看就使用 markdown 显示，删除要弹出对话框，确认才能删除，以防误删；按照的样式你参考工作区列表里的及对话列表里按钮的样式；」
>
> 本文档只做规划：步骤、内容、功能、技术、每步的验收与成功标准。不含时间估算。
> 阶段 1 交付物。阶段 2 审核通过后才进入实施。

---

## 0. 需求拆解

| 编号 | 需求原文要点 | 拆成可执行的目标 |
| --- | --- | --- |
| R1 | 「参考工作区的模式，可以有查看、删除的按钮」 | 技能行右侧出现「查看」「删除」两个图标键，出现在行尾、hover/聚焦才显形，与工作区行、对话行的动作键同一套结构 |
| R2 | 「查看就使用 markdown 显示」 | 点「查看」打开只读弹窗，用官方 markdown 组件渲染该技能的 `SKILL.md` 正文 |
| R3 | 「删除要弹出对话框，确认才能删除，以防误删」 | 点「删除」先弹确认框，明确写出**将删除的绝对路径**与影响范围，确认后才真正删盘 |
| R4 | 「样式参考工作区列表里的及对话列表里按钮的样式」 | 复用现有 `[data-enkeep-activity-row-actions]` / `[data-enkeep-row-action]` 结构与 20×20 尺寸、hover 才显形的规则，不引入第二套按钮样式 |
| R5 | （追加）「还要增加一个可以复制绝对地址的按钮，方便获取文件地址」 | 行尾再增加「复制路径」键：把该技能文件的绝对路径写入剪贴板，并给一次可见的复制成功反馈 |

现状（事实）：技能行当前只有一个整行按钮 `[data-enkeep-skill-main]`，点击 = 把 `/技能名 ` 插入输入框；技能行**没有任何动作键**。工作区行有 1 个删除键，对话行有 3 个键（重命名/归档/置顶）。

---

## 1. 目标与非目标

### 1.1 目标

- **G1** 技能行在 hover / 键盘聚焦时，行尾出现「查看」「删除」两个键；不 hover 时不占位、不改变行高、不改变文字省略宽度（与工作区行一致：动作键 `display:none` → `inline-flex`）。
- **G2** 「查看」在弹窗中用 markdown 渲染该技能正文；正文取自服务端读取，不新增客户端解析依赖。
- **G3** 「删除」必须经过确认弹窗；确认弹窗显示技能名、**绝对路径**、影响范围（用户级 / 项目级）；取消不做任何写操作。
- **G4** 删除只允许发生在 DSH 认可的四个技能根目录内，且目标必须是一次扫描能识别出的技能文件本体；任何越界、符号链接逃逸、目录不存在都返回错误、不删。
- **G5** 删除成功后侧栏技能段立即刷新（不刷新整页）；失败时弹窗报错，不静默。
- **G6** 「复制路径」把该技能文件的**绝对路径**写入剪贴板，成功/失败都有一次可见反馈（不静默、不弹窗打扰）。

### 1.2 非目标

- **N1** 不做技能编辑、新建、重命名（本次只读 + 删）。
- **N2** 不做「复制路径」「在文件管理器中打开」等附加动作。
- **N3** 不改动技能的加载/解析/注入链路（`skills/list` RPC 仍由宿主负责，我们只读取结果）。
- **N4** 不引入任何第三方 markdown 依赖（复用前端已注入的官方 primitives）。
- **N5** 不处理插件内置技能（`path` 为空）——没有文件可读、可删，这两个键对它们不渲染。
- **N6** 不清理「删除后变成空的技能根目录」。
- **N7** 不改动官方输入框 `/` 菜单的缓存失效逻辑（删除后官方菜单可能仍旧显示，刷新页面即同步）。

---

## 2. 事实与证据（实施前已核对）

| 编号 | 事实 | 证据位置 |
| --- | --- | --- |
| E1 | 技能行现在的渲染结构：行 `[data-enkeep-skill-item]` > 按钮 `[data-enkeep-skill-main]`，内含 name/desc | `C:\dev\dsh-enkeep\client.js:1878-1890` |
| E2 | 动作键的既有结构与样式：`[data-enkeep-activity-row-actions]` 默认 `display:none`，行 `:hover` / `:focus-within` 才 `inline-flex`；键本体 `[data-enkeep-row-action]` 20×20 | `C:\dev\dsh-enkeep\client.js:271-289` |
| E3 | 工作区行已有「删除键」的完整写法（含 `e.stopPropagation()` 与 `askDeleteWorkspace`） | `C:\dev\dsh-enkeep\client.js:2271-2278` |
| E4 | 现成的确认弹窗骨架：`portalToBody` + `[data-enkeep-modal-mask]` / `[data-enkeep-modal]` / `[data-enkeep-modal-actions]`，已有「删除工作区」确认与错误弹窗两个先例 | `C:\dev\dsh-enkeep\client.js:2509-2546` |
| E5 | 弹窗挂到 `document.body`（`portalToBody`），非 DOM 环境降级为原地渲染 | `C:\dev\dsh-enkeep\client.js:23-34` |
| E6 | 平台静态模块里有官方 primitives，**已用探针实测**可从本插件 `require('@deepseek-ai/dsh-client-ui-primitives')` 取到；导出含 `MarkdownText`、`Modal`、`RiskConfirmation`、`Tooltip`、`IconTrashOutlineRegular`、`IconInspectOutlineRegular` 等 | 探针日志（安装副本临时插桩后已还原）；静态模块表 `{react, react-dom, …, @deepseek-ai/dsh-client-ui-primitives, …}` |
| E7 | `MarkdownText` 的官方用法只传 `text`（可再传 `labels` / `className`） | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-agent-preset\lib\client.js:1507`、`:1592` |
| E8 | Host 侧现有技能路由只有列表一条，鉴权靠自定义请求头 | `C:\dev\dsh-enkeep\index.js:596`（`SKILL_HEADER`）、`:607-624`（`installSkillRoutes`） |
| E9 | Host 侧技能扫描的四根：`<agentsHome>/skills`、`<dshHome>/skills`、`<cwd>/.agents/skills`、`<cwd>/.dsh/skills`；支持 bundle `<name>/SKILL.md` 与平铺 `<name>.md` | `C:\dev\dsh-enkeep\index.js:554-588` |
| E10 | 官方技能根用 `projectRoot(cwd)`，其 `findProjectRoot` 是**向上找 `.git`**；所以根可能比会话 `cwd` 高 | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-skill-filesystem\lib\index.js:810-819` |
| E11 | `skills/list` RPC 返回的 `path`：bundle 为 `…/<name>/SKILL.md`，平铺为 `…/<name>.md`，内置技能为空 | 实测（15 条中项目 1 / 全局 14，其中 8 条内置无 path） |
| E12 | Host 已 import 的 fs 能力：`mkdir, readFile, readdir, rename, stat, writeFile`；删除需要补 `rm`、`realpath` | `C:\dev\dsh-enkeep\index.js:26` |

---

## 3. 设计与技术选型

### 3.1 行内动作键

- 结构复用工作区行：

```
div[data-enkeep-skill-item]
  button[data-enkeep-skill-main]      ← 点击插入 /name（保持不变）
  div[data-enkeep-activity-row-actions]
    button[data-enkeep-row-action][data-enkeep-skill-action="copy"]   复制路径
    button[data-enkeep-row-action][data-enkeep-skill-action="view"]   查看
    button[data-enkeep-row-action][data-enkeep-skill-action="delete"] 删除
```

- 三个键共 60px 宽，技能名 `max-width:56%` 与省略号仍在，hover 时文字压缩但不换行（与工作区行一致的做法：动作区 `flex:0 0 auto`）。
- 图标：复制用 `IconCopyOutlineRegular`，查看用 `IconInspectOutlineRegular`，删除用 `IconTrashOutlineRegular`（均来自 primitives，尺寸 14，走 `currentColor`）。
- CSS 只在既有动作键规则上加技能行的 hover 触发选择器：`[data-enkeep-skill-item]:hover [data-enkeep-activity-row-actions]`、`:focus-within`。**不新增尺寸/颜色**，只新增触发规则，保证与工作区行、对话行完全同款。
- `title` / `aria-label`：`查看技能 <name>`、`删除技能 <name>`。
- 渲染条件：`typeof skill.path === 'string' && skill.path !== ''`。内置技能（无 path）不渲染动作区，行仍是纯插入按钮。
- 收窄态（rail）：技能面板本来就整段隐藏，动作键无需单独处理。

### 3.1b 「复制路径」

- 触发：`onCopy(skill)`；内容 = `skill.path`（RPC 返回的绝对路径，bundle 即 `…/SKILL.md`）。
- 写剪贴板顺序：`navigator.clipboard.writeText` → 失败降级 `document.execCommand('copy')`（临时 `textarea` + `select`）→ 再失败走错误反馈。
- 反馈：`copied` 状态记录 `{ name, ok }`，在侧栏底部浮出 `[data-enkeep-copy-hint]` 小提示（`已复制路径` / `复制失败`），1.6 s 自动消失；不弹窗、不打断输入。
- 复制不改变选中行、不触发插入、不刷新列表。

### 3.2 「查看」弹窗

- 触发：`setViewSkill(skill)`。
- 打开时 `GET /dsh-enkeep-skills/body?cwd=…&path=…`，三态：`loading` / `ready(text)` / `failed(message)`。
- 渲染：`[data-enkeep-modal-mask]` > `[data-enkeep-modal][data-enkeep-modal-wide]`：
  - 头部：`/name`（strong）+ 来源标签（`项目技能` / `全局技能`）+ 关闭键；
  - 副行：绝对路径（小字、可换行、`title` 全文）；
  - 正文：`<MarkdownBoundary>`（class 组件 error boundary）包住 `<MarkdownText text={body} />`；渲染抛错时降级为 `<pre>` 等宽原文，滚动容器 `max-height:60vh; overflow:auto`；
  - 底部：`关闭`。
- 关闭：遮罩点击、`Esc`（沿用现有弹窗习惯）、关闭键。
- 正文由服务端返回时**去掉 YAML frontmatter**，只渲染 markdown 正文；文件超过 512 KB 截断并在末尾标注。

### 3.3 「删除」确认 + 执行

- 触发：`setDeleteSkill(skill)` → 弹确认：
  - 标题：`删除技能`
  - 正文：`确定删除技能「<name>」？` + 路径代码块 + 影响范围一句：
    - 项目技能 → `该技能属于当前项目，删除后仅影响本项目。`
    - 全局技能 → `该技能位于用户级目录，删除后所有项目都不可用。`
  - 危险提示：`此操作会删除磁盘文件，无法撤销。`
  - 底部：`取消` / `删除`（主按钮走危险色 `data-enkeep-modal-danger`）。
- 确认后 `POST /dsh-enkeep-skills/delete`，body `{ cwd, path }`，头 `x-dsh-enkeep-skills: 1`：
  - `ok` → 关弹窗 → `refreshSkillsCatalog(cwdSessionId)` 让技能段重取；
  - 失败 → 同一弹窗内显示错误文本（可重试），不关闭。
- 删除期间按钮 `disabled`，防止连点；`busy` 期间忽略遮罩点击与 `Esc`（避免半态），只能等请求返回。
- 删除成功后同时关闭可能打开的查看弹窗（若查看的正是被删技能，避免展示已删除内容）。

### 3.4 服务端路由与安全校验

新增两条路由，挂在既有 `installSkillRoutes` 的同一个 prefix handler 下（`/dsh-enkeep-skills` 前缀已注册）：

| 方法 | 路径 | 入参 | 返回 |
| --- | --- | --- | --- |
| GET | `/dsh-enkeep-skills/body` | `cwd`、`path` | `{ ok, body, truncated }` |
| POST | `/dsh-enkeep-skills/delete` | `{ cwd, path }` | `{ ok }` |

校验顺序（任一不满足即拒绝，不触碰文件系统写）：

1. 请求头 `x-dsh-enkeep-skills: 1`（与列表路由一致，挡住跨站简单请求）。
2. `path` 必须是绝对路径、`cwd` 必须是绝对目录（不存在则视为无项目根）。
3. 由 `cwd` 求项目根：**向上找 `.git`**（与 E10 的官方语义一致），得到 `projectRoot`；`cwd` 缺失或不存在时集合只含两条用户级根（此时项目技能读/删会得到 403，属预期）。
4. 组装允许根集合：`<dshHome>/skills`、`<agentsHome>/skills`、`<projectRoot>/.dsh/skills`、`<projectRoot>/.agents/skills`。
5. `realpath(path)` 后必须**落在**上述某一根内（`startsWith(root + sep)`；Windows 上两侧先转小写再比较，避免盘符/路径大小写差异造成误判），再 `realpath(root)` 复核一次，防符号链接把目标指到根外。
6. 目标形态只允许两种：`<root>/<name>.md`（文件）或 `<root>/<name>/SKILL.md`（bundle）；对 bundle，实际删除对象是 `<root>/<name>` 目录。
7. 再次用 `readFile` + `parseSkill` 解析，确认它确实是一条合法技能（与列表同源解析），避免删到非技能文件。
8. 删除：bundle 用 `rm(dir, { recursive: true, force: false })`；平铺用 `rm(file, { force: false })`；`ENOENT` 归为「已被删除」，返回 `ok:true` 以便前端刷新。
9. 任何异常 → `500 { ok:false, error }`，并在 Host 日志 `console.warn('[enkeep] skill delete failed', …)`。

读取路由复用 1–5 步与 7 步，返回去掉 frontmatter 的正文。

### 3.5 客户端状态与数据流

```
SkillsPanel (纯展示)
  ├─ 行 hover → 动作键 → onView(skill) / onDelete(skill)
  ↓ 状态提升到 ActivityList（与现有 confirmArchive / confirmWorkspaceDelete 同层）
ActivityList
  ├─ viewSkill / viewState        → 渲染查看弹窗
  ├─ deleteSkill / deleteError / deleteBusy → 渲染确认弹窗
  └─ 成功后 refreshSkillsCatalog(cwdSessionId)  → 触发 skillCatalog 失效 → 重新拉取
```

- `SkillsPanel` 新增 props：`onView`、`onDelete`（纯回调，无内部状态）。
- 不改 `skillCatalog` 的 fetch 语义；只在删除成功后复用既有 `refreshSkillsCatalog`（单一失效入口）。

### 3.6 降级

- 未拿到 `plugin-manager`… 无（不需要）——只依赖 Host 路由：
  - 路由 404/不可用（Host 未升级）→ 请求失败 → 弹窗显示错误；动作键仍显示（否则用户不知道为什么消失），错误文案注明「当前 Enkeep 主机端未提供该能力，请更新插件」。
- `path` 为空 → 不渲染动作键。
- markdown 渲染失败（`MarkdownText` 取不到）→ 降级为 `<pre>` 等宽文本显示原文。

---

## 4. 前端组件清单

| 组件/函数 | 类型 | 职责 |
| --- | --- | --- |
| `SkillsPanel` | 改造 | 行内新增动作区（复制/查看/删除），透传 `onCopy`/`onView`/`onDelete` |
| `copyTextToClipboard(text)` | 新增 | clipboard API + `execCommand` 降级 |
| `CopyHint` | 新增 | 侧栏底部的临时复制反馈气泡 |
| `SkillViewer` | 新增 | 查看弹窗（头部信息 + MarkdownText + 滚动），三态 |
| `ConfirmDeleteSkill` | 新增 | 删除确认弹窗（路径、影响范围、危险按钮、错误回显） |
| `fetchSkillBody(cwd, path, signal)` | 新增 | 读正文，含 512 KB 截断处理 |
| `deleteSkillFile(cwd, path)` | 新增 | 调删除路由，返回 `{ok, error}` |
| `ActivityList` | 改造 | 新增 4 个状态 + 两处弹窗渲染 + 成功后刷新 |

---

## 5. 阶段 2 审核清单（实施前自查，逐条给结论）

| 编号 | 审核项 | 判定口径 |
| --- | --- | --- |
| A1 | 与需求 R1–R4 一一对应 | 每个 R 都能在 §6 找到落地步骤与验收项 |
| A2 | 是否越界（改不该改的） | 改动只允许落在 `client.js`、`index.js`、`docs/*`；不得动 `package.json`、`cordis.patch.yml`、`locale`、官方 packages |
| A3 | 是否有重复实现 | 动作键复用既有结构与 CSS；确认弹窗复用既有 `[data-enkeep-modal]`；刷新复用 `refreshSkillsCatalog`；不得再造第二套 |
| A4 | 安全校验是否可被绕过 | 逐条核对 §3.4 的 1–9；特别检查大小写（Windows）、`..`、符号链接、UNC、尾部空格与点号 |
| A5 | 验收是否可证伪 | 每条成功标准必须能被脚本/肉眼判定，不允许「看起来正常」 |
| A6 | 失败路径是否覆盖 | 无 path、404、500、ENOENT、超大文件、非技能文件、越界路径，各自有明确表现 |
| A7 | 删后行为 | 侧栏立即刷新；官方 `/` 菜单是否同步（见 N7） |

---

## 6. 实施步骤（每步：做什么 / 用什么技术 / 完成标志 / 验收方法 / 成功标准）

### S0 基线与证据冻结（只读）

- **做什么**：记录当前 `HEAD`、`client.js` / `index.js` 的 SHA256、安装副本 SHA256、`git status` 清单；把 §2 证据表的行号再抽检 3 处。
- **用什么技术**：`git rev-parse HEAD`、`Get-FileHash`、`git status --short`。
- **完成标志**：基线写进 `docs/IMPLEMENTATION-PROGRESS.md` 的本轮记录。
- **验收**：三方 SHA 一致（源码=已安装副本，说明当前无未安装改动）。
- **成功标准**：基线四项齐全，且与 `docs/SKILL-ROW-ACTIONS-PLAN.md` 的 E1–E12 抽检结果一致。

### S1 Host：扩展扫描结果带文件路径（只读能力）

- **做什么**：`scanSkillsDirInto` 记录每条技能的 `file`（bundle 的 `SKILL.md` 绝对路径、平铺的 `.md` 路径）与 `root`；`scanSkills` 返回值保持 `{name, description}` 不变（对外契约不变），另加内部 `scanSkillsDetailed(cwd)` 供新路由使用。
- **用什么技术**：`node:fs/promises` 的 `readdir` / `readFile` / `realpath`；Windows 分隔符用 `path.join` / `path.sep`。
- **完成标志**：新函数可从 `cwd` 算出四条根的候选列表，元素含 `{name, file, root, kind:'bundle'|'flat'}`。
- **验收**：用 `node -e` 直接调用 `scanSkillsDetailed('C:\\dev\\dsh-enkeep')`，输出含 `dsh-plugin-dev` 且 `file` 以 `SKILL.md` 结尾；`node --check index.js` 为 0。
- **成功标准**：扫描结果的 `file` 集合与 RPC 返回中「带 `path` 的条目」集合**逐条相等**（不写死条数，避免技能增减后标准过期）；每个 `file` 都 `existsSync` 为真。

### S2 Host：新增 `/dsh-enkeep-skills/body` 与 `/delete`

- **做什么**：按 §3.4 实现两条路由与统一校验函数 `resolveSkillTarget(cwd, path)`（返回 `{file, root, kind, dir?}` 或抛 `HttpError(4xx)`）；`body` 返回去 frontmatter 的正文（512 KB 截断）；`delete` 执行 `rm`。
- **用什么技术**：既有 `ctx.webServer.register({kind:'prefix', path:'/dsh-enkeep-skills'})` handler 扩展；`path.resolve` + `realpath` + `path.relative` 判越界；`rm` 用 `node:fs/promises`。
- **完成标志**：两条路由在 `handler` 里按 `url.pathname` 分发；错误统一 `{ok:false,error}`。
- **验收**：`node --check index.js` = 0；构造 6 组请求直连 `http://127.0.0.1:3080`：合法 bundle、合法平铺、越界路径、非技能文件、不存在、缺请求头 → 分别得到 `200 / 200 / 403 / 400 / 404 / 403`。
- **成功标准**：6 组全部符合预期，且越界/非技能两类在磁盘上**没有发生任何删除**（用删除前后文件计数与 `Test-Path` 证明）。

### S3 Host：删除后刷新语义与日志

- **做什么**：删除成功/`ENOENT` 均返回 `ok:true`；失败 `console.warn('[enkeep] skill delete failed', …)` 带路径与错误码；不吞异常。
- **用什么技术**：`try/catch` + `err.code` 判别。
- **完成标志**：日志包含 `path` 与 `code` 两个字段。
- **验收**：故意传入只读文件/被占用文件，观察日志与 500 返回。
- **成功标准**：失败有可读日志、前端收到 500、磁盘文件仍在。

### S4 Client：动作键接入技能行

- **做什么**：`SkillsPanel` 增加 `onCopy` / `onView` / `onDelete`；行内新增 `[data-enkeep-activity-row-actions]` 与三个 `[data-enkeep-row-action]`；无 `path` 不渲染；CSS 补技能行的 hover/focus-within 触发规则；`onCopy` 走 §3.1b 的写剪贴板链路与 `CopyHint`。
- **用什么技术**：现有 `h(...)` 渲染器 + primitives 图标（`IconCopyOutlineRegular` / `IconInspectOutlineRegular` / `IconTrashOutlineRegular`），`e.stopPropagation()` 防止触发插入；`navigator.clipboard` + `execCommand` 降级。
- **完成标志**：hover 出现三键、点击插入行为不受影响、行高与省略宽度不变；点复制后剪贴板内容等于该技能的绝对路径。
- **验收**：无头 Edge 断言 —— 默认 `actionsDisplay:none`；hover 后 `inline-flex` 且每个键 `20×20`、三键总宽 ≤ 62px；行 `h=26` 不变；点主按钮草稿为 `/name `；点动作键草稿不变；点复制后 `navigator.clipboard.readText()`（授予 `clipboard-read` 权限）等于 `skill.path`，并且 `[data-enkeep-copy-hint]` 出现过。
- **成功标准**：五项断言全过；技能行与工作区行的动作键 `getComputedStyle` 在 `width/height/font/color` 上逐项相同；复制内容与路径字节一致。

### S5 Client：查看弹窗

- **做什么**：`SkillViewer` + `fetchSkillBody`；三态；markdown 用 `MarkdownText`，外套 `MarkdownBoundary`（渲染抛错降级 `<pre>`）；`Esc`/遮罩关闭。
- **用什么技术**：`portalToBody` + 既有 modal 类名 + `require('@deepseek-ai/dsh-client-ui-primitives').MarkdownText` + React class error boundary。
- **完成标志**：点「查看」出现弹窗，正文渲染出标题/列表/代码块；故意喂一段会抛错的 props 时降级为 `<pre>` 而不白屏。
- **验收**：无头 Edge 打开 `/dsh-plugin-dev` 的正文，断言行数与文本片段（如包含 `name:` 之前的正文首段）、弹窗宽高、滚动容器 `overflow-y:auto`；`Esc` 关闭；`pageerror` 为 0。
- **成功标准**：正文可见且非 `loading`，关闭方式两种均可用，无控制台错误。

### S6 Client：删除确认与执行

- **做什么**：`ConfirmDeleteSkill` + `deleteSkillFile`；成功后 `refreshSkillsCatalog(cwdSessionId)`；失败回显；`busy` 时按钮禁用。
- **用什么技术**：既有 `[data-enkeep-modal]` 骨架 + `fetch` POST。
- **完成标志**：确认前不写盘；确认后目标消失、技能段自动刷新。
- **验收**：在临时项目根造一个 `zzz-test` 技能（bundle 与平铺各一），走完整流程；断言删除前文件存在、点「取消」后仍存在、点「删除」后消失且列表少一条；再对用户级技能做一次同名验证（先备份 `SKILL.md`）。
- **成功标准**：取消零副作用；确认后磁盘文件消失、侧栏条目消失、`pageerror` 为 0；备份可还原。

### S7 Client：失败与降级路径

- **做什么**：404（旧 Host）、500、ENOENT 三种失败在弹窗内显示不同文案；无 `path` 的技能无动作键。
- **用什么技术**：条件渲染 + 错误分支。
- **完成标志**：三种失败可被脚本模拟（路由拦截）并显示对应文案。
- **验收**：无头 Edge 用 `route.fulfill` 模拟 404 / 500 / ENOENT，断言文案分别含「未提供该能力」「删除失败」「已被删除」。
- **成功标准**：三种文案命中，弹窗不关闭，可重试。

### S8 静态检查与文档

- **做什么**：`node --check client.js` / `index.js`；grep 无遗留调试；`docs/DETAIL.md` 补动作键说明；`docs/IMPLEMENTATION-PROGRESS.md` 追加「修订十六」。
- **用什么技术**：node --check、rg、现有文档结构。
- **完成标志**：检查全绿、文档两处更新。
- **验收**：命令退出码与 grep 结果留证。
- **成功标准**：`node --check` 双 0；`console.log` 0 命中；文档条目包含路径与验收数据。

### S9 阶段 4 全面检查

- **做什么**：按 §7 矩阵逐项跑；确认改动范围、回归、清理临时产物。
- **用什么技术**：无头 Edge 脚本 + `git status` + `git diff --stat`。
- **完成标志**：矩阵 14 项全部有结论。
- **验收**：每项给出通过/不通过 + 证据。
- **成功标准**：14 项全通过，或修复后复验通过。

---

## 7. 验收矩阵

| # | 场景 | 期望 | 判定方式 |
| --- | --- | --- | --- |
| 1 | 无 hover | 动作键不显示、行宽与文字省略不变 | computed style |
| 2 | hover 技能行 | 三键出现，各 20×20，位置在行尾 | rect + style |
| 2b | 点「复制路径」 | 剪贴板内容 = 技能绝对路径，出现「已复制」提示 | clipboard.readText + DOM |
| 3 | 键盘 Tab 到行内 | 动作键出现（focus-within） | 模拟焦点 |
| 4 | 点主按钮 | 草稿插入 `/name `，动作键不触发 | 读 contenteditable 文本 |
| 5 | 点「查看」 | 弹窗打开、正文渲染、无 loading | DOM 断言 |
| 6 | 「查看」正文含代码块 | 渲染为 `<pre>`/代码块样式，不裸露 ``` | DOM 断言 |
| 7 | `Esc` / 遮罩 | 弹窗关闭，无残留 mask | DOM 断言 |
| 8 | 点「删除」 | 弹窗出现，含路径与影响范围 | 文本断言 |
| 9 | 点「取消」 | 文件仍在，列表不变 | Test-Path + DOM |
| 10 | 确认删除 | 文件消失，列表少一条，侧栏刷新 | Test-Path + DOM |
| 11 | 越界路径 | 403，磁盘无变化 | 直连 HTTP |
| 12 | 非技能文件 | 400，磁盘无变化 | 直连 HTTP |
| 13 | 内置技能（无 path） | 无动作键 | DOM 断言 |
| 14 | 官方模式 / 收起 | 技能面板整体隐藏，无残留弹窗 | DOM 断言 |

---

## 8. 风险与回滚

| 编号 | 风险 | 影响 | 缓解 |
| --- | --- | --- | --- |
| R1 | 误删用户级技能（影响所有项目） | 高 | 确认弹窗写明「用户级」与绝对路径；测试用临时技能；不提供批量删除 |
| R2 | 路径校验被绕过（`..`、符号链接、大小写） | 高 | `realpath` 双向复核 + `path.relative` 判越界 + 只接受两种目标形态 |
| R3 | `MarkdownText` 的 props 契约与预期不符 | 中 | S5 先用探针/最小用例验证；不符则降级为自绘极简 markdown 渲染（仅标题/列表/代码块/粗体） |
| R4 | 删除后官方 `/` 菜单仍显示旧技能（缓存未失效） | 低 | 属既有语义（N7）；侧栏已刷新，刷新页面后官方菜单同步 |
| R5 | Host 与 Client 版本不匹配（旧 Host 无新路由） | 中 | 前端 404 文案明确提示更新；两半在同一个 tarball 发布，正常不会错配 |

回滚：本次改动集中在 `client.js` 与 `index.js` 两处新增块；回滚 = `git checkout` 回上一提交并重新打包安装。删除操作不可回滚，但确认框已提供最后一道人工防线。

---

## 9. 变更文件清单

| 文件 | 变更 |
| --- | --- |
| `C:\dev\dsh-enkeep\index.js` | import 增加 `rm`、`realpath`；新增 `scanSkillsDetailed`、`resolveSkillTarget`、两个路由分支 |
| `C:\dev\dsh-enkeep\client.js` | `SkillsPanel` 动作键；`SkillViewer`、`ConfirmDeleteSkill`；`fetchSkillBody`、`deleteSkillFile`；`ActivityList` 状态与弹窗；CSS 触发规则与弹窗宽版 |
| `C:\dev\dsh-enkeep\docs\DETAIL.md` | 技能行动作说明 |
| `C:\dev\dsh-enkeep\docs\IMPLEMENTATION-PROGRESS.md` | 「修订十六」记录 |
| `C:\dev\dsh-enkeep\docs\SKILL-ROW-ACTIONS-PLAN.md` | 本文档 + 执行结果回填 |

不动：`package.json`、`cordis.patch.yml`、`locale/*.json`、`state.js`、官方 packages、其它插件。

---

## 10. 已自行裁决的实现细节（不阻塞）

| 编号 | 细节 | 决定 | 理由 |
| --- | --- | --- | --- |
| D1 | markdown 渲染组件 | 用 primitives 的 `MarkdownText` | 与官方渲染一致、零依赖；失败降级 `<pre>` |
| D2 | 确认弹窗形式 | 复用既有 `[data-enkeep-modal]` + 危险主按钮 | 与「删除工作区」确认框同款，用户已熟悉 |
| D3 | 删除是软删还是硬删 | 硬删（磁盘） | 用户明确「以防误删」指确认环节；软删需要垃圾箱与恢复 UI，超出本次范围 |
| D4 | 是否允许删除全局技能 | 允许，但确认框标注「所有项目都不可用」 | 用户级技能是同一份 catalog 的一部分，屏蔽反而奇怪 |
| D5 | 首次「查看」是否缓存正文 | 不缓存 | 文件可能被外部编辑，缓存会显示旧内容 |

---

## 11. 不覆盖

- 插件内置技能（无 path）：只读展示，无动作键。
- 自定义技能目录（`customSkillDirs`）：不在允许根集合内，会得到 403；本次不读取该配置（见 R6 之外的后续项）。
- 技能排序 / 搜索 / 分组：不属于本需求。
- 删除后的回收站与撤销：不做。

---

## 12. 阶段 1 自查

| 检查项 | 结论 |
| --- | --- |
| 是否含时间估算 | 无（全文无工期/工时/日期/预计耗时） |
| 每步是否都有五项 | S0–S9 均含「做什么 / 用什么技术 / 完成标志 / 验收方法 / 成功标准」 |
| 是否与需求一一对应 | R1→S4、R2→S5、R3→S2/S6、R4→S4（复用既有样式） |
| 是否可证伪 | §7 矩阵 14 项均为可执行断言 |
| 阶段 1 结论 | **通过** |

<!-- 阶段 2 结论与执行结果在实施后追加于下 -->

---

## 13. 阶段 2 审核记录

审核方式：逐条对照 §5 的 A1–A7，并回到代码/官方源码复核每条证据。发现的问题**已在正文改掉**，随后复核。

| 编号 | 审核项 | 发现 | 处置 | 结论 |
| --- | --- | --- | --- | --- |
| A1 | 与 R1–R4 对应 | R1→S4、R2→S5、R3→S2+S6、R4→S4 均能落到步骤；追加的 R5（复制路径）→S4 的复制子项 | 无需改 | 通过 |
| A2 | 改动范围 | 只涉及 `client.js`、`index.js`、两份 docs；未触及 `package.json` / `cordis.patch.yml` / `locale` | 无需改 | 通过 |
| A3 | 重复实现 | 动作键/弹窗/刷新均复用既有实现，未再造第二套 | 无需改 | 通过 |
| A4 | 安全可绕过 | ①Windows 路径大小写未处理 ②`cwd` 缺失时未定义允许根 ③JSON 解析失败未定义响应 | ①§3.4-5 加「Windows 转小写比较」②§3.4-3 加「cwd 缺失时仅用户级根，项目技能 403」③S2 验收补「非法 JSON → 400」 | 修复后通过 |
| A5 | 验收可证伪 | S1 原写死「7 条」，会随技能增减失效 | 改为「与 RPC 带 path 的集合逐条相等」 | 修复后通过 |
| A6 | 失败路径 | 缺「MarkdownText 渲染抛错」的兜底机制（无 error boundary 时 try/catch 抓不到渲染期异常） | §3.2/§3.6/S5 增加 `MarkdownBoundary` class 组件 | 修复后通过 |
| A7 | 删后行为 | ①官方 `/` 菜单缓存未定义 ②查看弹窗可能展示已删技能 ③busy 期间可被遮罩关闭形成半态 | ①补 N7 ②§3.3 补「删除成功后关闭该技能的查看弹窗」③§3.3 补「busy 期间忽略 Esc/遮罩」 | 修复后通过 |

补充复核（防止「改了不该改的」）：

- 全文没有要求改动宿主既有路由 `/dsh-enkeep-skills`（列表）的行为——新路由只是同一个 prefix handler 里的新分支，旧列表路由保持原样。
- 没有要求改动 `scanSkills` 的对外返回结构（仍 `{name, description}`），只新增内部详细版。
- 没有要求修改官方包或 profile 配置。

**阶段 2 结论：通过**（A4/A5/A6/A7 的问题已在正文修订，复核无残留）。

**需求追加（实施中）**：用户 2026-12-04 追加「复制绝对地址」按钮（R5）。已同步更新 §0 R5、§1.1 G6、§3.1 结构、§3.1b 交互、§4 组件表、S4 验收与 §7 矩阵第 2b 项；不影响已完成的 Host 路由与非目标范围。

## 14. 执行结果（阶段 3，实施完成后回填）

### 14.1 步骤对照

| 步骤 | 内容 | 结果 | 证据 |
| --- | --- | --- | --- |
| S0 | 基线确认 | 通过 | HEAD `3d54a9a`；源码 `client.js` SHA `D791F910…`、`index.js` SHA `86118223…`；安装副本 `676F31E5…`（= 线上版） |
| S1 | Host 只读正文路由 | 通过 | 进程内 19 项用例：扫描两根、嵌套 cwd 上溯、bundle/flat 分类、相对 400、不存在 404、根外 403、缺头 403、正文剥 frontmatter、截断标记 |
| S2 | Host 删除路由 | 通过 | 删除成功不动兄弟 bundle、重复删除 404、根外 403、flat 单文件、bundle 整目录 |
| S3 | 客户端正文字段与错误边界 | 通过 | `MarkdownBoundary` 兜底 `<pre>`；primitives 缺失时 `SkillActionIcon` 降级字符 |
| S4 | 三动作渲染与复制 | 通过 | hover 三键各 20×20、行高不变；复制写入剪贴板并有 1.6 s 提示 |
| S5 | 查看弹窗 | 通过 | `hasH1` / `hasStrong` 为真（markdown 生效）、关闭键与 Esc 生效、读取失败文案 |
| S6 | 删除确认弹窗 | 通过 | 危险提示 + 路径 + 影响范围；确认后才发请求；失败弹窗保持打开；成功后刷新列表 |
| S7 | 回归 | 通过 | 点行本体仍插入 `/name`；内置技能无动作；收窄态面板不渲染；展开回到原页签；无 pageError |
| S8 | 文档同步 | 通过 | 本文档 §0/§3/§4/§4b/§7、`docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`「修订十六」 |
| S9 | 全面检查 | 通过 | 见 §14.3 |

### 14.2 与计划的偏差（均为实施级修正，未改目标）

| 偏差 | 原因 | 处理 |
| --- | --- | --- |
| 新增 `readSkillJsonBody` | `index.js` 已有 `readJsonBody`（`index.js:234`，用于 `MAX_BODY`），重名导致 `SyntaxError` | 新函数独立命名，旧函数保持原样 |
| `resolveSkillTarget` / `handleSkillBody` / `handleSkillDelete` 加 `export` | 需在进程内直调真实 handler 做 19 项断言（宿主未重启前无法走 HTTP） | 仅暴露函数名，无副作用 |
| 新增 `requireSkillCwd` | 原 `normalizeSkillCwd` 会把相对路径静默降级为「仅用户级根」，与「`cwd` 必须显式」冲突 | 路由入口改用严格版（相对/非目录 400），宽松版成为死代码后删除 |
| `MarkdownText` 探测改为「函数或带 `$$typeof` 的对象」 | 它是 memo/forwardRef 对象，`typeof === 'function'` 判空导致 markdown 静默退化为 `<pre>` | 已修，门禁 `hasH1` 由 false → true |
| 删除按钮的「影响范围」文案 | 计划只写「说明影响范围」 | 实现为：项目级 → 「只影响当前项目和其下所有会话」；用户级 → 「所有项目都会失去这个技能」 |

### 14.3 阶段 4 检查结论

| 检查项 | 结论 | 依据 |
| --- | --- | --- |
| 目标达成 G1–G6 | 通过 | 三动作齐备；复制得绝对路径；查看走 markdown；删除需二次确认；内置技能无动作；内置若在无 primitives 环境降级为字符图标 |
| 改动范围 | 通过 | 仅 `index.js`、`client.js`、`docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`、本文档；未动 `package.json` / `cordis.patch.yml` / `locale` / 旧 `/dsh-enkeep-skills` 响应结构 |
| 是否误改/误删 | 通过 | 旧 `readJsonBody`、`MAX_BODY`、`scanSkills` 公开返回结构、既有 wire 面板、外派子树、页签、模式切换全部保持原样（逐 hunk 复核） |
| 静态检查 | 通过 | `node --check client.js` = 0、`node --check index.js` = 0 |
| 回归 | 通过 | UI 门禁：17 行（8 行有动作 / 9 行内置无动作）、插入、查看、删除、复制、失败态、收窄、展开；`pageerror` 与 console error 均为空 |
| 未覆盖（如实记录） | — | ①宿主实际 HTTP 路由需重启才挂载，本轮用进程内直连替代；②`MarkdownBoundary` 的渲染期真实崩溃路径未构造用例；③Windows 文件被占用导致删除失败的 500 分支仅有代码级保证 |
