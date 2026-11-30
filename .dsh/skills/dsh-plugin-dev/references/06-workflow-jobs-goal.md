# 06 确定性工作流、后台任务与目标

## workflow：跑一段纯 JS 编排脚本

```ts
const run = await ctx.workflowEngine.start({
  script: `
    const reviews = await parallel([
      () => agent('Review src/a.ts'),
      () => agent('Review src/b.ts'),
    ])
    return { reviewed: reviews.length }
  `,
  meta: { name: 'code-review', description: '并行审阅两个文件' },
  args: { files: ['src/a.ts', 'src/b.ts'] },   // 原样 JSON，绝不求值
  parent: agent,                               // 子代理归属
  signal,
})

const result = await run.result
await run.dispose()
```

### 脚本里能用的钩子

| 钩子 | 语义 |
|---|---|
| `agent(prompt, opts?)` | 启动一个子代理；无 `schema` → 最终文本；有 `schema` → 校验后的对象；子代理失败 → `null` |
| `parallel([fn])` | 全部并发，等所有完成（屏障） |
| `pipeline(items, ...stages)` | 逐项流水，无屏障；某 stage 抛错只让该 item → `null` 并跳过后续 stage |
| `phase(title)` | 进度分组 |
| `log(msg)` | 进度日志 |
| `args` | 本次调用的 args（JSON） |

`opts` 一般有 `label` / `phase` / `provider` / `model` / `schema`（以安装包为准）。

### 硬约束

- 脚本是**纯 JavaScript 脚本体**（不是 TS）：顶层 await，以 `return <json>` 结束。
- **没有 fs、网络、定时器、Node API**；脚本不能自己读文件，读文件要靠子代理或工具。
- 钩子误用、未知选项、不支持的 schema、超上限 → **fatal，直接终止整个脚本**（不是返回 null）。
- 子代理失败不是基础设施错误：`agent()` 兑现 `null`，由脚本决定怎么处理。
- **无持久化、无断点**：进程重启后无法续跑，脚本/中间值都不落检查点。
- 取消 = 中止执行进程 + 释放子代理；调用方必须 `dispose()`。

### 上限（`dsh-workflow-ptc` 默认）

| 项 | 默认 |
|---|---|
| provider | `spawn` |
| `maxConcurrentAgents` | 0（按 CPU 并行度解析） |
| `maxTotalAgents` | 1000 |
| `maxItemsPerCall` | 4096 |
| 同步超时 | 5000 ms |

调用方可以按次覆盖 `subagentProvider` / `maxTotalAgents`；**脚本不能**改上限。无整体时间截止。

### 什么时候用 workflow

- 明确的多阶段扇出（审计 N 个文件、迁移、批量研究）。
- 需要跨阶段聚合、条件分支（普通 `if/else`）。
- **不要**用它做"需要断点续跑"的长任务；那要自己设计 checkpoint。

## jobs：进程内后台任务

```ts
const id = ctx.jobs.start({
  kind: 'orchestrate-step',
  label: 'step 3: run tests',
  owner: agent,                 // 可选
  outputLimitBytes: 262144,
  async run(job) {
    job.append('running…', { channel: 'stdout' })
    job.updateProgress('50%')
    return { ok: true }
  },
})
```

- 状态：`running | stopping | completed | killed | failed`
- 结算：`done: Promise<JobOutcome>`；`kill()`；`read()`（模型游标）/`readAt(id, from)`（绝对偏移，多观察者互不影响）
- **纯进程内，不跨重启**；本地环约 256 KiB，活动任务默认上限 10。
- 适合：长时步骤的日志/进度/取消载体。不适合：需要持久恢复的编排（需自建 checkpoint）。

## goal：跨轮持久目标

```ts
ctx.goals.create(agent, { objective: '完成迁移', maxGoalRounds: 40 })
ctx.goals.edit(agent, { id, revision }, { objective: '…' })   // CAS
ctx.goals.pause(agent, ref)
ctx.goals.resume(agent, ref)
ctx.goals.complete(agent, ref)
ctx.goals.block(agent, ref, { code: 'blocked', message: '…' })
ctx.goals.clear(agent, ref)
```

- 持久真相是会话日志 `goal/change`；投影 key `goal`（stateVersion 6）。
- phase：`active | paused | blocked | complete`。
- **activation（是否自动续跑）是进程本地状态，永不持久**；`resume`/`fork` 之后一律 disarmed，必须再 `update_goal` 的 `resume` 才重新武装。
- `dsh-goal-round-driver` 零配置：agent 完全 idle + active + armed + 有余额时插入保留的 `<goal_round>` 消息；耗尽 → `block code 'round-limit'`。
- 默认 `maxGoalRounds = 256`；只有进入 step 才计轮。
- 读写 goal 需要 live Agent。

## 编排原语选型

| 需求 | 用什么 | 恢复能力 |
|---|---|---|
| 一次子任务 | `subagents.start` | 无（子会话可 resume） |
| 多轮协作的子代理 | `startContinuable` | 子会话持久 |
| 一次性扇出/聚合 | workflow 脚本 | 无断点 |
| 长时步骤（日志/取消） | `ctx.jobs` | 仅进程内 |
| 跨轮目标 | `ctx.goals` | 日志持久，armed 进程本地 |
| 需要确定性状态机、断点续跑 | **自己实现**（storage + 会话事件） | 取决于你的设计 |

## 自检

- [ ] workflow 脚本里没有 fs/网络/定时器
- [ ] 所有 `agent()` 的失败都被处理（null 分支）
- [ ] workflow run / subagent run 都 dispose
- [ ] 长任务没有假设 jobs 能跨重启
- [ ] goal 续跑前确认已 resume（armed）
