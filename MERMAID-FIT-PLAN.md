# dsh-enkeep 内建 Mermaid 图表宽度自适应开发计划

> 本计划只规划步骤与内容（功能、技术、完成定义、验收项、成功标准），不含时间估算。
> 状态：**方案已审核（结论见 §6），尚未执行**；打包/安装/重启均需用户另行授权。
> 目标：让 dsh-mermaid 渲染出的图表宽度铺满聊天栏、高度按 SVG 比例自适应，在聊天界面里完整显示，无需卡片内滚动。

---

## 0. 背景与决策

### 0.1 用户诉求

1. dsh-mermaid 装好后，图表渲染"显示不太好"——被限制在固定高度的画布里，宽图要滚动才看得全；
2. 希望**宽度与聊天栏一致，以宽度为准，动态算高度**，聊天界面就能看到全部内容；
3. **优先在 dsh-enkeep 里实现**，而不是改 dsh-mermaid 的文件；
4. 明确边界：**不装 dsh-mermaid 时，dsh-enkeep 一切功能不受影响**。

### 0.2 已确认的决策

| 决策 | 结论 |
|---|---|
| 归属 | 做进 dsh-enkeep 的 `client.js`，不碰 dsh-mermaid 安装目录（避免其升级覆盖） |
| 实现方式 | 复用 dsh-enkeep 已有的 `<style>` 注入模式，新增独立样式 ID（不复用 `enkeep-wide`，后者只在 `chatWidth === 'wide'` 时挂载，不能无条件生效） |
| 生效控制 | **无条件注入**（idempotent + disposer），不新增配置开关；无 dsh-mermaid 时为"死规则"，零影响 |
| 优先级策略 | 用 `html body` 前缀抬高选择器 specificity，压过 dsh-mermaid 后加载的 `<link>` 样式，不依赖加载顺序 |
| 不改的东西 | 不动 dsh-mermaid 源码/配置、不改 DSH 宿主、不改 dsh-enkeep 的业务逻辑与设置 schema、不提交/推送 |

### 0.3 非目标（明确不做）

- 不改 dsh-mermaid 的 `card.css` / `client.js` / `index.js`，不 reinstall 它；
- 不做配置开关、不做用户可切换的"宽度模式"；
- 不改活动列表、右栏、聊天宽度、置顶、排序等既有功能；
- 不改 `index.js`（schema）与 `package.json`（依赖）；
- 本计划内不自行打包、安装、重启宿主。

---

## 1. 技术依据（本机实测证据）

记 `<DM>` = `C:\Users\mason\.dsh\profiles\web\node_modules\dsh-mermaid`

| 事实 | 证据 | 对方案的影响 |
|---|---|---|
| dsh-enkeep 有成熟 style 注入模式 | `client.js` 的 `installWideStyle` / `installActivityStyle` / `installLastPromptStyle` 等：`document.head.appendChild(style)` + `style.dataset.pluginCss = <ID>` 幂等去重 + `return () => style.remove()` disposer | 直接照此模式新增一个 install 函数，零新机制 |
| 有现成的无条件 effect 挂点 | `client.js` 中多处 `ctx.effect(() => { const stop = installXxxStyle(); return () => stop() }, 'enkeep: xxx')` | 新增一个同类 effect 即可，不动现有逻辑 |
| `installWideStyle` 受配置控制 | `applyWidth()` 仅在 `value.chatWidth === 'wide'` 时调用它 | **不能复用**；必须独立 ID + 独立 effect 才能无条件生效 |
| dsh-mermaid 用 `<link>` 注入样式 | `<DM>\lib\client.js` 的 `Ir()`：`document.createElement("link"); rel="stylesheet"; href="/dsh-mermaid/card.css?rev=003dcea3122d"` 插入 `document.head` | 与我们的 `<style>` 同在 head，存在加载顺序竞态 → 必须靠 specificity 取胜 |
| 高度锁死根因 | `<DM>\lib\card.css:2` `--dsh-mmd-canvas-height:min(360px,40vh)`；`:34` `.dsh-mmd-pane:has(>svg){height:var(--dsh-mmd-canvas-height);overflow:auto}` | 需覆盖 `height` 与 `overflow` |
| 宽度被压根因 | `<DM>\lib\card.css:40` `.dsh-mmd-pane>svg` 的 `width:calc(max(...,min(100%,原始宽度,**画布高度×宽高比**))*scale)`，`max-width:none!important` | 需覆盖 `width` 与 `max-width` |
| 两处原规则 specificity | `.dsh-mmd-pane:has(>svg)` 与 `.dsh-mmd-pane>svg` 均为 `(0,1,1)`（class 1 + 元素 1） | 用 `html body .dsh-mmd-pane...` 提到 `(0,1,3)`，同为 `!important` 时我方胜出 |
| CSS 缓存 | `<DM>\lib\index.js:1020` `cache-control: public, max-age=31536000, immutable`；`/dsh-mermaid/card.css?rev=...` | 验收时需浏览器强刷（Ctrl+F5），否则看到旧样式 |

---

## 2. 现状与目标态

| 项 | 现状 | 目标态 |
|---|---|---|
| Mermaid 图表宽度 | 受原始宽度与画布高度双重限制，不铺满聊天栏 | 宽度 = 聊天栏内容宽度（100%） |
| Mermaid 图表高度 | 锁在 `min(360px,40vh)`，超出滚动 | 按 SVG viewBox 比例自动计算，完整显示 |
| 承载位置 | dsh-mermaid 自己的 card.css | dsh-enkeep 注入的无条件 `<style>` |
| 不装 dsh-mermaid | — | dsh-enkeep 零影响（死规则） |
| dsh-mermaid 升级 | — | 我方样式不受影响（不碰其文件） |
| 卡片内 zoom / Fit | 可用 | 预期失效（宽度固定 100% 后 scale 不再改宽度）；全屏查看不受影响 |

---

## 3. 开发步骤

### 步骤 1：冻结基线与备份

**功能**
- 记录改动前的可复核状态，确保任何改动可精确回滚。

**技术**
- `git -C C:\dev\dsh-enkeep status --short` 与 `git rev-parse HEAD` 记录当前提交（`b77d0da`）；
- 备份 `client.js` → `client.js.bak-before-mermaid-fit`；
- 记录 dsh-mermaid 版本（`0.5.2`）与两处 CSS 原文片段作为对照基准；
- **记录 dsh-mermaid 关键文件 SHA256**（`package.json`、`lib/client.js`、`lib/index.js`、`lib/card.css`）作为步骤 3「未触碰」的验算基准；
- 记录"无 dsh-mermaid"场景的既有行为基线（活动列表/聊天宽度/右栏/置顶等照常）。

**本步完成定义**
- 备份文件存在且与改前 `client.js` 字节一致；HEAD 与改动清单存档于执行报告。

**验收项**
1. 备份文件 SHA256 与改前源码一致；
2. `git status` 显示仅预期未跟踪文档，无意外改动；
3. dsh-mermaid 版本与 CSS 两处原文已记录；
4. dsh-mermaid 四个关键文件的 SHA256 已记录，可供步骤 3 复算。

**成功标准**
- 4 项全 PASS；回滚路径明确（还原备份即可）。

---

### 步骤 2：新增独立 mermaid-fit 样式注入

**功能**
- dsh-enkeep 无条件向 `document.head` 注入一段样式，使 dsh-mermaid 卡片：
  - 画布容器高度自适应、不滚动；
  - SVG 宽度铺满聊天栏、高度按 viewBox 比例自动；
- 不装 dsh-mermaid 时该样式匹配不到任何元素，零影响。

**技术**
- 在 `client.js` 顶部 CSS 定义区新增（紧邻其它 `*_STYLE_ID` / `*_CSS`）：

```js
const MERMAID_FIT_STYLE_ID = 'enkeep-mermaid-fit'
const MERMAID_FIT_CSS = [
  // html body 前缀：specificity (0,1,3) > dsh-mermaid 的 (0,1,1)
  'html body .dsh-mmd-pane:has(>svg){',
  'height:auto!important;overflow:visible!important;display:block!important;',
  '}',
  'html body .dsh-mmd-pane>svg{',
  // max-width:none 与对方同值，属防御性冗余：对方升级若把它改成具体值，我方仍能铺满
  'width:100%!important;max-width:none!important;height:auto!important;margin:0!important;',
  '}',
].join('\n')
```

> 说明：曾拟加 `min-height:0!important`，经审核删除——对方 `.dsh-mmd-pane` 本体无 `min-height`（仅 `[data-state='loading']` 有，而本规则靠 `:has(>svg)` 只在有 SVG 时命中，二者不冲突），该声明属多余。

- 新增 install 函数，完全照搬 `installActivityStyle()` 结构：

```js
function installMermaidFitStyle() {
  if (typeof document === 'undefined') return () => {}
  const existing = document.querySelector(`style[data-plugin-css="${MERMAID_FIT_STYLE_ID}"]`)
  if (existing) return () => {}
  const style = document.createElement('style')
  style.dataset.plugin = 'dsh-enkeep'
  style.dataset.pluginCss = MERMAID_FIT_STYLE_ID
  style.textContent = MERMAID_FIT_CSS
  document.head.appendChild(style)
  return () => style.remove()
}
```

- 在 `apply(ctx)` 中新增一个无条件 effect（与 `'enkeep: last prompt bar'` 同款）：

```js
ctx.effect(() => {
  const stop = installMermaidFitStyle()
  return () => stop()
}, 'enkeep: mermaid fit')
```

**本步完成定义**
- `client.js` 中出现上述常量/函数/effect 三块；未改动任何现有函数体；未新增配置项。

**验收项**
1. `node --check client.js` PASS；
2. 静态：三块代码齐全，`MERMAID_FIT_STYLE_ID` 三处引用一致；
3. 静态：CSS 含 `html body` 前缀与 `!important`，覆盖 `height`/`overflow`/`width`/`max-width`；
4. 静态：install 函数为幂等（`querySelector` 查重）+ disposer（`style.remove()`）；
5. 静态：effect 无条件（无 `if`/配置读取），且返回 cleanup；
6. 静态：`index.js` / `package.json` 无改动；
7. Host mock `apply` PASS（模拟 `ctx.effect` 立即执行回调，确认 install 被调用且不抛错；head 中生成对应 style 节点）。

**成功标准**
- 以上 7 项全 PASS，且 `git diff --stat` 仅 `client.js` 一个文件变更。

---

### 步骤 3：静态审计（不改文件的独立复核）

**功能**
- 以"第三方视角"复核改动是否达成目标、是否越界、是否可回滚。

**技术**
- 逐条比对需求 → 代码：`html body` specificity、`!important` 覆盖的四属性、无条件挂载、幂等/清理；
- 越界检查：`git diff` 确认只动 `client.js`，`dsh-mermaid` 目录未被触碰；
- 无害性检查：CSS 选择器仅匹配 `.dsh-mmd*` 类，无通用选择器（`*` / `body` 裸规则），确认不影响其它元素；
- 回滚演练（只验算不执行）：还原备份 + `node --check` 即回到基线。

**本步完成定义**
- 审计结论写入执行报告，含逐项 PASS/FAIL 与显式结论。

**验收项**
1. 需求覆盖审计 PASS（宽度/高度/完整显示三目标均有对应规则）；
2. 越界审计 PASS（仅 client.js 变更；dsh-mermaid 目录 SHA 未变）；
3. 无害性审计 PASS（无通用选择器；无 dsh-mermaid 时规则不命中任何元素）；
4. 回滚审计 PASS（备份可还原、语法可校验）。

**成功标准**
- 4 项全 PASS，显式结论"通过"，方可进入步骤 4。

---

### 步骤 4：打包与安装（授权后执行）

**功能**
- 把改动后的 dsh-enkeep 打成 tgz 并安装到 `web` profile，使宿主可加载新代码。

**技术**
- `npm pack --pack-destination C:\Users\mason\.dsh\profiles\web\vendor`，产物 `dsh-enkeep-0.1.0.tgz`；
- 打包前备份当前 tgz 为 `dsh-enkeep-0.1.0.tgz.bak-before-mermaid-fit`；
- `dsh plugin --profile web remove dsh-enkeep` → `dsh plugin --profile web add <tgz>`；
- 解包校验包内 `client.js` 与源码逐字节一致，且包含 `MERMAID_FIT_STYLE_ID` / `html body .dsh-mmd-pane`；
- 安装副本校验：`~/.dsh/profiles/web/node_modules/dsh-enkeep/client.js` 同样含上述标识；
- **重启宿主由用户执行，本计划不代为重启**。

**本步完成定义**
- 包内容与安装副本均校验 PASS；用户完成重启 + 浏览器强刷（Ctrl+F5，因 card.css  immutable 缓存）。

**验收项**
1. 打包成功、tgz 存在且非空；
2. 包内 client.js 与源码一致；
3. 包内含 mermaid-fit 标识；
4. remove/add 命令成功，`dsh plugin --profile web list` 显示 enkeep；
5. 安装副本含 mermaid-fit 标识；
6. 用户确认已重启宿主并强刷浏览器。

**成功标准**
- 6 项全 PASS。

---

### 步骤 5：运行时验收（重启 + 强刷后）

**功能**
- 真实浏览器场景验证目标效果与无害性。

**技术**
- 场景 A（有 dsh-mermaid）：让模型输出一段 Mermaid 代码（如 `flowchart LR; A[开始]-->B[结束]`），检查渲染卡片：
  - 图表 SVG 宽度 == **卡片内容区宽度**（即 `[data-conversation-content]` 内容宽减去卡片 `.dsh-mmd-body` 的左右 padding 24px 与边框 2px；DevTools 实测 `svg.getBoundingClientRect().width` 对比 `.dsh-mmd-pane` 的 `clientWidth`）；**不做"等于聊天栏整宽"的等值断言**（卡片有内边距，那是合理的视觉留白，不是缺陷）；
  - 图表高度随 viewBox 比例自动变化，不再锁 360px / 40vh（同一图表在窄屏下高度应大于宽屏）；
  - 卡片内无滚动条（`.dsh-mmd-pane` 的 `scrollHeight == clientHeight`，因 `overflow:visible` 后不再形成滚动容器），无需拖动即可看全；
  - 窄屏/宽屏各验一次（窗口宽度变化后图表宽度跟着变、高度按比例变）。
- 场景 B（无 dsh-mermaid）：**优先用只读方式**——另选一个未安装 dsh-mermaid 的 profile（如 `headless`/`daverify`）或临时停用该插件来验证；**若必须 remove 已装的 dsh-mermaid，需用户明确授权，且验证后立即装回**。确认 dsh-enkeep 活动列表、聊天宽度、右栏、置顶、常用词等既有功能全部照常。
- 场景 C（回归）：dsh-enkeep 设置页可打开、配置项可读写、活动栏可点击、会话切换正常。
- 已知预期：卡片内 zoom / "Fit card" 按钮失效（不算 BUG，属设计取舍）；全屏查看仍正常。

**本步完成定义**
- 三个场景逐项记录结果，异常项定位并修复后复验。

**验收项**
1. 场景 A 四项全 PASS（宽度对齐、高度自适应、无滚动、响应式）；
2. 场景 A 全屏查看仍可用（PASS）；
3. 场景 B 既有功能无回归（PASS）；
4. 场景 C 回归项全 PASS；
5. zoom/Fit 失效已被确认并接受（记录为已知取舍，非 FAIL）。

**成功标准**
- 1–4 全 PASS 且第 5 项已确认；任一 FAIL 则回到步骤 2 修复后重跑步骤 3–5。

---

### 步骤 6：收尾文档与状态归档

**功能**
- 固化执行结果、回滚方式、后续注意事项。

**技术**
- 编写 `MERMAID-FIT-EXECUTION-REPORT.md`：每步实施记录、验收表、显式结论；
- 记录回滚命令（还原 `client.js.bak-before-mermaid-fit` → 重新打包安装 → 重启 + 强刷）；
- 记录升级提醒：dsh-mermaid 升级不影响本方案；dsh-enkeep 自身升级/重装需重新追加这 20 行；
- 更新本计划文档状态为"已执行"。

**本步完成定义**
- 执行报告存在且含显式结论；回滚与升级提醒已写明。

**验收项**
1. 执行报告含步骤 1–5 的逐项结果与显式结论；
2. 回滚路径可照文档复现；
3. 升级提醒完整。

**成功标准**
- 3 项全 PASS；未提交、未推送；安装/重启均由用户授权执行。

---

## 4. 风险与取舍（需在验收时确认）

| 风险/取舍 | 说明 | 处理 |
|---|---|---|
| 卡片内 zoom / Fit 失效 | 宽度固定 100% 后 `--dsh-mmd-inline-scale` 不再改变显示宽度 | 接受为设计取舍；全屏查看仍可缩放 |
| 超宽图变很高 | 以宽度为准的必然结果，聊天记录被拉长 | 用户诉求即"看到全部内容"，接受 |
| 图表水平对齐变化 | 对方 SVG 为 `margin:auto`（居中）；本方案改 `margin:0`（左对齐铺满）。铺满后居中已无视觉意义 | 接受；步骤 5 场景 A 确认 |
| 编辑视图短图留白 | `card.css:68` 的 `min-height:calc(360px + 42px)` 未被本方案覆盖（编辑面板属编辑器布局，不应无限拉长）；高度小于约 360px 的图在编辑视图下方会留白 | 接受；聊天视图（Diagram）才是本次目标，编辑视图留白不影响完整显示 |
| 卡片内边距 | `.dsh-mmd-body{padding:10px 12px}` 使 SVG 比聊天栏内容窄 24px+2px 边框 | 属合理视觉留白；验收按卡片内容区宽度而非聊天栏整宽（见步骤 5） |
| 选择器 specificity 依赖 `:has()` | 目标浏览器需支持 `:has()`（Edge/Chrome 新版均支持） | 步骤 5 实测确认；不支持则退化为不生效（不破坏其它功能） |
| dsh-enkeep 自身升级覆盖 | 升级/重装 dsh-enkeep 会丢失这 20 行 | 步骤 6 文档写明升级提醒 |
| 无 dsh-mermaid 时 | 样式为死规则 | 步骤 5 场景 B 实测确认零影响 |

---

## 5. 约束复述

- 只规划步骤与内容，不含时间估算；
- 未经用户明确确认，不执行任何步骤（尤其打包/安装/重启）；
- 不提交、不推送；
- 不修改 dsh-mermaid、DSH 宿主、其它插件；
- 全局指令要求：方案先审核、执行后审核验收、显式 PASS/FAIL、不默认通过。

---

## 6. 方案审核（显式结论）

| 审核维度 | 结果 | 理由 |
|---|---|---|
| 目标与依据 | 通过 | 三项目标（宽度/高度/完整显示）均映射到 card.css 两处根因，且 `<style>` 注入模式有本机代码证据 |
| 改动范围 | 通过 | 仅 `client.js` 约 20 行新增；不动第三方插件、宿主、schema、业务逻辑 |
| 无害性 | 通过 | 选择器仅匹配 `.dsh-mmd*`；无 dsh-mermaid 时为死规则；步骤 5 场景 B 专验 |
| 优先级策略 | 通过 | `html body` 前缀把 specificity 从 (0,1,1) 提到 (0,1,3)，同为 `!important` 时我方胜出，不依赖加载顺序 |
| 可回滚 | 通过 | 步骤 1 备份 + 步骤 6 回滚文档；dsh-mermaid 文件从未触碰 |
| 验收完备 | 通过 | 每步均有完成定义、验收项、成功标准；失败有回退路径（步骤 5 → 步骤 2） |
| 约束合规 | 通过 | 无时间估算；打包/安装/重启均需用户授权；不提交不推送 |

### 6.1 二次审核发现的问题与修正（本次）

| # | 级别 | 发现 | 修正 |
|---|---|---|---|
| 1 | Important | 步骤 5 宽度验收写"对齐聊天栏整宽"不可达——卡片有 padding 24px + border 2px，严格等值会误判 FAIL | 改为按卡片内容区宽度验收（`svg` 对比 `.dsh-mmd-pane.clientWidth`），并说明留白合理 |
| 2 | Important | 步骤 3"dsh-mermaid 目录未触碰"缺验算基准——步骤 1 未记录 SHA | 步骤 1 增加四个关键文件 SHA256 记录，验收项增至 4 条 |
| 3 | Important | 步骤 5 场景 B 的 remove 操作未写明需用户授权，触碰红线 | 改为优先只读 profile 验证；必须 remove 时需明确授权并装回 |
| 4 | Minor | CSS 中 `min-height:0!important` 多余（对方 pane 无该属性，loading 规则不冲突） | 删除；并在步骤 2 说明原因 |
| 5 | Minor | `max-width:none!important` 与对方同值，属冗余但为防御性保留（对方升级若改值仍能铺满） | 保留并在代码注释中说明"防御性冗余" |
| 6 | Minor | 未记录 `margin:auto→0`（居中变左对齐）与编辑视图 `min-height` 未覆盖两项取舍 | 补入 §4 风险与取舍表 |

> 未发现：不应修改/删除的内容被改动（方案只新增约 20 行、不删任何现有代码）；未触碰 dsh-mermaid / 宿主 / schema / 业务逻辑；未发现步骤间重复或矛盾。

**显式结论：修正后通过。** 本方案可执行，但**尚未执行任何步骤**；等待用户明确确认后再从步骤 1 开始。
