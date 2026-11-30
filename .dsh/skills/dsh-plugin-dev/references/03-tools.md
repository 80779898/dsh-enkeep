# 03 工具（defineTool）

> 真源：`@deepseek-ai/dsh-tools` 的 `lib/types/schema.d.ts` / `index.d.ts`；
> 官方《工具编写参考》与《开发一个 Tool》。

## 最小定义

```ts
import { defineTool } from '@deepseek-ai/dsh-tools'

export const inject = ['tools']

ctx.tools.register(defineTool({
  name: 'read_file',
  description: 'Read a file from disk.',          // 模型看到的就是这句
  parameters: {
    path: { type: 'string', required: true, description: 'Absolute file path' },
    limit: { type: 'number' },                     // 默认可选
  },
  output: {
    schema: { type: 'string' },
    render: (_args, value) => [{ type: 'text', text: value }],
  },
  async execute(args, exec) {
    // args 已按 parameters 校验并推导类型
    return readFile(args.path, { encoding: 'utf8', signal: exec.signal })
  },
}))
```

注册即副作用：dispose 插件 fiber 就注销该工具；schema 自动进入系统提示词组装。

## 完整字段

| 字段 | 说明 |
|---|---|
| `name` / `description` | 模型可见；名字是 wire 名，UI 卡片按它匹配 |
| `parameters` | `ParameterSchemaSpec`；每个属性 `{type, required?, description?, ...}` |
| `output.schema` | 规范返回值 schema（根可以是对象/数组/标量/null） |
| `output.render(args, value)` | 把规范值转成模型可见 `ContentBlock[]`（**只做展示**） |
| `output.presentationMeta?(args, value)` | 纯函数，派生可回放的持久 UI 元数据（存到 `tool/result` 的 `meta`） |
| `execute(args, exec)` | 只返回**规范 JSON 值**；抛异常 = `isError` |
| `timeoutMs?` | **仅声明**；注册表不强制，由 `dsh-tool-call-timeout-policy` 的 `tools/execute` 包装执行 |
| `isConcurrencySafe?(args)` | 返回 `true` 才允许与兄弟调用并行；必须不修改父级状态 |
| `deferLoading?` | 延迟加载声明（提示词/目录层面），不是"调用时才注册" |
| `projectContent?` / `finalizeContent?` | 分发结果的内容投影/最终改写（策略层用，普通工具少用） |
| `presentCall?(args)` / `presentResult?(args, result)` | Host 本地展示意图（`card` 联合）；内置 Web Client **不消费**，见下文 |

> 没有 `executionMode` 选项；并发分类只有 `isConcurrencySafe`。

## schema DSL

支持：`string`、`number`、`integer`、`boolean`、`null`、`array`、`object`、仅作者可用的 `json`、`oneOf`（恰好命中一支）。

- 嵌套对象显式节点必须写 `additionalProperties: true | false`；隐式参数根对象保持开放。
- `defineTool` 只校验 schema 能表达的东西；非空字符串、正数、跨字段约束要自己查。
- 需要原始 JSON Schema（例如 MCP 来源）时，可以直接 `ctx.tools.register({...ToolDefinition})`，但输入校验由你负责。

## execute 的第二个参数 `exec`（ToolRunContext）

| 字段 | 用途 |
|---|---|
| `callId` / `rootCallId` | 调用身份（PTC 子调用有 root） |
| `name` / `arguments` | 冻结的只读参数 |
| `agent?` | 发起调用的 Agent；**没有 session 字段**，用 `exec.agent.session` |
| `signal` | 必填、调用方持有；所有可取消工作都要转发 |
| `token` / `parent?` | 不透明身份；`parent` 只用于标识外层调用 |
| `deferContext(message)` | 把上下文延迟到后续请求（不改本轮） |
| `concludeTurn()` | 声明本轮在成功终端工具后结束（配 guard 使用） |

注意：

- 参数在策略之前冻结，**pre-execute 不允许改写**。
- 取消是协作式：框架不会硬杀你的 Promise；必须自己观察 `signal` 并尽快收尾。
- 成功但业务失败（如退出码非 0）应返回规范值并在 `render` 里解释，不要一律抛异常；基础设施故障才抛。

## 输出与 UI 是两件事

- `output.render` → 模型看到的文本/图片。
- `presentationMeta` + `presentResult` → 可回放的 UI 数据；内置 Web Client **不消费** `presentCall/presentResult`，而是由 Client 插件在 `tool.call.toolview` 里按工具名注册渲染器，从 `tool/call` 参数、结果内容、`result.meta` 派生 props。
- 所以：**想让 Web 端有专属卡片**，要写 Client 插件 + keyed slot；只写 Host 展示方法不会自动出现卡片。
- 展示函数必须**纯**（实时流和日志回放都会调用）：不做 I/O、不读会话状态、不用时钟/随机。

## 策略与观测（工具本身不要内建策略）

| 扩展点 | 用途 |
|---|---|
| `tools/pre-execute` | 允许 / 拒绝 / 取消 / 询问（waterfall，可重排） |
| `ctx.tools.guard()` | 单调最终拒绝，返回理由字符串即拒绝 |
| `tools/execute` | 超时 / 重试 / 指标包装；只能替换 `exec.signal` |
| `tools/post-execute` | 接受/替换结果、阻止结果、追加模型上下文 |
| `tools/result` | 只观测冻结的最终结果 |

详见 `04-events-hooks.md`。

## 作用域限制

```ts
ctx.tools.restrict({ allow: ['read', 'grep'] })   // 或 { deny: [...] }
```

- 返回 disposer；在 agent 子上下文里调用只影响该 agent。
- 限制会让工具**既不出现在提示词里，也无法执行**（one visibility）。
- 子代理可以在启动请求里用 `toolFilter` 达到同样效果（见 05）。

## PTC mode

`mode: ptc` / `both` 时，每个可见工具都会被生成为 SDK 绑定，模型写代码调用：

```ts
const v = await tools.grep({ pattern: 'x', path: '.' })
```

- 成功解析为**规范 JSON 值**（不是渲染后的内容）；失败 reject `ToolCallError`。
- 中间值不落日志、不进上下文；只有 `run_code` 外层输出受上限约束。
- 纯 `ptc` 下，模型直接调用其他工具会 `UNKNOWN_TOOL`（通告面=可调用面）。
- 工具作者无需额外集成；但 `output.schema` 要设计成好用的程序化 API。

## 后台长任务

```ts
ctx.jobs.start({
  kind: 'my-job',
  label: 'long task',
  owner: exec.agent,          // 可选；归属 agent，随其销毁
  async run(job) {
    job.append('step 1')
    job.updateProgress('50%')
    return result               // 规范返回值
  },
})
```

- 前台工作绑 `exec.signal`；**已发布的后台任务归 job 自己的生命周期**（`job_kill`、owner dispose、服务 teardown）。
- 返回值常为 `{ kind: 'background', jobId }`，渲染器给人类可读提示；PTC 不能解析文本取 id。

## 工具里调用别的工具 / 子代理

- 官方稳定路径：**PTC 的 `run_code` 嵌套 dispatch**；或 `ctx.subagents.start(...)` 派子代理。
- `ctx.tools.execute(exec)` 是公开 API，但**第一方无调用点、无兼容保证**，不要依赖。

## 自检

- [ ] `execute` 返回 `output.schema` 声明的规范值
- [ ] `render` 只做展示，不做 I/O
- [ ] 转发 `exec.signal`
- [ ] 失败路径有结构化结果或明确异常
- [ ] 需要并发就声明 `isConcurrencySafe`，且真的无副作用
- [ ] 想让 Web 有卡片 → 已写 Client 插件
