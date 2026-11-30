/* dsh-orchestrate — web client half (prebuilt, no build step). */
window.__ModuleLoader__.load({
  id: 'dsh-orchestrate',
  factory: (require) => {
    const React = require('react');
    const h = React.createElement;
    const API = '/dsh-orchestrate';
    const TOOL_NAMES = [
      'orchestrate_compose',
      'orchestrate_save',
      'orchestrate_run',
      'orchestrate_control',
      'orchestrate_status',
      'orchestrate_relay',
    ];

    async function apiGet(pathname) {
      const res = await fetch(API + pathname, { headers: { accept: 'application/json' } });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'request failed');
      return data;
    }

    async function apiPost(pathname, body) {
      const res = await fetch(API + pathname, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-dsh-orchestrate-request': '1' },
        body: JSON.stringify(body ?? {}),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'request failed');
      return data;
    }

    const S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 10, padding: 12, fontSize: 13, height: '100%', overflowY: 'auto' },
      h2: { fontSize: 14, fontWeight: 600, margin: '6px 0 2px' },
      row: { display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
      muted: { opacity: 0.65, fontSize: 12 },
      item: { border: '1px solid rgba(127,127,127,.25)', borderRadius: 8, padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6 },
      btn: { border: '1px solid rgba(127,127,127,.4)', borderRadius: 6, padding: '3px 10px', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12 },
      btnPrimary: { border: '1px solid rgba(80,140,255,.7)', borderRadius: 6, padding: '3px 10px', background: 'rgba(80,140,255,.15)', color: 'inherit', cursor: 'pointer', fontSize: 12 },
      tag: { fontSize: 11, padding: '1px 7px', borderRadius: 20, border: '1px solid rgba(127,127,127,.35)' },
      input: { width: '100%', boxSizing: 'border-box', padding: '6px 8px', borderRadius: 6, border: '1px solid rgba(127,127,127,.35)', background: 'transparent', color: 'inherit', fontSize: 12 },
      err: { color: '#e5484d', fontSize: 12, whiteSpace: 'pre-wrap' },
    };

    const STATUS_COLOR = {
      completed: '#2f9e44', running: '#3b82f6', planning: '#3b82f6', plan_review: '#f59f00',
      paused: '#f59f00', interrupted: '#f59f00', cancelled: '#868e96', failed: '#e5484d',
      blocked: '#e5484d', awaiting_intake: '#868e96', acceptance: '#3b82f6',
    };
    const STEP_COLOR = {
      done: '#2f9e44', skipped: '#868e96', running: '#3b82f6', gate_pending: '#e5484d',
      failed: '#e5484d', pending: '#868e96',
    };

    function Tag({ text, color }) {
      return h('span', { style: { ...S.tag, borderColor: color || 'rgba(127,127,127,.35)' } }, text);
    }

    function FlowDiagram({ run }) {
      const nodes = run.manifest?.nodes ?? [];
      const steps = run.steps ?? [];
      const rows = [];
      let y = 0;
      for (const node of nodes) {
        const name = String(node.use || '').split('@')[0];
        const isExec = name === 'core/execute';
        rows.push({ kind: 'node', label: `${node.id || name} · ${name.replace('core/', '')}`, y, color: '#3b82f6' });
        y += 42;
        if (isExec) {
          for (const step of steps) {
            rows.push({ kind: 'step', label: `${step.index + 1}. ${step.title}`, y, color: STEP_COLOR[step.status] || '#868e96', status: step.status });
            y += 30;
          }
        }
      }
      const height = Math.max(y, 40);
      return h('svg', { width: '100%', height, style: { display: 'block' } },
        rows.map((row, index) => h('g', { key: index },
          row.y > 0 && h('line', { x1: 22, y1: row.y - 10, x2: 22, y2: row.y, stroke: 'rgba(127,127,127,.4)' }),
          h('rect', { x: row.kind === 'step' ? 48 : 10, y: row.y, width: row.kind === 'step' ? 8 : 26, height: row.kind === 'step' ? 8 : 18, rx: 3, fill: row.color }),
          h('text', { x: row.kind === 'step' ? 66 : 44, y: row.y + 13, fontSize: 12, fill: 'currentColor' }, row.label),
          row.status && h('text', { x: '99%', y: row.y + 13, fontSize: 11, textAnchor: 'end', fill: row.color }, row.status),
        )),
      );
    }

    function CardActions({ card, onAct }) {
      const act = (decision) => onAct('gate', { cardId: card.id, decision });
      if (card.kind === 'intake') {
        return h('div', { style: S.row }, h('span', { style: S.muted }, '立项确认（low）'),
          h('button', { style: S.btnPrimary, onClick: () => onAct('intake', { runId: card.runId }) }, '开始运行'));
      }
      if (card.kind === 'plan_freeze') {
        const detail = card.detail || {};
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { style: S.muted }, `${(detail.steps || []).length} 步 · hash ${String(detail.planHash || '').slice(0, 10)}…`),
          (detail.blockers || []).length > 0 && h('div', { style: S.err }, `评审阻塞项 ${detail.blockers.length} 条`),
          h('div', { style: S.row },
            h('button', { style: S.btnPrimary, onClick: () => act('approve') }, '批准并冻结'),
            h('button', { style: S.btn, onClick: () => act('reject') }, '拒绝')));
      }
      if (card.kind === 'step_failure') {
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { style: S.muted }, String((card.detail || {}).summary || '').slice(0, 1200)),
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            h('button', { style: S.btnPrimary, onClick: () => act('takeover') }, '人工接管'),
            h('button', { style: S.btn, onClick: () => act('retry') }, '再重试一次'),
            h('button', { style: S.btn, onClick: () => act('skip') }, '跳过（记录例外）'),
            h('button', { style: S.btn, onClick: () => act('abort') }, '中止运行')));
      }
      if (card.kind === 'step_signoff') {
        return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
          h('div', { style: S.muted }, String((card.detail || {}).summary || '(无执行摘要)').slice(0, 800)),
          h('div', { style: { display: 'flex', gap: 6, flexWrap: 'wrap' } },
            h('button', { style: S.btnPrimary, onClick: () => act('approve') }, '确认完成'),
            h('button', { style: S.btn, onClick: () => act('skip') }, '跳过（记录例外）'),
            h('button', { style: S.btn, onClick: () => act('abort') }, '中止运行')));
      }
      if (card.kind === 'signoff') {
        return h('div', { style: S.row }, h('span', { style: S.muted }, '终验签收'),
          h('div', { style: { display: 'flex', gap: 6 } },
            h('button', { style: S.btnPrimary, onClick: () => act('approve') }, '签收'),
            h('button', { style: S.btn, onClick: () => act('reject') }, '拒绝')));
      }
      return h('div', { style: S.muted }, `卡片 ${card.kind}（${card.risk}）`);
    }

    function RunDetail({ run, onAct }) {
      const pending = (run.cards || []).filter((c) => c.status === 'pending');
      return h('div', { style: { display: 'flex', flexDirection: 'column', gap: 10 } },
        h('div', { style: S.row },
          h('strong', null, run.flow),
          h(Tag, { text: run.status, color: STATUS_COLOR[run.status] })),
        h('div', { style: S.muted }, `workspace：${run.workspace || '-'} · ${run.id}`),
        h(FlowDiagram, { run }),
        pending.length > 0 && h('div', { style: S.h2 }, '待你决定'),
        ...pending.map((card) => h('div', { key: card.id, style: S.item },
          h('div', { style: S.row }, h('strong', null, card.title), h(Tag, { text: card.risk, color: card.risk === 'high' ? '#e5484d' : '#2f9e44' })),
          h(CardActions, { card, onAct }))),
        run.status === 'paused' && run.takeoverStepId && h('div', { style: S.item },
          h('div', { style: S.muted }, `接管中：${run.takeoverStepId} —— 你在会话里改完后点下方按钮只重跑检查`),
          h('button', { style: S.btnPrimary, onClick: () => onAct('takeover', { runId: run.id }) }, '重新验证')),
        (run.status === 'running' || run.status === 'planning' || run.status === 'plan_review') && h('div', { style: S.row },
          h('button', { style: S.btn, onClick: () => onAct('control', { runId: run.id, action: 'pause' }) }, '暂停'),
          h('button', { style: S.btn, onClick: () => onAct('control', { runId: run.id, action: 'cancel' }) }, '取消（高危）')),
        (run.status === 'paused' || run.status === 'interrupted') && !run.takeoverStepId && h('div', { style: S.row },
          h('button', { style: S.btnPrimary, onClick: () => onAct('control', { runId: run.id, action: 'resume' }) }, '继续')),
        run.report && h('div', { style: S.item },
          h('div', { style: S.row }, h('strong', null, '终验报告'), h(Tag, { text: run.report.verdict })),
          h('div', { style: S.muted }, `证据 ${run.report.evidenceCount} 条 · 例外 ${(run.report.exceptions || []).length} 条 · 改动文件 ${(run.report.changedFiles || []).length} 个`),
          (run.report.warnings || []).map((w, i) => h('div', { key: i, style: S.muted }, `⚠ ${w}`))),
        (run.exceptions || []).length > 0 && h('div', { style: S.item },
          h('strong', null, '例外台账'),
          ...run.exceptions.map((e) => h('div', { key: e.seq, style: S.muted }, `#${e.seq} ${e.kind} · ${e.stepId || '-'} · ${e.reason}`))),
        (run.evidences || []).length > 0 && h('details', { style: S.item },
          h('summary', null, `证据（最近 ${run.evidences.length} 条）`),
          ...run.evidences.slice(-25).reverse().map((e) => h('div', { key: e.id, style: { ...S.muted, borderTop: '1px solid rgba(127,127,127,.15)', paddingTop: 4 } },
            `${e.kind} ${e.label}${e.exitCode === undefined ? '' : ` · exit ${e.exitCode}`}${e.pass === undefined ? '' : e.pass ? ' · PASS' : ' · FAIL'}`))),
      );
    }

    function Panel() {
      const [data, setData] = React.useState(null);
      const [selected, setSelected] = React.useState(null);
      const [detail, setDetail] = React.useState(null);
      const [error, setError] = React.useState(null);
      const [task, setTask] = React.useState('');
      const [templateId, setTemplateId] = React.useState('core/plan-execute-verify');

      const refresh = React.useCallback(async () => {
        try {
          const state = await apiGet('/state');
          setData(state);
          const current = selected || (state.runs[0] && state.runs[0].id);
          if (current) {
            const res = await apiGet(`/run?id=${encodeURIComponent(current)}`);
            setDetail(res.run);
          }
        } catch (err) {
          setError(String(err && err.message ? err.message : err));
        }
      }, [selected]);

      React.useEffect(() => {
        refresh();
        let stream = null;
        try {
          stream = new EventSource(API + '/events');
          stream.onmessage = () => {
            refresh();
          };
        } catch {
          stream = null;
        }
        // Slow fallback poll: covers EventSource being unavailable/proxied away.
        const timer = setInterval(refresh, 15000);
        return () => {
          clearInterval(timer);
          if (stream) stream.close();
        };
      }, [refresh]);

      const onAct = React.useCallback(async (kind, payload) => {
        setError(null);
        try {
          if (kind === 'gate') await apiPost('/gate', payload);
          else if (kind === 'intake') await apiPost('/intake', payload);
          else if (kind === 'control') await apiPost('/control', payload);
          else if (kind === 'takeover') await apiPost('/takeover', payload);
          else if (kind === 'save') await apiPost('/save', payload);
          await refresh();
        } catch (err) {
          setError(String(err && err.message ? err.message : err));
        }
      }, [refresh]);

      const startRun = React.useCallback(async () => {
        setError(null);
        try {
          await apiPost('/run', { templateId, params: { task }, sessionId: data?.sessionId ?? null });
          setTask('');
          await refresh();
        } catch (err) {
          setError(String(err && err.message ? err.message : err));
        }
      }, [refresh, task, templateId, data?.sessionId]);

      const runs = data?.runs ?? [];
      const templates = data?.templates ?? [];
      const drafts = data?.drafts ?? [];

      return h('div', { style: S.wrap },
        h('div', { style: S.h2 }, '编排'),
        error && h('div', { style: S.err }, error),
        h('div', { style: S.item },
          h('strong', null, '新运行'),
          h('select', { style: S.input, value: templateId, onChange: (e) => setTemplateId(e.target.value) },
            ...templates.map((t) => h('option', { key: t.id, value: t.id }, `${t.id}${t.builtin ? '（内置）' : ''}`))),
          h('textarea', { style: { ...S.input, minHeight: 54 }, placeholder: '任务目标（task）', value: task, onChange: (e) => setTask(e.target.value) }),
          h('div', { style: S.row },
            h('span', { style: S.muted }, '立项后先出计划，冻结前会再问一次'),
            h('button', { style: S.btnPrimary, disabled: !task.trim(), onClick: startRun }, '立项'))),
        drafts.length > 0 && h('div', { style: S.h2 }, '待确认的流程草稿'),
        ...drafts.map((draft) => h('div', { key: draft.id, style: S.item },
          h('div', { style: S.row }, h('strong', null, draft.flow), h(Tag, { text: 'draft' })),
          h('pre', { style: { ...S.muted, whiteSpace: 'pre-wrap', margin: 0 } }, draft.changelogText),
          h('button', { style: S.btnPrimary, onClick: () => onAct('save', { draftId: draft.id, cardId: draft.cardId }) }, '确认保存为模板'))),
        h('div', { style: S.h2 }, `运行（${runs.length}）`),
        ...runs.map((run) => h('div', {
          key: run.id,
          style: { ...S.item, cursor: 'pointer', borderColor: selected === run.id ? 'rgba(80,140,255,.7)' : 'rgba(127,127,127,.25)' },
          onClick: () => { setSelected(run.id); },
        },
        h('div', { style: S.row },
          h('span', null, run.flow),
          h(Tag, { text: run.status, color: STATUS_COLOR[run.status] })),
        h('div', { style: S.muted }, `${(run.steps || []).filter((s) => s.status === 'done').length}/${(run.steps || []).length} 步完成 · ${run.id}`))),
        detail && h('div', { style: S.h2 }, '详情'),
        detail && h(RunDetail, { run: detail, onAct }),
      );
    }

    function ToolCard(props) {
      const name = props?.name || 'orchestrate';
      return h('div', { style: { fontSize: 12, opacity: 0.85 } }, `${name} · 见右侧「编排」面板`);
    }

    const TAB_KEY = 'orchestrate';

    function apply(ctx) {
      // Client services are asynchronous: wait for `slots` before registering,
      // otherwise ctx.slots is undefined and every registration is a no-op.
      ctx.inject(['slots'], (scope) => {
        const register = (slot, Component, extra) => {
          try {
            scope.slots.inject(slot, () => scope.slots.register({ name: slot, order: 400, ...extra }, Component));
          } catch (error) {
            // eslint-disable-next-line no-console
            console.warn(`dsh-orchestrate: slot ${slot} registration failed`, error);
          }
        };
        // Keyed slots use `key`; list slots use `id`.
        register('sidebar.right.pane.tab', Panel, { key: TAB_KEY });
        register('sidebar.right.pane.tab.title', () => h('span', null, '编排'), { key: TAB_KEY });
        register('conversation.input.right', (props) => h('button', {
          style: S.btn,
          title: '用编排跑任务',
          onClick: () => props?.inputActions?.setDraft?.('用编排跑：'),
        }, '编排'), { id: 'orchestrate-input', label: '编排' });
        for (const tool of TOOL_NAMES) {
          register('tool.call.toolview', ToolCard, { key: tool });
        }
        // eslint-disable-next-line no-console
        console.info('dsh-orchestrate: panel registered (sidebar.right.pane.tab key=orchestrate)');
      });
    }

    return { name: 'dsh-orchestrate-client', inject: ['slots'], apply };
  },
});
