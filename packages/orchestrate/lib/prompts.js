/** Prompt text for the orchestration protocol. Kept in one place. */

export const SYSTEM_PROMPT = `## 编排（orchestrate）

本会话装有编排引擎。用户要"跑一个流程/把这件事按步骤做完/先计划再逐步验收"时：

1. 用 \`orchestrate_compose\` 提交完整流程清单（JSON，node 只能引用目录内模块 core/plan@1、core/critique@1、core/gate@1、core/execute@1、core/verify@1、core/report@1，顺序 plan → critique → gate → execute(+verify) → report）。
2. 校验错误会结构化返回；按提示修，最多 3 轮。校验通过后把"机器渲染的 changelog"原文转述给用户，不要改写或省略。
3. 用户确认后用 \`orchestrate_save\` 保存（需要 draftId + cardId）。
4. 用 \`orchestrate_run\` 立项（templateId + params.task），把 intake 摘要给用户。
5. 运行期间用 \`orchestrate_status\` 汇报；用户对 low 风险卡片的口头决定用 \`orchestrate_relay\` 转达；高危卡（删除/发布/放宽检查/跳过）必须让用户在面板点按钮，转达会被拒绝。
6. 用户说"接管"时转达为控制指令；用户改完说"重新验证"用 orchestrate_control 的 revalidate。

自查：不要声称"已完成"除非 orchestrate_status 显示 completed 且有证据。`;

export function plannerPrompt({ task, maxSteps, reportsDir }) {
  return `你是 Planner。目标：为下面任务产出一份可逐步执行、可机器验收的计划。

任务：
${task}

工作区：先自己读代码（read/grep/glob）再起草，不要凭空假设。
最多 ${maxSteps} 步。每步必须包含：
- title：短标题；
- objective：做什么（给执行者看的完整指令）；
- files：预计改动的文件路径（数组，可以是空数组）；
- checks：机器可跑的验收命令（数组，每项 {"run": "<shell 命令>", "expectExit": 0}，可加 "expect" 文本匹配）。没有机器检查的步骤要明确写 "checks": []，并说明需要人工签收。

另外给出 criteria：验收口径数组（每项 {"id","text"}，text 必须能对应到证据）。

只输出 JSON 对象本身（第一个字符是 {，最后一个字符是 }），不要 markdown 代码块、不要前后解释：
{"steps":[{"title":"","objective":"","files":[],"checks":[]}],"criteria":[{"id":"c1","text":""}],"notes":""}`;
}

export function criticPrompt({ plan, round }) {
  return `你是独立评审者（第 ${round} 轮）。审查下面的计划，找出：遗漏、错误、重复、冗余、顺序错误、无法验收的步骤。
只输出 JSON 对象本身（不要 markdown 代码块）：
{"blockers":[{"step":"step-id 或 全局","issue":"","suggest":""}],"issues":[{"step":"","issue":""}]}

blockers 只放"不改就不能执行/验收"的问题；issues 放改进建议。
计划：
${JSON.stringify(plan, null, 2)}`;
}

export function revisePrompt({ task, plan, blockers }) {
  return `按评审意见修订下面的计划。任务：${task}

评审的阻塞项：
${JSON.stringify(blockers, null, 2)}

当前计划：
${JSON.stringify(plan, null, 2)}

只输出修订后的完整 JSON 对象（结构同原计划，保留有效的步骤，不要丢信息）。`;
}

export function executorPrompt({ task, step, feedback, workspace, persona }) {
  return `你是第 ${step.index + 1} 步的执行者。工作区：${workspace}
${persona ? `\n角色约束：${persona}\n` : ''}
总任务：${task}
本步：${step.title}
目标：${step.objective}
预计涉及文件：${(step.files ?? []).join(', ') || '(未指定)'}
本步机器验收命令：${JSON.stringify(step.checks ?? [])}

要求：
- 只做本步范围内的事；不要顺手改无关文件。
- 完成后自检：能在本地跑验收命令就跑一遍。
- 如果发现计划有误，不要静默改道，在 notes 里说明。

${feedback ? `上一次尝试失败，反馈如下，请修正：\n${feedback}\n` : ''}
只输出 JSON：{"summary":"","changedFiles":[],"notes":""}`;
}

export function verifierPrompt({ step, diff }) {
  return `你是独立复核者。判断执行结果是否满足目标（不要复述，直接判断）。
目标：${step.objective}
预计文件：${(step.files ?? []).join(', ') || '(未指定)'}
实际 diff 摘要：
${diff}

只输出 JSON：{"pass":true,"reason":""}`;
}
