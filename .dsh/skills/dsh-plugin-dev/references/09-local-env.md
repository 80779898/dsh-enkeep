# 09 本机环境事实（2026-10，dsh 0.2.0-rc.2）

> 这些是**本机实测**，换机器/升级后要重新核对。

## 安装与路径

| 东西 | 路径 |
|---|---|
| dsh CLI | `C:\Users\mason\AppData\Roaming\npm\node_modules\@deepseek-ai\dsh`（全局 npm 安装） |
| 包源码/类型 | 同目录 `node_modules\@deepseek-ai\*`，每包有 `README.zh.md` + `lib/types/*.d.ts` |
| DSH home | `C:\Users\mason\.dsh` |
| Web profile | `C:\Users\mason\.dsh\profiles\web` |
| profile 依赖 | `...\profiles\web\node_modules`（pnpm，`.plugin-manager` 下有安装日志） |
| 全局技能 | `C:\Users\mason\.dsh\skills` |
| 项目技能 | `<cwd>\.dsh\skills`（本技能就在这） |
| 存储 | `C:\Users\mason\.dsh\storages` |
| 会话 | `C:\Users\mason\.dsh\sessions` |

## CLI 事实

```powershell
dsh --help                                  # 启动器
dsh web                                     # = dsh --profile web
dsh --profile web --dump-config             # 打印组合后的树（验证层的唯一可靠方法）
dsh --profile web --dump-config-schema
dsh web --patch C:\abs\overlay.yml          # 追加 overlay（可重复）
dsh plugin --profile web add <spec>         # 必须带 --profile
dsh plugin --profile web remove <pkg>
```

- `dsh plugin` 是**转发给 pnpm**：`add` / `remove` / `update` / `install` 等子命令都可用。
- 兼容门在 pnpm **之前**：读目标包的 `@deepseek-ai/dsh*` peer 范围，与运行版本不符会直接拒绝（不下载）。

## profile 现状

`~\.dsh\profiles\web\package.json` 的 `dsh.profile.bundles`（有序）：

```
@deepseek-ai/dsh-base
@deepseek-ai/dsh-web-app
dsh-webview-clipboard
dsh-wordbox
dsh-skill-picker
@gausszhou/dsh-opencode-session-id
dsh-git-panel
dsh-vscode-file-links
@local/dsh-serial-preset
dsh-drop-caret
@changfenhuang/dsh-genui
```

第三方依赖（`dependencies`）：`@changfenhuang/dsh-genui`、`@gausszhou/dsh-opencode-session-id`、
`@local/dsh-serial-preset`（link 到 `~/.dsh/patches/serial-preset`）、`dsh-drop-caret`、`dsh-git-panel`、
`dsh-skill-picker`、`dsh-wordbox`。

## 关键文件

| 文件 | 作用 |
|---|---|
| `profiles/web/package.json` | **唯一持久真相**（deps + bundles） |
| `profiles/web/cordis.patch.yml` | 用户覆盖层（在 bundle 层之后应用） |
| `profiles/web/cordis.yml` | **不是配置源**：启动时重写为空 `[]`，只是 Loader 的 baseUrl 锚点；磁盘上的 52 KB 是回写产物，改它无效 |
| `profiles/web/pnpm-workspace.yaml` | `nodeLinker: hoisted` / `autoInstallPeers: false`；git 依赖构建授权 `allowBuilds` 也写这里 |
| `profiles/web/.plugin-manager/logs/` | 每次 `dsh plugin` 的 pnpm 日志 |

## 可抄的第三方实现

| 插件 | 可学什么 |
|---|---|
| `dsh-skill-picker` | host：`inject = ['webServer','systemPrompt']` + `ctx.webServer.register({kind:'prefix'})` + `ctx.systemPrompt.section`；client：`conversation.input.right` slot、共享状态文件、esbuild 产物 |
| `dsh-git-panel` | 右栏标签 `sidebar.right.pane.tab` + `.title`、`conversation.input.dock`、host 路由、较完整的 React 面板 |
| `dsh-wordbox` | 纯 client 插件的持久化（localStorage）、`ctx.slots.inject` 写法、双半体最小结构 |
| `dsh-webview-clipboard` | 最小双半体（host 是 no-op） |
| `@changfenhuang/dsh-genui` | `tool.call.toolview` 自定义卡片、`conversation.input.dock` 面板、`defineStore` 持久化、`ctx.inputTriggers` |

> 注意：这些包可能被本机的 `DSH-PatchGuard` 计划任务修补（wordbox/skill-picker）。**不要手工改 `node_modules` 里的文件**；要改走 patch 脚本，否则 15 分钟内会被覆盖或与补丁冲突。

## 已知坑（本机实测）

1. **已安装 CLI 不转译 TS**：`--patch` 指向 `.ts` 在源码 checkout 里可行，在本机全局安装上不可靠；交付 `.js` 产物。
2. **客户端插件 `id` 必须等于包名**，否则浏览器报 "loaded without registering"。
3. **`cordis.yml` 改了没用**，改 `package.json` 的 bundles 或 patch 层。
4. **patch 覆盖整行 config**，覆盖别人时要重述全部键。
5. **link 安装不会触发构建**：改源码后必须手动 rebuild `lib/client.js`。
6. **替换已加载包的版本需要重启 dsh 进程**；新增 bundle 一般不需要（web HMR 开着）。
7. **子代理深度默认 1**：本会话里 depth 2 的委派会被 `ACTIVATION_LIMIT_REACHED` / 深度限制拒绝。
8. **审批在本会话被禁用**（approval policy = never）：任何 `ask`/approval 都会 fail closed，不要在关键路径依赖用户点允许。
9. 工作目录 `C:\dev\dsh_enkeep` 是空仓库；项目级技能生效路径是 `<cwd>\.dsh\skills`。

## 验证命令

```powershell
# 看层是否生效
dsh --profile web --dump-config | Select-String -Pattern 'my-plugin' -Context 2,2

# 看某个包的 manifest
Get-Content "$env:USERPROFILE\.dsh\profiles\web\node_modules\<pkg>\package.json" -Raw

# 看某次插件安装日志
Get-ChildItem "$env:USERPROFILE\.dsh\profiles\web\.plugin-manager\logs" | Sort-Object LastWriteTime -Descending | Select-Object -First 3
```

## 升级内核时

1. 对照 `@deepseek-ai/dsh/package.json` 的版本。
2. 重新核对 `references/08-client-ui.md` 的 slot 清单（是实测值）。
3. 重新检查 API 签名（`lib/types/*.d.ts` 是权威）。
4. 宽 peer 范围（`^0.1.0-rc.6 || >=0.2.0-rc.1 <1.0.0-0`）通常能过兼容门；钉死小版本会在升级后被拒。
