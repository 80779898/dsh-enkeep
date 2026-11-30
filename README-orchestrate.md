# dsh-enkeep

DeepSeek Harness（dsh）相关工程仓库。

## 当前内容

| 路径 | 说明 |
|---|---|
| `packages/orchestrate/` | 编排插件 dsh-orchestrate v1.1（已实现，40 项测试全绿，已装入 web profile） |
| `docs/orchestrate-design.md` | 编排插件最终设计方案 v1.0（定稿，含 §21 实现说明与偏差记录） |
| `.dsh/skills/dsh-plugin-dev/` | 项目级技能：dsh 插件开发参考（工具、hook/权限、子代理与工作流、持久化、客户端 UI、打包安装） |

## 当前状态

- 编排插件 v1.1 已实现并通过测试（40 项全绿）：声明式流程、证据化验收、分级门禁、快照回滚、全局工作区互斥、面板会话绑定、SSE 实时推送。
- host 半体已在 web profile 生效；`GET /dsh-orchestrate/state` 与 `GET /dsh-orchestrate/events` 可用。
- 待办：fanout、片段抽象、输入框入口、语义层 recheck。

## 开发环境

- dsh `0.2.0-rc.2`（全局安装）
- Node.js ≥ 22
- Windows（PowerShell 7）

## 使用项目技能

工作目录为本仓库时，dsh 会扫描 `.dsh/skills`，可直接用 `/dsh-plugin-dev` 调用，或由模型按技能描述自动加载。

## 目录约定

```
.
├── .dsh/skills/           # 项目级技能
├── packages/
│   └── orchestrate/       # 编排插件（host + client 双半体，零运行时依赖）
└── docs/                  # 设计与方案
```
