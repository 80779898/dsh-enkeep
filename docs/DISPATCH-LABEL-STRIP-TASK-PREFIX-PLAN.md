# 下区外派对话名称去掉"任务"及前缀开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**（不写天数、工时、日期、排期）。本文档不改任何代码；实施须用户另行明确授权。
> **依据**：用户反馈——enkeep 浮动窗口**下区「当前对话的外派对话」**的名称显示里，`任务` 及其前面的内容没有意义、显示出来反而让后面的任务描述看不清楚，要求去掉。用户已拍板采用 **A 方案**（仅改 enkeep 下区显示层）。
> **已拍板决策**：只在下区外派列表的显示文本上做清洗；不改 assistant 生成的会话标题、不改公共 `sessionLabel()`（上区对话列表保持原样）、不动数据流与存储。

---

## 1. 目标与范围

**做什么（唯一目标）**：
1. 下区「当前对话的外派对话」每一行的显示名称，从当前的 `目录名: 任务 xxx` 清洗为 `xxx`（只保留任务描述正文）；
2. 清洗只对显示文本生效：悬浮 `title` 提示与该行显示文本保持一致；点击打开会话、状态圆点、排序、计数等一切行为不变。

**不做什么**：
- 不改 `dsh-assistant/index.js:740` 生成 title 的 `'任务 '` 前缀（那是数据层，改了会影响所有读 title 的地方）；
- 不改公共 `sessionLabel()`（`client.js:761`）——上区对话列表、composer 当前会话 chip 仍保留 `目录名: title`；
- 不改 `rawTitle`（重命名对话框）、不改底层 session title 存储；
- 不改外派会话识别、刷新、状态、排序、截断逻辑；
- 不新增依赖、不改 package.json、不改 CSS、不提交 / 推送 / 发布。

**承诺边界**：只承诺下区外派名称的显示清洗；对没有 `任务 ` 前缀的会话（历史会话、用户手动改名的）原样显示，不强行删字。

---

## 2. 证据与可行性依据（file:line）

| # | 事实 | 证据 |
|---|---|---|
| 1 | assistant 生成 worker 会话标题时硬编码前缀 `'任务 '` + 描述第一句 | `dsh-assistant/index.js:740-741` |
| 2 | enkeep 公共 label 为 `dirName + ': ' + title`，即 `目录名: 任务 xxx` | `enkeep/client.js:761-765` `sessionLabel()`；`dirName()` 见 `754-758` |
| 3 | 下区外派列表用 `sessionLabel()` 的结果作为 `label` | `enkeep/client.js:1336` |
| 4 | 下区行渲染把 `it.label` 同时用于悬浮 `title` 和显示文本 | `enkeep/client.js:1364,1368` |
| 5 | `row.title` 本身不含目录名前缀（注释明确 "actual session title, no directory prefix"） | `enkeep/client.js:813-815` |
| 6 | `sessionLabel()` 为 factory 顶层函数，下区组件 `LowerDispatchList` 可直接调用；新增同层清洗函数同样可见 | `enkeep/client.js:761`、`1221`、`1336` |

**可行性结论**：改动集中在 `dsh-enkeep/client.js` 单文件、显示层约 4 行（新增一个清洗函数 + 调用点换一行），不涉及 assistant、数据流、存储或 CSS，风险低。

---

## 3. 步骤清单

### 步骤 1｜新增下区专用清洗函数

**① 做什么（功能）**
在 `sessionLabel()` 旁新增 `dispatchLabel(row, id)`：
- 取 `row.title`（trim 后）；
- 若以 `任务` 开头（允许前导空白、`任务` 后有空白），剥掉该前缀并 trim；
- 剥完非空 → 返回正文；剥完为空（如 title 仅 "任务"）或本来无该前缀 → 返回原 title；title 也为空 → 回退 `sessionLabel(row, id)`（保留原行为，显示目录名 / displayTitle / id）。

**② 用什么技术**
- 纯字符串处理：`String(...).trim()` + 正则 `/^\s*任务\s+/`（要求 `任务` 后至少一个空白，与 assistant 生成的 `'任务 '` 格式一致；避免把 "任务驱动开发" 这类用户自命名标题误剥）；
- 位置：`enkeep/client.js` factory 顶层、`sessionLabel()` 之后，紧邻其注释块，加中文注释说明来源（assistant `index.js:740` 的 `'任务 '` 前缀）与用途（仅下区显示）；
- 不改变 `sessionLabel()` 本身一行代码。

**③ 验收与成功标准**
- `dispatchLabel()` 为纯函数，输入 `{title:'任务 分析xxx'}` → `分析xxx`；`{title:'自定义'}` → `自定义`；`{title:'任务 '}` → `任务`；`{}` → 回退 `sessionLabel()`；
- `node --check client.js` 退出码 0。

### 步骤 2｜下区调用点改用清洗函数

**① 做什么（功能）**
把下区 `allRows.push(...)` 的 `label: sessionLabel(row, id)` 改为 `label: dispatchLabel(row, id)`，其余字段（`id/state/updatedAt`）不变。

**② 用什么技术**
- 单行替换：`enkeep/client.js:1336`；
- 因 `1364` 的 `title: it.label` 与 `1368` 的显示文本都取 `it.label`，两者自动同步，无需分别处理。

**③ 验收与成功标准**
- diff 仅该行一处变化（外加步骤 1 新增函数）；
- 下区外派行显示 `xxx`，不再出现 `目录名: 任务 ` 前缀；
- 悬浮提示与显示文本一致；
- 点击打开、圆点状态、排序、计数、`dispatchLimit` 截断全部保持原行为（逻辑未触碰）。

### 步骤 3｜回归确认（改动范围检查）

**① 做什么（功能）**
确认未触碰不该动的内容：
- `sessionLabel()` 原文逐字未变（上区列表 / composer chip 行为不变）；
- `dsh-assistant` 无任何改动；
- `rawTitle`、重命名、归档、置顶、工作区、`+A`/`+S` 相关代码无改动；
- 无 CSS / package.json 改动。

**② 用什么技术**
- `git diff` 逐行审阅（对照 §2 证据表）；
- 代码审查（分级结论：Critical / Important / Minor + file:line + 显式结论）。

**③ 验收与成功标准**
- `git diff --stat` 只含 `client.js` 一个文件；
- 审查结论为"通过"或"修复后通过"，无 Critical/Important 未修复项。

### 步骤 4｜打包安装与实测

**① 做什么（功能）**
- 打包 enkeep tarball（版本号递增，参照上次 `dsh-enkeep-0.1.0-20261125-1130.tgz` 命名规律）；
- 安装到 web profile：`dsh plugin --profile web add <tarball>`；
- 重启 DSH（停旧 `dsh web` 进程 → `dsh web` 启动）；
- 实测 GUI 与下区显示。

**② 用什么技术**
- enkeep 既有打包脚本（参照仓库内 `package.json` scripts / 上次打包方式）；
- `dsh plugin --profile web add` + `Get-NetTCPConnection -LocalPort 3080` 找旧 PID + `Start-Process dsh web`；
- 用 GUI HTTP 200 + 会话数据接口验证。

**③ 验收与成功标准**
- 安装后 `dsh plugin --profile web list` 显示新版本；
- GUI `http://127.0.0.1:3080` 返回 200；
- 下区外派名称不再含 `任务` 前缀与目录名前缀（有外派会话时实测）；若无活跃外派会话，至少验证公共 `sessionLabel()` 未变、上区名称仍带目录名；
- `node --check` 与打包无报错；无 PENDING/FAILED 状态。

---

## 4. 方案自审（显式结论）

| 检查项 | 结论 |
|---|---|
| 目标与依据 | ✅ 单一目标，直接对应反馈 |
| 改动范围 | ✅ 仅 enkeep 下区显示层，1 文件；不动 assistant / 数据流 / 存储 / CSS |
| 回归风险 | ✅ `sessionLabel()` 与上区不受影响；无前缀会话原样显示 |
| 重复/多余 | ✅ 无重复逻辑，无新增依赖 |
| 验证手段 | ✅ node --check + git diff + 代码审查 + 打包安装 + GUI 实测 |
| 遗漏 | ✅ 悬浮 title 与显示文本同源自动同步；回退路径已覆盖空 title |

**方案审核结论：通过。** 可进入实施（用户已明确授权直接执行）。
