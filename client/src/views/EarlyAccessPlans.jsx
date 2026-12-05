import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getServerUrl, getToken } from '../api.js';
import { Icon } from '../components/ui.jsx';
import { PLANS } from '../plan-catalog.js';
import './early-access-plans.css';

const PERSONAL = PLANS.filter(plan => plan.group === 'personal');
const WORKSPACE = PLANS.filter(plan => plan.group === 'workspace');
const INTRO = {
  free: 'Tasks, reminders and a simple place to plan your day.',
  personal: 'Add timeline, focus time tracking and custom repeat intervals.',
  student: 'Personal Premium tools for study and deadlines. No ID or photo needed during this preview.',
  teams: 'Shared tasks, team chat and Agram Journey.',
  'teams-pro': 'Add capacity planning, task fields and status-triggered rules. No XP.',
  business: 'Add bulk onboarding and filterable audit reports. No XP.',
  enterprise: 'Try the Business foundation. Custom deployment and integrations are not included in the preview.',
};
const CACHE = 'qc.earlyAccessPlan.checked';
function offlineSession(server, token) {
  try {
    const payload = token.split('.')[1].replaceAll('-', '+').replaceAll('_', '/');
    const { sid, exp } = JSON.parse(atob(payload));
    return typeof sid === 'string' && Number.isFinite(exp) && exp * 1000 > Date.now() ? JSON.stringify([server, sid]) : '';
  } catch { return ''; }
}

export function useAccountPlanGate({ authed, secure, teamId }) {
  const server = getServerUrl();
  const token = authed ? getToken() : '';
  const initialTeam = useRef(teamId);
  initialTeam.current = teamId;
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const revision = useRef(0);
  const retry = useCallback(() => {
    revision.current++;
    setResult(null);
    setAttempt(value => value + 1);
  }, []);
  const state = result?.token === token && result.server === server ? result : null;

  useEffect(() => {
    if (!token || !secure) return;
    let alive = true;
    let latest = 0;
    const same = () => alive && token === getToken() && server === getServerUrl();
    const session = offlineSession(server, token);
    const remember = (ready) => {
      if (!session) return;
      try {
        if (ready) localStorage.setItem(CACHE, session);
        else if (localStorage.getItem(CACHE) === session) localStorage.removeItem(CACHE);
      } catch { /* storage may be disabled */ }
    };
    const load = async () => {
      const request = ++latest, stamp = revision.current;
      const active = () => same() && latest === request && stamp === revision.current;
      try {
        const snapshot = await api('/plans/me', { teamId: null, retries: 0 });
        if (!active()) return;
        const required = snapshot.selection?.enabled === true && snapshot.selection.required === true;
        remember(!required);
        // Check existing workspace policy before showing the picker, but the
        // account choice must not depend on still belonging to that workspace.
        if (required && initialTeam.current) {
          try { await api('/plans/me', { teamId: initialTeam.current, retries: 0 }); }
          catch (error) {
            if (['verify_email','needs_2fa'].includes(error.reason)) return;
            if (!['not_member','deactivated','no_team'].includes(error.reason)) throw error;
          }
        }
        if (active()) setResult({ token, server, status: required ? 'required' : 'ready', snapshot });
      } catch (error) {
        if (!active() || ['verify_email','needs_2fa'].includes(error.reason)) return;
        if (error.status === 404) {
          remember(true); // compatible with servers that predate plan selection
          setResult({ token, server, status: 'ready' });
          return;
        }
        let offlineAllowed = false;
        if (error.status === 0 && session) {
          try { offlineAllowed = localStorage.getItem(CACHE) === session; } catch { /* no storage */ }
        }
        setResult(previous => previous?.token === token && previous?.server === server && previous.status === 'ready' && error.status === 0
          ? previous
          : { token, server, status: offlineAllowed ? 'ready' : 'error', message: error.message });
      }
    };
    void load();
    window.addEventListener('online', load);
    return () => { alive = false; window.removeEventListener('online', load); };
  }, [token, server, secure, attempt]);

  const accepted = snapshot => {
    if (token !== getToken() || server !== getServerUrl()) return;
    revision.current++;
    const session = offlineSession(server, token);
    try { if (session) localStorage.setItem(CACHE, session); } catch { /* no storage */ }
    setResult({ token, server, status: 'ready', snapshot });
  };
  return { status: state?.status || 'loading', message: state?.message, snapshot: state?.snapshot, retry, accepted };
}

function PlanChoices({ plans, value, select, name, disabled, current, legend = 'Choose a personal plan' }) {
  return <fieldset className="pa-choices" disabled={disabled}>
    <legend className="sr-only">{legend}</legend>
    {plans.map(plan => <label className="pa-choice" key={plan.id}>
      <input type="radio" name={name} value={plan.id} checked={value === plan.id} onChange={() => select(plan.id)} />
      <span>
        <span className="pa-choice-name"><strong>{plan.name}</strong>{current === plan.id && <span className="pa-saved-marker" aria-hidden="true">Current</span>}</span>
        <small>{INTRO[plan.id]}</small>
      </span>
    </label>)}
  </fieldset>;
}

export function EarlyAccessGate({ gate, onSaved, onSignOut }) {
  const existing = gate.snapshot?.personal?.plan;
  const recommended = PERSONAL.some(option => option.id === existing) ? existing : 'free';
  const [plan, setPlan] = useState(recommended);
  // The gate can mount while the first check is still loading.
  useEffect(() => setPlan(recommended), [recommended]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [gate.status]);
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setError('');
    setSaving(true);
    try {
      const snapshot = await api('/plans/personal', { method: 'PATCH', teamId: null, retries: 0, body: { plan } });
      if (snapshot.selection?.required === true || !snapshot.personal?.plan) throw new Error('The server did not confirm your choice. Please try again.');
      onSaved(snapshot);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  return <main className="pa-gate">
    <section className="pa-gate-card" aria-labelledby="pa-gate-title">
      <p className="pa-kicker"><Icon name="sparkle" size={16} /> Agram early access</p>
      <h1 id="pa-gate-title" tabIndex={-1} ref={heading}>{gate.status === 'required' ? 'Choose your personal plan' : 'Checking your plan'}</h1>
      {gate.status === 'required' ? <>
        <p>Available features are <strong>₹0 during early access</strong>. No card, subscription or automatic charges. You can change your personal plan later in Settings → Plans &amp; access.</p>
        <form onSubmit={submit} aria-busy={saving}>
          <PlanChoices plans={PERSONAL} value={plan} select={value => { setPlan(value); setError(''); }} name="personal-plan" disabled={saving} />
          {error && <p role="alert" className="pa-error">{error}</p>}
          <div className="pa-actions"><button className="btn primary" disabled={saving}>{saving ? 'Saving…' : 'Continue with this plan'}</button>
            <button type="button" className="btn ghost" onClick={onSignOut} disabled={saving}>Sign out</button></div>
        </form>
      </> : <>
        {gate.status === 'error' ? <p role="alert" className="pa-error">{gate.message || 'Could not confirm access. Try again to continue.'}</p> : <p role="status">Contacting your Agram server…</p>}
        <div className="pa-actions">
          {gate.status === 'error' && <button type="button" className="btn primary" onClick={gate.retry}>Try again</button>}
          <button type="button" className="btn ghost" onClick={onSignOut}>Sign out</button>
        </div>
      </>}
    </section>
  </main>;
}

function PlanChange({ kind, current, teamId, onSaved }) {
  const isWork = kind === 'workspace';
  const plans = isWork ? WORKSPACE : PERSONAL;
  const value = plans.some(plan => plan.id === current) ? current : '';
  const [choice, setChoice] = useState(value);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  async function submit(event) {
    event.preventDefault();
    if (saving || !choice || choice === value) return;
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const token = getToken(), server = getServerUrl();
      const snapshot = await api(`/plans/${kind}`, { method: 'PATCH', teamId: isWork ? teamId : null, retries: 0, body: { plan: choice } });
      if (token !== getToken() || server !== getServerUrl()) return;
      if ((isWork ? snapshot.workspace?.plan : snapshot.personal?.plan) !== choice) throw new Error('The server did not confirm your choice. Please try again.');
      onSaved(snapshot, kind);
      setStatus('Plan saved.');
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }
  return <details className="pa-change">
    <summary>
      <span className="pa-change-mark" aria-hidden="true"><Icon name={isWork ? 'team' : 'user'} size={19} /></span>
      <span>{isWork ? 'Change workspace plan' : 'Change personal plan'}<small>{isWork ? 'Applies to this workspace' : 'Applies to your account'}</small></span>
      <Icon name="down" size={16} className="pa-change-arrow" />
    </summary>
    <form onSubmit={submit} aria-busy={saving}>
      <p>{isWork ? 'The new plan changes which features are available to everyone in this workspace. Saved work isn’t deleted.' : 'This plan follows your account. It doesn’t change your team’s plan or anyone else’s access.'}</p>
      <PlanChoices plans={plans} current={value} value={choice} select={plan => { if (!saving) { setChoice(plan); setError(''); setStatus(''); } }} name={`change-${kind}-plan`} disabled={saving} legend={isWork ? 'Choose a workspace plan' : 'Choose a personal plan'} />
      {error && <p role="alert" className="pa-error">{error}</p>}
      <div className="pa-actions">
        <button className="btn" type="submit" disabled={saving || !choice || choice === value}>{saving ? 'Saving…' : isWork ? 'Save workspace plan' : 'Save personal plan'}</button>
        {status && <span role="status">{status}</span>}
      </div>
    </form>
  </details>;
}

export function EarlyAccessControls({ scope, team, teamId, isAdmin, onSaved }) {
  if (!scope?.selection?.enabled) return null;
  return <section className="pa-controls" aria-label="Manage your plans">
    <p className="pa-controls-note">Available features are free during early access. Switching doesn’t unlock planned features.</p>
    <PlanChange kind="personal" current={scope.personal?.plan} onSaved={onSaved} />
    {isAdmin && team?.kind !== 'personal' && scope.selection.may_change_workspace === true && scope.workspace?.id === teamId &&
      <PlanChange key={teamId} kind="workspace" current={scope.workspace?.plan} teamId={teamId} onSaved={onSaved} />}
    {team?.kind !== 'personal' && scope.workspace?.kind !== 'personal' && scope.workspace?.id === teamId
      && !(isAdmin && scope.selection.may_change_workspace === true)
      && <p className="pa-controls-note"><Icon name="lock" size={15} /> Only workspace admins can change the workspace plan.</p>}
  </section>;
}
