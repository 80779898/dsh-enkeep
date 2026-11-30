# 05 Agent 与子代理

> 真源：`dsh-agent`、`dsh-subagent`、`dsh-subagent-spawn-in-process` / `-fork-in-process`、
> `dsh-agent-preset`、`dsh-tool-subagent` 的类型与 README。

## 实时 Agent：`ctx.agents`

```ts
const handle = await ctx.agents.create({
  sessionId,                                  // 会话身份
  parentAgent,                                // 可选：成为子级
  agentOptions: { provider: 'deepseek', model: 'deepseek-chat' },
  seed,                                       // 可选：已完成 turn 前缀（回放/派生）
  setup(agentCtx, agent) {
    // 只做"组合"：工具、提示词段、监听器、限制
  },
})
```

返回 `AgentHandle`：

| 成员 | 用途 |
|---|---|
| `handle.agent.followup(message)` | 排队下一轮普通提示词并唤醒 |
| `handle.agent.steer(message)` | 提交"下一步"输入并唤醒（纠偏） |
| `handle.agent.inject(message)` | 追加模型上下文但**不唤醒**；落在下一次被安排的步骤 |
| `handle.agent.cancel(cause)` | 中止当前活动（未设 `keepInbox` 时清空待处理） |
| `handle.agent.whenIdle()` | 等完全停稳 |
| `handle.dispose()` | 停止、注销、移除会话、解链子作用域 |

`resume({ resumeSessionId, ... })` 从持久会话重建 agent。

### setup 的契约

- **"Setup composes, it never drives."** 只注册，不调用 `followup`。
- 注册发生在 `session/created`、`agent/created`、首次提示词组装之前。
- `setup` 抛错 → 回滚，不发布 agent。

```ts
setup(agentCtx, agent) {
  agentCtx.systemPrompt.section({ name: 'reviewer:role', order: 300, text: '你是审阅者…' })
  agentCtx.tools.restrict({ deny: ['write', 'edit', 'bash'] })
  agentCtx.on('agent/turn-stopping', () => { /* … */ })
}
```

`agent.ctx` 上的注册只对该 agent 生效，dispose 时全部撤销。

### AgentOptions

`{ provider, model, reasoningEffort?, maxTokens? }`。循环会校验模型是否支持 reasoning，解析适配器默认值并记录在请求头里。

## 一次性子代理：`ctx.subagents.start`

```ts
const run = await ctx.subagents.start('spawn', {
  label: 'review src/a.ts',
  prompt: [{ type: 'text', text: 'Review src/a.ts for correctness.' }],
  parent: agent,                     // 父 Agent（决定工作区、血缘、深度）
  signal: exec.signal,               // 必填
  agentOptions: { model: 'deepseek-reasoner' },   // 可选
  outputSchema: { /* 对象根 JSON Schema */ },      // 可选：要求结构化输出
  maxDepth: 1,                       // 可选：绝对深度上限
  toolFilter: { allow: ['read', 'grep', 'glob'] },// 可选：工具白名单
  persona: '你是严格的代码审阅者…',                 // 可选：覆盖该子代理的 persona
})

const result = await run.result
// { output, structured?, diagnostic?, stopReason: 'completed'|'aborted'|'error'|'max-tokens'|'refusal' }
await run.dispose()
```

要点：

- `provider` 是 `ctx.subagents` 上注册的名字：常见 `spawn`、`fork`（本机还可能有 `acp` 等）。
- 能力校验：请求了 provider 不支持的能力（`outputSchema` / `toolFilter` / `persona` / `depthLimit` / `agentOptions`）会在 start 时**明确报错**，不会静默忽略。
- `result` **不会因模型失败而 reject**；用 `stopReason` + `diagnostic` 分支。基础设施故障才 reject。
- 每个 run 都必须 `dispose()`（取消剩余工作、等子代理停稳）。
- 容量：`maxActiveSubagents` 默认 8；`maxDepth` 默认 1。超限 → `ACTIVATION_LIMIT_REACHED`。
- `fork` 会带父的历史前缀；`spawn` 不带。分叉点只到最后一个 `turn/end`。

### 可续接子代理

```ts
const { childId, messageId } = await ctx.subagents.startContinuable({
  provider: 'spawn',
  label: 'worker',
  request: { prompt, parent, agentOptions, toolFilter, persona },
  signal,
})

await ctx.subagents.sendMessage(parentAgent, childId, content, { signal })
ctx.subagents.interrupt(childId, { kind: 'ancestor', agent: parentAgent })
```

可续接子代理是持久会话，后续消息走收件箱；一次性 run 没有后续消息能力。深度/容量约束同样适用。

## 工具配置里的子代理（模型侧）

`@deepseek-ai/dsh-tool-subagent` 每个实例一个 `toolName`，配置：

```yaml
- name: '@deepseek-ai/dsh-tool-subagent'
  config:
    provider: spawn
    toolName: subagent
    persona: '…'
    toolFilter: { deny: ['bash'] }
    maxDepth: 1
    backgroundMode: one-shot   # 或 continuable
```

模型调用时可选 `provider/model/reasoning_effort`（需要 `modelSelectionSettings: true`）。

## 角色化 Agent：agent preset

- preset 不是一段 prompt，而是**一棵 Cordis 子插件树**：`{ id, name?, description?, order?, plugins: EntryOptions[] }`。
- 插件可编程注册：`ctx.agentPresets.register(def)`。
- 适合"同一套工具/提示词/限制"复用给多个会话；子代理场景更轻的做法是 `persona` + `toolFilter` + `agentOptions`。

## 什么时候用哪个

| 需求 | 选择 |
|---|---|
| 一次独立子任务，要最终文本或结构化结果 | `ctx.subagents.start`（one-shot） |
| 多轮追问、后台持续干活 | `startContinuable` + `sendMessage` |
| 多个互不依赖的子任务 | `parallel` 派多个 start，或 workflow |
| 需要在子代理里再派子代理 | 提高 `maxDepth`（默认 1 会拒） |
| 需要专用工具集/提示词，多次复用 | agent preset 或 `setup` 组合 |
| 模型自己决定要不要派 | `dsh-tool-subagent` 工具 |

## 自检

- [ ] `signal` 从调用方一路传下去
- [ ] 检查了 `stopReason`，不是只看 `output`
- [ ] 每个 run 都 dispose
- [ ] 结构化输出用 `outputSchema`，不要解析自然语言
- [ ] 工具白名单用 `toolFilter`，不要只靠提示词约束
- [ ] 没有在子代理里调用 `userQuestions.ask`
