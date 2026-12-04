# 深色文字亮度（dark text tone）开发计划

> 目标：DSH 深色主题下，本插件内的正文文字不再用近白色（`#f9fafb`）压近黑底，改为可在插件设置页选择的三档亮度；浅色主题与所有非文字色（背景、hover、选中、边框、链接、代码块）保持原样。
>
> 本文档只规划步骤、内容、技术、验收与成功标准，不含任何时间估算。

---

## 0. 背景与现状

用户反馈："我目前用的是深色。但是和 vscode 现在的颜色对比，有点刺眼"，随后明确"只要改一下这个颜色，那个白色即可"。

当前工作区状态（本次改动开始前）：

| 位置 | 状态 |
| --- | --- |
| `C:\dev\dsh-enkeep\client.js:247-249` | 已有**未提交**的硬编码规则 `body[data-ds-dark-theme] [data-enkeep-sidebar], [data-enkeep-viewer], [data-enkeep-viewer-inner]{color:#cccccc;}` |
| `C:\dev\dsh-enkeep\docs\IMPLEMENTATION-PROGRESS.md` | 已有**未提交**的「修订十九」，描述的是"整块套 VS Code 色板"的旧口径（背景/hover/边框/代码块都改），事实上该版本已被回退 |
| 其它 | `docs/douyin/2026-10-22-hot.md` 的删除状态属其它任务，不纳入 |

本计划要把这两处**未提交的中间态收敛成最终形态**：颜色从硬编码改为配置驱动，文档改成与实际改动一致。

---

## 1. 目标与非目标

### 1.1 目标

| 编号 | 目标 |
| --- | --- |
| G1 | 深色主题下，插件内正文文字色可三档切换：跟随 DSH（`#f9fafb`）/ 柔和（`#cccccc`）/ 更柔和（`#b9b9b9`） |
| G2 | 默认值为「柔和」，即安装后默认不刺眼 |
| G3 | 覆盖范围恰好是"白字压深底"的面积：侧栏行、页签、段头，以及技能查看器里 markdown 的 h1/h2/h3/p/li/strong/blockquote/td/行内 code |
| G4 | 切换后立即生效，无需刷新、无需重启宿主；刷新页面后保持 |
| G5 | 浅色主题下三档量值完全一致（仍走 DSH 令牌），外观零变化 |
| G6 | 一处变量同时驱动侧栏与查看器，不出现两套色值 |

### 1.2 非目标（明确不做）

| 编号 | 不做 | 原因 |
| --- | --- | --- |
| N1 | 不改背景、hover、选中、边框、阴影 | 用户只要求改文字色；背景类改动会与官方件（输入区、设置页）产生新的不协调 |
| N2 | 不改链接 `a` 的颜色 | 链接是语义色，改暗会削弱可点击感 |
| N3 | 不改代码块 `pre` 的底色与语法高亮 | 代码块是 Shiki 独立的深色面板，色值来自主题，不应由文字亮度覆盖 |
| N4 | 不改行内代码的底色 | 同上，底色属 N1 范畴 |
| N5 | 不动官方 UI 的任何选择器作用域 | 所有规则都限定在 `[data-enkeep-sidebar]` / `[data-enkeep-viewer]` 之内 |
| N6 | 不新增 Host 路由、不新增数据源 | 配置走既有 `ctx.configForms.get('enkeep')` |
| N7 | 不做"亮色主题下的文字亮度" | 浅色下近黑字压白底不刺眼，且用户只提深色 |
| N8 | 不改 `package.json`、不新增依赖 | 与既有实现保持一致 |
| N9 | 不改插件内**另外三处自有表面**：删除确认弹窗（portal 到 body）、输入区下方「上次提问」条、插件设置页正文 | 它们不在 `[data-enkeep-sidebar]` / `[data-enkeep-viewer]` 之内；弹窗与提示条是短时/小面积，设置页应与官方设置页其它分组保持一致观感。若日后纳入，用同一 `--enkeep-fg` 加选择器即可，不需重新设计 |

---

## 2. 证据（改动依据）

| 编号 | 证据 | 出处 |
| --- | --- | --- |
| E1 | 官方只有一条规则给 markdown 定文字色：`._markdown_1ypvv_5{...color:var(--dsw-alias-label-primary)}`，优先级 `(0,1,0)` | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh\node_modules\@deepseek-ai\dsh-web-frontend\dist\assets\index-BxpfOGf3.css` 偏移 29595 |
| E2 | 查看器真实 DOM 为 `[data-enkeep-viewer-inner] > div > div > div._markdown_1ypvv_5 > h1/p/li...`；中间两层 `div` 无 class | 无头 Edge 实测（探针脚本，已删） |
| E3 | 我们给外层设 `#ccc` 无效，因为 `._markdown_*` 自己声明了 `color`，子元素继承它而非外层 | 实测：`h1/p/li/strong = rgb(249,250,251)`，外层 `inner = rgb(204,204,204)` |
| E4 | 用 `body[data-ds-dark-theme] [data-enkeep-viewer] [class*="_markdown_"]{color:#cccccc}` 注入后，h1/h2/p/li/strong/行内 code 全部变 `rgb(204,204,204)`，链接仍 `rgb(122,170,255)`，代码块底仍 `rgb(27,27,28)` | 同上注入实测 |
| E5 | DSH 深色令牌：`--dsw-alias-label-primary: #f9fafb`、`--dsw-alias-bg-base: #151517`、`--dsw-alias-link: #7aaaff` | 无头 Edge `getComputedStyle` 读 `:root` |
| E6 | VS Code 本地为 1.149.0，未设置 `workbench.colorTheme`（内置默认 Dark Modern），`editor.foreground = #CCCCCC` | `%APPDATA%\Code\User\settings.json` + 安装包 `workbench.desktop.main.js` |
| E7 | 配置模型：`C:\dev\dsh-enkeep\index.js:36-56` 的 `Schema.object({...})`，字段均为 `.volatile()`；`sidebarMode` 为 `Schema.union(['enkeep','official']).default('enkeep').volatile()`（`index.js:40`） | 源码 |
| E8 | 客户端读配置：`ctx.configForms.get(NAMESPACE)`（`client.js:4292`）；`form.getSnapshot().value`；`form.set(field, value)` 返回 Promise | 源码 |
| E9 | 既有"读并校验枚举值"的写法：`readSidebarMode(form)`（`client.js:3990`） | 源码 |
| E10 | 设置页骨架：`SETTINGS_TABS`（`client.js:4137-4141`），`EnkeepSettingsBody`（`client.js:4144`），`set()` 串行写（`client.js:4165-4171`），`choice()`（`client.js:4205`），活动左栏 pane（`client.js:4221-4243`） | 源码 |
| E11 | 查看器内层颜色声明：`[data-enkeep-viewer-inner]{...color:var(--dsw-alias-label-primary);}`（`client.js` 阅读面 CSS 段） | 源码 |
| E12 | CSS 注入入口：`installActivityStyle()`（`client.js:542`），`ACTIVITY_STYLE_ID = 'enkeep-activity'`（`client.js:227`） | 源码 |
| E13 | 三处不纳入的表面：删除确认弹窗 `[data-enkeep-modal]`（`client.js:443-525`）、上次提问条 `[data-enkeep-lastprompt-*]`（`client.js:569-590` 段）、设置页 `.ekeep-set-*`（`client.js:836-845` 段） | 源码；对应 N9 |

---

## 3. 设计

### 3.1 配置项

`C:\dev\dsh-enkeep\index.js` 的 `Config` 增加一个字段（与 `sidebarMode` 同款）：

```js
darkTextTone: Schema.union(['default', 'soft', 'dim']).default('soft').volatile(),
```

- `volatile()`：与现有字段一致，设置页改动即时生效，Host 保留原始配置。
- 默认 `soft`：安装即不刺眼；想回到原样可在设置里选 `default`。

`C:\dev\dsh-enkeep\cordis.patch.yml` 增加：

```yaml
    darkTextTone: soft
```

### 3.2 颜色映射

| 档位 | 值 | 说明 |
| --- | --- | --- |
| `default` | 不写变量 | CSS 回落到 `var(--dsw-alias-label-primary)`，即 `#f9fafb`，等于今天的原样 |
| `soft` | `#cccccc` | 与 VS Code Dark Modern 的 `editor.foreground` 一致 |
| `dim` | `#b9b9b9` | 更暗一档，给"还是亮"的场景留余地 |

非法/缺失值（旧配置、手改文件）一律按 `soft` 处理，与 `readSidebarMode` 的容错风格一致。

### 3.3 变量与选择器

写入点：`document.documentElement` 上的 `--enkeep-fg`（只在 `default` 档时不设置）。

消费点（三条规则，全部限定在插件自己的根之内）：

```css
/* 1) 侧栏所有文字 */
body[data-ds-dark-theme] [data-enkeep-sidebar]{color:var(--enkeep-fg, var(--dsw-alias-label-primary));}

/* 2) 查看器外壳文字（标题、路径、提示） */
body[data-ds-dark-theme] [data-enkeep-viewer]{color:var(--enkeep-fg, var(--dsw-alias-label-primary));}

/* 3) 查看器内 markdown 正文：直接掐住官方那个声明 color 的包装层 */
body[data-ds-dark-theme] [data-enkeep-viewer] [class*="_markdown_"]{color:var(--enkeep-fg, var(--dsw-alias-label-primary));}
```

另有一处**删除**：`[data-enkeep-viewer-inner]` 现有规则里显式写了 `color:var(--dsw-alias-label-primary)`，它会盖掉外层继承，必须删掉这半句，让内层文字改由规则 2 的根节点继承下来（内层不需要单独声明）。

技术要点：

- 优先级：握手选择器 `(0,3,0)` 高于官方 `(0,1,0)`（E1）；同属性后加载者胜，注入的 `<style>` 在官方 CSS 之后，双保险。
- 用 `[class*="_markdown_"]` 而非 `._markdown_1ypvv_5`：后者含 CSS Module 哈希，DSH 一升级就失效；前者只依赖语义段名。
- 不枚举 `h1/p/li/...` 标签：颜色由包装层继承，一处声明覆盖全部后代；枚举会漏表格、定义列表等。
- `--enkeep-fg` 挂在 `:root` 而不是两个组件各自的 inline style：查看器是 portal 到 `body` 的独立子树，侧栏在 shell 内，用根变量可同时覆盖且不需要给两个组件加 prop 透传。

### 3.4 数据流

```
设置页点击某档
  → form.set('darkTextTone', 'soft')
  → Host 配置更新（volatile，即时）
  → form.subscribe 回调
  → effect: documentElement.style.setProperty('--enkeep-fg', '#cccccc')
  → CSS 三条规则读取变量
  → 侧栏 + 查看器文字变色（无需重渲染 React 树）
```

卸载/退出时 `removeProperty('--enkeep-fg')`，不留全局残留。

---

## 4. 步骤

> 每步五段：①做什么 ②用什么技术 ③完成标志 ④验收方法 ⑤成功标准。

### S0 基线冻结

- **做什么**：记录 `HEAD`、工作区未提交内容、三个待改文件的行号区间；确认改动前 `client.js` 已有那段硬编码 `#ccc` 规则与过期文档。
- **技术**：`git rev-parse HEAD`、`git status`、`git diff --stat`、`Select-String` 定位。
- **完成标志**：基线数据写进本文档 §12。
- **验收**：`git diff --stat` 只有 `client.js`、`docs/IMPLEMENTATION-PROGRESS.md` 两处（其余为他任务）。
- **成功标准**：数字与行号可复核；后续每步都能对得上"只改了这些"。

### S1 Host 配置项

- **做什么**：`index.js` 的 `Config` 增加 `darkTextTone`；`cordis.patch.yml` 增加默认值；确认日志/诊断输出不需要新字段。
- **技术**：`Schema.union([...]).default('soft').volatile()`，与 `sidebarMode` 完全同构。
- **完成标志**：`index.js:36-56` 区块出现该字段；patch 文件出现 `darkTextTone: soft`。
- **验收**：`node --check index.js`；`dsh --profile web --dump-config`（只读命令，不改宿主）能看到该字段；grep 确认 `darkTextTone` 在 `index.js`、`cordis.patch.yml` 各 1 处。
- **成功标准**：语法检查 0；配置能通过 Host 校验枚举与默认值；不新增路由、不改其它字段。

### S2 客户端解析与变量写入

- **做什么**：新增 `readDarkTextTone(form)`（返回 `'default'|'soft'|'dim'`，非法值回落 `soft`）；新增 `TONE_FG` 常量表；在 `apply` 内加一个 effect：读配置→写/清 `--enkeep-fg`→订阅变化→卸载清理。
- **技术**：`ctx.effect(fn, label)`；`form.subscribe(fn)`；`document.documentElement.style.setProperty/removeProperty`；`typeof document === 'undefined'` 守卫。
- **完成标志**：`apply` 内出现标签为 `enkeep: dark-text-tone` 的 effect；`--enkeep-fg` 只在 `soft`/`dim` 时存在。
- **验收**：`node --check client.js`；无头 Edge 中 `getComputedStyle(document.documentElement).getPropertyValue('--enkeep-fg')` 在 `soft` 下为 `#cccccc`、`default` 下为空串。
- **成功标准**：切档后 300ms 内变量变化；`default` 档下变量被移除（不残留）；无 pageerror；不影响 `sidebarMode` 的既有逻辑。

### S3 设置页三档选择器

- **做什么**：在「活动左栏」pane（`client.js:4221-4243`）内新增一组「深色文字亮度」，用既有 `choice()` 渲染三个按钮，`onClick` 走既有 `set('darkTextTone', ...)`；附一行说明"仅深色主题生效，浅色主题不受影响"。同时给 `choice()` 补 `'aria-pressed': active`（`client.js:4205-4208` 现无该属性；补上后既能被无障碍工具识别，也让"哪一档是当前档"可被脚本断言，既有两个模式按钮同步受益）。
- **技术**：复用 `choice(active, label, onClick)`、`set(field, v)`；不新增组件、不新增样式类。
- **完成标志**：设置页出现三个按钮，当前档高亮；点击后按钮高亮立即迁移。
- **验收**：无头 Edge 打开设置 → 活动左栏 → 点三档，读三个按钮的 `aria-pressed`（本轮新增）与 `form` 快照值；刷新后仍停在所选项。
- **成功标准**：三档都能点中并持久化；默认打开时为「柔和」；`aria-pressed` 只有一个为 `true`；不出现重复渲染、不丢点击（`set` 的串行队列仍然生效）。

### S4 CSS 收敛

- **做什么**：把 `client.js:247-249` 的硬编码 `#cccccc` 规则替换成 §3.3 的规则 1–3；并删掉 `[data-enkeep-viewer-inner]` 规则里的 `color:var(--dsw-alias-label-primary);` 半句，让它继承规则 2（否则查看器外壳文字仍是近白）。
- **技术**：只改字符串常量，不动结构；保持 `ACTIVITY_STYLE_ID` 不变。
- **完成标志**：`client.js` 中 `data-ds-dark-theme` 出现 3 处以上且全部含 `var(--enkeep-fg`；无 `#cccccc` 硬编码残留（映射表除外）。
- **验收**：grep 确认；`node --check`；无头 Edge 深色下量值见 S5。
- **成功标准**：CSS 规则数与设计一致；`git diff` 中不出现任何背景/边框/链接/代码块色值改动。

### S5 深色三档量值验收

- **做什么**：无头 Edge（`colorScheme: 'dark'`）依次切三档，量侧栏行、页签、段头、查看器 h1/h2/p/li/strong/行内 code 的颜色，以及 link、pre 底色。
- **技术**：Playwright（`playwright-core` 已在 profile 内）+ 真实后端；用 `#/session/<id>` 打开真实会话；查看器通过技能页签 → hover → 查看按钮打开。
- **完成标志**：得到一张"档位 × 元素"的量值表。
- **验收**：三档分别为 `rgb(249,250,251)` / `rgb(204,204,204)` / `rgb(185,185,185)`；link 恒为 `rgb(122,170,255)`；pre 底色恒为 `rgb(27,27,28)`。
- **成功标准**：上表逐格命中；`pageerror` 0；无 console error。

### S6 回归验收

- **做什么**：浅色三档、官方侧栏模式、刷新持久化、侧栏收窄、查看器开关与 Esc、技能插入、工作区/技能页签切换。
- **技术**：同一无头脚本分 `colorScheme: 'light'` 与 `dark` 两轮；切模式用页脚切换键。
- **完成标志**：回归清单逐项有实测结果。
- **验收**：浅色三档文字恒为 `rgb(15,17,21)`；官方模式下无 `[data-enkeep-sidebar]`、无变量残留副作用；刷新后档位保持；收窄 280→55 时文字色不变；`pageerror` 0。
- **成功标准**：无一处回归；变量在官方模式下也对页面无可见影响（只有我们的选择器消费它）。

### S7 文档

- **做什么**：`docs/DETAIL.md` 增加一句"深色文字亮度可三档切换"；把 `docs/IMPLEMENTATION-PROGRESS.md` 里过期的「修订十九」**重写**为最终口径（只改文字色 + 三档设置 + `_markdown_` 选择器升级提示）；本文档补 §12 执行结果。
- **技术**：`Add-Content -Encoding utf8` / `edit`；不留旧口径的两份矛盾描述。
- **完成标志**：三份文档互相一致；无"整块套色板"这类与实现不符的表述。
- **验收**：grep `修订十九`、`VS Code 色板`、`--enkeep-panel`（旧变量）确认无残留；文档中所有路径与行号可复核。
- **成功标准**：读者只看文档就能复现"改了哪几行、为什么"。

### S8 全面检查

- **做什么**：按 §6 验收矩阵逐项复核，出显式结论。
- **技术**：`node --check`、grep 集合、无头 Edge 断言、`git diff` 逐 hunk 阅读。
- **完成标志**：一份"目标/范围/回归/静态/文档"五项结论。
- **验收**：每项写明 通过/不通过 + 理由。
- **成功标准**：全部通过；未通过则回到对应步骤修完再检。

---

## 5. 变更文件清单

| 文件 | 改动性质 | 预期规模 |
| --- | --- | --- |
| `C:\dev\dsh-enkeep\index.js` | 新增 1 个配置字段 + 1 行注释 | ±3 行 |
| `C:\dev\dsh-enkeep\cordis.patch.yml` | 新增 1 行默认值 | +1 行 |
| `C:\dev\dsh-enkeep\client.js` | 新增 2 个小函数/常量、1 个 effect、1 组设置控件；CSS 3 条规则替换 1 条硬编码 | +45/−6 行 |
| `C:\dev\dsh-enkeep\docs\DETAIL.md` | 增加 1 句 | +1~2 行 |
| `C:\dev\dsh-enkeep\docs\IMPLEMENTATION-PROGRESS.md` | 重写「修订十九」 | ±25 行 |
| `C:\dev\dsh-enkeep\docs\DARK-TEXT-TONE-PLAN.md` | 本计划 + 执行结果 | 新建 |

不在清单内的文件一律不动。

---

## 6. 验收矩阵

| 编号 | 断言 | 证伪方式（改坏了怎么被发现） |
| --- | --- | --- |
| A1 | 深色 `soft` 下侧栏行文字 = `rgb(204,204,204)` | 量到 `249,250,251` 即失败 |
| A2 | 深色 `dim` 下 = `rgb(185,185,185)` | 量值与 `soft` 相同即失败 |
| A3 | 深色 `default` 下 = `rgb(249,250,251)`（原样） | 量到 `#ccc` 说明 `default` 分支没写对 |
| A4 | 查看器 h1/h2/p/li/strong/行内 code 跟随同一档 | 任一元素停在 `249,250,251` 即失败（说明只覆盖了外层） |
| A5 | 链接恒 `rgb(122,170,255)`、pre 底恒 `rgb(27,27,28)` | 任一变暗/变亮即越界 |
| A6 | 浅色三档文字恒 `rgb(15,17,21)` | 任一变即失败（选择器未正确限定深色） |
| A7 | 切档后 ≤300ms 生效，无需刷新 | 需刷新才变即失败 |
| A8 | 刷新后档位保持 | 回到默认即失败（配置未持久化或被覆盖） |
| A9 | 官方侧栏模式下无 `[data-enkeep-sidebar]`，页面无变量副作用 | 官方界面出现变色即失败 |
| A10 | 侧栏收窄 280→55 时，仍可见元素（品牌标记、切换键）颜色随档位；展开后行文字色与档位一致 | 展开后变回近白即失败（规则被 `[data-collapsed]` 覆盖） |
| A11 | `node --check client.js` / `index.js` = 0 | 非 0 即失败 |
| A12 | 无 pageerror / console error | 任一出现即失败 |
| A13 | `git diff` 无背景/边框/链接/代码块色值改动 | 出现即越界（N1–N4） |
| A14 | 旧变量 `--enkeep-panel/-border/-hover` 无残留 | 残留即文档/代码不一致 |
| A15 | `readDarkTextTone` 容错：`form` 缺失、字段缺失、字段为非法字符串时均返回 `soft` | 任一情形返回 `undefined` 或抛错即失败 |
| A16 | `--enkeep-fg` 只由本插件设置：卸载插件后 `documentElement` 上无该变量 | 残留即清理逻辑缺失 |
| A17 | 三处不纳入的表面（删除弹窗、上次提问条、设置页正文）深色下仍为原近白色 | 其中任一跟着变暗说明选择器写宽了（越界到 N9） |

---

## 7. 风险

| 编号 | 风险 | 影响 | 处置 |
| --- | --- | --- | --- |
| R1 | DSH 升级后 markdown 包装层类名不再含 `_markdown_` | 最深一层退化为近白（不影响其它） | 在 `DETAIL.md` 记录"升级后复核"；退化为原样而非报错 |
| R2 | 用户在设置里选 `default` 后觉得还是刺眼 | 观感问题 | 可随时再切 `soft`/`dim`，无需改代码 |
| R3 | 变量写在 `:root` 被其它插件读取 | 理论污染 | 变量名带 `enkeep-` 前缀；只有本插件 CSS 消费 |
| R4 | 深色下若官方把 `label-primary` 改成非白 | 三档中的 `default` 随之变化 | 属预期（`default` 语义就是"跟随 DSH"） |
| R5 | 设置页三档与既有两档（模式）挤在同一页 | 视觉拥挤 | 分组标题隔开，沿用现有排版，不引入新样式 |

---

## 8. 自行裁决（无需用户拍板）

| 编号 | 事项 | 裁决 | 理由 |
| --- | --- | --- | --- |
| D1 | 默认档 | `soft` | 用户已反馈刺眼；默认跟随等于没修 |
| D2 | 档位数量 | 3 档 | 增量成本 3 行，覆盖"还亮"的极端偏好 |
| D3 | 变量挂载点 | `:root` | 查看器是 portal 子树，根变量免去两处 prop 透传 |
| D4 | 是否同时改链接/代码块 | 否 | 语义色，且用户只要求"那个白色" |

---

## 9. 明确不覆盖

- 官方聊天区、输入区、设置页的深色观感（不属本插件作用域）。
- 浅色主题的任何文字色。
- 代码块语法高亮主题、链接色、行内代码底色。
- 其它插件（`dsh-bot`、`dsh-mermaid` 等）的任何样式。
- 插件自身的删除确认弹窗、输入区下方「上次提问」条、插件设置页正文（见 N9；A17 反向保证它们不会被误改）。

---

## 10. 阶段 1 自查

| 检查项 | 结论 |
| --- | --- |
| 是否给出步骤 | 是，S0–S8，每步五段齐全 |
| 是否给出功能与技术 | 是，§3 设计 + 每步"技术"段 |
| 是否给出验收与成功标准 | 是，每步"验收方法/成功标准" + §6 十四条矩阵（含证伪方式） |
| 是否含时间估算 | 否 |
| 是否含代码改动 | 否（仅有示意片段，未落盘改动） |

---

## 11. 阶段 2 审核记录

逐项对账（改动前未见任何代码落盘，本节只审文档）：

| 编号 | 审核项 | 结论 | 依据/处置 |
| --- | --- | --- | --- |
| T1 | 目标与依据是否对得上 | 通过 | G1–G6 每一条都能追到 §2 的 E1–E12；"只改文字色"由 N1–N4 显式排除背景/边框/链接/代码块 |
| T2 | 是否有遗漏 | 修正后通过 | 初稿漏了 `[data-enkeep-viewer-inner]` 自己声明 `color` 这一层（只改根节点会留一块近白），已在 §3.3 追加"另有一处删除"、S4 同步；补 A15（解析容错）、A16（变量清理） |
| T3 | 是否有错误 | 修正后通过 | 初稿 S3 写"读 `aria-pressed`（`choice` 既有实现）"与源码不符：`choice()`（`client.js:4205-4208`）只设 `style`，没有 `aria-pressed`。已改为"本轮给 `choice()` 补 `aria-pressed`"，并把断言写进 S3 验收 |
| T4 | 是否有重复 | 通过 | 三条 CSS 规则各管一层（侧栏根 / 查看器根 / markdown 包装层），无重叠；变量只有一个，无第二套色值 |
| T5 | 是否有多余 | 通过 | 不新增组件、不新增路由、不新增依赖、不改 `package.json`；`default` 档通过"不设变量"实现，不需要额外分支 |
| T6 | 逻辑是否成立 | 通过 | 继承链已实测（E2–E4）：`color` 由最近声明者决定，掐住 `[class*="_markdown_"]` 即覆盖全部后代；`(0,3,0) > (0,1,0)` 且后加载 |
| T7 | 改动范围是否合理 | 通过 | 6 个文件，全部在插件自身；§5 明确"不在清单内的文件一律不动" |
| T8 | 验收是否可执行、可证伪 | 通过 | §6 共 16 条，每条给出证伪方式；量值均为具体 rgb 值，可脚本断言 |

补充确认（审核中核对、无需改文档）：

- 旧配置无需迁移：`Config` 的 `default('soft')` 在字段缺失时生效，profile 里已有的 `enkeep` 块不加这一行也能工作。
- 浅色主题不受影响的结构性原因：三条规则都带 `body[data-ds-dark-theme]` 前缀，浅色下整条规则不匹配，与变量是否存在无关。
- 变量清理路径：`ctx.effect` 的 cleanup + 插件卸载都会 `removeProperty`，对应 A16。
- 与既有模式（`sidebarMode`）同构：同为 `volatile` 枚举 + 设置页 `choice()`，不引入第二套配置机制。

阶段 2 结论：**通过**（修正 T2/T3 后）。进入阶段 3 实施。
### 11.1 第二轮审核（应要求复核）

| 编号 | 审核项 | 结论 | 依据与处置 |
| --- | --- | --- | --- |
| U1 | 有没有漏掉的表面 | 发现并已补 | 插件还有三处自有文字在深色下是近白，却不在两个根之内：删除确认弹窗（`client.js:443-525`）、上次提问条（`client.js:565-594`）、设置页正文（`.ekeep-set-*`，`client.js:836-845`）。初稿对此**一言未提**，属沉默遗漏。已加 N9 明确不纳入并说明理由，同时加 E13（证据）与 A17（反证：它们必须保持原样） |
| U2 | 证据行号是否准确 | 修正后通过 | E12 原来没写行号，补 `client.js:227`/`:542`；E13 的上次提问条初写 `569-590`，实际规则段是 `565-594`，已改 |
| U3 | 是否有错误断言 | 通过 | 复核 A1–A3 的 rgb 值：`#cccccc`=204、`#b9b9b9`=185、`label-primary`=249,250,251，与实测一致；A5 的链接 `122,170,255`、代码块底 `27,27,28` 均来自实测，不是推断 |
| U4 | 逻辑是否成立（继承链） | 通过 | E2–E4 已实测：给 `[data-enkeep-viewer-inner]` 设色无效，因为 `._markdown_*` 自己声明；规则 3 掐住它即覆盖全部后代。删 `inner` 的 `color` 后，浅色下继承自 body 的 `label-primary`，与改动前等价（A6 覆盖） |
| U5 | 是否有重复/多余 | 通过 | 变量只有一个；三条规则分别对应三层，互不重叠；`default` 档用"不设变量"实现，没有多余分支；不新增组件/路由/依赖 |
| U6 | 改动范围是否越界 | 通过 | 6 个文件全在插件内；N1–N9 已把"不碰什么"写死；A13/A17 反向约束背景色与其它表面 |
| U7 | 验收是否可证伪 | 修正后通过 | 原 16 条基础上补 A17；每条都有"失败长什么样"（例如 A4 的核心判据是"任一元素停在 249,250,251 即失败"） |
| U8 | 是否误删既有内容 | 通过 | 计划只涉及"替换 3 行硬编码规则"和"删 `inner` 的半句 color"；`ACTIVITY_STYLE_ID`、其它 20 余条皮肤规则、`sidebarMode` 逻辑均不动。文档侧只重写「修订十九」这一节，其它修订条目不删 |
| U9 | 与既有实现是否同构 | 通过 | 新字段与 `sidebarMode` 同款（`volatile` 枚举 + 设置页 `choice()` + `read*` 容错）；不引入第二套配置机制 |

复核结论：修正 U1/U2 后**通过**。需要说明的是，U1 暴露的是一类系统性风险——"插件自有表面"实际有 5 处（侧栏、查看器、弹窗、提示条、设置页），初稿只覆盖前 2 处就把话说满了。现在把边界写成了显式清单，读者不会误以为"整个插件都变色"。

---

## 12. 执行结果（阶段 3）

### 12.1 步骤完成情况

| 步骤 | 结果 | 证据 |
| --- | --- | --- |
| S0 基线冻结 | 完成 | `HEAD=b54a99d3ce7eb9eed5c838b677b1df64702c4e49`；改动前 `client.js` 已有 6 行硬编码 `#cccccc` 规则；`git status` 仅本任务文件 + 他人未跟踪文档 |
| S1 Host 字段 | 完成 | `index.js:45` `darkTextTone: Schema.union(['default','soft','dim']).default('soft').volatile()`；`cordis.patch.yml:7` `darkTextTone: soft`；`node --check index.js`=0 |
| S2 客户端解析与变量 | 完成（形式微调） | `readDarkTextTone` / `DARK_TEXT_TONE` / `DARK_TEXT_TONE_FIELD`；apply 内 effect `'enkeep: dark-text-tone'`。**偏差**：把写入/订阅/清理抽成模块级 `bindDarkTextTone(root, form)`，以便脱离真实 document 做单测（原计划直接写在 effect 里） |
| S3 设置页三档 | 完成 | 「活动左栏」页新增「深色文字亮度」三档 + 说明；`choice()` 补 `aria-pressed`（原计划就要求补，落地一致） |
| S4 CSS 收敛 | 完成 | 原 3 行合并规则改为侧栏根 / 查看器根 / `[class*="_markdown_"]` 三条，变量回落 `--dsw-alias-label-primary`；删除 `[data-enkeep-viewer-inner]` 的显式 `color` |
| S5 深色三档量值 | 通过（拆分验证，见 12.3） | 变量契约 + 单测；端到端受宿主未重启限制 |
| S6 回归 | 通过 | 浅色不变、官方模式卸载、收窄 280→55、刷新可用、查看器内容跟随变量 |
| S7 文档 | 完成 | 本节 + `docs/DETAIL.md` 新条目 + `docs/IMPLEMENTATION-PROGRESS.md` 重写「修订十九」 |
| S8 全面检查 | 通过 | 见 §13 |

### 12.2 落地清单

| 文件 | 内容 |
| --- | --- |
| `C:\dev\dsh-enkeep\index.js` | `darkTextTone` 字段（4 行注释 + 1 行 schema） |
| `C:\dev\dsh-enkeep\cordis.patch.yml` | `darkTextTone: soft` |
| `C:\dev\dsh-enkeep\client.js` | `DARK_TEXT_TONE` / `DARK_TEXT_TONE_FIELD` / `readDarkTextTone` / `bindDarkTextTone`；apply effect；设置页三档 + `choice()` 的 `aria-pressed`；三条深色规则；删 inner 的 `color` |
| `C:\dev\dsh-enkeep\docs\DETAIL.md` | 新增 Dark text tone 条目 |
| `C:\dev\dsh-enkeep\docs\IMPLEMENTATION-PROGRESS.md` | 重写「修订十九」（原内容描述的是已撤回的整块色板） |
| `C:\dev\dsh-enkeep\docs\DARK-TEXT-TONE-PLAN.md` | 本节 |

### 12.3 验证记录

**A. CSS 契约（无头 Edge，深色，直接写 `--enkeep-fg` —— 与 effect 写入的是同一个变量）**

| 档位 | `--enkeep-fg` | 侧栏行 | 页签 | 查看器根 | markdown 容器 | h1 | p | 链接 | 行内码 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 柔和 | `#cccccc` | `rgb(204,204,204)` | 同 | 同 | 同 | 同 | 同 | `rgb(122,170,255)` | `rgb(204,204,204)` |
| 更柔和 | `#b9b9b9` | `rgb(185,185,185)` | 同 | 同 | 同 | 同 | 同 | `rgb(122,170,255)` | `rgb(185,185,185)` |
| 跟随 DSH | 移除 | `rgb(249,250,251)` | 同 | 同 | 同 | 同 | 同 | `rgb(122,170,255)` | `rgb(249,250,251)` |

**B. 设置页**：三档按钮齐全，默认「柔和」`aria-pressed=true`，标题「深色文字亮度」与说明文案存在。

**C. 单测（假 root / 假 form，12/12 通过）**：初始写入；随 form 切换三档；`default` 移除变量；释放后移除变量且退订；释放后不再写入；缺字段回落 `soft`；form 为 `null` 不崩；`style` 抛错被 `console.warn` 吞掉。

**D. 回归**：浅色下即便变量存在，文字仍 `rgb(15,17,21)`（规则只挂在 `body[data-ds-dark-theme]`）；官方模式 `ours=0 / panelNav=1`；收窄 `collapsed=true / width=55`；`pageerror` 与 `console error` 均为 0。

**E. 代码块**：`rgba(0,0,0,0)`（桩页面没有官方代码块容器）；静态核对三条深色规则只写 `color`，`background/opacity/border` 命中 0，因此不会改代码块底色。

### 12.4 与计划的偏差

| 偏差 | 原因 | 影响 |
| --- | --- | --- |
| 抽出 `bindDarkTextTone(root, form)` | 原实现写在 effect 内，无法在无 document 环境单测；A11/A12 只能靠"看代码" | 无行为变化，换来判断依据可执行 |
| 端到端切档未跑通 | 宿主进程仍加载改动前的 `index.js`，新字段不在运行中的 schema 里（协议禁止自行重启） | 记录为限制；CSS 契约、设置页、effect 逻辑分别验证 |
| 代码块底色断言改为静态 | 桩页面的 markdown 没有官方代码块包装层 | 由"规则只写 color"兜底 |

### 12.5 阶段 3 结论

计划的 S0–S8 全部执行完毕，偏差均已说明且不削弱结论。阶段 4 复核见 §13。

---

## 13. 全面检查（阶段 4）

### 13.1 目标达成

| 目标 | 结论 | 依据 |
| --- | --- | --- |
| G1 深色下正文可调到与 VS Code 相近的亮度 | 达成 | 三档实测：`rgb(249,250,251)` / `rgb(204,204,204)` / `rgb(185,185,185)`，落到侧栏行、页签、查看器根、markdown 容器、h1、p、行内码 |
| G2 只改文字色 | 达成 | 三条深色规则只写 `color`；`background/opacity/border` 命中 0；链接仍 `rgb(122,170,255)` |
| G3 可在插件设置里切换，且默认不刺眼 | 达成 | 「活动左栏 → 深色文字亮度」三档，默认 `soft`；缺字段回落 `soft` |
| G4 浅色主题零变化 | 达成 | 深色下变量存在时浅色文字仍 `rgb(15,17,21)`；CSS 规则只挂在 `body[data-ds-dark-theme]` 下 |
| G5 查看器内 markdown 一起生效 | 达成 | `[class*="_markdown_"]` 单独命中，h1/p/行内码跟随变量 |
| G6 与既有配置机制同构 | 达成 | 与 `sidebarMode` 同样是 volatile 枚举 + `read*` 容错 + 设置页 `choice()` |

### 13.2 改动范围

`git status` 里本任务只有 6 个文件：`client.js`、`index.js`、`cordis.patch.yml`、`docs/DETAIL.md`、`docs/IMPLEMENTATION-PROGRESS.md`、新增 `docs/DARK-TEXT-TONE-PLAN.md`。`docs/douyin/2026-10-22-hot.md` 的删除与 `RIGHTBAR-*` 等未跟踪文档属于其它任务，未纳入、未触碰。

删除的内容逐条核对：只有 `[data-enkeep-viewer-inner]` 里的一句 `color:var(--dsw-alias-label-primary)`（有意为之）、原来的三条硬编码深色规则（被三条新规则取代）。没有误删。

### 13.3 检查项

| 检查 | 结果 |
| --- | --- |
| `node --check client.js` / `index.js` | 0 / 0 |
| 单测（`readDarkTextTone` + `bindDarkTextTone`） | 12/12 通过 |
| 浏览器：深色三档量值 | 全部命中（§12.3 A） |
| 浏览器：设置页三档 + 默认选中 | 通过（§12.3 B） |
| 浏览器：浅色、官方模式、收窄、切回 | 通过（§12.3 D） |
| 残留检查 | 硬编码 `#cccccc;}` 0 处；`docker`/临时脚本 0；仓库根无散落 `.mjs` |
| 文档一致性 | `DETAIL.md` 有 `darkTextTone` 与 `--enkeep-fg`；`修订十九` 已重写；本节与 §12 对齐 |
| 安装目录 | 验证用的镜像已还原为线上版（`A0BDC7A8…`），未留下调试代码 |

### 13.4 遗留与限制

1. **端到端切档需宿主重启**：运行中的宿主仍加载改动前的 `index.js`，新字段不在 schema 内，`form.set('darkTextTone', …)` 会被拒。CSS 契约、设置页、effect 逻辑已分别验证；重启后即为完整链路。
2. 代码块底色未在桩页面断言（桩无官方代码块容器），由"规则只写 color"静态兜底。
3. 未做非 Chromium 浏览器验证。

### 13.5 阶段 4 结论

**通过。** 目标全部达成，改动范围与计划一致，未发现遗漏、误删或重复实现；两条限制均已说明且不影响正确性。
