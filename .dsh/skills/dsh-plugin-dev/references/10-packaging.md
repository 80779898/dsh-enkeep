# 10 打包、安装与发布

> 依据：官方《打包与安装插件》+ `dsh-package-manifest` 类型 + `dsh-plugin-manager` 实现。

## 两个概念

| 概念 | 是什么 | manifest |
|---|---|---|
| **bundle（组合包）** | 一个 npm 包 + 一个配置层 patch | `package.json` 的 `dsh.bundle` |
| **profile** | 一套可启动组合（`$DSH_HOME/profiles/<name>`） | `package.json` 的 `dsh.profile` |

- bundle 回答"这个包贡献什么"；
- profile 回答"这套组合由哪些 bundle 按什么顺序组成"。
- **同一个包可以只做其中一种**，没有东西同时是两者。

## manifest 字段（`dsh` 下只有四个）

```ts
interface PackageManifest {
  dsh?: {
    manifestVersion?: 1
    bundle?: { patch: string | string[] }      // 相对包根，按序作为同一层
    profile?: { bundles: string[] }            // 仅供 profile 目录
    client?: {
      platform: 'web'                          // 必填
      inject?: string[]                        // 包名信息，不是 DI
      external?: string[]
      immediately?: boolean
    }
  }
}
```

已装实例（skill-picker）的完整写法：

```json
{
  "name": "dsh-skill-picker",
  "version": "0.5.28",
  "type": "module",
  "main": "lib/index.js",
  "exports": {
    ".": "./lib/index.js",
    "./client": "./lib/client.js",
    "./package.json": "./package.json"
  },
  "dsh": {
    "bundle": { "patch": "./cordis.patch.yml" },
    "client": { "inject": ["@deepseek-ai/dsh-client-runtime", "@deepseek-ai/dsh-client-locale"], "platform": "web" }
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": "^4.0.1",
    "@deepseek-ai/dsh-client-locale": "^0.1.0-rc.6 || >=0.2.0-rc.1 <1.0.0-0",
    "@deepseek-ai/dsh-client-runtime": "^0.1.0-rc.6 || >=0.2.0-rc.1 <1.0.0-0",
    "@deepseek-ai/dsh-client-ui-slots": "^0.1.0-rc.6 || >=0.2.0-rc.1 <1.0.0-0",
    "@deepseek-ai/dsh-host-webserver": "^0.1.0-rc.6 || >=0.2.0-rc.1 <1.0.0-0",
    "react": "^18.2.0"
  }
}
```

### 约定

- host 半体 `exports["."]`；client 半体 `exports["./client"]`；**靠 exports 键区分**，不靠 manifest。
- 插件行的 `name` 必须等于 npm 包名，也等于 host 半体导出的 `name`。
- bundle 的 patch 内容：

```yaml
- insert:
    - id: my-plugin
      name: dsh-my-plugin
      config: {}
```

- 需要覆盖已有行时用 `- id: xxx` + 完整 `config` 重述（patch 整行替换 config）。
- `engines.dsh` 只声明、不被强制；**真正被检查的是 peer 范围**。
- `dsh.compatibility.dshReleases` 是元数据，当前内核**不读取**。

## 安装流程（`dsh plugin --profile web add`）

1. 给 profile 的 `package.json` 加文件锁；profile 不存在则初始化（`pnpm-workspace.yaml` 等）。
2. 兼容门：读目标 spec 的 `@deepseek-ai/dsh*` peer 范围 vs 当前运行版本，不符 → 直接失败。
3. 在 profile 目录跑 `pnpm add`（日志落 `.plugin-manager/logs/operation-*/pnpm.log`）。
4. 成功后 reconcile：新依赖若声明 `dsh.bundle.patch` → 校验 patch → **追加到 `dsh.profile.bundles` 末尾**；
   没声明 → 只警告 "installed as a plain dependency, not a profile layer"。
5. 失败/取消 → 回滚 `package.json` 与 `pnpm-lock.yaml`（已下载文件可能残留）。

```powershell
dsh plugin --profile web add C:\dev\my-plugin          # 本地目录（pnpm link）
dsh plugin --profile web add ./my-plugin-0.1.0.tgz     # tarball
dsh plugin --profile web add dsh-my-plugin             # npm
dsh plugin --profile web add github:you/my-plugin#<sha> # git（需要 prepare + allowBuilds）
```

- 本地目录：pnpm 链接整个 checkout；**它自己的 node_modules 保留**。与宿主共享实例的 dsh 包要同时出现在 `peerDependencies` 与 `devDependencies`。
- git 安装拉**源码不拉构建产物**：作者必须提供自包含的 `prepare`；pnpm ≥10 默认拒绝运行，用户要在 profile 的 `pnpm-workspace.yaml` 写 `allowBuilds: { <pkg>: true }`。**这等于允许安装时在宿主机执行代码**，只对可信源授权并锁 commit。
- 更省事的发布方式：npm 发布预构建 `lib/`，或 `pnpm pack` 发 tarball。

## 加载顺序

```
1. profile 的 dsh.profile.bundles（按列表顺序，base 第一）
2. profile 的 cordis.patch.yml
3. $DSH_HOME/cordis.patch.yml
4. --patch overlay（argv 顺序）
```

后层按行 `id` 胜出，整行替换 `config`。行顺序没有加载语义。

## 重启语义

| 变化 | 需要重启？ |
|---|---|
| 新增 bundle（web profile，HMR 开启） | 一般不需要，浏览器也无需刷新 |
| 替换已加载包的版本 | **需要重启进程** |
| 改 host 代码 | 需要重启（除非该入口被 HMR 监视） |
| 改 client 产物 | 不需要重启；HMR 会推 `rebuilt`（React state 丢） |
| headless / sdk 等仅启动型 | 必须重启 |

## 卸载

```powershell
dsh plugin --profile web remove dsh-my-plugin
```

同时移除依赖与对应层。手工删除目录不会清理 `dsh.profile.bundles`。

## 发布前检查

- [ ] `package.json`：`type: module`、`main`、`exports`（含 `./client`）、`files`、`dsh`、peer 范围
- [ ] patch 文件能被 `--dump-config` 正常加载
- [ ] host `name` = 包名 = patch 行 `name`
- [ ] client `id` = 包名；产物是 `__ModuleLoader__` 包裹
- [ ] 没有把 `src/`、map、声明映射误发布（按需）
- [ ] `engines.dsh` / peer 范围覆盖目标内核
- [ ] 安装后 `--dump-config` 有你的层，启动无错误
- [ ] 卸载后无残留

## 官方链接

- <https://deepseek-harness.github.io/deepseek-harness/develop/basic/publish>
- <https://deepseek-harness.github.io/deepseek-harness/reference/cookbook/adding-a-package>
