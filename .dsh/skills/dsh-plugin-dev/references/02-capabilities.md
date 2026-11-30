# 02 服务、配置与提示词接入

## 服务（Service）三件套

能力足够通用、需要可替换实现时，拆成三个角色（不通用就别拆）：

| 角色 | 职责 | 例子 |
|---|---|---|
| Service Definition | 定义 Cordis 服务与请求/结果类型 | `dsh-shell` |
| Service Provider | 实现该能力 | `dsh-bash-local` |
| Consumer | 暴露给模型/UI | `dsh-tool-bash` |

Definition 包导出抽象类；Provider `extends` 它；Consumer 只 `inject` 服务名。

```ts
// definition
export abstract class MyCap extends Service {
  constructor(ctx: Context) { super(ctx, 'myCap') }
  abstract execute(req: MyCapRequest): Promise<MyCapResult>
}

// provider
class MyCapLocal extends MyCap {
  async execute(req) { return { output: req.input.toUpperCase() } }
}
export function apply(ctx: Context) { ctx.plugin(MyCapLocal) }

// consumer
export const inject = ['tools', 'myCap']
export function apply(ctx: Context) {
  ctx.tools.register(defineTool({ /* execute: () => ctx.myCap.execute(...) */ }))
}
```

要点：

- Definition 拥有 Request/Result 类型；Provider 与 Consumer 互不依赖。
- 显式 `resolve(request): Spec` 处理默认值，不要在 `run()` 里藏 `?? default`。
- 单用途插件不需要拆分。

## 配置（Schemastery）

```ts
import Schema from '@deepseek-ai/schemastery'

export interface Config {
  greeting: string
  maxRetries: number
  verbose?: boolean
}

export const Config: Schema<Config> = Schema.object({
  greeting: Schema.string().default('Hello'),
  maxRetries: Schema.number().default(3),
  verbose: Schema.boolean().default(false),
})

export function apply(ctx: Context, config: Config) {
  console.log(config.greeting)
}
```

- 默认值写在 schema 里；不要导出普通对象当 `Config`（不满足 Standard Schema）。
- 校验失败 → 插件加载失败并给出明确错误。
- 原则：**凡不同部署可能取不同值的参数，都要成为配置字段**，不要硬编码。
- 改配置 → 热替换（旧实例卸载、新实例加载）。

```yaml
- insert:
    - id: hello
      name: dsh-hello-plugin
      config:
        greeting: 'Hi there'
        maxRetries: 5
```

## 提示词：静态段落与动态上下文

```ts
ctx.systemPrompt.section({
  name: 'plugin:my-plugin',   // 全局唯一；重复注册抛错
  order: 215,                 // 升序拼接；同 order 按 name 码元序
  text: '本机已安装 …',
})
```

- `text` 可以是函数 `(assembleContext) => string`，每次组装时求值。
- `interpolate: false` 保留字面 `{{…}}`（PTC 等场景需要）。
- `complete: true` 表示独占整个系统提示词（只能有一个，慎用）。
- 想注入**动态上下文**（作为持久 user-role 快照）用 `ctx.systemPrompt.context({name, order, text})`。
- 需要整体改写装配结果时监听 `system-prompt/assemble`（waterfall；必须 `next()`，且要保留 PTC / 结构化输出等既有贡献）。

常用 order 常量见 `dsh-system-prompt` 的 `SECTION_ORDERS`（如 `HARNESS_IDENTITY: -1000`）。

## 命令（slash command）

```ts
export const inject = ['commands']

ctx.commands.register({
  name: 'orchestrate',           // 不带斜杠、小写
  description: '打开编排面板',
  input: { hint: 'template-id' }, // 可选
  handler: async ({ agent, rawInput, signal }) => {
    // 直接执行，不发给模型
    return { kind: 'success', text: 'done' }   // 或 { kind: 'error', text: '…' }
  },
})
```

- 定义通过 `agent.ctx` 注册时只对该 agent 生效，并遮蔽同名全局命令。
- handler 抛错/中止会记 `command/done` 的 error。
- UI 侧的 `/` 菜单需要 Client 插件注册触发源（`ctx.inputTriggers`），只做 Host 命令不会出现在菜单里。

## 技能（skill）接入

技能不是 API，而是**目录约定 + 工具/段落**：

- 技能文件：`SKILL.md`，frontmatter `name` / `description`。
- 扫描根：项目 `.dsh/skills`（rank 100）> 项目 `.agents/skills`（200）> 用户 `~/.dsh/skills`（400）> `~/.agents/skills`（500）。
- 模型侧通过 `skill` 工具按名加载；用户侧通过 `/技能名` 手势。
- 想"安装技能"就是往这些目录写一个目录；不需要注册代码。
- 需要自定义加载策略时，参照 `@deepseek-ai/dsh-skill` / `dsh-skill-filesystem`，不要另造一套。

## 自检

- [ ] 配置字段有默认值、有校验、无硬编码
- [ ] 提示词段落 name 唯一，order 合理
- [ ] 动态上下文与静态段落区分清楚
- [ ] 命令 handler 不把工作"转手"给模型（除非这就是意图）
