# dsh-orchestrate

DeepSeek Harness 的**计划—执行—验收**编排插件：声明式流程清单 + 确定性状态机 + 证据化验收 + 分级人工门禁。

## 它解决什么

助手说"做完了"却没法验证？这里把它变成协议：

1. **计划**：Planner 子代理读仓库，产出可机器验收的步骤（每步带检查命令）。
2. **评审**：独立 Critic 挑遗漏/重复/顺序问题，最多 2 轮自动修订。
3. **冻结**：计划哈希锁死，你批准后才执行；之后改计划 = 新版本 + 重新批准。
4. **逐步执行**：每步一个受限子代理（工具白名单），引擎直接跑检查命令，证据（命令/退出码/输出摘要/哈希）落库。
5. **失败兜底**：带失败反馈自动重试（maxAttempts），耗尽转高危门禁（接管/重试/跳过/中止）。
6. **终验**：口径逐条对证据；例外单列；你签收才 completed。

## 安装

```bash
dsh plugin --profile web add /path/to/packages/orchestrate
```

重启 dsh（或等 HMR）后，右栏出现「编排」面板。

## 六个工具（只给根 agent）

| 工具 | 作用 |
|---|---|
| `orchestrate_compose` | 起草/修订流程清单，返回校验结果 + 机器渲染 changelog + 确认卡 |
| `orchestrate_save` | 保存为模板（需确认卡；内置模板自动 fork 为 `my/…`） |
| `orchestrate_run` | 立项并开跑（intake 卡，low） |
| `orchestrate_control` | pause / resume / cancel（高危）/ revalidate（接管后只重跑检查） |
| `orchestrate_status` | 查询运行与详情 |
| `orchestrate_relay` | 转达用户对 **low** 卡的口头决定；high 卡一律拒绝 |

## 硬规则

- **声明式**：只能引用模块目录 `core/plan|critique|gate|execute|verify|report@1`，不允许发明模块。
- **校验前置**：清单不通过校验不能保存、不能运行。
- **高危门禁**：步骤失败处理、取消、放宽/跳过必须面板按钮亲点，自然语言转达无效。
- **工作区独占**：Run 运行期主对话对工作区只读；步骤间检测到外部改动 = 漂移，转人工裁决。
- **证据化完成**：没有证据或人工签收，不会变 completed。

## 状态与恢复

- 状态写在 `$DSH_HOME/storages/orchestrate/{templates,runs}.json`（原子写；损坏自动隔离为 `*.corrupt-<ts>`）。
- 进程重启后运行标记 `interrupted`，面板或会话工具决策后从断点继续；已完成步骤不重跑。
- 子代理需要 live parent agent：重开会话后由任何编排工具调用重新绑定；面板发起时可用 `sessionId` 直接绑定。
- **快照回滚**：每步起点记录 git stash 哈希 + 未跟踪文件清单；重试前、取消时回滚（仅恢复已跟踪文件，并删除该步新建的未跟踪文件，不动用户原有未跟踪文件）。
- **工作区互斥**：同一工作区同时只允许一个活跃运行（跨会话生效）。
- 实时状态走 `GET /dsh-orchestrate/events`（SSE），客户端保留 15s 兜底轮询。

## 已知限制

- 线性流程（`plan → critique → gate → execute+verify → report`）；扇出（fanout）未实现。
- 回滚是尽力而为：无 git 仓库时跳过；合并冲突场景未覆盖。
- 危险命令黑名单是提示不是安全边界；真正防线是沙箱 + 保存前 changelog + 高危门禁。
- 客户端只注册右栏面板与工具占位卡；输入框入口按钮未实现。

## 测试

```bash
node --test test/
```
