# 07 持久化与会话状态

三种不同的"状态"，选错会很难受：

| 状态 | 归属 | 生命周期 | 用途 |
|---|---|---|---|
| 插件自有数据 | 你的插件 | 跨会话、跨重启 | 模板、运行记录、索引 |
| 会话事件 | 单个 Session 的日志 | 随会话持久 | 可回放的事实、审计 |
| 会话投影 | Session 的派生态 | 随会话持久（可 checkpoint） | 给客户端看的当前值 |

## 一、插件自有数据：storage-domain（推荐）

```ts
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'

const RunsDomain = defineDomain({
  name: 'my-plugin-runs',
  version: 1,
  tables: {
    runs: domainTable(z.object({
      id: z.string(),
      templateId: z.string(),
      status: z.enum(['running', 'done', 'failed']),
      updatedAt: z.number(),
    })),
  },
})

export const inject = ['storageDomain']

export async function apply(ctx) {
  const domain = await ctx.storageDomain.open(RunsDomain)
  ctx.effect(() => () => domain.close(), 'my-plugin: close runs domain')

  const runs = domain.table('runs')
  await runs.put('run-1', { id: 'run-1', templateId: 'review', status: 'running', updatedAt: Date.now() })
  const one = await runs.get('run-1')
  await runs.update('run-1', (current) => ({ ...current, status: 'done' }))
  await runs.delete('run-1')
}
```

- `defineDomain({name, version, layout?, compatibleVersions?, global?, tables})`：`name` 必须匹配 `UNIT_NAME_RE`；每条记录在持久边界用 zod 校验。
- `ctx.storageDomain.open(spec)` 返回 `Domain`：`table(name)` → `KvTable`（`get/put/delete/update`），`global`，`close()`。
- **调用方负责 `close()`**（通常挂 `ctx.effect`）；facility 卸载时会兜底关闭。
- `update(key, fn)` 是原子读改写（单域写链）。
- 同一域名**只能打开一次**；并发 open 会 `already-open`。
- 后端由 `dsh-storage-domain` 的配置路由（`backend` + `routes`）；本机 base 层已挂 `storage-json`，root = `$DSH_HOME/storages`。
  - `single` layout：整个 unit 一个文档；`per-record`：每条记录一个文档（适合大/稀疏/可丢弃数据）。
  - 记录校验失败默认让整个 open 失败；派生数据可用 `invalidRecords: 'backup-and-skip'`。
- 低层 `ctx.storage.backend.open({...})` → `KvUnit` 更原始，一般不需要。

## 二、会话事件（可回放的事实）

- 会话日志是 append-only 权威记录；`turn/*`、`step/*`、`tool/call`、`tool/result`、`assistant/message` 等都在里面。
- 插件可以追加**自己的**事件类型（通过 session 服务/日志写入 API，按安装包的 `SessionEventMap` 声明合并）。
- 观察：`ctx.on('session/event', (session, event) => ...)`。
- 适合：需要审计、需要回放重建、需要"事实发生过"的记录。
- 不适合：高频 UI 状态（会膨胀日志）。

## 三、会话投影（给客户端的当前值）

```ts
ctx.sessionProjections.register({
  key: 'my-plugin-run',
  stateSchema,
  stateVersion: 1,
  init: (_header, _inheritedEventCount) => ({ status: 'idle', step: 0 }),
  apply: (state, event) => {
    if (event.type !== 'my-plugin/step') return state   // 无关事件必须返回同一引用
    return { ...state, step: event.data.step }
  },
  wire: {
    viewSchema,
    view: (state) => ({ status: state.status, step: state.step }),
  },
})
```

- `apply` **必须同步**；对无关事件返回**同一引用**（零下游工作）。
- 有 `wire` 才会推给客户端；没有 `wire` = host-only。
- 状态字段/折叠语义变化时递增 `stateVersion`。
- 读取：
  - `snapshot(session)` → `{ asOfSeq, values }`（所有客户端可见单元的一致切面）
  - `stateOf(session, key)`（host 实时只读）
  - `onChanged(listener)`
- projection key 是**进程级**注册表：key 存在不代表某个会话有值。
- 适合：运行状态、步骤进度、待办、任何"客户端应该看当前值而不该重放日志"的东西。

## 四、工具结果的展示元数据

```ts
output: {
  schema: RunResultSchema,
  render: (_args, value) => [{ type: 'text', text: value.summary }],
  presentationMeta: (_args, value) => ({ runId: value.id, stepCount: value.steps.length }),
}
```

- `presentationMeta` 的返回值持久化在 `tool/result` 的 `meta` 上，客户端可读。
- 纯函数、可回放；不要塞 React props，不要塞大对象。
- 这是"工具卡片需要结构化事实"的正路。

## 五、客户端本地状态（UI 偏好）

- 用 `dsh-client-store` 的 `defineStore`，需要跨刷新就 `persist`（localStorage）。
- 只放**UI 偏好**（展开状态、筛选、侧栏宽度）；业务真相放 Host。
- 见 `08-client-ui.md`。

## 选型速查

| 数据 | 放哪 |
|---|---|
| 用户装的模板、历史运行 | storage-domain |
| 某次运行的逐步事实（要回放/审计） | 会话事件 |
| 侧栏面板显示的当前运行状态 | session projection（带 wire） |
| 工具卡片需要的结构化结果 | `output.presentationMeta` |
| 面板折叠/筛选 | client store（localStorage） |

## 自检

- [ ] 域在 `ctx.effect` 里 close
- [ ] `update()` 没有跨 await 的读改写竞态
- [ ] projection 的 `apply` 同步且无关事件返回同一引用
- [ ] wire view 没有泄漏敏感字段
- [ ] 没有把高频 UI 状态写进会话日志
