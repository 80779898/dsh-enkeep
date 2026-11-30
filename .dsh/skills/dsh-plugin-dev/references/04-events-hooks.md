# 04 事件、工具流水线与审批

## Cordis 事件四种模式

| 模式 | 调用 | 语义 |
|---|---|---|
| emit | `ctx.emit(name, payload)` / `ctx.on(...)` | 广播，返回值忽略 |
| bail | `ctx.bail(name, input)` | 第一个非 `null/false/undefined` 的返回值胜出 |
| serial | `await ctx.serial(name, ctx)` | 顺序执行，第一个有效返回终止 |
| waterfall | `await ctx.waterfall(name, input, next)` | 每个监听器包装下游；**必须调用 `next()`**，不调用=短路 |

类型安全靠声明合并：

```ts
declare module '@deepseek-ai/cordis' {
  interface Events {
    'my-plugin/ready': (payload: { id: string }) => void
    'my-plugin/check': (input: string) => boolean | undefined
    'my-plugin/transform': (input: string, next: () => Promise<string>) => Promise<string>
  }
}
```

监听器也是 effect：插件卸载自动移除。

## 会话事件 vs Cordis 事件

- `turn/*`、`step/*`、`tool/call`、`tool/result`、`assistant/message`、`compaction/*` 是**持久会话事件**。
- 观察它们：`ctx.on('session/event', (session, event) => { if (event.type === 'tool/result') ... })`。
- `agent/*`、`tools/*`、`session/created` 等是**进程内 Cordis 事件**，可拦截、可异步。

常用 agent 事件（`dsh-agent`）：

| 事件 | 用途 |
|---|---|
| `agent/created` / `agent/disposed` | 生命周期 |
| `agent/pre-step` | 拒绝即将进入的步骤，或替换进入它的消息（serial/bail） |
| `agent/request` / `agent/request-error` | 请求前 / 请求失败（可重试） |
| `agent/assistant-stream` | 实时 token 帧（瞬态，不是回放源） |
| `agent/turn-stopping` | 本轮本可结束；用 `agent.steer(msg)` 可让它再跑一步 |
| `agent/status` / `agent/inbox/*` | UI / 协调状态 |

> **"步骤完成后验证再决定是否继续"** 用 `agent/turn-stopping` + `steer`，不要指望外部 hooks 的 `continue:false`（无运行级效果）。

## 工具执行流水线

```
tools/pre-execute（waterfall，可 allow/deny/cancel/ask）
→ ctx.tools.guard()（单调拒绝）
→ tools/execute（包装分发；只能替换 exec.signal）
→ 工具 body
→ tools/post-execute（accept/replace/block）
→ finalizeContent
→ tools/result（emit，只观测冻结结果）
```

### pre-execute

```ts
ctx.on('tools/pre-execute', async (exec, next) => {
  if (exec.name === 'bash' && isDangerous(exec.arguments)) {
    return { kind: 'deny', reason: 'Denied by policy.' }
  }
  return next()
})
```

返回类型：

```ts
type PreToolDecision =
  | { kind: 'allow' }
  | { kind: 'deny'; reason: string; info?: ToolErrorInfo }
  | { kind: 'cancel' }
  | { kind: 'ask'; reason?: string; displayReason?: LocalizedText }
```

- `ask` 走 `ctx.approval`；**没有审批服务时 fail closed（→ deny）**；本会话审批被禁用也会被拒。
- 拒绝时模型看到 `Error: <reason>`；结构化 `info` 只给用户看。

### guard

```ts
ctx.tools.guard((exec) => {
  if (exec.name === 'delete_all') return 'policy: forbidden'
  return undefined
})
```

返回理由字符串 = 拒绝；**无法返回"允许"**，且后续监听器不能翻案。

### tools/execute

```ts
ctx.on('tools/execute', async (exec, next) => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    return await next()      // 注意：想替换 signal 需要在包装器语义内处理
  } finally {
    clearTimeout(timer)
  }
})
```

包装器可以替换并**恢复**必填的 `exec.signal` 来施加截止时间；不能移除调用方取消。

### post-execute

返回 `{kind:'accept', content?}` / `{kind:'accept', value}` / `{kind:'block', feedback, additionalContexts?}`。
替换内容不会阻止程序化访问 `value`；保密策略应替换 value。

### tools/result

只观测，冻结快照，监听器失败被容纳。适合审计、指标、日志。

## 人机门

### 提问（模型问用户）

```ts
const answer = await ctx.userQuestions.ask({
  questions: [{ question: '继续吗？', header: '确认', options: [{ label: '是' }, { label: '否' }] }],
  agent,              // 必须是 live runtime root
  signal,
})
```

- **子代理调用会抛 `DELEGATED_CALLER` / `CALLER_NOT_LIVE`**：人工确认只能由根 agent 发起。
- 有 `askTimed(...)` 与 `answer(agent, callId, answer)` 用于 UI 主动应答。
- 应答方是 UI 层的 `user-questions/request` waterfall。

### 审批（工具级 allow-once）

```ts
const outcome = await ctx.approval.request({
  agent, toolName: 'bash', callId, reason: '需要写文件', signal,
})
// 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
```

- 需要打开中的 turn。
- 无人值守/审批被禁用时，`ask` 与 approval 都会走拒绝分支：**不要让关键路径依赖"用户会点允许"**。

## 外部 hooks.json 桥（Claude Code / Codex）

- 只有配置式注册，**没有代码注册 API**；插件开发者直接用 `ctx.on` 更直接。
- 支持的事件子集（CC 桥）：`SessionStart`、`UserPromptSubmit`、`PreToolUse`、`PostToolUse`、`Stop`、`SubagentStart`、`SubagentStop`。
- 映射：`PreToolUse → tools/pre-execute`、`PostToolUse → tools/post-execute`、`UserPromptSubmit → agent/pre-step`、`Stop → agent/turn-stopping`、`SessionStart → agent/created`。
- 能力：退出码 2 阻断、`decision` 归一为 approve/allow/block/deny/ask、`additionalContext` 注入、`updatedInput` **只解析不应用**（不能改写参数）。
- `{"continue": false}` 会被记录但没有运行级效果。

## 设计建议

- 策略放扩展点，不要硬编码进工具 body。
- 需要"最终不可翻案"用 guard；需要"可重排/可询问"用 pre-execute。
- 需要观测不要用 post-execute（它被允许改结果，权限更大）。
- 所有异步门禁都要观察 `exec.signal`。

## 自检

- [ ] waterfall 监听器都调用了 `next()`
- [ ] deny 的 reason 对模型可读，不含敏感信息
- [ ] 子代理路径没有调用 `userQuestions.ask`
- [ ] approval 不可用时行为可接受
- [ ] 观测型逻辑没有放在会改结果的扩展点
