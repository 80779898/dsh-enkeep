---
name: dsh-plugin-dev
description: 为 DeepSeek Harness（dsh）开发、调试、打包插件时使用。覆盖：新增模型工具、权限门禁/hook、子代理与确定性工作流编排、持久化状态与会话投影、Web UI（输入框按钮/右栏面板/工具卡片）、bundle 打包与 profile 安装。含本机 0.2.0-rc.2 实测路径、slot 清单与已知坑。
---

# DSH 插件开发

> 依据：官方开发文档 <https://deepseek-harness.github.io/deepseek-harness/develop/basic/>（master 分支）
> + 本机安装的 `@deepseek-ai/dsh@0.2.0-rc.2` 包内 `.d.ts` / README 实测。
> 两者冲突时，**以本机安装包的类型声明为准**；文档可能领先或落后于已装版本。

## 何时用本技能

- 要给 dsh 加一个模型可调用的工具（`defineTool`）
- 要拦截工具调用、做审批/权限门禁、注入上下文
- 要做子代理委派、扇出编排、长任务、跨轮目标
- 要给 Web GUI 加按钮、侧栏面板、工具结果卡片
- 要把插件打成 npm 包 / 本地 bundle 装进 profile
- 插件装上了但没生效、UI 不出现、工具不可见

## 30 秒心智模型

1. **插件 = 导出 `apply(ctx, config?)` 的模块**，可选 `export const name`、`export const inject = [...]`、`export const Config`。
   函数形式、对象形式、`Service` 类形式都行；需要给别的插件提供服务时才用类。
2. **一次注入，处处可用**：`inject` 声明的服务在 `apply` 执行前已就绪；服务消失时插件自动卸载，恢复后自动重载。
3. **一切注册都是 effect**：`ctx.on`、`ctx.tools.register`、`ctx.effect` 在插件卸载时自动回收。异步清理有先后依赖时，放进**同一个** `ctx.effect` 返回的 dispose 里串行处理。
4. **Host / Client 是两个入口**：Host 是 Node 侧（`main`/`exports["."]`）；浏览器侧是另一个构建产物（`exports["./client"]` + `package.json` 的 `dsh.client`），必须以 `window.__ModuleLoader__.load({id, factory})` 包裹。
5. **两套"事件"别混**：
   - Cordis 事件：`ctx.on('agent/*' | 'tools/*' | 'session/event' | ...)`，进程内、可拦截。
   - 会话事件：`turn/*`、`step/*`、`tool/call`、`tool/result`、`assistant/message` 等是**持久化日志**，监听它们要 `ctx.on('session/event', (session, event) => ...)` 再按 `event.type` 分支。

## 先选扩展点

| 你要做的事 | 扩展点 | 详见 |
|---|---|---|
| 给模型加能力 | `ctx.tools.register(defineTool({...}))` | `references/03-tools.md` |
| 拦截 / 审批 / 拒绝工具调用 | `tools/pre-execute` 返回 `{kind:'allow'\|'deny'\|'cancel'\|'ask'}` | `references/04-events-hooks.md` |
| 最终不可翻案的拒绝 | `ctx.tools.guard(e => reason \| undefined)` | 同上 |
| 超时 / 重试 / 指标包装 | `tools/execute`（只能替换 `exec.signal`） | 同上 |
| 改结果 / 阻止结果 / 追加模型上下文 | `tools/post-execute` | 同上 |
| 只观测最终结果 | `tools/result`（emit，冻结快照） | 同上 |
| 向人提问 / 等确认 | `ctx.userQuestions.ask(...)`（**只能根 agent**）或 `ctx.approval.request(...)` | 同上 |
| 派子代理干活 | `ctx.subagents.start(provider, request)` → `SubagentRun` | `references/05-agents-subagents.md` |
| 确定性扇出 / 多阶段编排 | `ctx.workflowEngine.start({script, meta, ...})` | `references/06-workflow-jobs-goal.md` |
| 长时后台任务（日志/进度/取消） | `ctx.jobs.start({kind, label, owner, run})` | 同上 |
| 跨轮持久目标 | `ctx.goals.create/edit/resume/...` | 同上 |
| 插件自己的持久数据 | `ctx.storageDomain`（推荐）或 `ctx.storage.backend` | `references/07-state-persistence.md` |
| 给客户端推送状态 | `ctx.sessionProjections.register({key, ..., wire})` | 同上 |
| 给 Web UI 加按钮 / 面板 / 卡片 | Client 插件 + `ctx.slots` | `references/08-client-ui.md` |
| 给模型加固定提示词 | `ctx.systemPrompt.section({name, order, text})` | `references/02-capabilities.md` |
| 往浏览器暴露数据接口 | `ctx.webServer.register({kind:'prefix', path, handler})` + 客户端 `fetch` | `references/08-client-ui.md` |

## 最小骨架

### 一个工具（Host）

```js
// index.js —— 纯 JS 可直接被已安装的 dsh 加载；TS 需先构建
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'greet-tool'
export const inject = ['tools']

export function apply(ctx) {
  ctx.tools.register(defineTool({
    name: 'greet',
    description: 'Greet someone by name.',
    parameters: {
      name: { type: 'string', required: true, description: 'The name to greet' },
    },
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: value }],
    },
    async execute(args, exec) {
      // args 已按 schema 校验；exec.signal 必须转发给可取消的异步工作
      return `Hello, ${args.name}!`
    },
  }))
}
```

### 一个 bundle 包（可安装）

```
my-plugin/
├── package.json       # dsh.bundle.patch + exports
├── cordis.patch.yml   # 这个包贡献的插件行
└── index.js           # 插件入口
```

`package.json`：

```json
{
  "name": "dsh-my-plugin",
  "version": "0.1.0",
  "type": "module",
  "main": "index.js",
  "files": ["index.js", "cordis.patch.yml"],
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "engines": { "dsh": ">=0.2.0-rc.2 <0.3.0" }
}
```

`cordis.patch.yml`：

```yaml
- insert:
    - id: my-plugin
      name: dsh-my-plugin
```

安装（本机已装 CLI，无源码 checkout）：

```powershell
dsh plugin --profile web add C:\path\to\my-plugin   # pnpm link 本地目录
# 或 dsh plugin --profile web add dsh-my-plugin      # 已发布到 npm
dsh --profile web --dump-config                     # 先确认多出了 "# == dsh-my-plugin" 层
```

重启语义（web profile 开着 HMR 时）：
- **新增 bundle**：manifest 变化会即时重组，一般不用重启。
- **替换已加载包的版本 / 改 host 代码**：重启 `dsh web`。
- **改 client 产物**：不用重启；`dsh-client-hmr` 会轮询并推 `rebuilt`（React state 会丢），但它**不负责构建**。

### 一个客户端入口（浏览器）

```js
window.__ModuleLoader__.load({
  id: 'dsh-my-plugin',            // 必须与 package.json name 一致
  factory: (require) => {
    const React = require('react')
    const module = { exports: {} }
    module.exports.inject = ['slots']
    module.exports.apply = (ctx) => {
      ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
        name: 'conversation.input.right',
        id: 'my-plugin',
        order: 100,
        label: 'My plugin',
      }, () => React.createElement('button', null, 'Hi')))
    }
    return module.exports
  },
})
```

`package.json` 追加：

```json
{
  "exports": { ".": "./index.js", "./client": "./client.js", "./package.json": "./package.json" },
  "files": ["index.js", "client.js", "cordis.patch.yml"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "platform": "web", "inject": ["@deepseek-ai/dsh-client-runtime", "@deepseek-ai/dsh-client-locale"] }
  }
}
```

> 真实项目请用 esbuild/tsdown 生成这个包裹，而不是手写整个 UI。参考本机 `dsh-skill-picker` 的 `lib/client.js` 头部与 `dsh-git-panel`。

## 开发 → 加载 → 验证

### 路线 A：有源码 checkout（官方教程路线）

```powershell
# cordis.yml（overlay，不是 profile）
# - insert:
#     - id: hello
#       name: 'C:\abs\path\to\plugin\src\my-plugin.ts'
pnpm dsh web --patch .\scratch-plugin\cordis.yml
```

- `--patch` 是 overlay，**路径必须绝对**；loader 以 profile 目录为解析基准。
- 改 overlay / 改插件源文件 → HMR 卸载重载（`@deepseek-ai/dsh-hmr` 已挂时）。

### 路线 B：本机已安装 CLI（本仓库的实际情况）

- 不要指望 `--patch` 直接加载 `.ts`：已安装 CLI 不替你转译。
- 走 bundle：`dsh plugin --profile web add <目录|包名|tgz>` → 写 `~/.dsh/profiles/web/package.json` 的 `dsh.profile.bundles`。
- 迭代：改 host 代码 → 重启 `dsh web`；改 client 源码 → 重新构建 `lib/client.js`（HMR 只轮询产物，不构建）。
- 最小可安装示例：`examples/hello-bundle/`（工具 + bundle patch + package.json）。
- 客户端产物热更新：`dsh-client-hmr` 只轮询文件变化并推 SSE，**不运行打包器**；要自动重建得自己起 watcher。

### 验证清单（每次交付前）

1. `dsh --profile web --dump-config` 能看到你的层，且顺序符合预期。
2. 启动日志无 `apply` 异常；插件未因缺 peer 而 `FAILED`。
3. 工具：模型能看到 schema（或 `ctx.tools.schemas()` 里有），调用返回符合 `output.schema`。
4. UI：目标 slot 真的渲染；浏览器 console 无 `slot "X" is not declared`。
5. 卸载干净：禁用插件后，工具消失、slot 消失、无残留定时器/监听。
6. 失败路径：参数非法、被 deny、被取消、子代理失败，都有可读错误而不是静默。

## 硬规则（违反会出问题）

1. **依赖用 `inject` 声明**，不要在 `apply` 里赌 `ctx.xxx` 存在；可选依赖才用 `ctx.get()`。
2. **不要手动 removeListener/clearInterval**；有顺序的异步清理塞进同一个 `ctx.effect` 的 dispose。
3. `execute` **只返回 `output.schema` 声明的规范 JSON 值**；给人看的内容放 `output.render`，不要返回 content block。
4. 任何可取消的异步工作都要**转发 `exec.signal`**；取消是协作式的，框架不会硬杀。
5. `tools/pre-execute` **不允许改写参数**（参数在策略前已冻结）；它只决定 allow/deny/cancel/ask。
6. `ctx.tools.guard()` 是**单调拒绝**：只能返回理由或 undefined，后面的监听器无法翻案。
7. **人机提问只能由根 agent 发起**：子代理调用 `userQuestions.ask` 会抛 `DELEGATED_CALLER`/`CALLER_NOT_LIVE`。
8. `ctx.subagents.start()` 的 `result` **不会因模型失败而 reject**；看 `stopReason`/`diagnostic`。每个 run 必须 `dispose()`。
9. `workflowEngine` 脚本里**没有 fs、网络、定时器、Node API**；运行无断点，进程重启不能续跑。
10. `ctx.jobs` 纯进程内，**不跨重启**；要续跑必须自己落 checkpoint。
11. **goal 的 armed 是进程本地状态**：resume/fork 后自动 disarmed，必须再 `update_goal` 的 `resume` 才会自动续跑。
12. 客户端 **只能注册到已声明的 slot**，且必须包在 `slots.inject(key, ...)` 里等声明就绪；不要碰 `root`。
13. patch 的后应用层**整行替换 `config`**，不是深合并；覆盖别人的行必须重述所有键。
14. **不要把 secret 写进 `config`**；走 credentials/环境变量。
15. TypeScript 源文件不要直接丢进已安装 CLI 的 profile；**发布构建产物**。

## 本机事实（0.2.0-rc.2，2026-10）

- dsh 安装：`C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh`
- 包源码/类型：同目录 `node_modules\@deepseek-ai\*`（每包有 README.zh.md 与 `lib/types/*.d.ts`）
- Web profile：`C:\Users\mason\.dsh\profiles\web`（`package.json` 的 `dsh.profile.bundles`、`cordis.yml`、`cordis.patch.yml`）
- 第三方插件实例：同目录 `node_modules\dsh-skill-picker`、`dsh-git-panel`、`dsh-wordbox`、`@changfenhuang/dsh-genui`
- 项目级技能目录：`<cwd>\.dsh\skills`（优先级 100）> `<cwd>\.agents\skills` > `~\.dsh\skills` > `~\.agents\skills`
- CLI：`dsh --profile web --dump-config`、`dsh plugin --profile web <pnpm args>`、`dsh web --patch <abs.yml>`

细节见 `references/09-local-env.md`。

## 排障速查

| 症状 | 最可能原因 | 处理 |
|---|---|---|
| 插件完全没加载 | 没写进 profile bundles / peer 缺失 / `apply` 抛错 | `--dump-config`、看启动日志、补 peer |
| 工具模型看不见 | 没 `inject:['tools']` / 注册在 agent scope / schema 非法 | 检查注入与 `ctx.tools.schemas()` |
| `slot "X" is not declared` | 注册到不存在的 slot，或没包 `slots.inject` | 用第一方已声明 slot；自己在父 entry 的 children 里声明子 slot |
| 客户端报 `require("...") missed the module table` | 打包把外部依赖打进去/引用了模块表外的包 | 只 require 模块表词（react、@deepseek-ai/*）或打进 bundle |
| UI 不出现但 console 无错 | `id` 与包名不一致 / 没导出 `apply` / slot key 不对 | 对齐包名与 `__ModuleLoader__.load({id})` |
| 配置改了没生效 | patch 整行替换 config；或没重启 | 重述完整 config；重启 |
| 子代理立刻失败 | 超出 `maxDepth` / `maxActiveSubagents` | 看 `ACTIVATION_LIMIT_REACHED`；减少嵌套或调大设置 |
| 审批一直被拒 | 本会话 approval 被禁用（fail closed） | 不要在无人值守场景依赖 ask；改用前置校验 |

## 参考文件

- `references/01-plugin-lifecycle.md` —— 插件形态、inject、生命周期状态机、effect、HMR、卸载语义
- `references/02-capabilities.md` —— 服务/Config/schemastery、systemPrompt.section、命令与技能接入
- `references/03-tools.md` —— `defineTool` 全字段、schema DSL、exec 字段、output/render/presentation、PTC、后台任务
- `references/04-events-hooks.md` —— Cordis 事件四种模式、工具执行流水线、审批与提问、外部 hooks.json 桥
- `references/05-agents-subagents.md` —— `ctx.agents`、`setup`、`agentOptions`、`ctx.subagents` 一次性/可续接、能力校验
- `references/06-workflow-jobs-goal.md` —— workflow 脚本模型与上限、jobs、goal 与 round driver
- `references/07-state-persistence.md` —— storage-domain、会话事件、session projection（wire/host-only）
- `references/08-client-ui.md` —— slot 清单与注册、store、webServer 路由、工具卡片、构建产物格式
- `references/09-local-env.md` —— 本机路径、已装插件、已知配置与实测坑
- `references/10-packaging.md` —— bundle/profile 两层 manifest、加载顺序、安装与发布、git 安装的 prepare 坑
- `examples/hello-bundle/` —— 可安装的最小 bundle（工具 + patch + package.json）
- `examples/client-button.js` —— 手写最小客户端入口（仅作格式参考，生产用打包器）

## 官方链接

- 第一个插件：<https://deepseek-harness.github.io/deepseek-harness/develop/basic/>
- 开发一个 Tool：<https://deepseek-harness.github.io/deepseek-harness/develop/basic/tool>
- 插件配置：<https://deepseek-harness.github.io/deepseek-harness/develop/basic/config>
- 打包与安装：<https://deepseek-harness.github.io/deepseek-harness/develop/basic/publish>
- 插件与生命周期：<https://deepseek-harness.github.io/deepseek-harness/develop/framework/>
- 服务与依赖：<https://deepseek-harness.github.io/deepseek-harness/develop/framework/service>
- 事件系统：<https://deepseek-harness.github.io/deepseek-harness/develop/framework/events>
- 工具编写参考：<https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/adding-a-tool>
- 扩展插件形态：<https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/extension-cookbook>
- 仓库：<https://github.com/deepseek-ai/deepseek-harness>
