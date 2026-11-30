# 01 插件形态与生命周期

> 依据：官方《插件与生命周期》《第一个插件》《服务与依赖》
> + `@deepseek-ai/cordis` / `@deepseek-ai/dsh-*` 类型声明。

## 插件是什么

一个导出 `apply` 的模块。框架加载时调用 `apply(ctx, config?)`，你通过 `ctx` 注册能力。

```ts
import type { Context } from '@deepseek-ai/cordis'

export const name = 'my-plugin'
export const inject = ['tools']

export function apply(ctx: Context, config: MyConfig) {
  ctx.tools.register(/* ... */)
}
```

`name` 会出现在组合行、日志、诊断里。**bundle 里的插件行 `name` 必须等于 npm 包名**，且等于 host 半体导出的 `name`。

## 三种形态

### 函数（最常用）

```ts
export const name = 'x'
export const inject = ['tools']
export function apply(ctx: Context) {}
```

### 对象

```ts
export default {
  name: 'my-plugin',
  inject: ['tools'],
  apply(ctx: Context) {},
}
```

### 类（需要对外提供服务时）

```ts
import { Service, type Context } from '@deepseek-ai/cordis'

export default class Metrics extends Service {
  static inject = ['llm']
  constructor(ctx: Context) {
    super(ctx, 'metrics')          // 服务名 → ctx.metrics
  }
  record(event: string) {}
}
```

配合声明合并，消费方才能拿到类型：

```ts
declare module '@deepseek-ai/cordis' {
  interface Context {
    metrics: Metrics
  }
}
```

## inject 的语义

- 数组里写**服务名**（`tools`、`llm`、`agents`、`subagents`、`workflowEngine`、`jobs`、`goals`、`storage`、`storageDomain`、`sessionProjections`、`webServer`、`systemPrompt`、`slots`…）。
- 依赖就绪前插件停在 `PENDING`，`apply` 不会执行。
- 运行期某个必需服务消失 → 插件自动 dispose；服务恢复 → 自动重新加载。
- **可选依赖**不要写进 `inject`，在使用点用 `ctx.get('name')` 判空。

```ts
export function apply(ctx: Context) {
  const projection = ctx.get('sessionProjections')
  if (projection) { /* ... */ }
}
```

## 生命周期状态机

```
PENDING → LOADING → ACTIVE
                 ↘ FAILED
ACTIVE → UNLOADING → DISPOSED
```

- `apply` 抛错 → `FAILED`，组合里该插件不可用（通常伴随启动日志）。
- dispose 时会：移除全部注册 → 递归卸载子插件 → 等异步清理落地。

## effect 与清理

`ctx` 上的注册（`ctx.on`、`ctx.tools.register`、`ctx.plugin`、`ctx.effect`）都会绑定到当前 fiber，卸载时自动撤销。**不要手动 removeListener / clearInterval**。

```ts
ctx.effect(() => {
  const timer = setInterval(tick, 5000)
  return () => clearInterval(timer)   // 卸载时执行
}, 'my-plugin: heartbeat')
```

**顺序陷阱**：多个 dispose 回调会并发执行，不保证彼此顺序；有先后依赖的清理必须放进**同一个** effect 的返回函数里串行等待。

## 子上下文

```ts
ctx.plugin(childPlugin)   // 子 fiber，随父卸载；有自己的生命周期
```

同一插件需要"每个会话一份"状态时，用 agent scope（`agent.ctx`）或 `ctx.slots` 的 session 域，而不是全局单例。

## HMR

- 挂载 `@deepseek-ai/dsh-hmr` 后，`cordis.yml` / patch 变更会卸载旧实例、加载新代码、再执行 `apply`。
- 因为注册都是 effect，热替换不会留下旧注册。
- **客户端产物是另一套**：`dsh-client-hmr` 只轮询构建产物并推 SSE，不负责构建；改了 `lib/client.js` 的源码必须重新打包。
- **已加载包换版本**需要重启进程；**新增 bundle** 的 manifest 变化可即时重组（web profile 的 HMR 开启时）。

## cordis.yml、cordis.patch.yml、profile 的关系（容易踩）

| 文件 | 角色 |
|---|---|
| `$DSH_HOME/profiles/<name>/package.json` | **唯一持久真相**：`dependencies` + `dsh.profile.bundles`（有序） |
| 各 bundle 的 `cordis.patch.yml` | 该包贡献的层：`- insert: [{id, name, config?, disabled?}]` |
| `$DSH_HOME/profiles/<name>/cordis.patch.yml` | 用户自己的覆盖层，在 bundle 层之后 |
| `$DSH_HOME/cordis.patch.yml` | 机器级共享覆盖 |
| `--patch <path>` | 启动时追加的 overlay（可重复） |
| `cordis.yml` | **不是配置源**：启动时被改写为空 `[]`，只作 Loader 的 baseUrl 锚点；磁盘上的内容是 loader 回写产物，改它无效 |

覆盖按 `id` 匹配，**后层整行替换 `config`（不是深合并）**；要改别人的行必须重述全部键。

## 加载顺序

```
bundle 层（按 dsh.profile.bundles 顺序）
→ profile 的 cordis.patch.yml
→ $DSH_HOME/cordis.patch.yml
→ --patch overlays（argv 顺序）
```

行顺序本身没有加载语义；插件何时激活由服务可用性（`inject`）驱动。

## 自检

- [ ] `--dump-config` 能看到预期层
- [ ] 插件 `name` 与包名 / patch 行 `name` 一致
- [ ] `inject` 只列真正必需的
- [ ] 所有资源都在 `ctx.effect` 或自动注册里
- [ ] 卸载后无残留（禁用插件再测一次）
