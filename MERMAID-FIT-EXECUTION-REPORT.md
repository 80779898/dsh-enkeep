# dsh-enkeep 内建 Mermaid 图表宽度自适应 — 执行报告

> 对应计划：`MERMAID-FIT-PLAN.md`（方案审核"修正后通过"）
> 状态：步骤 1–4、6 已执行并验收；步骤 5 的**浏览器运行时部分待用户重启 + 强刷后验证**（宿主重启由用户执行，助手未代为重启）。
> 本报告不含提交/推送。

---

## 1. 执行摘要

| 步骤 | 内容 | 结果 |
|---|---|---|
| 1 | 冻结基线与备份 | **通过** |
| 2 | 新增独立 mermaid-fit `<style>` 注入 | **通过** |
| 3 | 静态审计 | **通过** |
| 4 | 打包并安装到 web profile | **通过** |
| 5 | 运行时验收 | **部分完成**（静态/服务层已验；浏览器场景待用户重启 + 强刷） |
| 6 | 收尾文档与状态归档 | **通过** |

**关键异常与处置**：执行期间发现另一进程并发改造同一仓库（"左栏模式"），且并发操作插件管理器。为避免把他人半成品打包进用户环境，改用 `git archive HEAD` 导出干净源码树，**只把本方案的 36 行新增应用其上**，从临时目录打包，完全隔离并发改动（详见 §3）。

---

## 2. 步骤逐项记录

### 步骤 1：冻结基线与备份 — 通过

- HEAD：`b77d0da375cb121c2cf2ee2b88cf4fadcf4be158`（`b77d0da 2026-12-02 feat(activity): 置顶持久化…`）
- 备份：`client.js.bak-before-mermaid-fit`
  - 源与备份 SHA256 均 `30C97659285300648450C9EDBAE6D8796FF2FB78EB2C867CD7FA6D4B2F426C9F`
  - git blob 均为 `6df2a05abd6c1f8b0d4085c7df06cbc2d629710d`（= HEAD 版本，已验证）
- dsh-mermaid `0.5.2` 四个关键文件 SHA256（基线，后续复算全部一致）：

| 文件 | SHA256 |
|---|---|
| `package.json` | `01ADAC67EE3C32B895520A1338C0EB8A995E8AC1EA8D74F6335769E2AF8A5F64` |
| `lib/client.js` | `923AE1BB28B06C5415A1BBA3D3987BC1BD68720CC7E1748FBA95035C6EB1821C` |
| `lib/index.js` | `B5CBB2303E19F3956D68CF2C79DFA978F4B14DDBCE21B0CA1A92C490CDFB16C2` |
| `lib/card.css` | `003DCEA3122D9DDC17C41CEB394397C37C054CF463F1F0FCEC947060DC414C5E` |

- `card.css` 两处根因原文已记录（L2 画布高度、L34 高度锁死、L40 宽度被高度×比例压缩）。

**验收**：4/4 PASS。

### 步骤 2：新增独立 mermaid-fit 样式注入 — 通过

- 在 `client.js` 新增三块（仅新增，未改任何现有函数体）：
  1. `MERMAID_FIT_STYLE_ID = 'enkeep-mermaid-fit'` + `MERMAID_FIT_CSS`（两条 `html body` 高 specificity 规则）
  2. `installMermaidFitStyle()`（幂等 `querySelector` 查重 + `style.remove()` disposer）
  3. `apply(ctx)` 中无条件 `ctx.effect(..., 'enkeep: mermaid fit')`
- `node --check client.js` PASS；三块标识各出现 1 次；`index.js` / `package.json` 未新增配置项。

**验收**：7/7 PASS（`git diff --stat` 仅 client.js +36 行；因并发进程同时改了其它文件，见 §3，实际打包使用隔离树）。

### 步骤 3：静态审计 — 通过

| 维度 | 结果 | 说明 |
|---|---|---|
| 需求覆盖 | PASS | 宽度铺满、高度自适应、完整显示分别对应两条 CSS 规则 |
| 越界 | PASS | 隔离树中 `index.js` / `package.json` / `cordis.patch.yml` / `locale/zh.json` / `docs/DETAIL.md` 均等于 HEAD blob；`client.js` 与已验证 HEAD 备份差异仅 **+36 行、2 个 hunk**（`@@ -79`、`@@ -3647`） |
| 无害性 | PASS | 选择器仅匹配 `.dsh-mmd*`；无通用选择器；无 dsh-mermaid 时为死规则 |
| 回滚 | PASS | `client.js.bak-before-mermaid-fit` 可还原；dsh-mermaid 四文件 SHA 复算全部一致（未触碰） |
| 语法 | PASS | 隔离树 `client.js` `node --check` PASS |

**显式结论：通过。**

### 步骤 4：打包并安装 — 通过

- 旧 tgz 备份：`vendor\dsh-enkeep-0.1.0.tgz.bak-before-mermaid-fit`（246,500 字节）
- 打包来源：**干净 HEAD 树**（`git archive HEAD` → 临时目录 → 仅应用本方案 36 行）
- 新包：`vendor\dsh-enkeep-0.1.0.tgz`，208,274 字节，29 个文件，shasum `95c05a4001c6e9a948e36dc2cd98ed5600a710d5`
- 包内容验证 6/6 PASS：client.js 与隔离树一致、mermaid-fit 标识齐全、CSS 规则存在、`index.js`/`cordis.patch.yml` 无 `sidebarMode` 污染
- 安装：`dsh plugin --profile web remove dsh-enkeep` → `add <tgz>` 成功
- 安装副本验收：四项标识各 1 次，`sidebarMode` 污染 False

**插曲（已修复）**：并发进程把误生成的 `dsh-assistant-0.1.0.tgz` 引用写入 profile，而该文件被助手误删，导致 pnpm 连续报 `ENOENT`。已从 `C:\dev\dsh-assistant` 源码重新打包同名 tgz（shasum 与误生成版一致 `64405d5e…`），profile 恢复正常后安装成功。

**验收**：6/6 PASS。

### 步骤 5：运行时验收 — 部分完成

**已完成的静态/服务层验证**：
- GUI `http://127.0.0.1:3080` HTTP 200；
- dsh-mermaid 四文件 SHA 复算与步骤 1 基线全部一致（未触碰第三方）；
- 端口 3080 仍由原进程 PID 6000 持有（**未重启宿主**）。

**待用户执行的动作**（助手不代为重启）：
1. 重启 DSH Web（用户自行决定时机）；
2. 浏览器 **Ctrl+F5 强刷**（card.css 带 `max-age=31536000, immutable` 缓存，不强刷会看到旧样式）。

**重启后需验证的场景**（按计划 §3 步骤 5）：

| 场景 | 验收点 | 预期 |
|---|---|---|
| A 有 dsh-mermaid | SVG 宽度 == `.dsh-mmd-pane.clientWidth`（卡片内容区，非聊天栏整宽） | 铺满卡片 |
| A | 高度随 viewBox 比例自动变化，窄屏更高 | 自适应 |
| A | `.dsh-mmd-pane` 无滚动（`scrollHeight == clientHeight`） | 完整显示 |
| A | 窄屏/宽屏各一次 | 响应式 |
| A | 全屏查看仍可用 | PASS |
| B 无 dsh-mermaid | dsh-enkeep 既有功能无回归 | 零影响 |
| C 回归 | 设置页/活动栏/会话切换正常 | PASS |
| 已知取舍 | 卡片内 zoom / Fit 失效；编辑视图短图留白 | 非 FAIL |

> 场景 B 若需 remove dsh-mermaid，**必须先经用户明确授权**，验证后立即装回。

### 步骤 6：收尾文档与状态归档 — 通过

- 本报告即执行记录；回滚与升级提醒见 §4；未提交、未推送。

---

## 3. 并发改造隔离说明（重要）

执行期间（12:03–12:12）检测到另一进程持续修改 `C:\dev\dsh-enkeep`：
- `index.js`：`showLauncher` → `sidebarMode`（左栏模式配置）
- `cordis.patch.yml`：`showLauncher: true` → `sidebarMode: enkeep`
- `locale/en.json`、`locale/zh.json`、`docs/DETAIL.md`：描述改为"把活动会话列表放进左侧栏…"
- `client.js`：活动栏被重写为左侧栏（`ActivityBar` → `ActivityList` 等）

**处置**：未回滚、未覆盖、未参与这些改动。用 `git archive HEAD` 导出干净树，只应用本方案 36 行后打包；包内 `index.js` / patch 均无 `sidebarMode`。用户工作区的并发改动原样保留。

---

## 4. 回滚与升级提醒

**回滚（如需）**：
1. 还原源码：`Copy-Item client.js.bak-before-mermaid-fit client.js -Force`
2. 重新打包安装：从干净 HEAD 树 `npm pack`，再 `dsh plugin --profile web remove dsh-enkeep` + `add <tgz>`
3. 旧包也可用：`vendor\dsh-enkeep-0.1.0.tgz.bak-before-mermaid-fit`
4. 重启 + 强刷

**升级提醒**：
- **dsh-mermaid 升级不影响本方案**（我方不改其文件，只靠高 specificity 覆盖其 CSS）。
- **dsh-enkeep 自身升级/重装会丢失这 36 行**，需重新追加。
- 若并发的"左栏模式"改造完成并打包安装，会覆盖本次安装的 mermaid-fit 版本；届时需把这两项合并（在新 client.js 中重新追加 mermaid-fit 三块）。

---

## 5. 显式结论

- 步骤 1–4、6：**通过**
- 步骤 5：静态/服务层**通过**；浏览器运行时验证**待用户重启 + 强刷后完成**
- 未触碰 dsh-mermaid（四文件 SHA 复算一致）、未触碰宿主、未提交、未推送、未代为重启

**总体结论：本方案的实现与安装已完成并通过全部可自动执行的验收；剩余运行时验收需用户重启并强刷后按 §2 步骤 5 场景表执行。**

---

## 6. 二次审核（用户要求，13:06 复核）

### 6.1 复核结果：发现 1 处 Minor 问题，其余全部 PASS

| # | 级别 | 发现 | 影响 | 处置 |
|---|---|---|---|---|
| 1 | **Minor** | 打包来源为 `git archive HEAD`，其中含 `docs/douyin/2026-10-22-hot.md`；而工作区中该文件本处于 `D`（已删除，非本任务所致）。因此安装包比工作区多带回一个历史文档 | **仅文档，不影响运行**；client.js / index.js / patch / locale 均等于 HEAD 或预期值 | 如实记录；若要严格一致需重新打包安装（属新动作，未擅自执行） |
| 2 | PASS | 安装副本未被并发的"左栏模式"覆盖：`MERMAID_FIT` 标识齐全、`sidebarMode`/`ActivityList` 计数为 0、`index.js` 无污染 | — | — |
| 3 | PASS | 包内 client.js 与安装副本逐字节一致；仅 +36 行、0 删除 | — | — |
| 4 | PASS | 10 个 `*_STYLE_ID` 全部唯一，无 id 冲突 | — | — |
| 5 | PASS | CSS specificity 复核：`html body` 前缀达 (0,1,3)，高于对方 (0,1,1)；对方 height/overflow/display/width 无 `!important`，我方有，必胜；`max-width` 同值不冲突 | — | — |
| 6 | PASS | 回滚链完整：备份 blob = HEAD blob，旧包备份存在 | — | — |
| 7 | PASS | dsh-mermaid 四文件 SHA 复算与基线一致（未触碰）；未提交、未推送、未重启 | — | — |
| 8 | PASS | 报告中 208,274 字节 / 29 文件 / 误删重建事件均与实际一致 | — | — |

### 6.2 审核结论

**显式结论：通过（含 1 项 Minor 已知问题，不影响功能）。**

被并发进程改动的工作区文件（`client.js` 现同时含本方案 36 行与左栏改造；`index.js` / patch / locale / DETAIL.md）**原样保留，未被助手回滚或覆盖**。安装包是隔离的干净版本，二者互不影响。若后续"左栏模式"完成并打包，需按 §4 升级提醒合并这两项改动。
