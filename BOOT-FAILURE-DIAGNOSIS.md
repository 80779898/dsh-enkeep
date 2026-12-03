# web boot 失败（1 entry did not activate）—— 诊断、修复与打包陷阱

> 状态：根因已定位并修复，已重打包安装到 `web` profile 验证通过
> 范围：仅 Client 半体的服务访问方式；Host 半体未改动
> 现象文案：`Failed to load plugins` / `web boot: 1 entry did not activate` / `dsh-enkeep: failed`

## 1. 现象

DSH Web 启动时插件加载面板报错：

```
Failed to load plugins
dsh-enkeep
web boot: 1 entry did not activate
dsh-enkeep: failed
```

插件在服务端与页面中均整体失效，不是某个按钮失灵。

## 2. 报错文案的来源

前端开机自检函数（`dsh-web-frontend` 产物 `index-CN7NIWNw.js`）：

```js
for (const entry of loader.entries()) {
  if (entry.fiber === undefined) { /* import failed */ }
  const s = vx[entry.fiber.state]
  if (s !== 'active') {
    if (s === 'pending') { /* waiting for service: ... */ }
    else r.push(`${name}: ${s}`)          // ← 这里是 "dsh-enkeep: failed"
  }
}
if (r.length > 0) throw new Error(`web boot: ${r.length} entry did not activate\n${r.join('\n')}`)
```

所以 `dsh-enkeep: failed` 对应 fiber 状态 `FAILED`（枚举值 3），即 **`apply()` 抛出了异常**。这条文案只说明"失败了"，真正原因要去 `apply` 里找。

## 3. 根本原因

### 3.1 崩溃点

[`client.js`](client.js:3792) 第 (8) 段（原生右栏 Tab 注册），原写法是：

```js
ctx.effect(() => {
  const tabs = ctx.sidebarRightTabs      // ← 崩溃点：裸属性访问
  const rightbar = ctx.sidebarRight      // ← 同样会崩
  if (!tabs || typeof tabs.register !== 'function' || ...) return
  ...
}, 'enkeep: rightbar tab')
```

### 3.2 为什么会抛异常

Cordis 的 reflect 代理（`@deepseek-ai/cordis/lib/index.js` 的 handler.get）对**未在 `inject` 中声明的服务**采取**抛错**而不是返回 `undefined`：

```js
if (T in l.inject) throw i.message = `cannot get required service "${t}" in inactive context`, i
...
const i = new Error(`cannot get property "${t}" without inject`)
```

实测报错原文：

```
cannot get property "sidebarRightTabs" without inject
```

本插件的 `inject` 只有：

```js
inject: ['slots', 'configForms', 'conversation', 'sessions']
```

`sidebarRightTabs` / `sidebarRight` 都不在里面，因此这两行是**必然抛异常**的写法，与"服务是否已存在"无关。

### 3.3 为什么表现为"启动竞态"（偶发）

`sidebarRightTabs` / `sidebarRight` 由 `@deepseek-ai/dsh-client-ui-sidebar-right` 在自己的 `apply` 里提供：

```js
const disposeRegistry = ctx.reflect.provide("sidebarRightTabs", tabs)
const disposeService  = ctx.reflect.provide("sidebarRight", controller)
```

它的激活时机由**它自己的** `inject` 依赖驱动，与我们的包加载顺序无关。而 [`package.json`](package.json:38) 里新增的 `dsh.client.inject` 条目：

```json
"client": { "inject": ["...", "@deepseek-ai/dsh-client-ui-sidebar-right"] }
```

按官方文档定性是**包名信息声明**（构建/排序用），**不是 Cordis 服务注入**，不能保证在 enkeep 之后激活。

`ctx.effect` 的同步函数体在 `apply()` 执行期间立即求值，所以只要 enkeep 先跑到这一段，异常就逃出 `apply` → 该 fiber 进入 `FAILED` → 前端自检报 `did not activate`。

### 3.4 一个易混淆的对照

`ctx.sidebarRight` 在 [`openRightbar()`](client.js:3566) 里原本也是裸访问。这个方法只在**点击**时才执行，此时 sidebar-right 通常已挂载，所以长期没有暴露 —— 这解释了为什么"平时能跑，一重启就崩"，也说明同一类错误有两种表现，必须一次性全清。

## 4. 验证证据

用 profile 里**真实的** `@deepseek-ai/cordis` 做最小复现，把 `client.js` 装进 `__ModuleLoader__` 桩里真实执行 `apply`（React 用桩替代，非本次关注点）：

| 场景 | thrown | fiber state | 结论 |
|---|---|---|---|
| 旧写法（裸 `ctx.sidebarRightTabs`）+ sidebar-right **迟到** | `cannot get property "sidebarRightTabs" without inject` | `3`（FAILED） | **复现线上故障** |
| 旧写法 + sidebar-right **恰好早到** | 无 | `2`（ACTIVE） | 解释偶发性 |
| 修复后 + sidebar-right 迟到 | 无 | `2`（ACTIVE） | 修复生效 |
| 修复后 + sidebar-right **永不出现** | 无 | `2`（ACTIVE） | 优雅降级 |

`state: 3` 与页面文案 `dsh-enkeep: failed` 完全对应，根因确认。

## 5. 修复

### 5.1 第 (8) 段改用 `ctx.inject` 声明依赖

[`client.js`](client.js:3792)：

```js
ctx.inject(['sidebarRightTabs', 'sidebarRight'], function enkeepRightbarTab(rightCtx) {
  const tabs = rightCtx.sidebarRightTabs     // 已注入，合法
  const rightbar = rightCtx.sidebarRight
  if (!tabs || typeof tabs.register !== 'function'
    || !rightbar || typeof rightbar.openTab !== 'function') return
  const ID = 'dsh-enkeep.activities'
  const offs = [ /* ... 四个 slot 注册保持不变 ... */ ]
  ...
  return () => { for (const off of offs.reverse()) off() }
})
```

`ctx.inject` 的语义正是这里需要的：**服务就绪才运行回调，服务消失则自动 dispose，恢复后重新运行**。回调体内的 `rightCtx.slots` 从父上下文正常继承（已验证）。

这同时修好了行为缺陷：原来的 `ctx.effect` 只运行一次，sidebar-right 晚到就**永久错过** Tab 注册；`ctx.inject` 会在服务出现后补上。

### 5.2 `openRightbar()` 改为惰性取服务

[`client.js`](client.js:3566)：

```js
const openRightbar = () => {
  const rb = get('sidebarRight')   // 原为 ctx.sidebarRight
  if (rb && typeof rb.openTab === 'function') { ... }
  return false
}
```

`ctx.get` 在服务缺失时返回 `undefined` 而非抛错，配合既有的 `typeof rb.openTab === 'function'` 判断保持静默降级。

### 5.3 `package.json` 的 `dsh.client.inject` 保留但不作为依赖保证

[`package.json`](package.json:38) 的条目继续保留（构建/排序信息），但依赖关系现在由 `ctx.inject` 真实表达。

### 5.4 修复后的自检清单

| 检查项 | 结果 |
|---|---|
| 全文件是否还有 `ctx.sidebarRight` / `ctx.sidebarRightTabs` 裸读 | 无（只剩 `rightCtx.*` 与 `get('sidebarRight')`） |
| `node --check client.js` | 通过 |
| 父 fiber 在 sidebar-right 迟到时是否仍 ACTIVE | 是 |

## 6. 为什么 Host 半体没事

[`index.js`](index.js:34) 的 `inject = ['webServer']` 声明完整，三处路由都在 `ctx.effect` 内，且先探测 `ctx.webServer?.register === undefined` 才注册。不存在同类问题。

本次故障**纯属 Client 半体**的服务访问方式，与 Host 的 `Config` schema、三条路由、[`state.js`](state.js:69) 均无关。

## 7. 打包与安装（含一个必须记住的陷阱）

### 7.1 正常步骤

```cmd
cd /d c:\dev\dsh-enkeep && npm pack
copy /Y dsh-enkeep-0.1.0.tgz C:\Users\mason\.dsh\profiles\web\vendor\dsh-enkeep-0.1.0.tgz
dsh plugin --profile web add C:\Users\mason\.dsh\profiles\web\vendor\dsh-enkeep-0.1.0.tgz
```

### 7.2 陷阱：路径不变时 pnpm 复用旧解压结果

首次按上面步骤安装后，`dsh plugin add` 返回成功（`Packages: +2 -48`），但安装出来的 `client.js` **仍是旧版**：

```
local 227172 installed 225947 equal false
```

原因：tarball 路径没变（`file:vendor/dsh-enkeep-0.1.0.tgz`），lockfile 里已有对应条目，pnpm 判定"无需变更"，直接复用旧的 `node_modules` 解压结果。lockfile 中的 integrity 是新增的，但解压产物没有刷新。

### 7.3 可靠做法

```cmd
rmdir /S /Q C:\Users\mason\.dsh\profiles\web\node_modules\dsh-enkeep
dsh plugin --profile web add C:\Users\mason\.dsh\profiles\web\vendor\dsh-enkeep-0.1.0.tgz
```

装后必须**逐字节比对**确认：

```cmd
node -e "const fs=require('fs');const a=fs.readFileSync('client.js');const b=fs.readFileSync('C:/Users/mason/.dsh/profiles/web/node_modules/dsh-enkeep/client.js');console.log('equal',a.equals(b))"
```

可选替代：每次发布时**升版本号**，让 specifier 真正变化。

### 7.4 本次安装验证结果

| 检查项 | 结果 |
|---|---|
| 安装产物与源码逐字节一致 | `equal true`（227,172 字节） |
| 含 `ctx.inject(['sidebarRightTabs', 'sidebarRight']` | true |
| 残留裸访问 `const tabs = ctx.sidebarRightTabs` | false |
| 含 `get('sidebarRight')` | true |
| `pnpm install --frozen-lockfile` | `Already up to date`（其余 45 个依赖未被误删） |
| `dsh --profile web --dump-config` | `- id: enkeep / name: dsh-enkeep` 层正常 |
| Host 半体导入 | `['Config','apply','inject','name','scanSkills']` 全部导出 |
| `dsh web --port 7799` 启动 | 端口 LISTENING，`GET /` → `HTTP=200` |
| `GET /dsh-enkeep-words/state` | `{"ok":true,...}` 词库正常 |
| `GET /dsh-enkeep-skills?cwd=...` | `{"ok":true,"skills":[...]}` 正常返回 |

### 7.5 生效需要重启

客户端产物换版本**必须重启 web 进程**，`dsh-client-hmr` 只轮询产物、不负责构建。只刷新浏览器页面无效。

## 8. 经验沉淀

1. **不要裸读未声明的服务。** 需要就以 `inject` 声明（或 `ctx.inject([...], cb)`）；可选依赖用 `ctx.get('name')` 判空。裸读在 cordis 里是抛错，不是 `undefined`。
2. **`dsh.client.inject` ≠ Cordis 依赖注入。** 它只影响包层面的构建/排序，不参与 fiber 激活判定。需要激活顺序保证时，必须写服务级 `inject`。
3. **`ctx.effect` 适合"一次性注册 + 清理"，不适合"等待服务"。** 后者用 `ctx.inject`，否则服务晚到就永久错过。
4. **`apply()` 内任何同步异常都会让整个插件 FAILED。** 声明式依赖比 try/catch 更干净。
5. **本地 tarball 更新不能只靠 `dsh plugin add`。** 路径不变时先删 `node_modules/<包名>`，否则静默装回旧版。
