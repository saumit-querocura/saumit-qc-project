import { useEffect, useState } from 'react';
import { api } from '../api.js';
import './bulk-onboarding.css';

const labels = { ready: 'Ready to invite', invalid: 'Invalid email', duplicate: 'Duplicate', member: 'Already a member', paused: 'Access paused', pending: 'Invite already active' };
const endpoint = '/team/bulk-invites';

export function BulkOnboarding({ teamId, teamName }) {
  const [emails, setEmails] = useState('');
  const [rows, setRows] = useState(null);
  const [issued, setIssued] = useState([]);
  const [active, setActive] = useState([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const call = (suffix = '', options = {}) => api(endpoint + suffix, { ...options, teamId, teamEvents: false });
  const load = () => call().then(result => setActive(result.invites));

  useEffect(() => {
    let current = true;
    api(endpoint, { teamId, teamEvents: false }).then(result => { if (current) setActive(result.invites); })
      .catch(e => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [teamId]);

  const ready = rows?.filter(row => row.status === 'ready').length ?? 0;
  const submit = async (event, create) => {
    event.preventDefault();
    setBusy(create ? 'create' : 'preview'); setError(''); setNotice('');
    try {
      const result = await call(create ? '' : '/preview', { method: 'POST', body: { emails } });
      if (!create) setRows(result.rows);
      else {
        setIssued(previous => [...result.invites, ...previous]);
        setNotice(result.invites.length ? `Created ${result.invites.length} employee invitation${result.invites.length === 1 ? '' : 's'}. Nothing was sent automatically.` : 'No new invitations. The people on this list have already been invited or joined.');
        setRows(null);
        setEmails('');
        await load();
      }
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };
  async function revoke(invite) {
    setError(''); setNotice(''); setBusy(invite.id);
    try {
      await call('/' + invite.id, { method: 'DELETE' });
      setIssued(previous => previous.filter(row => row.id !== invite.id));
      setRows(null);
      setNotice(`Invitation revoked for ${invite.email}.`);
      await load();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  }
  const copy = async ({ code, email }) => {
    setError('');
    try {
      await navigator.clipboard.writeText(`You're invited to join ${teamName} on Agram. Sign in as ${email}, open Join a team → Employee invite, and paste this code: ${code}`);
      setNotice(`Copied the invitation for ${email}. Send it only to that address.`);
    } catch { setError('Clipboard unavailable. Select and copy the code instead.'); }
  };
  const onUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setRows(null); setNotice(''); setError('');
    if (file.size > 52000) { setError('Use a file under 52 KB, with one email column.'); return; }
    setBusy('file');
    try { setEmails((await file.text()).replace(/^\uFEFF/, '').replace(/^"([^"\r\n]*)"$/gm, '$1')); }
    catch { setError('Could not read that file. Paste the addresses instead.'); }
    finally { setBusy(''); }
  };
  return (
    <section className="panel bulk-onboard" aria-labelledby="bulk-onboarding-title">
      <div className="panel-h"><h2 className="h3" id="bulk-onboarding-title">Bulk employee onboarding</h2><span className="tag accent">Business &amp; Enterprise</span></div>
      <div className="panel-b bulk-onboard-body">
        <p className="hint">Invite people to {teamName} as members. Each employee gets their own one-time code. Share it privately with the matching email address. Codes expire after seven days.</p>
        <form className="bulk-onboard-body" onSubmit={e => submit(e, false)}>
          <label className="field">Employee email addresses
            <textarea className="input" rows={4} placeholder={'alex@example.com\nsam@example.com'} value={emails} maxLength={52000} disabled={!!busy} onChange={e => { setEmails(e.target.value); setRows(null); setError(''); setNotice(''); }} />
          </label>
          <label className="field">Or import a one-column CSV
            <input className="input bulk-onboard-file" type="file" accept=".csv,.txt,text/csv,text/plain" disabled={!!busy} onChange={onUpload} />
          </label>
          <div className="bulk-onboard-actions">
            <button className="btn" disabled={!!busy || !emails.trim()}>{busy === 'preview' ? 'Checking…' : 'Preview addresses'}</button>
            {rows && <button type="button" className="btn primary" disabled={!!busy || !ready || rows.some(row => row.status === 'invalid')} onClick={e => submit(e, true)}>
              {busy === 'create' ? 'Creating…' : `Create ${ready} invitation${ready === 1 ? '' : 's'}`}
            </button>}
          </div>
        </form>
        {error && <div role="alert" className="error-text">{error}</div>}
        {notice && <div role="status" className="hint">{notice}</div>}
        {rows && <div>
          <h3 className="h3">Preview · {ready} ready</h3>
          {rows.some(row => row.status === 'invalid') && <p className="hint">Correct invalid addresses before creating invitations.</p>}
          <ul className="bulk-onboard-list">{rows.map((row, i) => <li key={i}><span>{row.email ?? row.entry}</span><small className={row.status === 'invalid' ? 'error-text' : 'hint'}>{labels[row.status]}</small></li>)}</ul>
        </div>}
        {issued.length > 0 && <div>
          <h3 className="h3">Codes to share</h3>
          <p className="hint">Copy these before leaving. Codes are only shown when created; revoke and create a new one if it is lost.</p>
          <ul className="bulk-onboard-list">{issued.map(row => <li key={row.id}><div><span>{row.email}</span><br /><code>{row.code}</code></div><button type="button" className="btn sm" onClick={() => copy(row)}>Copy invite</button></li>)}</ul>
        </div>}
        <details>
          <summary>Active invitations ({active.length})</summary>
          {active.length > 0
            ? <ul className="bulk-onboard-list">{active.map(row => <li key={row.id}><div>{row.email}<br /><small className="hint">Expires {new Date(row.expires_at).toLocaleString()}</small></div><button type="button" className="btn sm" disabled={!!busy} aria-label={`Revoke invitation for ${row.email}`} onClick={() => revoke(row)}>Revoke</button></li>)}</ul>
            : <p className="hint">No active invitations.</p>}
        </details>
      </div>
    </section>
  );
}

export function EmployeeInviteForm({ onDone }) {
  const [code, setCode] = useState('');
  const [team, setTeam] = useState(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const call = (step, extra = {}) => api('/teams/bulk-invite/' + step, {
    method: 'POST', teamId: null, teamEvents: false, body: { code: code.trim(), ...extra },
  });
  async function run(action) {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  function sendVerification() {
    return run(async () => {
      const result = await call('verify-email/send');
      if (result.verified) setTeam(previous => ({ ...previous, verify_email: false }));
      else setSent(true);
    });
  }
  function submit(event) {
    event.preventDefault();
    run(async () => {
      if (!team) setTeam(await call('preview'));
      else if (team.verify_email) {
        await call('verify-email', { verification_code: verificationCode });
        setTeam(previous => ({ ...previous, verify_email: false }));
      } else onDone(await call('redeem'));
    });
  }
  return <form className="gate-form" onSubmit={submit}>
    <label className="field">Employee invite code
      <input className="input" value={code} autoComplete="off" spellCheck={false} maxLength={50}
        onChange={event => { setCode(event.target.value); setTeam(null); setError(''); setSent(false); setVerificationCode(''); }} disabled={busy} />
    </label>
    <p className="hint">{team ? `This invitation is for ${team.name}. You will join as a member.` : 'Use the code sent to the email address you signed in with.'}</p>
    {team?.verify_email && <>
      <p className="hint">Confirm that you own the invited email address before joining.</p>
      {!sent
        ? <button type="button" className="btn" disabled={busy} onClick={sendVerification}>Send email verification code</button>
        : <label className="field">Email verification code
          <input className="input" value={verificationCode} onChange={event => setVerificationCode(event.target.value)}
            maxLength={6} inputMode="numeric" autoComplete="one-time-code" disabled={busy} />
        </label>}
    </>}
    {error && <div className="error-text" role="alert">{error}</div>}
    {(!team?.verify_email || sent) && <div className="gate-btns">
      <button className="btn primary" disabled={busy || !code.trim() || (team?.verify_email && !/^\d{6}$/.test(verificationCode))}>
        {busy ? 'Checking…' : team?.verify_email ? 'Verify email' : team ? `Accept and join ${team.name}` : 'Check employee invite'}
      </button>
    </div>}
  </form>;
}
