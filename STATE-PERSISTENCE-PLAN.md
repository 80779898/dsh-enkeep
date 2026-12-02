# dsh-enkeep 状态持久化改造 · 开发计划（正式版）

> 状态：**已实施完成（2026-12-02）**，Step 1-6 全部落地并通过验收
> 决策基线：用户已确认——① 置顶数据落 DSH 目录 JSON；② 只迁移 `pinned`；③ 旧 localStorage key 保留一周
> 审核方式：逐条对照 `index.js` / `client.js` / `package.json` / DSH 安装目录源码核验
> 实施验收：Step 1 = 13 项、Step 2 = 14 项、Step 3+4 = 30 项、Step 5 = 16 项，全部 PASS
> 不规划时间，只规划步骤、内容、技术、完成定义与验收标准

---

## 0. 关键技术修正（相对上一版计划）

上一版计划拟"主路径用官方 `storage-domain`、降级走文件直写"。**本次调研否证了主路径可行性**：

| 验证项 | 结果 |
|---|---|
| `dsh-base/cordis.patch.yml` 是否挂载 storage 三件套 | ✅ 已挂载（`storage` / `storage-json`(root=`storages`) / `storage-domain`） |
| `@deepseek-ai/dsh-storage-domain` 是否在 profile 依赖树 | ❌ **不在**（`profile/node_modules` 无此包） |
| enkeep 是否能 import `defineDomain` | ❌ 不能（tgz 安装、`dependencies: {}`、DSH 的 `package.json` 也未声明该包） |
| `@deepseek-ai/schemastery` / `zod` 是否可解析 | ✅ 均在 `profile/node_modules` |

**结论**：`ctx.storageDomain` 服务运行时存在，但构造 spec 所需的 `defineDomain` 无法被插件 import。强行引入需把 `@deepseek-ai/dsh-storage-domain` 加为插件依赖，带来"插件版本 ↔ 宿主版本"强耦合风险，且该包能否从 npm 拉取未验证。

**修正后的选型**：

| 方案 | 状态 |
|---|---|
| **A. Host 文件直写 + 同源路由**（主方案） | ✅ 采用。与 enkeep 现有词库（`dsh-enkeep-words.json` + `/dsh-enkeep-words` 路由）**完全同构**，已被线上验证，零新增依赖 |
| B. 官方 storage-domain | ⏸ 搁置。记录为后续可选升级，前置条件：依赖可解析 + 版本匹配 |

**方案 A 是否满足用户诉求**：满足。数据落在 `$DSH_HOME` 下的 JSON 文件，跨浏览器/跨设备一致，不再依赖浏览器 localStorage；只是文件不在 `storages/` 子目录（理由见下）。

**文件落点选择**：用 `$DSH_HOME/dsh-enkeep-state.json`，**不放进** `$DSH_HOME/storages/`。原因：`storages/` 由 `storage-json` 后端按 domain unit 管理，放入非注册 unit 文件有被其扫描/判为无效记录的风险；与词库文件同级是已验证的安全位置。

---

## 1. 目标与范围

### 1.1 目标

1. 把**置顶列表**从浏览器 `localStorage` 迁移到 `$DSH_HOME/dsh-enkeep-state.json`，由 Host 侧原子写、Client 经同源路由读写。
2. 首次加载自动迁移旧数据，迁移后保留旧 key 一周。
3. 顺带修复：置顶会话挤占普通名额，导致活跃会话被挤出浮动列表。

### 1.2 范围

| 数据 | 处置 |
|---|---|
| `dsh.enkeep.activity.pinned.v1` | **迁移**到服务端 |
| `dsh.enkeep.activity.pos.v1`（浮动条位置） | 保留浏览器（纯展示偏好） |
| `dsh.enkeep.sidebar.hidden.v1` | 保留浏览器（纯展示偏好） |
| `dsh.enkeep.gp.topH.v1`（Git 面板高度） | 保留浏览器（纯展示偏好） |
| `dsh.enkeep.words.*` | 不改（词库已有服务端文件与路由） |

### 1.3 非目标

- 不改 DSH 宿主源码、不改官方 storage 包；
- 不引入数据库后端；
- 不做多租户隔离（沿用 `$DSH_HOME` 单命名空间）；
- 不迁移配置项（已由 DSH configForms 持久化）。

---

## 2. 数据模型

### 2.1 落盘文件

```
$DSH_HOME/dsh-enkeep-state.json
```

### 2.2 结构

```json
{
  "version": 1,
  "pinned": ["session-03f446e9-16f5-4380-8fea-9b6313a7b5c8"],
  "updatedAt": 1796178000000
}
```

### 2.3 不变式

- `version` 固定 `1`；读到未知 version → 视为空并 warn（不做静默迁移）。
- `pinned`：只允许非空字符串，去重，上限 **500**；任何非法元素丢弃而非整表失败。
- `updatedAt`：写入时由 Host 生成（`Date.now()`），Client 不传。
- 读取失败（不存在/损坏/权限）→ 返回 `{version:1, pinned:[], updatedAt:0}` + `logger.warn`，**绝不抛出**。

---

## 3. 分步开发计划

### Step 1 — Host 侧状态模块（文件后端 + 原子写）

**功能内容**
- 新增 Host 模块，负责状态文件的结构化读写，供路由复用。

**技术**
- 新文件 `state.js`（ESM），导出 `createStateStore({ homeDir, logger })`；
- `homeDir` 由 `index.js` 调用时传入，取自现有 `dshHome()`（`process.env.DSH_HOME ?? ~/.dsh`），**不在 state.js 内重复实现**；
- `state.js` **自行** `import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'`（`index.js` 的 import 不能跨模块复用）；
- `read()`：`readFile` → `JSON.parse` → 归一化校验 → 失败走空态；
- `write(pinned)`：归一化 → 写 `<file>.tmp` → `rename` 原子替换；
- **写入串行化**：模块内维护 Promise 队列，保证并发写不交错。

**必须同步修改的打包配置（Critical）**
- `package.json` 的 `files` 数组当前为 `["index.js","client.js","cordis.patch.yml","locale/*.json","docs","icon.svg"]`，**不含 `state.js`**。若不加入，`npm pack` 会漏文件，安装后 `import './state.js'` 直接失败、整个插件不可用。

**完成定义**
- [ ] `state.js` 可被 `index.js` import，无顶层副作用；
- [ ] `package.json` `files` 已包含 `"state.js"`；
- [ ] `read()` 恒返回 `{version,pinned,updatedAt}` 形状；
- [ ] `write()` resolve 后文件已是最终内容。

**验收标准**
| 用例 | 期望 |
|---|---|
| 文件不存在 | `read()` → `pinned: []`，无 error 级日志 |
| 文件内容为损坏 JSON | `read()` → `pinned: []` + warn，不抛 |
| `pinned` 含重复/空串/数字 | 归一化后仅保留合法字符串且去重 |
| 连续 `write(['a'])`、`write(['b'])` | 文件最终为 `["b"]` |
| 并发 10 次 `write` 不 await 顺序调用 | 最终文件为合法 JSON，值等于最后一次调用 |
| 目录不存在 | 自动 `mkdir -p` 后成功写入 |

---

### Step 2 — Host 侧同源路由

**功能内容**
- 暴露置顶状态读写端点，供 Client 调用。

**技术**
- 沿用词库模式：`ctx.effect(() => ctx.webServer.register({ kind:'prefix', path:'/dsh-enkeep-state', handler }), 'enkeep: state routes')`；
- **必须在 `apply()` 中接线**：在现有 `installWordRoutes(ctx)` / `installSkillRoutes(ctx)` 旁新增 `installStateRoutes(ctx)`；
- 端点与契约：
  - `GET  /dsh-enkeep-state/pinned` → `{ ok:true, pinned:[...] }`
  - `POST /dsh-enkeep-state/pinned`，body `{ pinned:[...] }` → `{ ok:true, pinned:[...] }`
- 守卫：必须带 `x-dsh-enkeep-state: 1`，否则 `403`；非 GET/POST → `405`；body > 256 KB → `413`（Node 无内置 413 语义，需手写状态码与 `statusMessage`）；
- body 解析失败 / `pinned` 非数组 → `400`，**不写盘**；
- 路由未注册（`webServer` 不可用）时记录 error 日志，Client 侧自动退回本地存储。

**完成定义**
- [ ] 两个方法可用，其余返回 405；
- [ ] 缺请求头返回 403；
- [ ] 非法 body 返回 400 且文件未被修改。

**验收标准**
| 用例 | 期望 |
|---|---|
| 无请求头 GET | 403 |
| 正常 GET | 200 + 当前 pinned |
| POST `{"pinned":["a","b"]}` 后 GET | 返回 `["a","b"]` |
| POST `{"pinned":"x"}` | 400，文件不变 |
| POST 1 MB body | 413/400，服务不崩 |
| 10 个并发 POST 不同值 | 全部返回 200，文件为合法 JSON，值为其中之一（不损坏） |

---

### Step 3 — Client 侧置顶改为服务端读写

**功能内容**
- 置顶列表的读取与写入改走 Step 2 的路由，替代 `localStorage`。

**技术**
- 新增 `createPinnedStore()`（factory 级单例，仿 `client.js:1181+` 的 `derivedActivityStore` 纪律：single-flight、AbortController、`document.visibilitychange` 处理）；
- **首帧处理**：`ActivityBar` 现为 `const [pinned, setPinnedState] = React.useState(readPinned)`（`client.js:1724`，同步初始化）。改为异步拉取后，首帧仍用 `readPinned()` 作**同步兜底值**渲染，服务端值到达后覆盖，避免置顶行闪烁/跳动；
- 挂载时 `GET` 拉取初始值；`visibilitychange` 回到前台时重拉（跨标签页一致）；
- `toggle(id)`：**乐观更新**内存快照 → `POST` → 失败则回滚到上一快照并 `console.warn`（不弹阻塞框）；
- 降级触发条件分两类，必须区分：
  - **能力缺失**（路由 404 / `webServer` 未注册）→ 标记 `degraded`，长期退回 `localStorage`（`readPinned/writePinned`）；
  - **临时失败**（网络/500）→ 只回滚本次操作，不标记 `degraded`，下次操作仍尝试服务端。

**完成定义**
- [ ] `ActivityBar` 的 `pinned` 来源由 `readPinned()` 改为 store 快照；
- [ ] 置顶/取消置顶即时反映到 UI；
- [ ] 失败路径有回滚，无未捕获异常。

**验收标准**
| 用例 | 期望 |
|---|---|
| 置顶后刷新页面 | 置顶仍在（值来自服务端文件） |
| 清空浏览器 localStorage 后刷新 | 置顶仍在 |
| 手动让路由返回 500 | UI 回滚到操作前，无 uncaught |
| 两个标签页：A 置顶，B 切回前台 | B 同步显示置顶 |
| 路由完全不可用 | 功能回落 localStorage，可正常置顶 |

---

### Step 4 — 一次性迁移旧 localStorage 数据

**功能内容**
- 把旧 `dsh.enkeep.activity.pinned.v1` 上传到服务端，只做一次。

**技术**
- 触发条件（四者同时满足）：**store 未处于 `degraded`** **且** 服务端 `pinned` 为空 **且** 本地旧值非空 **且** 无标记 `dsh.enkeep.migrated.pinned === '1'`；
- 处于 `degraded`（路由不可用）时**不触发迁移**——否则必然 POST 失败、反复重试；
- 上传成功后写标记；失败不写标记（下次重试）；
- 迁移成功后**不删除**旧 key（保留一周回滚余地）。

**完成定义**
- [ ] 迁移逻辑仅在 store 初始化路径中执行一次；
- [ ] 服务端有数据时绝不覆盖。

**验收标准**
| 用例 | 期望 |
|---|---|
| 本地 5 条 + 服务端空 | 服务端变为 5 条，标记写入 |
| 再次加载 | 不重复迁移（无新增 POST、标记已存在） |
| 本地 5 条 + 服务端 3 条 | 服务端保持 3 条（不覆盖） |
| 上传失败 | 无标记，下次加载仍尝试 |

---

### Step 5 — 修复列表截断缺陷

**功能内容**
- 置顶会话不再挤占 `activityItemLimit` 的普通名额。

**技术**（`client.js` 的 `take()`）
```js
const take = (rows) => {
  const pinnedRows = rows.filter((r) => r.pinned).sort(byIdOrder)
  const normalRows = rows.filter((r) => !r.pinned).sort(byIdOrder)
  return pinnedRows.concat(normalRows.slice(0, limit))
}
```

**完成定义**
- [ ] 置顶全部展示，普通会话单独按 `limit` 截断；
- [ ] 排序仍为静态 id 序；
- [ ] 明确语义变更：`activityItemLimit` 从"总条数上限"变为"**普通会话**条数上限"，列表总长 = 置顶数 + limit；
- [ ] 同步修改设置页文案（`client.js:3172` 的「最多显示会话数（1~200）」与 `client.js:3180` 的「上区对话列表最多列出 N 个会话（置顶优先，仍计入名额）」），改为明示"置顶不占名额"。

**注 1**：`take()` 同时服务 `conversations`（上区）与 `dispatch`（下区）。`dispatch` 组当前无消费方（下区面板走独立取数），此处改动对其无可观测影响，但需在代码注释中标明。

**注 2**：列表容器已有 `[data-enkeep-activity-list]{max-height:264px;overflow-y:auto}`（`client.js:127`），因此列表变长**不会破坏布局**，只会出现滚动。此前计划里"导致列表变长"的表述应理解为"可滚动条数变多"，不是布局风险。

**验收标准**
| 用例 | 期望 |
|---|---|
| 12 个置顶 + 25 候选 | 展示 12 置顶 + 12 普通 = 24 条 |
| 目标会话（字典序第 3）在 0/5/10/15 个置顶下 | 均可见 |
| 0 个置顶 | 展示条目与改动前完全一致（等价性回归） |
| 置顶超上限（>500） | 不崩溃，行为可预期 |

---

### Step 6 — 文档与清理

**功能内容**
- 同步文档与注释，清理不再使用的本地直读写路径。

**技术**
- 更新 `index.js` 顶部注释（说明新增状态文件与路由）；
- `client.js` 中 `ACTIVITY_PINNED_KEY` 与 `readPinned/writePinned` **必须保留**——它们是 Step 3 的降级路径（路由不可用时仍可置顶），不能按"死代码"删除；
- 需在 `readPinned/writePinned` 上方补注释，说明其当前角色为「降级后端 + 一次性迁移源」，避免后续维护者误删；
- 仅清理**确实无用**的内容：如迁移完成后不再被任何路径引用的重复读取、遗留调试分支。

**完成定义**
- [ ] 文档写明落盘路径与端点；
- [ ] `readPinned/writePinned` 保留且带角色注释；
- [ ] 无真正未使用的变量/死代码（降级路径不计入）。

**验收标准**
| 用例 | 期望 |
|---|---|
| 全仓搜索 `ACTIVITY_PINNED_KEY` | 出现在「降级读写」与「迁移」两处，均有注释说明用途 |
| 全仓搜索 `readPinned/writePinned` | 仍被引用（降级路径），无"定义了但从不调用"的情况 |
| 文档描述与实测落盘路径 | 一致 |
| `node --check` | 通过 |

---

## 4. 兼容、回滚与风险

| 项 | 处理 |
|---|---|
| 路由不可用 | Client 自动降级 localStorage，功能不中断 |
| 文件损坏 | 读空 + warn，下次写入自愈 |
| 并发写 | Host 侧 Promise 队列串行化 |
| 回滚 | 删除 `dsh-enkeep-state.json` 即回到初始态；旧 localStorage key 保留一周 |
| 多 profile | 数据在 `$DSH_HOME`，多 profile 共享（与词库一致） |
| 多实例并发 | 多个 DSH 实例同用 `$DSH_HOME` 时，文件级无跨进程锁；与词库现有风险同级（既有模式，不额外引入锁）。最后写入者胜，不会损坏文件（原子 rename） |
| 安全 | 自定义请求头防跨站 + body 上限 + 路径固定 |

---

## 5. 整体验收总表

| 维度 | 标准 |
|---|---|
| 持久化 | 置顶数据存于 `$DSH_HOME/dsh-enkeep-state.json`；刷新/换浏览器/清缓存均不丢 |
| 迁移 | 旧数据只迁移一次；服务端有值不覆盖 |
| 降级 | 路由或文件异常时功能可用，无崩溃 |
| 缺陷修复 | 任意置顶数量下，活跃会话都不会被挤出列表 |
| 无回归 | 排序仍静态；发送按钮、词库、浮动条位置等功能不变 |
| 代码质量 | `node --check` 通过；无死代码；注释与行为一致 |

---

## 6. 执行前置

- Step 1/2 完成后需**重新打包安装**（Host 侧改动需重启进程才生效，Client 侧需刷新）；
- 安装前备份当前 tgz；
- 未获授权不提交/推送。
