# 浮动对话框「对话」区排序自动变动 —— 诊断与方案

> 状态：诊断完成，用户已选定方案 A（上区恢复静态 id 排序）并实施；下区外派排序不变
> 范围：仅上区「对话」列表排序；下区「外派任务」不动（用户明确不是那部分）

## 1. 问题与定位

**现象**：浮动对话框（activity bar / launcher 面板共享同一 `selectActivity`）的上区「对话」列表，以前顺序固定不变，现在会自动变动。

**排序代码**（[client.js:881-895](C:/dev/dsh-enkeep/client.js#L881)）：
```js
const byRecentOrder = (a, b) => (b.updatedAt - a.updatedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const byAttention   = (a, b) => (Number(!!b.activeDerived) - Number(!!a.activeDerived)) || byRecentOrder(a, b)
const take = (rows) => {
  const pinnedRows = rows.filter(r => r.pinned).sort(byRecentOrder)
  const normalRows = rows.filter(r => !r.pinned).sort(byAttention)
  return pinnedRows.concat(normalRows).slice(0, limit)
}
```

## 2. 根本原因（两次有意改动的叠加）

| 提交 | 改动 | 对排序的影响 |
|---|---|---|
| `5811db8`「活动区按最近活动排序」 | `byIdOrder`（按 id 字典序，**静态**）→ `byRecentOrder`（按 `updatedAt` 倒序，**动态**） | **根本转折点**：排序键从不可变 id 变成会随会话活动更新的 `updatedAt`。会话一活动就冒到顶部。 |
| `e356e70`「有活跃派生任务时优先保留」 | 新增 `byAttention`（`activeDerived` 优先）+ 每 5s 轮询 `derivedActivityStore`（[client.js:1172-1238](C:/dev/dsh-enkeep/client.js#L1172)） | **加剧**：有 worker 在跑的主会话被强制排到普通组最前；worker 状态一变（5s 轮询）就在列表里跳位/回落。 |

**结论**：定位准确。"以前不变"= `byIdOrder`（id 字典序，永不重排）；"现在自动变"= `byRecentOrder`（updatedAt 动态）+ `byAttention`（派生状态 5s 动态）共同作用。

**但需明确定性**：这不是 bug —— `5811db8`/`e356e70` 都是当时**有意的需求**（提交标题为证）。用户现在看到的是**需求偏好变化**（想要回到稳定顺序），而非代码出错。其余动态源核对：
- `updatedAt` 来自会话行 `row.updatedAt`，会话真实活动时才变（合理）。
- `:1785` 60s tick 只影响时间窗**入选/剔除**（会话超时掉落），不造成排序跳变。
- `current`（当前对话）只做高亮，不参与排序（`:883`）。

## 3. 方案（三选一，需用户裁决）

### 方案 A —— 恢复完全静态排序（回到"以前不变"）
- 上区改回 `byIdOrder`：`(a,b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0`，置顶区与普通区都用它；移除 `byAttention`。
- **保留** `activeDerived` 的"入选"（有 worker 的超时会话仍显示）与"状态提升"（ongoing 圆点、A 徽标/计数）——这些是显示层，不影响排序。
- 下区「外派任务」排序不动。
- 效果：上区顺序按 id 固定，**永不自动变动**；代价是推翻 `5811db8` 的"按最近活动排序"需求。

### 方案 B —— 保留按最近活动，去掉派生跳变（折中，推荐）
- 上区普通区排序从 `byAttention` 改回 `byRecentOrder`（去掉 `activeDerived` 优先）。
- 保留按 `updatedAt` 排序（用户主动发消息后会话上浮，属合理预期）。
- `activeDerived` 的入选/状态显示保留。
- 效果：会话**真实活动时**才重排（合理），但 worker 每 5s 状态变化不再导致跳位。消除"没操作却在跳"的观感。

### 方案 C —— 维持现状（不改）
- 接受当前行为，不做任何改动。

## 4. 方案审核（遗漏/错误/重复/范围/合理性）

| 维度 | 结论 |
|---|---|
| 目标对齐 | A 对应"完全不变"；B 对应"去掉无操作跳变"；均由用户偏好决定 |
| 根因是否准确 | 已用 git 历史 + 源码双重验证，两处改动及 5s 轮询链路清晰 |
| 遗漏 | 三方案均**只改上区排序**，不动下区（用户明确）；activeDerived 的显示层全部保留，无功能丢失 |
| 错误/重复 | 排序键唯一（不引入第二真值源）；`byIdOrder`/`byRecentOrder` 均为已有实现，A 是恢复、B 是退回，不新写复杂逻辑 |
| 范围越界 | 均不触碰会话数据、配置、其他插件；改动限于 `selectActivity` 的排序段（约 4 行） |
| 合理性 | B 最小且精准（只去掉 5s 派生导致的跳变，保留用户可见的"最近活动"语义）；A 更彻底但推翻历史需求 |
| 回滚 | 单函数内改动，一行可回滚 |

## 5. 验收标准

- A：无任何操作时上区顺序恒定；发消息后顺序仍不变（按 id）；置顶区仍在前；有 worker 的会话仍显示且状态正确；下区不受影响。
- B：无操作时顺序恒定（worker 状态变化不跳位）；发消息后该会话上浮（按最近活动）；置顶区仍在前；有 worker 的会话仍显示且状态正确；下区不受影响。
- 通用：语法检查通过；HMR 无异常；无浏览器工具，视觉/交互需用户 GUI 实测确认。

## 6. 未决项

- 用户偏好哪个排序口径（A/B/C）——交用户裁决。这是业务语义决策，命中红线，不自动实施。

## 7. 关键文件与行号

- 排序主逻辑：[client.js:881-895](C:/dev/dsh-enkeep/client.js#L881)
- 派生数据轮询：[client.js:1172-1246](C:/dev/dsh-enkeep/client.js#L1172)
- 派生数据接入 selectActivity：[client.js:2006-2017](C:/dev/dsh-enkeep/client.js#L2006)
- 时间窗 tick（非排序源）：[client.js:1782-1789](C:/dev/dsh-enkeep/client.js#L1782)
