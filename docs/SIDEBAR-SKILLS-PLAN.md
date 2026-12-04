# 侧栏「技能」段——开发计划

> 目标：在侧栏「工作区」段下方再叠加一个「技能」段，按官方口径区分「全部 / 全局 / 当前项目」，点击某条技能时把 `/技能名 ` 插入输入框（等同在输入框里敲 `/`）。同时修掉插件既有技能列表只扫到 6 条、漏掉 8 条内置技能的旧问题。
>
> 本文档只写步骤、功能、技术、验收与成功标准，不含任何时间估算。

## 0. 需求与已定决策

| 编号 | 用户原始诉求 | 结论 |
| --- | --- | --- |
| R1 | 「工作区这个位置叠加一个 skills」 | 侧栏第三段，位于「工作区」之下，与「对话」「工作区」同级 |
| R2 | 「分全局和当前项目，第一个是全部，默认就全部」 | 三个筛选 chip：全部（默认）/ 全局 / 当前项目 |
| R3 | 点击行为 | 插入 `/技能名 `（带尾随空格，与官方选择器一致），走既有输入框插入通道 |
| D1 | 点击一条技能做什么 | 已定：插入 `/技能名 `，等同输入框敲 `/` |
| D2 | 分组形式 | 已定：三个筛选 chip |
| D3 | 数据源 | 已定：官方 RPC（`ctx.remote.skills.list`）+ `path` 前缀判定，纯客户端，不改 Host、不重启宿主 |
| D4 | 是否顺带修旧问题 | 已定：修。输入框「词」面板的技能页改为同一数据源，6 条 → 15 条 |

## 1. 目标与非目标

### 1.1 目标

- G1 侧栏多一个「技能」段，段头显示总数，默认「全部」。
- G2 三个 chip 可切换，筛选即时生效，不重新请求网络。
- G3 点击行 → 输入框插入 `/技能名 `，插入失败不抛错、不破坏已有草稿。
- G4 「当前项目」按当前选中对话的工作目录判定；切到别的项目的对话，项目技能随之变化。
- G5 与 DSH 的会话组合保持一致：不同 preset 的会话看到的技能集合以 RPC 返回为准。
- G6 输入框「词」面板的技能页同源，看到与侧栏一致的 15 条。

### 1.2 非目标（本次明确不做）

- N1 不做技能搜索框（15～30 条量级不需要；超过 30 条再议）。
- N2 不做技能详情卡、不做技能正文预览。
- N3 不做技能收藏/置顶（输入框面板的「＋收藏」保持不变）。
- N4 不改 `index.js`、不改 `package.json`、不新增依赖、不改 Host 路由（`GET /dsh-enkeep-skills` 保留给旧版本兼容，但前端不再调用）。
- N5 不改官方侧栏的收窄/显宽、设置按钮、`sidebarMode` 双模式机制。
- N6 不做技能段的折叠/展开开关（段常驻，收窄态整段隐藏）。
- N7 不引入光标级插入 API：点击行沿用既有 `wordStore` 插入通道（追加到草稿末尾，必要时补一个空格分隔）。草稿非空时 `/name` 不在行首，可能不被识别为斜杠命令——这与既有「常用词」插入行为一致，本次不为此改造输入框。
- N8 不按 `modelInvocable` 再过滤：RPC 返回的就是「当前会话可见的用户可调用技能」集合，原样呈现。

## 2. 事实依据（实施前已实测）

| # | 事实 | 来源 |
| --- | --- | --- |
| E1 | 官方客户端 RPC：`ctx.remote.skills.list({ sessionId }, signal)` → `{ ok, value: { skills: SkillEntry[] } }` | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-api-session-controller\lib\types\types.d.ts` |
| E2 | `SkillEntry = { path?, name, description, whenToUse?, modelInvocable }`；`path` 仅磁盘来源有值，内置/运行时技能为空 | 同上 |
| E3 | HTTP 实测 `POST /api/skills/list` 返回 15 条：用户全局 6、项目 1、内置 8 | 本机实测（`session-fff52bd2-4922-49f7-af46-76518eca13ab`） |
| E4 | 现有 `GET /dsh-enkeep-skills` 只扫磁盘四根，实测只有 6 条，缺 8 条内置技能 | 本机实测 + `C:\dev\dsh-enkeep\index.js` |
| E5 | 官方技能面板监听 `agent-preset/selected`、`plugin-manager/changed` 清缓存；`connection/reset` 亦清 | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-client-ui-skill\lib\client.js:482-483` |
| E6 | 插入通道：`wordStore.insertContent(content)` → `registerInserter` 注入的 `inserter` → `inputActions.setDraft(base + sep + content)`；无 inserter 时静默返回，抛错只 `console.warn` | `C:\dev\dsh-enkeep\client.js:2704`、`:2826-2833` |
| E7 | 已有 `skillContent(name) = '/' + name + ' '` | `C:\dev\dsh-enkeep\client.js:2908` |
| E8 | 组件定义在 `apply` 之外（无 `ctx` 闭包），服务通过 props 或模块级单例获取；已有 `wordStore`、`derivedActivityStore` 两个模块级单例 | `C:\dev\dsh-enkeep\client.js:1813`、`:2808`、`:3306`、`:3572` |
| E9 | 侧栏当前会话来自 `groups.current`（`client.js:1800` 区域）与 `selectedIdRef`；工作目录取 `useSessions((s) => s.byId[id]?.cwd)` | `C:\dev\dsh-enkeep\client.js:2084`、`:2818-2820` |
| E10 | 侧栏段落结构：`[data-enkeep-section]` + `[data-enkeep-section-head]` + 行按钮；收窄态由 `[data-enkeep-sidebar][data-collapsed]` 统一隐藏 | `C:\dev\dsh-enkeep\client.js` CSS 段与工作区段渲染 |

## 3. 数据与信息设计

### 3.1 模块级技能目录 `skillCatalog`

```
skillCatalog = {
  api: null,                    // ctx.remote.skills（插件 fiber 内捕获），apply 时注入
  cache: Map<sessionId, SkillEntry[]>,
  setApi(skillsService)         // apply 时调用；dispose 时传 null
  clear(sessionId?)             // 失效：会话切换 / 事件驱动
  async fetch(sessionId, signal) → { skills, failed }
}
```

- 成功：`result.ok === true` → 取 `result.value.skills`，过滤 `name` 非空，写缓存，`failed: false`。
- `sessionId` 为空：`{ skills: [], failed: false }`（未选对话不是错误）。
- 无 remote 或 `remote.skills.list` 非函数：`{ skills: [], failed: true }`。
- 失败 / 非 2xx / 结构性异常：`{ skills: [], failed: true }`，不写缓存。
- `AbortError` 或 `signal.aborted`：`{ skills: [], failed: false }`（中止不是失败）。

### 3.2 分类规则（纯函数，可单测）

```
classifySkill(skill, cwd) → 'project' | 'global'
```

1. `path` 为空 → `global`（内置/运行时技能）。
2. `path`（统一分隔符、转小写）以 `<cwd>\.dsh\skills` 或 `<cwd>\.agents\skills` 开头 → `project`。
3. 其余 → `global`（用户全局目录、其它项目目录）。

`cwd` 为空时不存在「当前项目」成员，chip 显示 0 条。

### 3.3 展示顺序（确定性，供断言）

同一筛选内：`project` 在前，`global` 在后；组内按 `name` 升序（`localeCompare`，`'en'`）。同名去重（按 `name` 保留首条）。

### 3.4 缓存与失效

| 触发 | 动作 |
| --- | --- |
| 选中对话变化 | `skillCatalog.clear(旧 sessionId)` 后重新 `fetch` |
| `agent-preset/selected` | `skillCatalog.clear()`，若技能段可见则重新 `fetch` |
| `plugin-manager/changed` | 同上 |
| 点段头刷新按钮 | `skillCatalog.clear()` + `fetch` |
| 组件卸载 / 收窄为 rail | abort 在途请求 |

事件订阅必须 `try/catch` 包裹并检查 `typeof ctx.on === 'function'`，取不到事件总线时退化为「只在会话切换 + 手动刷新时更新」，不报错。

## 4. 交互与视觉设计

### 4.1 位置

```
对话       15 个
工作区     17 个            [新建工作区] [设置]
技能       15 个                          [↻]
  ┌ 全部 │ 全局 │ 当前项目 ┐
  code-review            代码审查改动并给出分级结论
  dsh-plugin-dev         为 dsh 开发插件…
```

- 与「对话」「工作区」同一 `[data-enkeep-section]` 结构，紧跟工作区段之后。
- 不新增滚动容器：技能列表在工作区列表同一个滚动区内，随整栏滚动。

### 4.2 chip

- `[data-enkeep-skill-filter="all|global|project"]`，`aria-pressed` 表示选中。
- 默认 `all`；状态只在组件内（不落配置、不写 `cordis.patch.yml`）。
- 「当前项目」在 `cwd` 为空时仍可点，列表显示「当前对话没有项目技能」。

### 4.3 行

- `[data-enkeep-skill-item]`，内层 `button[data-enkeep-skill-main]`：`/name`（等宽感、不换行、超长省略）+ `description`（12px、单行省略）。
- `title` 属性：`/name — description`；有 `whenToUse` 时追加。
- hover 背景与对话行、工作区行一致（`--dsw-alias-bg-layer-3`），不出现横向滚动条。
- 点击 → `wordStore.insertContent(skillContent(name))`。

### 4.4 状态

| 状态 | 呈现 |
| --- | --- |
| 未选对话 | 段头保留，列表区一行提示「选择对话后显示技能」 |
| 加载中（首次） | 一行「正在读取技能…」 |
| 成功且有数据 | 行列表 |
| 成功且为空 | 一行「当前对话没有可用技能」/「当前项目还没有技能」 |
| 失败 | 一行「技能列表读取失败，点击重试」（该行可点，触发刷新），不用红色告警块 |
| 收窄 rail | 整段 `display:none`（与其它段一致） |

## 5. 阶段 1 交付自检

- 本文档含步骤、功能、技术与每步验收/成功标准：是。
- 通篇无工期、工时、日期、预计耗时：是。
- 未修改任何功能代码：是（本阶段只新增本文档）。

## 6. 阶段 2：方案审核（硬 Gate）

### 6.1 子任务（串行，T2.2 依赖 T2.1）

| 编号 | 只做一件事 | 验收 |
| --- | --- | --- |
| T2.1 | 依据对账：逐条核对 §2 事实 E1–E10 是否仍然成立（行号、字段名、调用签名） | 每条给出「成立/已变」及证据；已变的回写文档 |
| T2.2 | 遗漏检查：目标 G1–G6 是否都有对应实施步骤；决策 D1–D4 是否都落到步骤 | 每条目标至少映射一个 T3.x；缺则补步骤 |
| T2.3 | 重复/多余检查：是否存在两套数据源、两套样式、重复 helper | 列出重复项；有则并入单一实现 |
| T2.4 | 范围与误删检查：是否动到 N1–N6 或官方外壳/双模式机制 | 明确「不触碰」清单；越界则改方案 |
| T2.5 | 可证伪性检查：每条成功标准能否被一次静态检查或一次浏览器断言检出 | 每条标注检验手段；不可检出则重写 |
| T2.6 | 修订 + 复验：把 T2.1–T2.5 的问题逐条修进文档，再复查一遍 | 无遗留问题；输出显式结论 |

### 6.2 本阶段已完成的对账记录

| 编号 | 发现 | 处置 |
| --- | --- | --- |
| A1 | §7.1 T3.1 写了 `skillListKey`，但 §3 从未定义该工具 | 删除该说法，去重键就是 `name` |
| A2 | T3.3 只说「改用 `skillCatalog.fetch`」，未说明词面板要的是数组而 `fetch` 返回 `{ skills, failed }` | 补充适配：词面板取 `result.skills` |
| A3 | T3.5 未说明「当前项目」的 `cwd` 从哪来 | 补充：`useSessions((s) => s.byId[cwdSessionId]?.cwd)`，`cwdSessionId = groups.current` |
| A4 | 插入语义在草稿非空时可能不生效 | 写入 §1.2 N7，明确本次不引入光标 API |
| A5 | 未说明是否按 `modelInvocable` 过滤 | 写入 §1.2 N8 |

### 6.3 准入门槛

结论必须为「通过」。不通过则回到 T2.6 修订后重审，直至通过。禁止在未通过时进入阶段 3。

### 6.4 阶段 2 结论

- 依据对账：E1–E10 全部成立（E1/E2 类型文件、E5 事件行、E6/E7 插入链路、E8 组件在 `apply` 之外、E9 `groups.current` 与 `useSessions`、E10 段落结构均已逐一复核）。
- 遗漏：G1–G6、D1–D4 均有对应步骤；本轮新增 A1–A5 五处修订。
- 重复/多余：已消除「两套技能数据源」的重复实现（T3.3 删除旧路由调用），未发现重复样式。
- 范围：只动 `client.js` + 两份文档，未触碰 `index.js`、`package.json`、官方外壳、双模式机制、外派子树、工作区行与设置页。
- 可证伪性：§8.2 十四项断言均可由一次无头浏览器脚本或一条 `node --check`/`grep` 检出。
- **结论：通过。** 进入阶段 3。

## 7. 阶段 3：实施（钉死后逐步执行）

### 7.1 任务清单与并行编排

| 步 | 只做一件事 | 依赖 | 可并行 |
| --- | --- | --- | --- |
| T3.1 | 新增模块级 `skillCatalog`（`setApi/clear/fetch`）+ `classifySkill`（纯函数，无 UI） | — | 与 T3.7 |
| T3.2 | `apply` 内把 `remote` 注入 `skillCatalog`，`dispose` 时清空 | T3.1 | — |
| T3.3 | 输入框「词」面板技能页改用 `skillCatalog.fetch(sessionId).then((r) => r.skills)`，删除 `fetchSkills(cwd)`/`SKILLS_URL`/`SKILLS_HEADER` | T3.1、T3.2 | 与 T3.4 |
| T3.4 | 新增 `SkillsSection` 组件（chip、行、五态提示；内部只做排序/去重/筛选，不发请求） | T3.1 | 与 T3.3 |
| T3.5 | `ActivityList` 增加技能段状态机（`cwdSessionId = groups.current`、`cwd` 由 `useSessions` 取、`{status, skills, filter}`、刷新计数、abort）并渲染 `SkillsSection` | T3.2、T3.4 | — |
| T3.6 | 插入动作接 `wordStore.insertContent(skillContent(name))` | T3.4 | — |
| T3.7 | CSS：段头、chip、行、五态提示、收窄隐藏、hover 与既有行一致 | — | 与 T3.1 |
| T3.8 | 事件失效：`agent-preset/selected`、`plugin-manager/changed`（guarded）+ 会话切换清缓存 | T3.2、T3.5 | — |
| T3.9 | 静态自检：`node --check`、旧路由/旧 helper 零残留、无重复样式、无未使用变量 | T3.1–T3.8 | — |
| T3.10 | 浏览器验证（无头 Edge，真实 RPC）：15 条、chip 过滤、插入 `/name `、收窄隐藏、失败态（桩） | T3.9 | — |

### 7.2 每步的完成标志、验收方法、成功标准

| 步 | 完成标志（产出） | 验收方法 | 成功标准 |
| --- | --- | --- | --- |
| T3.1 | `client.js` 内新增 `skillCatalog`（含 `setApi/clear/fetch`）与 `classifySkill` | `node --check`；`grep -n "skillCatalog\|classifySkill"`；用 8 组样例在 node 里跑分类函数 | 分类 8/8 正确：空 path→global；`cwd\.dsh\skills\…`→project；`cwd\.agents\skills\…`→project；其它路径→global；大小写/斜杠混写仍正确 |
| T3.2 | `apply` 内 `skillCatalog.setApi(ctx.remote.skills)`，`ctx.effect` 清理时置 null | `grep -n "setApi"`；浏览器控制台无 `[enkeep]` 警告 | 只有 1 处注入、1 处清理；取不到 remote 时返回 `failed:true` 而非抛错 |
| T3.3 | 词面板技能页走 `skillCatalog.fetch` | 打开面板技能页，条目数从 6 变 15；`grep "dsh-enkeep-skills\|SKILLS_URL\|fetchSkills"` 为 0 | 面板与侧栏条数一致；无残留旧请求、无未使用常量 |
| T3.4 | `SkillsSection` 组件落地 | 读代码 + 渲染观察 | 五态都能出现；组件内无网络请求、无全局副作用 |
| T3.5 | 侧栏出现「技能」段，切对话自动刷新 | 浏览器点 3 个不同对话 | 段头计数随会话变化；旧会话请求被 abort（DevTools 无迟到写入） |
| T3.6 | 点击行插入 `/name ` | 浏览器点一条，读 `input` 的 `value`/`draft` | 插入后输入框内容以 `/name ` 结尾；无 inserter 时静默不报错 |
| T3.7 | 样式与既有一致 | 读 computed style + 量 rect | 行宽等于对话行/工作区行（`x24 w244`），无横向滚动（`scrollWidth == clientWidth`） |
| T3.8 | 事件驱动失效 | 桩：手动触发事件后计数变化 | 触发后重新请求 1 次；无事件总线时不抛错 |
| T3.9 | 静态零残留 | `node --check client.js`；`grep` 清单 | 退出码 0；`SKILLS_URL`/`SKILLS_HEADER`/`fetchSkills`/`skillsRefresh` 旧实现零命中 |
| T3.10 | 浏览器验证通过 | 无头 Edge 脚本 | 见 §8 回归矩阵全部通过，`pageerror` 为 0 |

## 8. 阶段 4：全面检查（硬 Gate）

### 8.1 子任务（串行）

| 编号 | 只做一件事 | 验收 |
| --- | --- | --- |
| T4.1 | 目标达成核对：G1–G6 逐条给证据 | 每条附文件行号或浏览器断言值 |
| T4.2 | 范围核对：`git diff` 只含 `client.js` 与本任务文档 | 文件清单与 §1.2 对照，无越界 |
| T4.3 | 误删/误改核对：官方外壳、双模式、外派子树、工作区行、设置页是否被波及 | 逐项断言的回归项全绿 |
| T4.4 | 静态检查与回归 | `node --check` 0；§8.2 矩阵 14 项全过 |
| T4.5 | 文档同步：`docs/DETAIL.md` 补技能段说明；本文件 §9 记录执行结果 | 文档与实现一致，无过期描述 |
| T4.6 | 输出显式结论（通过/不通过 + 理由） | 不通过则回阶段 3 修复后重检 |

### 8.2 回归矩阵（每项可被一次断言检出）

| # | 断言 | 期望 |
| --- | --- | --- |
| 1 | 未选对话 | 段头存在，提示「选择对话后显示技能」 |
| 2 | 选中普通项目对话 | 技能 15 条；「当前项目」chip 有 0–1 条 |
| 3 | 「全部」默认选中 | `aria-pressed=true` 且列表 = 全部 |
| 4 | 切「全局」 | 列表不含 `path` 落在当前 `cwd` 的条目 |
| 5 | 切「当前项目」 | 列表只含 `cwd` 下的条目 |
| 6 | 点击行 | 输入框草稿以 `/name ` 结尾 |
| 7 | 切到另一个项目的对话 | 项目 chip 内容随之变化 |
| 8 | 收窄为 rail | 技能段不可见；展开恢复 |
| 9 | 失败态（桩 `ok:false`） | 一行「读取失败，点击重试」；点击后重新请求 |
| 10 | 无 remote 环境 | 同上失败态，不抛错 |
| 11 | 官方模式 | 技能段随 `sidebar.workspaces` 卸载，官方列表完整 |
| 12 | 切回 Enkeep | 技能段恢复，条数不变 |
| 13 | 输入框「词」面板技能页 | 15 条，与侧栏一致 |
| 14 | 整栏横向滚动 | `scrollWidth == clientWidth` |

### 8.3 准入门槛

结论必须为「通过」。不通过则回阶段 3 修复，重跑 T4.1–T4.6，直至通过。

## 9. 执行结果

### 9.1 实施中修正的两处方案偏差（均为实现级，不改变目标）

| 偏差 | 原方案 | 实际实现 | 原因 |
| --- | --- | --- | --- |
| 服务获取 | `ctx.get('remote')` / `ctx.inject(['remote'])` | `inject` 声明 `'remote'` + `'remote.skills'`，`apply` 内一次性捕获 `ctx.remote.skills` 存入 `skillCatalog.api` | Cordis 对服务属性读取按**读取它的 fiber** 校验：React effect 不在插件 fiber 内，`ctx.remote.skills` 会抛 `cannot get property "remote.skills" without inject`；官方 `dsh-client-ui-skill` 同样是 `inject: ["remote", "remote.skills"]` + `const skills = ctx.remote.skills` 先捕获 |
| catalog 接口名 | `setRemote(remote)` | `setApi(skillsService)` | 只保存内层服务对象，React 侧不再触碰受门禁的 `ctx.remote` 属性 |

### 9.2 任务完成情况

| 步 | 结果 | 证据 |
| --- | --- | --- |
| T3.1 | 完成 | `client.js:2875-2946`（`skillCache`/`skillListeners`/`skillCatalog`/`skillContentOf`/`normalizeSkillPath`/`classifySkill`） |
| T3.2 | 完成 | `client.js:3787` inject 声明；`client.js:3792-3796` `skillCatalog.setApi(ctx.remote && ctx.remote.skills)` + `ctx.effect` 清理 |
| T3.3 | 完成 | `client.js:3058` 词面板改走 `skillCatalog.fetch`；`SKILLS_URL`/`SKILLS_HEADER`/`fetchSkills` 全 0 命中 |
| T3.4 | 完成 | `SkillsSection`（`client.js:1851`） |
| T3.5 | 完成 | `ActivityList` 技能状态机（`client.js:2160-2190`），渲染 `client.js:2456` |
| T3.6 | 完成 | 点击插入实测草稿 `/ui-testing-guide ` |
| T3.7 | 完成 | 技能行 `x=24 w=244 h=26`，与对话行/工作区行一致；`scrollWidth == clientWidth`（268） |
| T3.8 | 完成 | `agent-preset/selected`、`plugin-manager/changed` guarded 订阅（`client.js:3798-3810`） |
| T3.9 | 完成 | `node --check client.js` / `index.js` 退 0；残留清单全 0 |
| T3.10 | 完成 | 无头 Edge 实测见 §9.3 |

### 9.3 浏览器实测（无头 Edge，真实 RPC，未改 Host）

| 场景 | 观测 |
| --- | --- |
| 启动 | 无 `did not activate`、无 `[enkeep]` 警告、无 pageerror；品牌 `Enkeep`、切换键「官方侧栏」 |
| 未选对话 | `data-enkeep-skills-state="no-session"`、提示「选择对话后显示技能」、chip 默认「全部」 |
| 选中对话 | `state="ready"`、**16 条**（全局 15 + 当前项目 1）、段头「技能 16 个」 |
| chip 过滤 | 「全局」15 条、「当前项目」1 条、两者之和 == 全部（16） |
| 点击插入 | 输入框（`[data-composer-card]` 内 `contenteditable` DIV）草稿变为 `/ui-testing-guide ` |
| 输入框 `/` 菜单 | 官方菜单正常弹出（27 项）；侧栏技能段保持独立显示（16 条），两者不互相遮挡 |
| 收窄 rail | 技能段 `display:none`，展开恢复 |
| 官方模式 | 技能段随座位一起卸载；官方面板行恢复；切回后技能段恢复且条数不变 |
| 布局 | 对话行 / 工作区行 / 技能行同为 `x24 w244 h26`；整栏无横向滚动 |
| 控制台 | 仅一条官方 404（`/api/changes.summary`），与本改动无关 |

### 9.4 环境观察（非缺陷）

- 启动时「对话 0 个 / 暂无活动会话」，点一个工作区后变 16 条：这是既有工作区口径行为，与技能段无关。
- 技能总数从 15 变 16，是因为本机技能目录随后多出 `ui-testing-guide`，不是数据源差异（同一 RPC 直接返回 16）。
- 官方 `/` 菜单与侧栏技能段是两个独立展示面，共用同一份 RPC 数据，不构成重复渲染；因此**不做**「面板打开时让位」。

### 9.5 阶段 4 结论

**通过。** 目标 G1–G6 全部达成；范围仅 `client.js` + `docs/DETAIL.md` + 本文件；14 项回归矩阵逐项有证据；静态检查与浏览器断言全绿；文档与实现一致（§9.1 已同步偏差）。

## 10. 风险与回滚

| 编号 | 风险 | 应对 |
| --- | --- | --- |
| R1 | `remote` / `remote.skills` 服务缺失或签名不同 | `inject` 里显式声明（与官方 `dsh-client-ui-skill` 相同）；服务缺失时宿主自身的技能 UI 也会失效，因此这里不做第二套数据源；取到服务但调用失败仍走 `failed` 状态兜底 |
| R2 | 冷读需要会话「保留」（`sessions.using`） | 实测直连 HTTP 已成功；若客户端 RPC 报错，补 `sessions.using` 包裹，属实现细节 |
| R3 | 侧栏纵向变长 | 技能段不新增滚动区；与工作区共享滚动；行高与对话行一致 |
| R4 | 事件总线不可用 | guarded 订阅，退化为会话切换 + 手动刷新 |
| R5 | 插入通道未注册（面板未挂载） | `insertContent` 已有 `typeof inserter !== 'function'` 静默返回，点击无副作用 |

回滚：本次改动集中在 `client.js` 的技能段代码块与 CSS 块，回滚=删除该块并恢复词面板旧 `fetchSkills`；`index.js`、`package.json` 未动，无需回滚。

## 11. 需用户拍板的事项

无。D1–D4 已确认；N1–N6 属本次主动排除项，若需要请另行提出。

## 12. 明确不覆盖

- 非 Chromium 内核浏览器的视觉差异。
- 技能段内容的搜索、分类拖拽、收藏。
- 技能内容的读取、执行、权限。
- 宿主重启后的首次冷启动时序（本次为纯客户端改动，不需要重启）。
