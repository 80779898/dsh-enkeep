/**
 * Machine-rendered changelog (invariant N4): the engine derives every line from
 * the structured diff, so the agent cannot soften or omit a change. The agent
 * may add a note, but notes are stored separately and never authoritative.
 */

function stable(value) {
  return JSON.stringify(value ?? null);
}

function paramLabel(path) {
  return path;
}

export function diffManifests(before, after) {
  const lines = [];
  const b = before ?? { params: {}, nodes: [] };
  const a = after ?? { params: {}, nodes: [] };

  if ((b.flow ?? '') !== (a.flow ?? '')) {
    lines.push(`流程名：${b.flow ?? '(无)'} → ${a.flow ?? '(无)'}`);
  }

  const bParams = b.params ?? {};
  const aParams = a.params ?? {};
  for (const name of Object.keys(aParams)) {
    if (!(name in bParams)) lines.push(`参数 + ${name}（${aParams[name].type}）`);
    else if (stable(bParams[name]) !== stable(aParams[name])) lines.push(`参数 ~ ${name}：${stable(bParams[name])} → ${stable(aParams[name])}`);
  }
  for (const name of Object.keys(bParams)) {
    if (!(name in aParams)) lines.push(`参数 - ${name}`);
  }

  const bNodes = Array.isArray(b.nodes) ? b.nodes : [];
  const aNodes = Array.isArray(a.nodes) ? a.nodes : [];
  const keyOf = (node, index) => node?.id ?? node?.as ?? `#${index}`;

  const aKeys = aNodes.map(keyOf);
  const bKeys = bNodes.map(keyOf);

  for (let i = 0; i < aNodes.length; i += 1) {
    const node = aNodes[i];
    const key = aKeys[i];
    const prevIndex = bKeys.indexOf(key);
    if (prevIndex < 0) {
      lines.push(`节点 + ${key}（${node.use}）`);
      continue;
    }
    const prev = bNodes[prevIndex];
    if (prev.use !== node.use) lines.push(`节点 ~ ${key}：模块 ${prev.use} → ${node.use}`);
    if ((prev.expand ?? '') !== (node.expand ?? '')) lines.push(`节点 ~ ${key}：expand ${prev.expand ?? '(无)'} → ${node.expand ?? '(无)'}`);
    if (prevIndex !== i) lines.push(`节点 ⇅ ${key}：第 ${prevIndex + 1} 位 → 第 ${i + 1} 位`);
    const pv = prev.with ?? {};
    const nv = node.with ?? {};
    for (const pk of Object.keys(nv)) {
      if (!(pk in pv)) lines.push(`节点 ~ ${key}.${pk}：+ ${stable(nv[pk]).slice(0, 240)}`);
      else if (stable(pv[pk]) !== stable(nv[pk])) lines.push(`节点 ~ ${key}.${pk}：${stable(pv[pk]).slice(0, 160)} → ${stable(nv[pk]).slice(0, 160)}`);
    }
    for (const pk of Object.keys(pv)) {
      if (!(pk in nv)) lines.push(`节点 ~ ${key}.${pk}：- ${paramLabel(pk)}`);
    }
  }
  for (let i = 0; i < bNodes.length; i += 1) {
    const key = bKeys[i];
    if (!aKeys.includes(key)) lines.push(`节点 - ${key}（${bNodes[i].use}）`);
  }

  if (lines.length === 0) lines.push('清单未变化');
  return lines;
}

export function renderChangelog(lines, note) {
  const head = '本次变更（机器渲染）：';
  const body = lines.map((line) => `- ${line}`).join('\n');
  return note ? `${head}\n${body}\n\nagent 备注（非权威）：${note}` : `${head}\n${body}`;
}
