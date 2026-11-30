# 08 客户端 UI 插件

> 依据：`dsh-client-ui-slots`、`dsh-client-ui-renderer`、`dsh-client-ui-tool`、
> `dsh-client-ui-chat`（slot 契约）与本机第三方插件 `dsh-skill-picker`、`dsh-git-panel`、`dsh-wordbox` 的实测代码。

## 结构：一个包，两个入口

```
my-plugin/
├── package.json        # exports "." (host) + "./client" (browser)，dsh.client.platform = "web"
├── index.js            # host 半体：apply(ctx)（可以什么都不做）
├── client.js           # 浏览器半体：预构建产物，必须以 __ModuleLoader__ 包裹
└── cordis.patch.yml    # - insert: [{ id, name: my-plugin }]
```

`package.json` 关键字段：

```json
{
  "type": "module",
  "main": "index.js",
  "exports": {
    ".": "./index.js",
    "./client": "./client.js",
    "./package.json": "./package.json"
  },
  "files": ["index.js", "client.js", "cordis.patch.yml"],
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": {
      "platform": "web",
      "inject": ["@deepseek-ai/dsh-client-runtime", "@deepseek-ai/dsh-client-locale"]
    }
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": "^4.0.1",
    "@deepseek-ai/dsh-client-runtime": ">=0.1.0-rc.6 <1.0.0-0",
    "@deepseek-ai/dsh-client-locale": ">=0.1.0-rc.6 <1.0.0-0",
    "react": "^18.2.0"
  }
}
```

注意：

- `dsh.client.inject` 是**包名信息声明**（构建/排序用），不是 Cordis 服务注入。
- 浏览器侧**不需要 dev server**，装完（或重启）即可；HMR 只轮询产物，不负责构建。
- `exports["./client"]` 缺失或 `platform !== "web"` → 浏览器不加载。

## 浏览器半体的产物格式

`lib/client.js` / `client.js` 必须是**预构建单文件 CJS 握手**：

```js
window.__ModuleLoader__.load({
  id: 'my-plugin',                     // 必须等于 package.json 的 name
  factory: (require) => {
    var module = { exports: {} }
    // ... 你的代码；只能 require 模块表里的东西
    return module.exports
  },
})
```

- `id` 不一致 → 浏览器报 `loaded without registering "<id>" via __ModuleLoader__.load`。
- 模块表可直接 `require`：`react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`dsh-client-store`、`dsh-client-ui-slots`、`dsh-client-ui-primitives`、`dsh-client-ui-dockkit`。其余要么打进 bundle，要么在 `dsh.client.external` 精确声明。
- 源码 ESM 不能直接当 bundle；用 esbuild/tsdown 打包，输出成上面的包裹。

## Slot 机制

### 规则

- Slot 由第一方包**声明**；注册未声明的 key 会抛 `slot "X" is not declared`。
- 标准写法：

```js
ctx.slots.inject('conversation.input.right', () =>
  ctx.slots.register({
    name: 'conversation.input.right',
    id: 'my-plugin',        // list/single slot 用 id 去重
    order: 100,
    label: 'My plugin',     // 可访问性标签
  }, MyButton))
```

- `inject` 会等声明出现再执行；声明消失时自动 dispose。
- 注册走调用者 fiber，插件卸载自动移除。
- `register(options, Component)`：keyed slot 用 `key`；list/single 用 `id` + `order`。同一 cell 同 priority 重复注册会抛错。
- 组件 props 由五源合成：owner props、key props、`inject(sessionId, actions)` 返回值（**只能返回 hook/observable**）、store（`useStore`/actions）、locale `t`。
- **不要注册 `root`**（会把整个 AppFrame 顶掉）；全屏浮层用 `shell.overlay`（list）。

### 常用挂载点（0.2.0-rc.2 实测存在）

| 目标 | slot | 说明 |
|---|---|---|
| 输入框右侧按钮 | `conversation.input.right` | list；skill-picker 用这个 |
| 输入框 dock / overlay | `conversation.input.dock` / `.overlay` | genui 面板用 dock |
| 会话头动作 | `conversation.session.header.actions` / `.utilities` | |
| 消息/轮次尾部 | `conversation.chat.turnTail` | 例如加"进入编排"按钮 |
| 工具调用卡片 | `tool.call.toolview` | keyed，key = 工具 wire 名 |
| 右栏标签页 | `sidebar.right.pane.tab` + `.title` | keyed，key 相同；git-panel 用这个 |
| 左栏面板 | `sidebar.panellist` + `main` | 同 id 成对注册，才有入口图标 |
| 设置项 | `settings.section` / `settings.*` | |
| 全屏浮层 | `shell.overlay` | list |

### 示例：输入框按钮

```js
module.exports.inject = ['slots']
module.exports.apply = (ctx) => {
  ctx.slots.inject('conversation.input.right', () =>
    ctx.slots.register({
      name: 'conversation.input.right',
      id: 'my-plugin',
      order: 100,
      label: 'Orchestrate',
    }, (props) => React.createElement('button', {
      onClick: () => props.inputActions?.setDraft('/orchestrate '),
      title: '编排',
    }, '编排')))
}
```

### 示例：右栏标签

```js
ctx.slots.inject('sidebar.right.pane.tab.title', () =>
  ctx.slots.register({ name: 'sidebar.right.pane.tab.title', key: 'orchestrate' },
    () => React.createElement('span', null, '编排')))

ctx.slots.inject('sidebar.right.pane.tab', () =>
  ctx.slots.register({ name: 'sidebar.right.pane.tab', key: 'orchestrate' },
    OrchestratePanel))
```

## Host ↔ Client 通信

第三方插件最轻的路线：**自建 HTTP 路由**。

```ts
// host
export const inject = ['webServer']

export function apply(ctx) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/dsh-orchestrate',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://dsh')
      // 自己解析 method/path/body
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ ok: true }))
    },
  }), 'orchestrate: routes')
}
```

```js
// client
const res = await fetch('/dsh-orchestrate/runs')
```

- `ctx.webServer.register({kind:'exact'|'prefix', path, handler})` 返回 disposer。
- 插件路由可能**绕过 web server 的 cookie 认证**：所有写操作都要：
  1. 要求自定义请求头（如 `x-dsh-orchestrate: 1`），跨站 fetch 无法不带预检地伪造；
  2. 校验目标资源在允许范围内；
  3. 不直接删除，优先移动到备份目录。
- 需要 WebSocket 用 `registerUpgrade`；`/plugins/events` 是系统 HMR 通道，别拿来做业务推送。
- 走 typert RPC（`ctx.remote.<ns>`）需要代码生成，第三方成本高；除非你要长期维护，否则 HTTP 路由更实际。

## 状态管理（client-store）

```js
const store = defineStore({
  init: () => ({ open: false, filter: '' }),
  persist: 'dsh-orchestrate-ui',       // localStorage
  actions: {
    toggle(draft) { draft.open = !draft.open },
  },
})
```

- 注册 slot 时传 `store: handle`（跨 entry 共享）或 `store: () => make()`（每 entry×scope 独占）。
- 组件里 `useStore(sel, eq)` + `actions`。
- 持久化失败（隐私模式/配额）只会静默关闭持久化。
- **只放 UI 偏好**；运行状态从 Host 拿。

## 工具卡片（tool.call.toolview）

```js
ctx.slots.inject('tool.call.toolview', () =>
  ctx.slots.register({ name: 'tool.call.toolview', key: 'orchestrate_run' }, Card))
```

- key 是工具 wire 名；写错就永远回退到 generic 卡片。
- props 包含 `phase: 'preparing' | 'start' | 'result'`、`block`（参数/内容/错误/meta）、`callId`、`toolName`、`cwd`、`openFile`、`loadImage`、`useDisclosure` 等。
- 卡片必须能处理格式不合法/旧日志：解析失败就回退 generic，不能让回放崩。
- Host 侧的 `presentCall/presentResult` **不会被内置 Web Client 消费**；只写它们不会出现专属卡片。

## 输入框操作

- `props.inputActions.setDraft(text)`（slot 标准 props）
- 或 `ctx.sessions.scope(sessionId)?.get('conversation')?.input.for(sessionId)?.setDraft(text)`
- 发送：对应 input 的 `.send(text)`
- `/` 菜单接管：`ctx.inputTriggers.registerSource(source)`（只注册命令不会出现在菜单里）

## 构建与调试

- esbuild 示例思路：入口 `src/client/index.jsx` → bundle 成 CJS → 外面套 `window.__ModuleLoader__.load({...})` → 输出 `lib/client.js`。可参考 `dsh-skill-picker`（`lib/client.js` 头部就是包裹，`src/client/index.jsx` 是源码）。
- React 用 `require('react')`，不要打进 bundle（否则 hooks 双实例）。
- 调试：浏览器 console 看 slot 报错、`__DSH_BOOT__` 里有没有你的包、Network 里 `/plugins` 组合脚本。
- 改了 `client.js` 后：HMR 会轮询到并替换 fiber（React state 丢失）；**link 安装不会自动重建**。

## 自检

- [ ] `id` 与包名一致
- [ ] `platform: "web"`、`exports["./client"]` 存在
- [ ] 所有 UI 都注册在已声明 slot，且包了 `slots.inject`
- [ ] 写接口有自定义头 + 目标校验
- [ ] 卡片对坏数据回退
- [ ] UI 状态没有代替 Host 真相
