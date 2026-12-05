# 上一条指令复制按钮改为 absolute 浮层开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步交付物与验收成功标准，**不含任何时间估算**。本文档不改代码；实施已获用户明确授权。
> **依据**：用户反馈——上一版改成 `display:none → inline-flex` 后，隐藏时不占位了，但**按钮显现时仍作为 flex item 挤占文字宽度**，导致文字重新断行/截断位置变化（"文字还是会动"）。用户要的是按钮**浮在内容上面**、文字完全不动。
> **已拍板决策**：按钮改 `position:absolute` 脱离 flex 流，浮在文字右端上方；顺手清理上一版遗留的孤儿属性 `data-enkeep-reveal-host`。

---

## 1. 目标与范围

**做什么（两个目标）**：
1. 上一条指令复制按钮改为 **absolute 浮层**：脱离 flex 流，按钮显现时**不挤压文字**，文字永远铺满整行、显示文案不随按钮显隐而移动；
2. 清理孤儿属性 `data-enkeep-reveal-host`（其配对规则已匹配不到任何子元素）。

**不做什么**：
- 不改复制逻辑（`copy` handler）、按钮 `type`/`title`/`onClick`；
- 不改外层 DOM 结构（外层已是 `position:relative`，直接复用）；
- 不改其他按钮（对话行、工作区行、下区外派行按钮一律不动）；
- 不改 assistant / 数据流 / 存储 / CSS 文件（CSS 全在 `client.js` 内联）；
- 不重启 DSH（外观改动，rev 自动更新）；不擅自新增提交范围外的改动。

**承诺边界**：只承诺按钮浮层化与孤儿属性清理；按钮会遮住文字末尾约 60px 内容是浮层的固有表现（用户已明确接受"浮在内容上面"），不额外加半透明/渐变遮罩。

---

## 2. 证据与可行性依据（file:line）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 外层 `[data-enkeep-lastprompt]` 已是 `position:relative`，可直接作为 absolute 定位参考 | `client.js:294-298` |
| 2 | `inner` 是 flex 容器（label/text/button 为 flex item），按钮 `flex:none` 显现时占空间 | `client.js:299-304`、`316` |
| 3 | 文字 `flex:1;min-width:0` + `-webkit-line-clamp:2` + `word-break:break-word`：按钮挤占后必然重排/改截断 | `client.js:307-312` |
| 4 | 按钮已有 `background` + `border`，浮于文字上时自然遮盖底部文字，符合"浮层"表现 | `client.js:317-318` |
| 5 | inner 内边距 `6px 12px`，按钮 `right:12px` 可与之右对齐 | `client.js:301` |
| 6 | `data-enkeep-reveal-host` 唯一配对规则 `[data-enkeep-reveal-host]:hover [data-enkeep-reveal]`；按钮 `data-enkeep-reveal` 已在上一版删除，该 host 匹配不到任何子元素 | `client.js:172-174`、`1562` |

**可行性结论**：两项都可行，改动仅 `client.js` 约 4 行；复用已有 `position:relative`，不动结构、不动逻辑。

---

## 3. 步骤清单

### 步骤 1｜按钮改 absolute 浮层

**① 做什么（功能）**
按钮 CSS 从 flex item 改为脱离文档流的浮层：
- 加 `position:absolute;right:12px;top:50%;transform:translateY(-50%)`；
- 保留 `display:none` 隐藏、hover/focus-within 时 `display:inline-flex` 显现（显现规则不变）；
- 保留全部外观定义（padding / border / background / color / font / cursor / white-space）。

**② 用什么技术**
- 仅 CSS 改动（`client.js` 内联 `LASTPROMPT_CSS` 数组）；
- `right:12px` 对齐 inner 右内边距；`top:50% + translateY(-50%)` 垂直居中于外层 relative 容器。

**③ 验收与成功标准**
- 按钮隐藏时：文字占满整行（无预留空白）；
- 按钮显现时：文字宽度**不变**、断行/截断位置**不变**（不重排）；按钮浮在右端文字之上；
- `node --check client.js` exit=0。

### 步骤 2｜清理孤儿属性

**① 做什么（功能）**
删掉 `L1562` 外层 div 上的 `data-enkeep-reveal-host: true`——其配对规则已无匹配对象，属上一版遗留残渣。

**② 用什么技术**
- 单行删除；外层 `data-enkeep-lastprompt` 与 inner、label、text、button 全部保留。

**③ 验收与成功标准**
- diff 中该属性只删一处；
- `[data-enkeep-lastprompt]:hover/focus-within [data-enkeep-lastprompt-copy]` 显现规则仍完整（`data-enkeep-lastprompt` 属性仍在）。

### 步骤 3｜代码审查

**① 做什么（功能）**
对本次 diff 做分级审查（Critical/Important/Minor + file:line + 显式结论），重点：
- 是否真的脱离 flex 流（position:absolute 生效、无残留 flex 占位）；
- hover/focus-within 触发链是否完整；
- 是否误改复制逻辑或其他按钮；
- D1–D7 逐条结论。

**② 用什么技术**
- `git diff` 逐行 + `node --check` + code-review skill（只读）。

**③ 验收与成功标准**
- 结论为"通过"或"修复后通过"，无未解决 Critical/Important。

### 步骤 4｜清理 / 提交 / 推送 / 打包安装

**① 做什么（功能）**
- 清理本次临时产物（若有）；
- 仅提交 `client.js`（沿用惯例：方案文档保持未跟踪），推送；
- `npm pack` → 安装到 web profile → 核对安装态源码 hash；
- 验证 GUI 实际服务的 client.js 含新浮层 CSS、无残留 `data-enkeep-reveal-host`、rev 已更新；**不重启**。

**② 用什么技术**
- `git add client.js` + `git commit` + `git push`；
- `npm pack` + `dsh plugin --profile web remove/add <tarball>`；
- HTTP 拉 GUI boot payload 与插件 client.js 断言。

**③ 验收与成功标准**
- 远端 hash 与本地一致；
- 安装态源码 SHA256 与工作区一致；
- GUI 200，服务代码含 `position:absolute` 浮层规则；
- 源码目录 pack 产物已清理。

### 步骤 5｜全面检查

逐项核对：目标达成、改动范围、审查结论、误删误改、未决项、清理与发布状态。给出显式结论。

---

## 4. 方案自审（显式结论）

| 检查项 | 结论 |
|---|---|
| 目标与依据 | ✅ 直击用户反馈的"显现时挤压文字"根因（flex item 占位） |
| 改动范围 | ✅ 仅 client.js CSS + 1 属性删除；不动结构/逻辑/其他按钮 |
| 技术可行性 | ✅ 复用已有 position:relative，right:12px 对齐 inner padding |
| 回归风险 | ✅ 复制逻辑、hover/focus 触发链、其他按钮均不变 |
| 重复/多余 | ✅ 无重复；顺手清理孤儿属性 |
| 验证手段 | ✅ node --check + git diff + 审查 + 打包安装 + GUI 资源断言 |
| 遗漏 | ✅ 按钮外观全部保留；显现规则不变；遮字取舍已明示 |

**方案审核结论：通过。** 可进入实施。
