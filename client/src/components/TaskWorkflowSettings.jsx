import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PRIORITY, STATUS } from '../lib.js';
import { useStore } from '../store.jsx';
import './task-workflow-settings.css';

const emptyRule = { enabled: false, priority: null, label_id: null };

function WorkflowEditor({ saved, enabled, labels, status, teamId, saveRules }) {
  const [draft, setDraft] = useState({ enabled: saved?.enabled ?? emptyRule.enabled, priority: saved?.priority ?? null, label_id: saved?.label_id ?? null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const label = labels.find(x => x.id === draft.label_id);
  const actions = [
    draft.priority && `set priority to ${PRIORITY[draft.priority].label}`,
    label && `add “${label.name}”`,
  ].filter(Boolean);
  const update = changes => {
    setDraft(x => ({ ...x, ...changes }));
    setNotice('');
    setError('');
  };
  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api(`/task-workflows/${status}`, { method: 'PUT', teamId, retries: 0, body: { ...draft, label_id: label?.id ?? null } });
      saveRules(current => ({ ...result, rules: [...current.rules.filter(x => x.status !== status), result.rule] }));
      setDraft({ enabled: result.rule.enabled, priority: result.rule.priority, label_id: result.rule.label_id });
      setNotice('Rule saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const configured = Boolean(saved?.priority || saved?.label_id);
  return <details className="wf-rule">
    <summary><strong>{STATUS[status].label}</strong><span>{!configured ? 'Not configured' : !enabled ? 'Paused by plan' : saved?.enabled ? 'Active' : 'Off'}</span></summary>
    <form onSubmit={save} className="wf-form">
      <fieldset className="wf-fields" disabled={!enabled || busy}>
        <label className="field">Set priority
          <select className="input sm" value={draft.priority || ''} onChange={e => update({ priority: e.target.value || null })}>
            <option value="">Keep current priority</option>
            {Object.entries(PRIORITY).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}
          </select>
        </label>
        <label className="field">Add a label
          <select className="input sm" value={label?.id || ''} onChange={e => update({ label_id: Number(e.target.value) || null })}>
            <option value="">No label to add</option>
            {labels.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
        <label className="wf-toggle"><input type="checkbox" checked={draft.enabled} onChange={e => update({ enabled: e.target.checked })} /> Enable this rule</label>
      </fieldset>
      <p className="wf-preview"><strong>Preview</strong> {actions.length ? `When a task moves to ${STATUS[status].label}, ${actions.join(' and ')}.` : 'Choose at least one action.'}
        {actions.length > 0 && (!draft.enabled || !enabled) && ' This rule will not run while paused.'}</p>
      {enabled && <button className="btn sm primary" type="submit" disabled={busy || (draft.enabled && !actions.length)}>{busy ? 'Saving…' : 'Save rule'}</button>}
      {error && <p role="alert" className="hint">{error}</p>}
      {notice && <p role="status" className="hint">{notice}</p>}
    </form>
  </details>;
}

function WorkspaceWorkflow({ teamId, labels, plan }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true;
    api('/task-workflows', { teamId, retries: 0 }).then(result => {
      if (active) setData(result);
    }).catch(e => {
      if (active) setError(e.message);
    });
    return () => { active = false; };
  }, [teamId, plan, retry]);

  return <section className="panel wf-settings">
    <div className="panel-h"><h2 className="h3">Task workflows</h2><span className="hint">Teams Pro+</span></div>
    <div className="panel-b wf-body">
      <p className="hint">Set up one rule per destination status. Rules apply to existing tasks as they move, not to new tasks.</p>
      {error ? <div><p role="alert" className="hint">{error}</p><button className="btn sm" onClick={() => { setError(''); setRetry(x => x + 1); }}>Try again</button></div>
        : !data ? <p className="hint" role="status">Loading rules…</p>
        : <>
          {!data.enabled && <p className="wf-preview">Task workflows are available in Teams Pro, Business and Enterprise. Saved rules stay here but do not run on this plan.</p>}
          {Object.keys(STATUS).map(status => <WorkflowEditor key={status} saved={data.rules.find(x => x.status === status)} status={status}
            teamId={teamId} enabled={data.enabled} labels={labels} saveRules={setData} />)}
        </>}
    </div>
  </section>;
}
export default function TaskWorkflowSettings() {
  const { isAdmin, team, teamId, labelList, workspacePlan } = useStore();
  if (!isAdmin || !teamId || team.kind === 'personal') return null;
  return <WorkspaceWorkflow key={`${teamId}:${workspacePlan?.plan ?? ''}`} teamId={teamId} labels={labelList} plan={workspacePlan?.plan} />;
}
