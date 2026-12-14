// "Claude wants to use your Agram": the approval screen an AI assistant (or another app) opens when someone
// connects it. The person picks the team and whether the app may make changes, or only read.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Icon } from './ui.jsx';
import { ConnectorLogo } from './ConnectorLogo.jsx';
import { verifiedConnectorId } from './connector-marks.js';
import './integrations.css';

export const authorizeRequestFromUrl = () => { try { return new URLSearchParams(location.search).get('authorize'); } catch { return null; } };

export default function AuthorizeApp({ requestId, onDone }) {
  const [info, setInfo] = useState(null);
  const [error, setError] = useState('');
  const [teamId, setTeamId] = useState('');
  const [write, setWrite] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api(`/oauth/requests/${encodeURIComponent(requestId)}`, { teamId: null }).then((r) => {
      setInfo(r);
      setWrite(r.scopes.includes('write'));
      const teams = r.teams.filter((t) => t.kind === 'team');
      setTeamId(String((teams[0] || r.teams[0])?.id ?? ''));
    }).catch((e) => setError(e.message));
  }, [requestId]);

  const finish = async (approve) => {
    setBusy(true);
    try {
      const r = await api(`/oauth/requests/${encodeURIComponent(requestId)}/${approve ? 'approve' : 'deny'}`, { method: 'POST', teamId: null, body: approve ? { team_id: teamId === 'all' ? null : Number(teamId), write } : {} });
      try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
      if (r.redirect) location.assign(r.redirect); else onDone();
    } catch (e) { setError(e.message); setBusy(false); }
  };

  const cancel = () => { try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } onDone(); };

  return <div className="authorize-page">
    <main className="authorize-card" aria-labelledby="authorize-title">
      <div className="authorize-marks" aria-hidden="true"><img src="./logo.png" alt="" width="44" height="44" /><span className="authorize-link">⇄</span>{info?.client_name ? <ConnectorLogo id={verifiedConnectorId(info.client_name, info.redirect_host)} size={44} /> : <span className="authorize-app"><Icon name="sparkle" size={22} /></span>}</div>
      {error ? <>
        <h1 id="authorize-title">This connection can’t continue</h1>
        <p className="hint">{error}</p>
        <button type="button" className="btn" onClick={cancel}>Back to Agram</button>
      </> : !info ? <p className="hint">Loading…</p> : <>
        <h1 id="authorize-title"><b data-no-tr>{info.client_name}</b> wants to use your Agram</h1>
        <p className="hint">It will act as you, with your permissions in the team you choose. You can disconnect it at any time in Settings → Integrations & AI.</p>
        <label className="field">Team<select className="input" value={teamId} onChange={(e) => setTeamId(e.target.value)} data-no-tr>
          {info.teams.map((t) => <option key={t.id} value={t.id}>{t.kind === 'personal' ? 'Personal space' : t.name}</option>)}
          {info.teams.length > 1 && <option value="all">All my teams</option>}
        </select></label>
        <fieldset className="authorize-scopes"><legend>It may</legend>
          <label><input type="radio" name="scope" checked={!write} onChange={() => setWrite(false)} /> <span><b>Only read</b> your tasks, chats, notebooks and events</span></label>
          <label className={info.scopes.includes('write') ? '' : 'disabled'}><input type="radio" name="scope" checked={write} disabled={!info.scopes.includes('write')} onChange={() => setWrite(true)} /> <span><b>Read and make changes</b>: create and update tasks, comment, send messages, write notebook pages and plan your day</span></label>
        </fieldset>
        <p className="hint authorize-small">It can never see your password, change your security settings, manage the team, or delete tasks. After you approve, you return to <b data-no-tr>{info.redirect_host}</b>.</p>
        <div className="authorize-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => finish(false)}>Don’t allow</button>
          <button type="button" className="btn primary" disabled={busy || !teamId} onClick={() => finish(true)}>{busy ? 'Connecting…' : 'Allow'}</button>
        </div>
      </>}
    </main>
  </div>;
}
