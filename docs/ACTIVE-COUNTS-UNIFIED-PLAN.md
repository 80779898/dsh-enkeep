# 活动区按模式显示单一"活动数"开发计划

> **文档性质**：只规划**步骤与内容**（功能 + 技术）、每步验收与成功标准，**不含时间估算**。不改代码；实施须审核通过后授权。
> **依据与修正**：用户诉求——活动区**每个对话行名字后只显示一个 `(N)`**，按该行模式二选一：
> - **助手模式**（`agentPreset === 'dsh-assistant-main'`）→ 显示**外派的活跃派生任务数**（原顶部那个 active）
> - **其他模式**（standard 等）→ 显示**该会话运行中的直接子智能体数**
> 用户纠正了"两个并列 span"的误解：**每行只有一个数字**；且子智能体**只透一层**（仅直接子级，不递归）。

---

## 1. 目标与范围

**做什么**：
1. 派生计数由 `(active/waiting)` 改为 `(active)`——只保留活跃数（用于助手模式行）；
2. 每行新增一个**统一的活动数**字段：助手模式取派生 active，其他模式取直接子智能体 running 数；
3. 行名后只渲染一个 `(N)` span。

**不做什么**：
- 不并列显示两个数字；不递归统计孙级子智能体；
- 不改 assistant / `?all=1` store / 数据请求；不重启；
- 不改状态圆点、保留、排序、归档、下区、工作区、`+A`/`+S`、顶部 chip。

---

## 2. 证据（file:line）

| # | 事实 | 证据 |
|---|---|---|
| 1 | 当前派生计数显示 `(active/waiting)`，渲染在行名后 | `client.js:2096-2100` |
| 2 | 每行 preset 可判：`row.projectionValues.agentPreset === 'dsh-assistant-main'` | `client.js:787-788`（已有同构判断）；`client.js:1940` |
| 3 | `sessions = useSessions((s)=>s)` 含 `projectionsBySession` | `client.js:1894`；原生 `dsh-client-ui-subagent/lib/client.js:358` |
| 4 | 直接子智能体目录 = `projectionsBySession[id].values.subagentCatalog` | 原生 `client.js:363` |
| 5 | 活动判定 = `statuses.get(entry.id).running ?? byId[entry.id].running === true` | 原生 `client.js:369` |
| 6 | 原生直接子级 runningCount 算法（只一层） | 原生 `client.js:390-392` |
| 7 | `selectActivity` 已收到 `sessions`/`statuses`，每行已有 `row` | `client.js:790,804` |
| 8 | `derivedCounts` 每行已有（active/waiting） | `client.js:836` |

**可行性结论**：数据齐全，纯显示层改动、无新请求、无需重启。

---

## 3. 步骤清单

### 步骤 1｜每行算出统一活动数 `activityCount` + 类别标签

- **内容**：在 `selectActivity` 循环内（L803 起）为每行计算：
  - `const isAssistant = !!(row.projectionValues && row.projectionValues.agentPreset === 'dsh-assistant-main')`
  - 若 `isAssistant`：`activityCount = d ? d.active : 0`，`countKind = 'dispatch'`（外派活跃）
  - 否则：`activityCount = 直接子智能体 running 数`（取 `sessions.projectionsBySession[id]?.values?.subagentCatalog || []`；逐 entry 用 `statuses.get(entry.id)?.running ?? byId[entry.id]?.running === true` 判定；filter 计数），`countKind = 'subagents'`
  - `out.push` 增加 `activityCount`（0 也带）与 `countKind`。
- **技术**：与原生 `client.js:369/392` 同构；缺 `projectionsBySession`/`statuses` 安全降级为 0；**只数直接子级、不递归**。
- **验收**：助手行取 active；非助手行取直接子智能体 running 数；两类互不串；无数据为 0、不抛错。

### 步骤 2｜行名后只渲染一个 `(N)` span

- **内容**：替换现有派生计数 span（`client.js:2096-2100`）为单一 span `data-enkeep-activity-count`：
  - 仅当 `it.activityCount > 0` 时渲染；
  - 文本 `'(' + it.activityCount + ')'`；
  - tooltip 按 `countKind`：`dispatch → '外派活跃 N'`，`subagents → '运行中的直接子智能体 N'`。
- **技术**：CSS `flex:none;opacity:.7;font-size:11px;white-space:nowrap`；label 保持 ellipsis。
- **验收**：每行最多一个 `(N)`；助手行数字 = 派生 active，其他行 = 直接子智能体 running 数；全 0 不显示；长名字仍省略号。

### 步骤 3｜代码审查

- 分级审查（Critical/Important/Minor + file:line + 显式结论），重点：模式二选一是否正确、子智能体算法与原生一致且只一层、缺数据降级、是否误改圆点/排序/下区/顶部。
- **验收**：无未解决 Critical/Important。

### 步骤 4｜打包安装 + 真机确认（不重启）

- `npm pack` → 安装 → hash 核对 → GUI 断言；清理 pack 产物。
- 用户肉眼确认：助手行显示外派活跃数、其他行显示直接子智能体数、每行只有一个 `(N)`。

---

## 4. 方案自审

| 检查项 | 结论 |
|---|---|
| 目标与依据 | ✅ 修正为按模式二选一、每行一个 `(N)`、子智能体只一层，符合用户纠正 |
| 数据来源 | ✅ 复用现有 store 与原生同构算法，无新请求、无需重启 |
| 改动范围 | ✅ 纯显示层：1 个计算字段 + 替换 1 个 span + CSS 调整 |
| 回归风险 | ✅ 圆点/保留/排序/下区/工作区/顶部 chip 全不动 |
| 边界 | ✅ 缺数据降级为 0；全 0 不显示；每行只一个 span |
| 重复/多余 | ✅ 无重复请求/渲染；两种模式互斥，不并列 |
| 验证手段 | ✅ node --check + 审查 + 打包安装 + GUI 断言 + 真机确认 |

**方案审核结论：待用户审核**（本文档只规划，不改代码）。

**待确认**：助手模式判定用 `agentPreset === 'dsh-assistant-main'`（与现有 `isAssistantWorkerSession`/`isAssistant` 同构）——确认无误即可实施。
