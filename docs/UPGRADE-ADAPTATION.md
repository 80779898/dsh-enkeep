# dsh-enkeep 升级适配指南（DSH 0.3）

> 基线：DSH `0.3.0-rc.2` / 插件 `dsh-enkeep@0.2.6` / Web GUI `http://127.0.0.1:3080`。
> 更新日期：2026-12-15。
> 改动范围：`package.json`、`cordis.patch.yml`、`index.js`、`requirements.js`、`client.js`、`state.js`、测试与文档。
> 本插件不修改 DSH 核心、不覆盖其他插件文件、不注册单例 `conversation.session.header.lineage`。

---

## 0. 升级后怎么用这份文档

1. 先做静态验证（第 5.0 节）：语法、单元测试、`npm pack --dry-run`、`git diff --check`。
2. 按 0.1 节的打包/安装流程把**新版本**装进目标 profile。旧 profile 里的
   `vendor/dsh-enkeep-0.1.0.tgz` 带旧 `engines`，不能拿来装 0.3。
3. 打开一个有内容的会话，按第 5 节跑浏览器自检和 UI 验收。空白新会话没有
   lineage、tabs、last-prompt 等结构，对应项应跳过，不算失败。
4. 核对第 3 节的 0.3 契约变更和第 6 节的锚点清单；有报红时按第 2 节定位。
5. 记录结果（包括未验证项）到迁移/验收报告，不要用“应该没问题”代替实测。

安装约定：

- 依赖地址保持 `github:80779898/dsh-enkeep`（不写 `#SHA`），客户端字段以
  `package.json` 的 `exports` 为准，不手工替换单个 `client.js`。
- 宿主/依赖代码变更后，按当前 DSH 的重载规则处理；需要重启 DSH 时先取得用户确认。
  客户端改动通常刷新页面即可，但不能据此假定宿主代码也已生效。

### 0.1 打包与安装（0.3 profile）

本地源码或升级修复不能只改安装副本；每次都以新版本号重新打包，再用
`dsh plugin` 安装这个 tarball：

```powershell
npm pack --pack-destination vendor
New-Item -ItemType Directory -Force "$env:USERPROFILE\.dsh\profiles\web\vendor" | Out-Null
Copy-Item .\vendor\dsh-enkeep-0.2.6.tgz "$env:USERPROFILE\.dsh\profiles\web\vendor\dsh-enkeep-0.2.6.tgz"
dsh plugin --profile web add "$env:USERPROFILE\.dsh\profiles\web\vendor\dsh-enkeep-0.2.6.tgz"
dsh --profile web --dump-config
```

验证：

```powershell
Get-FileHash .\client.js -Algorithm SHA256
Get-FileHash "$env:USERPROFILE\.dsh\profiles\web\node_modules\dsh-enkeep\client.js" -Algorithm SHA256
```

- 安装后 profile 的 `package.json` 的 `dependencies` 和
  `dsh.profile.bundles` 都应出现 `dsh-enkeep`；`--dump-config` 中应能看到
  `- id: enkeep / name: dsh-enkeep`。任一条件不满足都还没有完成安装。
- **pnpm 旧解压陷阱**：同一个 tarball 路径/版本重复 `add` 时，pnpm 可能复用
  `node_modules` 里的旧解压结果。升级时递增版本号并使用**新的 tarball 文件名**；
  如果必须复用同一路径，先删除
  `node_modules\dsh-enkeep` 再 `add`，并用上面的哈希核对安装产物。
- 旧 `vendor/dsh-enkeep-0.1.0.tgz` 的 `engines` 仍是 0.2 范围，不能用于 0.3。
- 安装成功后可以先刷新页面；如果宿主插件没有热加载（`/dsh-enkeep-*` 路由或
  `--dump-config` 层缺失），再按环境规则重启 DSH，重启前取得用户确认。
- 本地 tarball 安装会在 profile 里形成 `file:vendor/...` 依赖；对外分发仍使用
  `github:80779898/dsh-enkeep`。

---

## 1. 架构总览

```
Host（Node，Cordis 插件）
  index.js
    ├─ Config：全部 volatile 字段，经 configForms 由 Client 读写
    ├─ /dsh-enkeep-words      共享常用词（$DSH_HOME/dsh-enkeep-words.json）
    ├─ /dsh-enkeep-state      置顶会话（$DSH_HOME/dsh-enkeep-state.json）
    ├─ /dsh-enkeep-skills     技能目录 / 正文 / 删除
    └─ installRequirements(...) → requirements.js
  requirements.js
    ├─ 会话域：plugin record + 会话投影 enkeep-requirements + 写入路由/工具
    ├─ 全局域：$DSH_HOME/dsh-enkeep-requirements.json
    ├─ systemPrompt.section（order 9500，interpolate:false）
    └─ /dsh-enkeep-requirements（global / state / apply）

Client（browser，window.__ModuleLoader__.load）
  client.js
    ├─ 自有样式：<style data-plugin-css="enkeep-*">，幂等安装 + disposer
    ├─ 侧栏 surface：shadow 官方 sidebar 子席位
    ├─ slot 入口：input dock / input right / header actions / settings / main / plugins detail
    ├─ 数据：slot 注入的 useSessions/useSessionStatus/useInput/inputActions/useProjection 等
    └─ fetch：同源请求，自带 x-dsh-enkeep-* 头
```

### 1.1 配置字段（`index.js`，全部 `.volatile()`）

| 字段 | 取值 / 默认 | 说明 |
|---|---|---|
| `chatWidth` | `narrow` / `wide`，默认 `wide` | 控制 `enkeep-wide` |
| `sidebarMode` | `enkeep` / `official`，默认 `enkeep` | 自定义左栏或恢复官方侧栏 |
| `darkTextTone` | `default` / `soft` / `dim`，默认 `soft` | 深色正文：`soft` 为 `#e4e4e4`、`dim` 为 `#dcdcdc`；`default` 删除变量，回落到样式内近白 `#f9fafb` |
| `activityWindowHours` | 1–720，默认 24 | 活动左栏时间窗 |
| `activityItemLimit` | 1–200，默认 20 | 普通会话上限；置顶会话另计且全显示 |
| `showCommonWords` | 布尔，默认 true | `conversation.input.right` 的常用词入口（order 30） |
| `showRequirements` | 布尔，默认 true | `conversation.input.right` 的要求入口（order 29） |
| `statsInHeader` | 布尔，默认 false | 把 composer 统计行钉到 header 右侧。**默认关闭**：该功能移动官方 DOM 并用运行时测量定位，而 0.3 给每个 slot outlet 套了 `display:contents` 锚点，测量结果不可靠；关闭时统计行留在 composer 原位 |

设置页按“常用提示词 / 聊天宽度 / 活动左栏 / 显示与快捷栏”四个页签读写这些字段。
`cordis.patch.yml` 只写入插件默认配置；未写的字段走 schema 默认值。

### 1.2 当前 slot 与侧栏席位

- **shadow 官方 sidebar 子席位**：`sidebar.brand.mark`、`sidebar.brand.name`、`sidebar.workspaces`。
  官方 sidebar 外壳保留，因此保留官方的折叠/展开和底栏。
- **additive**：
  - `sidebar.footer.action`：模式切换按钮（order 依代码）；
  - `conversation.input.dock`：`enkeep-last-prompt`（order 200）与 `enkeep-composer-dock`（order -1，无渲染桥）；
  - `conversation.session.header.actions`：空渲染驱动，只用于拿到会话数据；
  - `settings.section`（id `enkeep`）、`main`（key `enkeep`）、`plugins.detail.actions`（id `enkeep-open`）。
- **不要注册** `conversation.session.header.lineage`：它是 single slot，已被
  `@deepseek-ai/dsh-client-ui-subagent` 占用；重复注册会导致启动时
  “entry did not activate”。代码只把它当作 DOM 锚点读取，不占座。

### 1.3 样式 ID（共 12 个）

`enkeep-wide`、`enkeep-mermaid-fit`、`enkeep-activity`、`enkeep-lastprompt`、
`enkeep-requirements`、`enkeep-current`、`enkeep-header`、`enkeep-header-compact`、
`enkeep-stats-dock`、`enkeep-words`、`enkeep-gitpanel-split`、`enkeep-header-new`。

安装条件：

- `enkeep-wide`：仅当 `chatWidth=wide`；
- `enkeep-header-new`：仅在官方 logo 行的小按钮注入成功后；
- 其余 10 个由各自 effect 安装。`enkeep-mermaid-fit` / `enkeep-gitpanel-split` 在
  对应可选插件未安装时只是死规则，不影响本插件；
  **组件注册**，不等同于样式是否安装。

因此自检不能要求 12 个 `<style>` 同时存在。

### 1.4 Host 路由与存储

| 路由组 | 子路径 | 客户端头 | 所有者检查 | 数据位置 |
|---|---|---|---|---|
| `/dsh-enkeep-words` | `/state`（GET/POST/PUT） | `x-dsh-enkeep-words: 1` | `peer?.principal?.kind === 'owner'` | `$DSH_HOME/dsh-enkeep-words.json` |
| `/dsh-enkeep-state` | `/pinned`（GET/POST） | `x-dsh-enkeep-state: 1` | 同上 | `$DSH_HOME/dsh-enkeep-state.json` |
| `/dsh-enkeep-skills` | 空、`/body`、`/delete` | `x-dsh-enkeep-skills: 1` | 同上 | 技能目录的只读扫描 / 删除 |
| `/dsh-enkeep-requirements` | `/global`、`/global/apply`、`/state`、`/apply` | `x-dsh-enkeep-requirements: 1` | 同上 | 会话投影 + `$DSH_HOME/dsh-enkeep-requirements.json` |

- 0.3 的 WebServer 默认 `auth: required`，这些路由**没有改成 anonymous**。
- owner 检查在路由组入口统一执行；非 owner 直接 403 JSON。自定义头只是额外的
  防跨站约束，不是认证凭据。
- 会话域的写入口是
  `@deepseek-ai/dsh-session-store` 的 `appendPluginRecord`（动态 import），不是
  `session.append`；事件类型必须在 `plugin:` 命名空间。读取通过
  `ctx.sessionProjections.getProjections`，不是 `stateOf`。

---

## 2. 功能 → 代码 / 锚点总表

| 功能 | 样式 / 组件 | 主要 slot / 路由 | 依赖的官方锚点（逐项核验） | 脆弱度 |
|---|---|---|---|---|
| 聊天区宽屏 | `enkeep-wide` | — | `[data-conversation-content]`；`--dsh-conversation-column-width`、`--dsh-chat-content-width`、`--dsh-composer-card-max-width` | 中 |
| 自定义左栏 / 活动列表 / 模式切换 | `enkeep-activity`、`enkeep-header-new` | shadow `sidebar.brand.mark`、`sidebar.brand.name`、`sidebar.workspaces`；`sidebar.footer.action` | 官方 sidebar 外壳、logo 行、`nav[class*="_panelList"]`、`[class*="_newSession"]`、`useSessions` / `useSessionStatus` / `useWorkspaces` | 高 |
| 会话行与面板操作 | `enkeep-activity`、`enkeep-words` | 左栏内部 | 会话/工作区 API、技能目录 `remote.skills.list`、提示词 store | 中高 |
| 上一条指令 | `enkeep-lastprompt` | `conversation.input.dock`（order 200） | `[data-slot="conversation.chat.flow"] [data-chat-flow-kind="user"]`、`[data-clock]`、`--dsh-composer-card-max-width` | 中高 |
| 双域要求 | `enkeep-requirements` | `conversation.input.right`（29）；`/dsh-enkeep-requirements`；模型工具 `requirement` | `useProjection`（key `enkeep-requirements`）、`systemPrompt.section`、`webServer.register`、owner Peer | 中 |
| 标题目录前缀 / 标题放大 | `enkeep-header` | `conversation.session.header.actions`（空驱动） | `[data-slot="conversation.session.header.lineage"]`（仅作锚点）、`[class*="headerActions"]` | 高 |
| 单行 header / tabs 合并 | `enkeep-header-compact` | 同上 | `[role="tablist"]` / `[role="tab"]`、`header:has([data-slot="…lineage"])`、header actions 的生成类片段 | 高 |
| header 统计条 | `enkeep-stats-dock` | `statsInHeader`（默认 false）+ `sidebarMode: enkeep` | 官方 composer stats 行、`wSkVaW_*` / `uV2eYG_dock` 生成类、`data-enkeep-surface` | 高 |
| 常用词 / 常用提示词 / 技能快选 | `enkeep-words`、`enkeep-requirements`（编辑面） | `conversation.input.dock` 桥 + `conversation.input.right`（30）；`/dsh-enkeep-words`、`/dsh-enkeep-skills` | `useInput` / `inputActions`、`remote.skills`、`[data-enkeep-viewer]` 自有查看器 | 中 |
| git 面板分隔条 | `enkeep-gitpanel-split` | — | 可选插件 `dsh-git-panel` 的 `.dsh-gp` / `.dsh-gp-write` | 高（外部） |
| Mermaid 图表铺满 | `enkeep-mermaid-fit` | — | 可选插件 `dsh-mermaid` 的 `.dsh-mmd-pane` / `svg` | 高（外部） |
| 设置页 / 中心面板 | 复用上述样式 | `settings.section`、`main`、`plugins.detail.actions` | slot 名、`configForms.get('enkeep')`、`layout.selectPanel` | 低 |

功能背景与 UI 说明见 [DETAIL.md](DETAIL.md)。本文件只保留升级适配所需的依赖与操作信息。

---

## 3. DSH 0.3 已知契约变更

| 项目 | 旧实现 | 0.3 当前做法 |
|---|---|---|
| 引擎范围 | `^0.2.1-rc.2` | `engines.dsh`: `>=0.3.0-rc.2 <0.4.0-0` |
| 插件记录 | `appendPluginRecord` 来自 `@deepseek-ai/dsh-session` | 来自 `@deepseek-ai/dsh-session-store`；`requirements.js` 动态 import |
| Manifest peers | 仅 `@deepseek-ai/dsh-session` | `dsh-client-ui-primitives`、`dsh-session-store`、`dsh-tools`、`schemastery`、`react`、`react-dom`，全部 optional |
| Markdown 标签 | 旧字段名 / `footnotes.*` 对象 | `MARKDOWN_LABELS`：`code.copyLabel/copiedLabel/toolbarLabels`，`footnotes` 是纯字符串 |
| Markdown 根颜色 | 全局 `[class*="_markdown_"]`（会压官方聊天正文） | 只在 `[data-enkeep-viewer]` 覆盖 `--dsw-alias-label-primary`，官方聊天不再压暗 |
| 代码块暗色 | 生成类 `_bannerWrap_` / `_content_` | `.md-code-block` + `[data-code-block-banner]` + `[data-code-block-content]` |
| 投影读取 | `sessionProjections.stateOf(session, key)` | `getProjections(session, [key])`；失败时用 `'error' in snapshot` 判断并原样 rethrow |
| 路由准入 | handler 无 peer 参数 | 四个路由组检查 `peer?.principal?.kind === 'owner'`；保留默认认证 |
| Client 依赖 | bare `@deepseek-ai/dsh-client-ui-primitives` | `@deepseek-ai/dsh-client-ui-primitives/client` |
| Slot 包装节点 | 旧版直系子结构 | 0.3 出现 `data-slot-item` / `data-slot-children` 包装；`> *`、`:only-child`、`:has()` 必须用真实 DOM 复核 |
| React | React 18 可用的遗留 API | React 19；本插件只使用 `createElement` / `createPortal` / hooks，未用被移除 API |

补充：

- 版本号已 bump 到 `0.2.6`，避免 profile 缓存、旧 tgz 和旧包版本混淆。
  `vendor/` 里的 `0.1.0` / `0.2.0` 是历史包，**不要**再拿去安装：`0.2.0`
  缺少下面的布局 gate。
- 布局接管已改为**两个条件同时成立才生效**：
  1. 单行 header：`sidebarMode: enkeep` 时注册；`official` 时不注册也不装样式表；
  2. 统计条搬家：还要 `statsInHeader: true`（**默认 false**，此时统计行留在
     composer 原位，且不注册测量器、不装 `enkeep-stats-dock` 样式表）。
  任一条件不满足，官方 header 与 composer 自带统计行都保持原样。
- `sessionProjections.register` 目前仍由 `ctx.effect` 返回 thenable 作为
  disposer（0.3 的 legacy 路径）；最小必需修复已完成，完整 `await register()`
  + `ProjectionHandle.dispose()` 迁移是可选 P2，不在本轮兼容性阻断范围内。
- 旧会话中 `enkeep/requirements-*`（无 `plugin:` 前缀）的事件仍通过 `kindOf`
  归一化读取；写入新事件一律用 `plugin:enkeep/requirements-*`。

---

## 4. 仍需保留的取舍与风险

1. **生成类名仍在用**：侧栏/header/footer/composer 的
   `[class*="_footerActions"]`、`[class*="_footArea"]`、`[class*="_collapsed"]`、
   `[class*="_centerCol"]`、`[class*="_logoRow"]`、`[class*="_newSession"]`、
   `[class*="_panelList"]`，以及 `wSkVaW_*`、`uV2eYG_dock` 旧 hash 前缀，当前仍能
   命中但不应视为长期稳定。升级时的自检要专门覆盖这些位置（第 5 节）。
2. **默认认证下的非 owner 访问**：owner 自测无法证明非 owner 被拒；必须有已认证
   的非 owner Peer（例如 LiveShare 观看者）或等价的 WebServer 集成测试。
3. **可选插件**：git 面板、Mermaid 的样式只在对应插件存在时有意义；判断“功能坏了”
   前先确认插件是否安装。
4. **范围外**：`packages/orchestrate` 是独立子包，不在根包的 `files` 中，其
   `engines`/client 注入仍按旧架构编写；不要把本指南混用到它，必要时单独适配。
5. **共享文件路径**：`$DSH_HOME` 可通过环境变量覆盖；多个 DSH 实例共用同一个
   `$DSH_HOME` 时会共享词库、置顶列表和全局要求，这是当前设计。

---

## 5. 升级自检

### 5.0 静态与打包验证

```sh
node --check index.js requirements.js client.js state.js
node --test test/requirements-section.test.mjs
npm pack --dry-run
git diff --check
```

当前测试文件应全绿（0.2.6 为 12/12），且 `git diff` 不应夹带无关的格式化改动。

### 5.1 浏览器控制台：只读锚点与路由自检

先在**有内容的会话**里刷新页面；如需检查技能查看器，先打开一个含 fenced code
block 的技能正文。然后把整段脚本粘到 DevTools Console：

```js
(async () => {
  const out = []
  const ok = (name, cond, detail = '') => out.push(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`)
  const skip = (name, why) => out.push(`SKIP ${name} — ${why}`)
  const q = (s) => document.querySelector(s)
  const qa = (s) => [...document.querySelectorAll(s)]

  const installed = qa('style[data-plugin-css^="enkeep-"]')
    .map((el) => el.getAttribute('data-plugin-css'))
  const coreStyles = [
    'enkeep-mermaid-fit', 'enkeep-activity', 'enkeep-lastprompt', 'enkeep-requirements',
    'enkeep-current', 'enkeep-header', 'enkeep-header-compact', 'enkeep-stats-dock',
    'enkeep-words', 'enkeep-gitpanel-split',
  ]
  for (const id of coreStyles) ok('style: ' + id, installed.includes(id))
  out.push('INFO installed styles: ' + installed.join(', '))

  // 宽屏：只有 chatWidth=wide 时才有 enkeep-wide。
  if (installed.includes('enkeep-wide')) {
    const cc = q('[data-conversation-content]')
    ok('wide: conversation content', !!cc)
    if (cc) {
      const v = getComputedStyle(cc).getPropertyValue('--dsh-chat-content-width').trim()
      ok('wide: --dsh-chat-content-width overridden', v.includes('clamp') || v.includes('px'), v)
    }
  } else {
    skip('wide', 'chatWidth=narrow（无 enkeep-wide）')
  }

  // 自定义左栏；模式由底部切换键的 data-mode 标记给出。
  const side = q('[data-enkeep-sidebar]')
  const sw = q('[data-enkeep-switch]')
  const activeMode = sw ? sw.getAttribute('data-mode') : ''
  if (side) {
    ok('sidebar: root', true)
    ok('sidebar: activity list', !!q('[data-enkeep-activity-list]'))
    ok('sidebar: new-session row', !!q('[data-enkeep-new]'))
    ok('sidebar: mode switch', !!q('[data-enkeep-switch]'))
  } else if (activeMode === 'official') {
    skip('sidebar', '官方侧栏模式')
  } else if (activeMode === 'enkeep') {
    ok('sidebar: root (enkeep mode)', false, '未找到 [data-enkeep-sidebar]')
  } else {
    skip('sidebar', '未找到模式切换键，无法确定当前模式')
  }

  // logo 行小按钮：enkeep-header-new 只有在注入成功后存在。
  if (installed.includes('enkeep-header-new')) {
    ok('header-new: mini session buttons', qa('[data-enkeep-new-mini]').length > 0)
  } else {
    skip('header-new', '官方 logo 行或小按钮未注入')
  }

  // footer 的 :has(> :only-child) 共护栏；展开态应 absolute，折叠态应 static。
  // 有其它插件条目时规则会主动退回普通文档流，这种情况按 SKIP 处理。
  if (sw) {
    const seat = sw.closest('[class*="_footerActions"]')
    ok('footer: switch seat found', !!seat)
    ok('footer: switch-seat marker', document.documentElement.hasAttribute('data-enkeep-switch-seat'))
    if (seat) {
      const collapsed = !!q('[class*="_collapsed"]')
      const pos = getComputedStyle(seat).position
      if (seat.children.length > 1) {
        skip('footer: :has(> :only-child) rule', 'footerActions 有多个条目，按共护栏退回文档流')
      } else {
        ok('footer: :has(> :only-child) rule',
          collapsed ? pos === 'static' : pos === 'absolute',
          `position=${pos}, collapsed=${collapsed}`)
      }
    }
  } else {
    skip('footer', '未找到模式切换键')
  }

  // header：空白会话没有 lineage，跳过。
  const lineage = q('[data-slot="conversation.session.header.lineage"]')
  if (lineage) {
    const header = q('header:has([data-slot="conversation.session.header.lineage"])')
    ok('header: compact 48px', !!header && Math.round(header.getBoundingClientRect().height) === 48,
      header ? Math.round(header.getBoundingClientRect().height) + 'px' : '未找到 header')
    ok('header: tablist', !!q('header [role="tablist"]'))
    ok('header: title-prefix var', !!getComputedStyle(document.documentElement)
      .getPropertyValue('--enkeep-dir-prefix').trim())
    ok('tabs: left/shift vars', !!getComputedStyle(document.documentElement)
      .getPropertyValue('--enkeep-tabs-left').trim() && !!getComputedStyle(document.documentElement)
      .getPropertyValue('--enkeep-tabs-shift').trim())
  } else {
    skip('header', '空白会话或无 lineage')
  }

  // 上一条指令：需要用户消息。
  if (qa('[data-chat-flow-kind="user"]').length > 0) {
    ok('lastprompt: bar', !!q('[data-enkeep-lastprompt]'))
  } else {
    skip('lastprompt', '尚无用户消息')
  }

  if (send) {
    const model = q('[data-composer-card] [data-slot="conversation.input.model"]')
    const first = model && model.firstElementChild
    const marginRight = first ? getComputedStyle(first).marginRight : ''
      'margin-right=' + (marginRight || '(none)'))
  } else {
  }

  // 深色 token：default 档按设计没有 --enkeep-fg，所以这里只做 INFO。
  const dark = document.body.hasAttribute('data-ds-dark-theme')
  const fg = getComputedStyle(document.documentElement).getPropertyValue('--enkeep-fg').trim()
  out.push(`INFO theme=${dark ? 'dark' : 'light'}, --enkeep-fg=${fg || '(empty/default)'}`)
  if (!dark) ok('light theme: --enkeep-fg removed', fg === '', fg)

  // 查看器：打开技能后再跑。
  const viewer = q('[data-enkeep-viewer]')
  if (viewer) {
    ok('viewer: root', true)
    const inner = viewer.querySelector('[data-enkeep-viewer-inner]')
    ok('viewer: body rendered', !!inner && inner.textContent.trim().length > 0)
    const token = getComputedStyle(viewer).getPropertyValue('--dsw-alias-label-primary').trim()
    ok('viewer: label-primary token override', token !== '')
    const codeBlock = viewer.querySelector('.md-code-block')
    if (codeBlock) {
      const banner = codeBlock.querySelector('[data-code-block-banner]')
      const bannerText = [banner && banner.textContent, ...[...codeBlock.querySelectorAll('[aria-label],[title]')]
        .flatMap((el) => [el.getAttribute('aria-label'), el.getAttribute('title')])]
        .filter(Boolean).join(' ')
      ok('viewer: code block banner', !!banner)
      ok('viewer: Markdown code labels', /复制代码|已复制|代码/.test(bannerText),
        bannerText.trim().slice(0, 100))
    } else {
      skip('viewer labels', '当前技能正文没有 fenced code block')
    }
  } else {
    skip('viewer', '先打开一个技能或提示词查看器')
  }

  // 只读路由与客户端头护栏；owner 身份由当前浏览器 Cookie 提供。
  const reqHeader = { 'x-dsh-enkeep-requirements': '1' }
  try {
    const r = await fetch('/dsh-enkeep-requirements/global', { headers: reqHeader, credentials: 'same-origin' })
    const data = await r.json().catch(() => null)
    ok('requirements: global GET', r.ok && data && data.ok === true && Array.isArray(data.items))
  } catch (error) {
    ok('requirements: global GET', false, String(error))
  }
  try {
    const r = await fetch('/dsh-enkeep-requirements/global', { credentials: 'same-origin' })
    ok('requirements: missing client header -> 403', r.status === 403, 'status ' + r.status)
  } catch (error) {
    ok('requirements: missing client header -> 403', false, String(error))
  }
  try {
    const r = await fetch('/dsh-enkeep-words/state', {
      headers: { 'x-dsh-enkeep-words': '1' }, credentials: 'same-origin',
    })
    const data = await r.json().catch(() => null)
    ok('words: GET state', r.ok && data && data.ok === true)
  } catch (error) {
    ok('words: GET state', false, String(error))
  }
  try {
    const r = await fetch('/dsh-enkeep-state/pinned', {
      headers: { 'x-dsh-enkeep-state': '1' }, credentials: 'same-origin',
    })
    const data = await r.json().catch(() => null)
    ok('pinned: GET state', r.ok && data && data.ok === true)
  } catch (error) {
    ok('pinned: GET state', false, String(error))
  }

  // 当前会话的 /state 读取：能从 URL 找到 session-... 时才跑；否则用面板做 UI 验收。
  const sessionMatch = location.href.match(/session-[A-Za-z0-9-]{1,120}/)
  if (sessionMatch) {
    const r = await fetch('/dsh-enkeep-requirements/state?sessionId=' +
      encodeURIComponent(sessionMatch[0]), { headers: reqHeader, credentials: 'same-origin' })
    const data = await r.json().catch(() => null)
    ok('requirements: session state GET', r.ok && data && data.ok === true && Array.isArray(data.items))
  } else {
    skip('requirements: session state GET', 'session id 不在 URL 中')
  }

  console.log(out.join('\n'))
  return out
})()
```

> 说明：脚本是只读自检。**Requirement 的 add/update/remove、全局写入、技能正文
> 加载到查看器、模式切换**这些会改界面/数据的操作放在 5.2 手工验收；控制台无法
> 代替真实的 owner 浏览器会话。
>
> 跳过项不是失败：空白会话、官方侧栏模式、关闭了某个按钮、没有安装可选插件、
> `chatWidth=narrow` 都会让对应项 SKIP。判断失败前先确认测试前提。

### 5.2 UI 手工验收（覆盖写入与查看器）

1. **要求（会话域）**：打开输入框右侧“要求”面板 → 当前对话页签 → 添加
   `SELF CHECK <时间>` → 确认列表出现 → 编辑一次 → 删除。刷新页面后列表恢复；
   再打开一个旧会话，确认它原有的 requirement 记录仍能读取。
2. **要求（全局域）**：切到全局页签，添加、编辑、删除各一次；确认
   `$DSH_HOME/dsh-enkeep-requirements.json` 存在且版本/ rev 正常，根会话以外
   不可写全局域（模型工具对子代理返回可读错误）。
3. **模型工具**：在有 requirement 的会话中让模型调用 `requirement`（列出、添加、
   修改、删除）；命令事件应带 `plugin:enkeep/requirements-*` 且不破坏会话历史。
4. **技能正文**：在「技能」页签打开一个含 fenced code block 和脚注的技能。
   预期：正文正常渲染、没有原始 `<pre>` 降级、Console 没有
   `[enkeep] markdown render failed`；代码块 banner 显示“代码 / 复制代码 /
   自动换行 / 取消自动换行”，脚注显示“脚注”。
5. **暗色文字**：分别切换 `default` / `soft` / `dim`，查看侧栏、查看器和弹窗；
   查看器正文/代码块应按档位变暗，官方聊天正文保持 DSH 默认（本版本不再压暗
   聊天正文）。浅色主题下 `--enkeep-fg` 应不存在。
6. **侧栏与列表**：新建/打开/重命名/置顶/取消置顶/归档/复制会话 ID；切换
   工作区；在「提示词」页签插入提示词；折叠与展开左栏；切到官方侧栏再切回。
7. **header 与 composer**：有内容的会话中 header 应为 48px 单行、标题带目录前缀、
   tabs 与 actions 不重叠；上一条指令条、统计条、发送模式按钮可用；模型选择器
   不被发送模式按钮遮挡；左栏底部模式切换键位置正确。
8. **新会话**：在小按钮中创建 `standard` 会话，确认不会接管其他 preset 的空白
   草稿；workspace 的新建/删除正常。
9. **主题/刷新/重载**：深色↔浅色切换、刷新、重复加载后不应出现重复 `<style>`、
   重复 slot 项或 `entry did not activate`；卸载时样式和 effect 应清理。
10. **旧数据**：打开带旧 `enkeep/requirements-*` 事件或 V3→V4 迁移数据的会话，确认
    要求清单可读、可继续写入。

### 5.2.1 可选的会话写入探针（仅临时会话）

UI 写入验收已经覆盖 `appendPluginRecord` 链路。若需要把这条链路也变成可重复的
脚本检查，请在**一次性临时会话**里运行以下脚本（它会产生 add/update/remove
三个可忽略的插件事件；不要在重要会话里运行）：

```js
(async () => {
  const sid = prompt('临时会话 id（session-...）')
  if (!sid) return
  const headers = { 'content-type': 'application/json', 'x-dsh-enkeep-requirements': '1' }
  const post = async (body) => {
    const r = await fetch('/dsh-enkeep-requirements/apply', {
      method: 'POST', headers, credentials: 'same-origin', body: JSON.stringify(body),
    })
    return { status: r.status, data: await r.json().catch(() => null) }
  }
  const probe = 'enkeep-write-probe-' + Date.now()
  const add = await post({ sessionId: sid, action: 'add', text: probe })
  console.log('add', add)
  const item = add.data && Array.isArray(add.data.items)
    ? add.data.items.find((i) => i.text === probe) : null
  if (!item) { console.warn('add failed; stop'); return }
  try {
    const update = await post({ sessionId: sid, action: 'update', id: item.id, text: probe + ' (edited)' })
    console.log('update', update)
    const flipped = update.data && update.data.items
      .some((i) => i.id === item.id && i.text === probe + ' (edited)')
    if (!flipped) console.warn('update verification failed')
  } finally {
    const remove = await post({ sessionId: sid, action: 'remove', id: item.id })
    console.log('remove', remove)
    if (!(remove.data && remove.data.ok === true &&
      remove.data.items.every((i) => i.id !== item.id))) {
      console.warn('remove verification failed; manually remove the probe item')
    }
  }
})()
```

会话 id 可在当前临时会话的 URL 中找到；打开一次“要求”面板，从 Network 中查看
`/dsh-enkeep-requirements/state?sessionId=session-...` 也能拿到。脚本结束后应刷新
该临时会话，确认历史仍能打开（说明插件记录可忽略、未破坏日志），再检查日志中
没有新的 `stateOf` 弃用警告和 `entry did not activate`。

### 5.3 owner Peer 准入

owner 浏览器 Cookie 下的 200 正常只能证明“owner 能用”。验证非 owner 需要：

- 用一个**已认证的非 owner Peer**（例如 LiveShare 观看者、或 DSH 提供的独立
  Peer 测试入口）请求以下任意路由组：
  `/dsh-enkeep-requirements/global`、`/dsh-enkeep-words/state`、
  `/dsh-enkeep-state/pinned`、`/dsh-enkeep-skills`；
- 预期：不携带/不是 owner Peer 时返回 `403 { ok:false, error:'owner peer required' }`；
- 同时确认请求头缺失时返回 403（`missing client header`），未认证访问被默认
  `required` 认证拦下。不要把这两个 403 混为一谈。

### 5.4 日志检查

- 不应出现 `sessionProjections.stateOf(...) is deprecated`。
- 不应出现 `[enkeep] markdown render failed`、`[enkeep] fetch skills failed` 等
  非预期错误（网络中断的 abort 不算）。
- 不应出现 `entry did not activate`；若出现，优先排查是否误注册 single slot
  （尤其是 `conversation.session.header.lineage`）。
- 仍可能出现 `sessionProjections.register` legacy thenable 的弃用提示；那是
  第 4 节的可选 P2，不是本次 0.3 阻断项。

---

## 6. 锚点与常量清单

| 类别 | 当前值 / 位置 | 用途 |
|---|---|---|
| 稳定 DOM 钩子 | `[data-conversation-content]`、`[data-composer-dock]`、`[data-composer-card]`、`[data-slot="conversation.chat.flow"]`、`[data-chat-flow-kind="user"]`、`[data-clock]`、`[data-slot="conversation.session.header.lineage"]`、`[data-slot="conversation.input.model"]` | wide / lastprompt / header / composer |
| 稳定 role | `[role="tablist"]`、`[role="tab"]` | 单行 header |
| 官方生成类片段（脆弱） | `[class*="headerActions"]`、`[class*="_footerActions"]`、`[class*="_footArea"]`、`[class*="_collapsed"]`、`[class*="_centerCol"]`、`[class*="_logoRow"]`、`[class*="_newSession"]`、`[class*="_panelList"]`、`wSkVaW_*`、`uV2eYG_dock` | sidebar / header / stats |
| 外部插件钩子 | `.dsh-gp` / `.dsh-gp-write`、`.dsh-mmd-pane` / `svg` | 可选 git / Mermaid |
| 官方 CSS 变量（读） | `--dsh-conversation-column-width`、`--dsh-chat-content-width`、`--dsh-composer-card-max-width`、`--dsh-sidebar-inline-padding`、`--dsw-radius-lg`、`--dsw-alias-*`、`--dsw-specific-*`、`--dsw-shadow-*` | 布局与样式 |
| 自有 CSS 变量（写） | `--enkeep-fg`、`--enkeep-dir-prefix`、`--enkeep-tabs-left`、`--enkeep-tabs-shift`、`--enkeep-gp-top-h` | 主题 / header / git |
| slot | shadow：`sidebar.brand.mark`、`sidebar.brand.name`、`sidebar.workspaces`；additive：`sidebar.footer.action`、`conversation.input.dock`、`conversation.input.right`、`conversation.session.header.actions`、`settings.section`、`main`、`plugins.detail.actions` | 注册面 |
| Host 路由 | 见 1.4；四个路由组均 owner-only | 数据面 |
| 客户端头 | `x-dsh-enkeep-words`、`x-dsh-enkeep-state`、`x-dsh-enkeep-skills`、`x-dsh-enkeep-requirements` | 防跨站附加约束 |
| 投影 key | `enkeep-requirements`（`REQUIREMENTS_KEY`） | 会话要求 |
| 配置 | 见 1.1（全部 volatile） | 设置页 |
| 官方状态字段（抽样） | `useSessions` 的 `cwd/title/displayTitle/origin/blank/retainedBy.mainView/updatedAt`；`useSessionStatus` 的 `running/completionUnread/pendingInteraction`；`useWorkspaces`、`useInput`、`inputActions` | 客户端数据 |
| 工具 | 模型工具 `requirement`（`scope: session|global`） | 模型读写要求 |

---

## 7. 版本历史

| 版本 / 日期 | 内容 |
|---|---|
| 0.1.x | 活动左栏重构、标题目录前缀与单行 header、上一条指令条、常用词/提示词/技能页签、活动条数上限、git 面板分隔、Mermaid 适配、设置页等 |
| 0.2.0 / 2026-12-15 | DSH 0.3.0-rc.2 兼容：engine、session-store、projection API、Markdown 标签、暗色 data 钩子、owner Peer、peer 依赖；版本 bump；升级文档与自检更新 |
| 0.2.1 / 2026-12-15 | 布局接管改为跟随 `sidebarMode`：`official` 下不再注册单行 header 与统计条搬家，官方 header / composer 统计行保持原样；备用发送按钮默认关闭 |
| 0.2.2 / 2026-12-15 | 统计条搬家改为独立开关 `statsInHeader`（默认关闭）；header tabs 定位改用 0.3 稳定钩子 `data-conversation-tabs`（保留 `role="tablist"` 回落） |
| 0.2.3 / 2026-12-15 | 侧栏隐藏规则去掉 CSS Module 哈希：面板行改用座位锚点 `nav:has([data-slot="sidebar.panellist.actions"])`，新建会话行改用 `[class*="newSessionRow"]`；header 容器锚点并上 0.3 稳定钩子回落；`isOwnerPeer` 收敛为单一定义（由 `requirements.js` 导出）；删除 `copyHint` 死分支；产品文档与兼容性报告结论更正 |
| 0.2.4 / 2026-12-15 | **修复 0.2.3 引入的三处回归**：① 侧栏 nav 选择器改为座位前缀 `[data-slot^="sidebar.panellist"]`（精确匹配 `actions` 命中 0 个，官方面板行会漏出）；② `HDR_CONTAINER` 改用 `:is()` 包裹 —— 逗号列表拼接后代选择器只会作用于最后一项，导致 `header` 本身被 `position:absolute;left:var(--enkeep-tabs-left)` 推到 x=820；③ 单行 header 改为正常文档流（flex + 压平三层容器 + `order`），不再用绝对定位与运行时变量；④ 侧栏区块 `flex:0 0 auto` 解除收缩链（原先被压到 264×18，两块内容重叠） |
| 0.2.5 / 2026-12-15 | 承接 0.2.4 的两处收尾：① tabs 行**不能用 `display:contents`**（0.3 的 `_viewTabs` 按所在行实际宽度决定渲染几枚，行无盒子时测到 0 宽直接丢弃「轨迹」，实测只剩「对话」）；改为给行真实盒子并 `flex:1 1 auto` 吸收剩余宽度，两枚 tab 都在；② 统计行 `position:fixed` 被 0.3 `composerSeat` 的 `will-change:transform` 劫持成相对该元素定位（`top:17.5px` 渲染成 `y=876`），搬运开启时关掉该提示，统计行才真的进 header 带（实测 `y=18`） |
| 0.2.6 / 2026-12-15 | 修 0.2.3 重构引入的四处回归（均由用户发现）：① tabs 行宽度决定 tab 枚数（原生 `visibleViewLimit = max(1, floor((inlineSize-48)/120))`），改为固定 300px + `margin-right:-216px`，两枚 tab 齐全且「标准模式」不被挤到最右；② `headerCorner` 压平 titleRow 后默认 `order:0` 被甩到最左压在标题上，显式 `order:5`；③ header/统计行原先按 `sidebarMode` 整体卸载，导致切侧栏模式时右侧主窗口整体位移（header 48→76px、统计行掉回输入框下方），改回只由 `statsInHeader` 控制；④ 补 `headerUtilities{margin-left:auto}`，让工具条留在最右 |
