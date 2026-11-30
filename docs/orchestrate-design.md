# dsh-orchestrate 设计方案（v1.0 定稿）

> 状态：**定稿**。经两轮审查，26 项发现全部闭环（R1–R14、N1–N12）。
> 实现参考：`.dsh/skills/dsh-plugin-dev/`（DSH 0.2.0-rc.2 实测 API）。
> 本文是唯一权威口径；历史讨论中的矛盾一律以本文为准。

---

## 1. 目标与产品定义

**一句话**：把「商量好计划 → 逐步实施 → 逐步验收 → 全部完成后终验汇报」做成 DSH 原生插件。用户用**自然语言**提出和修改；**agent** 负责拼装流程、起草计划、执行步骤；**引擎**保证确定、可审计、可恢复。

**体验闭环**：说需求 → agent 拼流程（流程图呈现）→ 看变更说明 → 确认保存为模板 → 下次直接用 → 运行时同一张图看进度 → 门禁弹卡决策 → 逐条证据验收 → 签收完成。

**非目标**：自由画布拖拽编辑（v2 可选）、多人协作、跨工作区调度（v2）、无人值守后台执行（受子代理 live parent 约束，诚实绑定会话）。

---

## 2. 四条不变量

| # | 不变量 | 含义 |
|---|---|---|
| I1 | **声明式清单** | 一切流程以声明式数据存在（目录内模块引用 + 参数），可校验、可 diff、可回滚；没有第二种流程表示 |
| I2 | **机器校验前置** | 任何清单（模板/计划）生效前必须通过结构校验；不通过不能保存、不能运行 |
| I3 | **人工确认门** | 保存模板、冻结计划、高危门禁、终验签收必须经用户确认；确认分 low/high 双通道 |
| I4 | **证据化完成** | 没有证据或人工签收，状态不能推进到"完成"；报告只引用证据，不信自述 |

谁打字（人 / agent / fork）不重要，**生效条件才是不变量**。

---

## 3. 总体架构

```
packages/
├── orchestrate/          # Host：引擎 + 工具 + 路由 + 投影 + 守卫
└── orchestrate-client/   # Web：流程图面板 + 卡片 + 工具结果卡片
```

- Host `inject`：`tools / subagents / storageDomain / sessionProjections / webServer / systemPrompt / shell`
- 客户端挂载：`sidebar.right.pane.tab`（「编排」面板）+ `conversation.input.right`（入口按钮）+ `tool.call.toolview`（六张工具卡）
- 通信：`/dsh-orchestrate/*` HTTP 路由（写操作校验自定义头 + 目标归属）；实时状态走 session projection（wire）
- **明确不使用**：`workflowEngine`（v1 完全不用，R2）、`jobs`（步骤日志留在子会话）、原生 plan-mode / goal / todo（R6：避免双计划 UI、抢轮次、双进度视图）

---

## 4. 核心概念

| 概念 | 定义 |
|---|---|
| **Module** | 引擎内置的状态原语；v1 目录六种；只能引用不能自造 |
| **Fragment** | 打包好的子拼装；v1 仅内置只读；图上渲染为可折叠分组框 |
| **Template** | 拼装清单 + 参数 schema + 说明文档；版本化持久工件 |
| **Run** | 一次运行实例；pin 模板版本；持有计划、步骤状态、证据指针、例外 |
| **Plan** | 结构化计划工件（步骤列表 + 验收口径）；冻结哈希后为执行唯一依据 |
| **Step** | 计划步骤；运行时展开为模块实例（见下） |
| **Attempt / Evidence / Exception / GateCard / Changelog** | 尝试记录 / 证据 / 例外 / 确认卡 / 机器渲染的变更说明 |

### 4.1 展开机制（expansion）

模板定义**协议骨架**；plan 产出 N 个步骤；标记 `expand: per-plan-step` 的节点对（execute→verify）按步骤实例化 N 份（`step-1 … step-N`）。critique 的自动修订循环是 plan/critique 的**内置属性**（≤2 轮），不产生图上的环（N9）。

---

## 5. 数据模型（storage-domain schema 草案）

domain `orchestrate` v1：

- 表 `templates`（key=templateId）：`{id, version, manifest, paramsSchema, docs, provenance{authoredBy: user|agent|fork, sourceMessageId?, forkedFrom?}, status}`
- 表 `runs`（key=runId，per-record）：
  - `{id, templateId, templateVersion, sessionId, params, status, phase}`
  - `plan{version, hash, criteria[], steps[{id, title, objective, files?, checks[], maxAttempts, tools, gate?}]}`
  - `stepStates[{stepId, status, attempts[], evidenceIds[], exceptionIds[]}]`
  - `exceptions[]`（例外台账）、`gates[]`、`budgets{maxSteps, maxMinutes, maxTokens?}`
- **证据不复制大内容**（R10）：`evidence = {id, kind: machine|structural|semantic|human|exception, checkRef, cmd?, exitCode?, tail(≤64KB), hash, pointer{childSessionId, logOffset}, at, source: engine|agent|user}`；全量日志留在子会话日志。

会话投影 key `orchestrate`（wire）：`{activeRunId, focusedRunId, stepsSummary, pendingGates}` —— 面板实时；详情走 HTTP 按需取。

---

## 6. 状态机（迁移表）

### Run

```
draft → planning → plan_review → approved → running ⇄ paused → acceptance → completed
侧支：failed（abort 策略触发）/ cancelled（用户取消，N6）/ blocked（预算耗尽）
```

### Step

```
pending → ready → running → verifying → done
verifying → retrying（attempt+1，≤maxAttempts）→ verifying
耗尽 → on_fail：abort → run.failed ｜ gate → step.gate_pending ｜ skip → skipped（入例外台账）
特殊态：drifted（漂移待裁决，N1）／takeover（人工接管中）
```

每条迁移的**唯一写入者是引擎**；agent 与用户只能通过工具/卡片发起请求。

---

## 7. 模块契约（v1 目录：六种）

| 模块 | 输入 | 输出 | 关键参数 | 失败策略 | 说明 |
|---|---|---|---|---|---|
| `core/plan@1` | ctx(params, goal, workspace) | plan | contextTools=[read,grep,glob]，maxStepsHint | abort | 只读起草结构化计划 |
| `core/critique@1` | plan | plan′, issues | maxRounds=2，threshold=blocker | abort | 内置修订循环；收敛 = 新一轮无 blocker 级问题 |
| `core/gate@1` | * | decision | title，risk=low\|high，allowRelax? | gate | 静态门节点 |
| `core/execute@1` | plan.steps[i] | changes | tools 白名单，persona，timeoutMs | gate | 每步专用子代理（toolFilter + persona + outputSchema） |
| `core/verify@1` | changes | verdict | checks[]，timeoutMs=600s/条 | — | 引擎直接执行：机器层（shell+退出码/期望输出）+ 结构层（git diff 范围核对）+ 语义层 recheck（模板参数，默认仅 risk 步骤）；重试次数与失败策略由 execute 节点声明（单一来源） |
| `core/report@1` | verdicts + exceptions | report | includeRisks=true | — | 结论 + 逐条证据表 + 例外单列 + 残余风险 |

通用契约五要素：**输入契约 / 输出契约 / 参数 / 失败策略 / 工具权限**。权限组合只许收窄不许放大；实例 `as` 名唯一。v1.1 预留 `core/fanout@1`（部分失败策略 all|best-effort、聚合、并发预算）。

---

## 8. 校验规则（保存时全清单）

1. 模块名与版本必须在目录内（不允许发明模块）
2. 接口匹配：上游输出满足下游输入契约
3. 拼装无环（critique 修订循环是内置属性，不占环）
4. 实例 `as` 名唯一
5. 参数类型/默认值/引用存在（`$params.x` 可解析）
6. 工具权限只收窄不放大
7. `expand: per-plan-step` 节点必须在 plan 下游
8. 失败策略取值合法
9. 危险类检查命令必须可标注（供立项预览与 high 确认）
10. 片段循环引用拒绝
11. 模块版本 pin 与引擎兼容

校验错误以**结构化反馈**返回（与工具报错同源）；agent 自修 ≤3 轮，仍败则停下问用户，不硬凑。

---

## 9. 计划协商与冻结

```
立项卡（目标/范围/验收口径/预算/危险命令预览）
→ plan 起草（读仓库；结构化步骤：objective/files/checks/risk/gate?）
→ critique 清单式挑问题（遗漏/错误/重复/冗余/顺序；≤2 轮；收敛交人）
→ plan_review（流程图 + changelog 审阅）
→ 冻结：canonical JSON → sha256 → plan v1
```

- 冻结后任何计划修改 = 新版本 + 重新批准
- 运行中**不可**改计划（只能走例外台账，N5）
- 立项时若会话已有活动 goal → 警告（R6）

---

## 10. 执行与验收

**每步流水**：

```
preflight（工作区干净、快照就绪）
→ 打快照（git stash create/store 至引擎命名空间 ref；不触碰工作区，不自动提交用户分支）
→ execute 子代理（toolFilter + persona + outputSchema；结构判定以 git diff 为准，R3；agent 摘要仅展示）
→ verify（引擎跑 checks；强制 timeoutMs）
→ 证据落库 → done
```

- **失败重试**：失败输出作为 feedback → attempt+1（界面显示「第 n/maxAttempts 次」）→ 耗尽走 on_fail（R1 口径：maxAttempts = 总尝试次数，默认 2）
- **人工接管**（R5）：中止该步子代理 → `paused(takeover)` → 用户在主对话修（工作区独占让位）→「重新验证」**只重跑该步 checks**，不重跑 execute
- **终验**（acceptance）：逐条核对验收口径 ↔ 证据；缺口 → 门禁补验或签收例外；全过 → report → 签收 → completed

---

## 11. 门禁与确认通道（N3/N12 统一规则）

一切引擎级确认渲染为**带 id 的卡**：`save-card / intake-card / gate-card / signoff-card`。

| 级别 | 覆盖 | 通道 |
|---|---|---|
| **low** | 保存模板、立项、普通门、签收、pause/resume | UI 按钮 **或** 自然语言转达（agent 必须无歧义引用卡 id；模糊反问） |
| **high** | 删除类、发布类、放宽检查、跳过步骤、危险命令相关、cancel | **必须 UI 按钮亲点**；NL 与 `gate_relay` 一律无效 |

- agent 永远不能自主应答门禁；只能转达用户明确决定
- 全部确认落审计：`{cardId, decision, channel: ui-button|nl-relay, sourceMessageId?}`

---

## 12. 工作区独占与漂移（N1）

- **运行期（非接管态）**：主对话对工作区只读；根 agent 的写类工具被 guard 软拦（提示「Run 运行中，说『接管』以接管」）
- **步边界检测**外部改动 → 漂移 → 该步转人工裁决（回退外部改动 / 并入本步 / 中止）→ 入例外台账
- **接管态**：独占让位，用户自由修
- **崩溃恢复**：启动扫描 runs 表 `status∈{running,paused}` → 标记 interrupted → 默认**回滚到步前快照重跑**（声明幂等的步骤可选继续）；无 git 仓库 → 降级（无回滚）+ 破坏性步骤强制人工门 + 立项明示
- preflight：立项要求 git 仓库（否则降级）+ 干净工作区（脏则门禁：提交/暂存/确认归属）

---

## 13. 例外台账（append-only）

`{seq, kind: relax|skip|takeover|drift-resolved, target, reason(用户原文), channel, cardId, at}`

- 不可删除；最终报告单列「例外与偏差」章节
- 模板可声明禁止 relax（严格模式）

---

## 14. 自然语言控制面（最终工具面）

**六工具**，只注册根 agent 作用域 + 引擎 guard 校验调用者血缘 = 根（N2）：

| 工具 | 作用 | 确认 |
|---|---|---|
| `orchestrate_compose` | 起草/修订清单；对象仅限草稿模板或计划阶段未冻结的 Run（N5） | 校验循环 |
| `orchestrate_save` | 保存模板（需 save-card 确认） | low |
| `orchestrate_run` | 启动运行（需 intake-card 确认；真正的危险动作被后续门拦截） | low |
| `orchestrate_control` | pause / resume（low）；cancel（**high**，N6：中止当前步+回滚快照+标记 cancelled，已完成保留）；支持 pauseAfter 指定步 | 分级 |
| `orchestrate_status` | 查询（摘要 + 指针，超限截断，N11） | 无 |
| `orchestrate_relay` | 转达用户对 **low** 卡的决定；对 high 拒绝 | 审计 |

- **寻址**（N7）：默认指面板聚焦对象；歧义必须反问；任何表态必报 Run/门禁 id
- **内置模板修改** = 自动 fork 为 `my/…` 并明示（N8）
- **changelog**：由**引擎**从结构化 diff 渲染标准语句（N4）；agent 备注单列、不参与正式变更记录
- **模糊指令必须反问**（如「严格一点」→ 追问具体加哪些检查）

---

## 15. 模板与运行生命周期

- **保存**：compose → 校验循环 → 确认卡 → `my/xxx@1` 入「我的模板」库（记录出处）
- **复用**：库选卡 → 填参数 → 立项确认 → run（pin `templateVersion`）→ 运行记录可回溯到版本
- **版本**：改模板 = 新版本，历史运行不受影响；fork = 复制即生效；内置只读
- **两层确认各管各的**：确认模板（清单长什么样）一次；每次运行只过立项确认（参数/口径/预算）

---

## 16. 客户端 UI：一张图两态 + 三张卡

| 态 | 内容 |
|---|---|
| **设计态** | 只读流程图 + 本次改动高亮 + 确认/拒绝；六种节点（计划/评审/门/执行/验证/报告）；片段=可折叠分组框；计划外节点=虚线框+「计划外」角标（N10） |
| **运行态** | 同一张图：节点状态着色、门禁节点可点（high）、证据挂节点、例外角标计数 |

三张卡：确认卡（存模板）/ 立项卡（开运行）/ 门禁卡（运行中决策）。

- 聊天区纪律：只有步骤摘要卡、门禁卡、报告；执行噪音全部在子会话，面板逐步可查
- 实现：client 自绘 SVG（自动布局）；聊天只读预览可用 mermaid
- 面板挂载：`sidebar.right.pane.tab`「编排」；入口：`conversation.input.right`；六张 `tool.call.toolview` 工具卡

---

## 17. 安全与权限

1. 每步工具白名单（子代理 toolFilter）+ 引擎 guard 兜底（血缘 + 作用域，N2）
2. 检查命令：`ctx.shell` + 沙箱；危险类（删除/网络/全局安装）立项预览 + high 确认；强制 timeoutMs（默认 600s）
3. 高危门禁不可转达（N3）
4. 提示注入防线：子代理输出一律按数据对待；判定只取机器产物（diff/退出码/哈希）
5. 模板/清单不开放代码执行面（只能目录内引用）

---

## 18. 分期与验收

### v1（MVP）

引擎（状态机/存储/投影/路由/守卫/恢复）+ 六模块（线性）+ agent 拼装与校验循环 + 确认卡 + 流程图（双态）+ 模板库（保存/版本/fork）+ 两层确认 + 例外台账 + 门禁分级。

**验收标准（可测试）**：

1. 运行中杀进程 → 重启恢复，已完成步骤不重复执行
2. 失败检查不能置 done
3. 冻结后改计划 → 必须重新批准
4. 子代理调用编排工具 → guard 拒绝
5. high 门禁经 relay → 拒绝；经按钮 → 通过并审计
6. changelog 与结构化 diff 一致（机器渲染）
7. 报告逐条口径 ↔ 证据，例外单列
8. 漂移注入 → 该步转人工
9. 并发上限生效（超出排队）
10. 无 git 仓库 → 降级 + 强制门

### 后续

- **v1.1**：fanout 模块（部分失败策略、聚合、并发预算）；更多内置片段
- **v1.5**：用户自建片段（「另存为片段」）与用户命名空间
- **v2**：画布拖拽编辑（可选）、模板导出/分享、插件贡献新原子模块、跨工作区

---

## 19. 风险与对策

| 风险 | 对策 |
|---|---|
| 计划质量依赖模型 | critic + 人审 + 冻结；能降低不能消除，允许计划返工 |
| 验证盲区（无测试的步骤） | 强制人工签收，不允许自动过 |
| token 成本放大 | 预算熔断（blocked 而非硬撑）；recheck 默认仅风险步骤 |
| 会话绑定（live parent） | 诚实呈现：Run 绑会话，重启后恢复状态、重开会话续跑 |
| 模板可信度 | 目录内引用 + 沙箱 + 危险命令 high 确认 |
| DSH 版本耦合 | 宽 peer 范围 + 每次内核升级重测（技能 09 有清单） |

---

## 20. 测试策略

- **单测**：状态机迁移表逐条、校验规则逐条、changelog 渲染、例外台账
- **集成**：fake subagent provider + `dsh-llm-mock-server` 场景库
- **E2E**：真实 profile 跑三模板（改代码保验证 / TDD / 审阅-修复）
- **混沌**：杀进程、git 操作失败、沙箱拒绝
- **安全**：注入用例、血缘校验、高危 relay 拒绝、越权 diff

---

## 附录 A：模板 manifest 示例（最终形态）

```yaml
flow: my/strict-logger@1
params:
  target: { type: string, required: true }

modules:
  - use: core/plan@1
  - use: core/critique@1
    maxRounds: 2
  - use: core/gate@1            # 冻结前确认（low）
    title: 批准并冻结计划
  - use: core-frag/implement-verify@1   # 内置片段：execute + verify
    expand: per-plan-step
    with:
      tools: [read, edit, write, bash]
      checks:
        - { run: 'grep -r "console.log" src/ --include="*.ts"', expect: "0 hits" }
        - { run: "pnpm test", expect_exit: 0 }
        - { run: "pnpm lint", expect_exit: 0 }
      maxAttempts: 2
      on_fail: gate
  - use: core/report@1
```

## 附录 B：状态迁移触发者

| 迁移 | 触发者 |
|---|---|
| draft→planning | 引擎（intake 确认后） |
| planning→plan_review | 引擎（critique 收敛） |
| plan_review→approved | 用户（冻结门，low） |
| running 内部推进 | 引擎（每步独立） |
| verifying→retrying | 引擎（失败反馈） |
| gate_pending→done/skip | 用户（low=按钮或 NL；high=仅按钮） |
| running→paused(takeover) | 用户 |
| acceptance→completed | 用户（签收，low） |
| →cancelled | 用户（high） |
| →blocked | 引擎（预算） |
| →failed | 引擎（abort 策略） |

## 附录 C：证据 / 例外 schema

见 §5、§13。

## 附录 D：卡片分级对照

| 卡 | 级别 | NL 可确认 |
|---|---|---|
| save-card | low | ✓ |
| intake-card | low | ✓ |
| gate-card（普通） | low（模板可升 high） | low ✓ / high ✗ |
| gate-card（relax/skip/危险命令） | **high（强制）** | ✗ |
| signoff-card | low | ✓ |
| cancel 确认 | **high（强制）** | ✗ |

---

## 21. 实现说明（v0.1.0 已落地）

包位置：`packages/orchestrate/`（单包双半体：host `index.js` + client `client.js`）。测试 28 项全绿（`node --test test/`）。

**已实现的硬约束**：I1–I4 四条不变量；N1 工作区独占 + 漂移检测；N2 编排工具根 agent 血缘校验；N3 高危卡拒绝 NL 转达；N4 引擎渲染 changelog；maxAttempts 语义；冻结哈希；例外台账；崩溃后 `interrupted` 恢复；无 git 仓库降级。

**与本文的偏差（刻意，均有理由）**：

| 文档口径 | 实现 | 理由 |
|---|---|---|
| 两个包（host/client 分开） | 单包双半体 | 与 dsh 第三方插件惯例一致（skill-picker/git-panel 同构），安装与 HMR 更简单 |
| storage-domain + zod | 自实现原子 JSON 存储（tmp+rename、串行写） | 第三方 bundle 若在 profile 外被 link，`zod`/`@deepseek-ai/*` 的解析不可靠；零运行时依赖换来任何 profile 布局都能加载。对外契约等价：校验、持久、按 run 分记录 |
| 面板走 session projection | SSE（EventSource）推送 + 15s 兜底轮询 | projection 需要 schema 依赖；SSE 行为等价、零依赖、实现成本低 |
| 回滚 | 已接线：每次重试前与取消时回滚到步骤起点（`git checkout <snap> -- .` + 删除步骤新建的未跟踪文件） | v1.1 落地；未跟踪文件按「快照时不存在、现在存在」精确删除，不误删用户原有文件 |
| 输入框入口按钮 + 六张工具卡 | 右栏面板 + 工具占位卡 | 插槽 props 契约未在本机验证，避免注册即崩；面板可完成全部决策 |
| 内置片段 `core-frag/implement-verify@1` | 未单独抽象，execute+verify 成对展开 | v1 线性流程下片段没有额外语义，抽象留到 v1.1 扇出时一并做 |
| verify 节点声明 maxAttempts/onFail | 统一由 execute 节点声明 | 两个节点同一参数会互相覆盖，单一来源才可预期 |
| 无机器检查的步骤 | 强制出现 low 风险「人工签收」卡，确认后才置 done | 落实 I4：没有证据不能自动完成 |
| 状态文件损坏 | 自动隔离为 `*.corrupt-<ts>` 后从空状态启动 | 坏状态不能把插件加载拖死 |

**v1.1 已落地（40 项测试）**：

- **快照回滚**：步骤起点记录 `{stash 哈希, 未跟踪文件清单}`；重试前与取消时 `git checkout <snap> -- .` 恢复已跟踪文件，并删除「快照时不存在、现在存在」的未跟踪文件（不碰用户原有未跟踪文件）。回滚命令不继承取消信号，避免"取消即回滚失败"。
- **全局工作区互斥**：同一工作区同时只允许一个活跃运行（createRun 与 confirmIntake 双重检查，按规范化路径判定，跨会话生效）。
- **面板会话绑定**：`POST /run` 接受 `sessionId`，引擎用 `ctx.agents.get(sessionId)` 绑定 agent，工作区与运行归属不再依赖 lastRootAgent 回退。
- **实时推送**：`GET /events`（SSE）在状态变更时推送，客户端优先 EventSource、保留 15s 兜底轮询。

**v1.1 待补**：扇出（fanout）、片段抽象、输入框入口、语义层 recheck。

