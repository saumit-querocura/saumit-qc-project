// Settings → Security: two-step sign-in, signed-in devices, and (for admins) the team's policy and audit log.
import { useCallback, useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { timeAgo } from '../lib.js';
import { Icon, Modal } from './ui.jsx';
import AuditReport from './AuditReport.jsx';

const saveText = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};

function RecoveryCodes({ codes, onDone }) {
  const { toast } = useStore();
  const [saved, setSaved] = useState(false);
  const text = `Agram recovery codes (each works once)\n${new Date().toLocaleDateString('en-IN')}\n\n${codes.join('\n')}\n\nKeep these somewhere safe, away from your phone.`;
  return (
    <div className="sec-codes">
      <p className="hint" style={{ margin: 0 }}><b>Save these recovery codes.</b> If you lose your phone, each one lets you sign in once. They won't be shown again.</p>
      <div className="sec-code-grid">{codes.map((c) => <code key={c}>{c}</code>)}</div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(codes.join('\n')); toast('Codes copied'); setSaved(true); }}><Icon name="copy" size={13} /> Copy</button>
        <button className="btn sm" onClick={() => { saveText('x-factor-recovery-codes.txt', text); setSaved(true); }}><Icon name="download" size={13} /> Download</button>
        <button className="btn sm" onClick={() => { const w = window.open('', '_blank'); if (w) { w.document.write(`<pre style="font:16px monospace">${text}</pre>`); w.print(); } setSaved(true); }}>🖨️ Print</button>
      </div>
      <label className="check-line"><input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /><span>I have saved my recovery codes</span></label>
      <button className="btn primary" disabled={!saved} onClick={onDone}>Done</button>
    </div>
  );
}

/** Turn on two-step sign-in by email: password → a code arrives by email → enter it. No app needed. */
export function EmailTwoFactorSetup({ onDone, onCancel, onUseApp }) {
  const [step, setStep] = useState('password');
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [hint, setHint] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const send = () => run(async () => { const r = await api('/me/2fa/email/start', { method: 'POST', body: { password: pw } }); setHint(r.email_hint); setStep('code'); });
  return (
    <div className="sec-setup">
      {step === 'password' ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ display: 'grid', gap: 10 }}>
          <p className="hint" style={{ margin: 0 }}>Each time you sign in, Agram emails you a 6-digit code. Even if someone learns your password, they can't get in without your email.</p>
          <label className="field">Your password<input className="input" type="password" autoFocus required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
          {err && <div className="error-text">{err}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" disabled={busy || !pw}>{busy ? 'Sending…' : 'Email me a code'}</button>
            {onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}
          </div>
          {onUseApp && <button type="button" className="link-btn" style={{ justifySelf: 'start' }} onClick={onUseApp}>Prefer an authenticator app? Use that instead</button>}
        </form>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('/me/2fa/email/enable', { method: 'POST', body: { code } }); onDone(); }); }} style={{ display: 'grid', gap: 10 }}>
          <p className="hint" style={{ margin: 0 }}>We emailed a 6-digit code to <b>{hint}</b>. It works for 10 minutes. Check your spam folder if it hasn't arrived.</p>
          <label className="field">Code from the email<input className="input otp-input" autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} placeholder="123 456" /></label>
          {err && <div className="error-text">{err}</div>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn primary" disabled={busy || code.replace(/\s/g, '').length !== 6}>Turn on</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={send}>Send a new code</button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Turn on two-step sign-in: password → scan QR → code → recovery codes. */
export function TwoFactorSetup({ onDone, onCancel }) {
  const [step, setStep] = useState('password');
  const [pw, setPw] = useState('');
  const [setup, setSetup] = useState(null);
  const [qr, setQr] = useState(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const start = () => run(async () => {
    const s = await api('/me/2fa/setup', { method: 'POST', body: { password: pw } });
    setSetup(s); setQr(await (await import('qrcode')).default.toDataURL(s.otpauth, { margin: 1, width: 220 })); // loaded only when setting up an authenticator app setStep('scan');
  });
  const enable = () => run(async () => { const r = await api('/me/2fa/enable', { method: 'POST', body: { code } }); setCodes(r.recovery_codes); setStep('codes'); });
  return (
    <div className="sec-setup">
      {step === 'password' && (
        <form onSubmit={(e) => { e.preventDefault(); start(); }} style={{ display: 'grid', gap: 10 }}>
          <p className="hint" style={{ margin: 0 }}>After your password, Agram will also ask for a 6-digit code from an app on your phone. Even if someone learns your password, they can't get in without your phone.</p>
          <label className="field">Your password<input className="input" type="password" autoFocus required value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
          {err && <div className="error-text">{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}><button className="btn primary" disabled={busy || !pw}>Continue</button>{onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}</div>
        </form>
      )}
      {step === 'scan' && setup && (
        <form onSubmit={(e) => { e.preventDefault(); enable(); }} style={{ display: 'grid', gap: 12 }}>
          <ol className="sec-steps">
            <li>Install an authenticator app: <b>Google Authenticator</b>, <b>Microsoft Authenticator</b> or <b>Authy</b> (free).</li>
            <li>In the app, tap <b>+</b> and scan this code:</li>
          </ol>
          <div className="sec-qr">
            {qr && <img src={qr} alt="QR code for your authenticator app" width={180} height={180} />}
            <div className="hint">Can't scan? Choose “Enter a setup key” and type:<br /><code className="sec-secret">{setup.secret.match(/.{1,4}/g).join(' ')}</code></div>
          </div>
          <label className="field">3. Enter the 6-digit code the app shows<input className="input otp-input" autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} placeholder="123 456" /></label>
          {err && <div className="error-text">{err}</div>}
          <div style={{ display: 'flex', gap: 8 }}><button className="btn primary" disabled={busy || code.replace(/\s/g, '').length !== 6}>Turn on</button>{onCancel && <button type="button" className="btn ghost" onClick={onCancel}>Cancel</button>}</div>
        </form>
      )}
      {step === 'codes' && codes && <RecoveryCodes codes={codes} onDone={onDone} />}
    </div>
  );
}

function CodeAndPassword({ title, action, danger, onSubmit, onClose, email }) {
  const { toast } = useStore();
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={title} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className={`btn ${danger ? 'danger solid' : 'primary'}`} disabled={busy || !pw || !code} onClick={async () => { setBusy(true); setErr(''); try { await onSubmit(pw, code); } catch (e) { setErr(e.message); } finally { setBusy(false); } }}>{action}</button>
    </>}>
      <label className="field">Your password<input className="input" type="password" autoFocus value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
      <label className="field">{email ? 'Code from the email we send you' : 'Code from your authenticator app (or a recovery code)'}<input className="input otp-input" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="one-time-code" /></label>
      {email && <button type="button" className="btn sm" style={{ justifySelf: 'start' }} onClick={() => api('/me/2fa/code', { method: 'POST' }).then((r) => toast(`Code sent to ${r.email_hint}`)).catch((e) => setErr(e.message))}>📧 Email me a code</button>}
      {err && <div className="error-text">{err}</div>}
    </Modal>
  );
}

export function SecuritySettings() {
  const { toast } = useStore();
  const [account, setAccount] = useState(null);
  const [sessions, setSessions] = useState(null);
  const [modal, setModal] = useState(null); // 'setup' | 'disable' | 'codes' | {codes}
  const load = useCallback(() => {
    api('/me').then(setAccount).catch(() => {});
    api('/me/sessions').then(setSessions).catch(() => {});
  }, []);
  useEffect(() => { load(); }, [load]);
  const on = account?.two_factor;
  const methods = account?.two_factor_methods || [];
  return (
    <section className="panel sec-panel" id="security">
      <div className="panel-h"><h2 className="h3">Security</h2>{account && <span className={`tag ${on ? 'accent' : 'plain'}`}>{on ? '🔐 Two-step on' : 'Two-step off'}</span>}</div>
      <div className="panel-b" style={{ display: 'grid', gap: 16 }}>
        <div className="sec-row">
          <span className="sec-ico">{on ? '🔐' : '🔓'}</span>
          <div>
            <b>Two-step sign-in</b>
            <span className="hint">{on
              ? `On. ${methods.includes('email') ? 'A 6-digit code is emailed to you each time you sign in' : 'Signing in needs a code from your authenticator app'}${methods.length === 2 ? ' (or use your authenticator app)' : ''}.${methods.includes('app') ? ` ${account.recovery_left} recovery ${account.recovery_left === 1 ? 'code' : 'codes'} left.` : ''}`
              : 'After your password, Agram emails you a 6-digit code. No extra app needed. Strongly recommended for admins.'}</span>
          </div>
          {account && (on ? (
            <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {methods.includes('app') && <button className="btn sm" onClick={() => setModal('codes')}>New recovery codes</button>}
              {!methods.includes('app') && <button className="btn sm ghost" onClick={() => setModal('setup')}>Also use an app</button>}
              <button className="btn sm danger" onClick={() => setModal('disable')}>Turn off</button>
            </span>
          ) : <button className="btn sm primary" onClick={() => setModal('email')}>📧 Turn on</button>)}
        </div>
        {account && on && account.recovery_left <= 2 && <div className="error-text">You are running out of recovery codes. Make new ones and keep them safe.</div>}
        <div>
          <div className="sec-sub">Signed-in devices</div>
          {!sessions ? <div className="hint">Loading…</div> : (
            <div className="sec-devices">
              {sessions.map((s) => (
                <div key={s.id} className={`sec-device ${s.current ? 'me' : ''}`}>
                  <span className="sec-ico">{/Android|iPhone/.test(s.device) ? '📱' : /app/.test(s.device) ? '💻' : '🌐'}</span>
                  <div><b>{s.device}</b><span className="hint">{s.current ? 'This device · ' : ''}network {s.ip || 'unknown'} · active {timeAgo(s.last_seen_at)} · signed in {new Date(s.created_at).toLocaleDateString()}</span></div>
                  {!s.current && <button className="btn sm ghost" onClick={async () => { await api(`/me/sessions/${s.id}`, { method: 'DELETE' }).catch(() => {}); toast('That device was signed out'); load(); }}>Sign out</button>}
                </div>
              ))}
              {!sessions.length && <div className="hint">No other devices.</div>}
            </div>
          )}
          <p className="hint" style={{ margin: '8px 0 0' }}>Don't recognise a device? Sign it out, then change your password. You also get an email when someone signs in from a new device.</p>
        </div>
      </div>
      {modal === 'email' && (
        <Modal title="Turn on two-step sign-in" onClose={() => setModal(null)}>
          <EmailTwoFactorSetup onCancel={() => setModal(null)} onUseApp={() => setModal('setup')} onDone={() => { setModal(null); toast('Two-step sign-in is on. You will get a code by email each time you sign in.', 'success'); load(); }} />
        </Modal>
      )}
      {modal === 'setup' && (
        <Modal title="Turn on two-step sign-in" onClose={() => setModal(null)}>
          <TwoFactorSetup onCancel={() => setModal(null)} onDone={() => { setModal(null); toast('Two-step sign-in is on. Other devices will ask for a code next time.', 'success'); load(); }} />
        </Modal>
      )}
      {modal === 'disable' && <CodeAndPassword email={methods.includes('email')} title="Turn off two-step sign-in?" action="Turn off" danger onClose={() => setModal(null)}
        onSubmit={async (password, code) => { const r = await api('/me/2fa/disable', { method: 'POST', body: { password, code } }); setModal(null); toast(r.teams_requiring?.length ? `Turned off. ${r.teams_requiring.join(', ')} require it, so you won't be able to open ${r.teams_requiring.length === 1 ? 'that team' : 'those teams'} until you turn it on again.` : 'Two-step sign-in is off'); load(); }} />}
      {modal === 'codes' && <CodeAndPassword email={methods.includes('email')} title="Make new recovery codes" action="Make new codes" onClose={() => setModal(null)}
        onSubmit={async (password, code) => { const r = await api('/me/2fa/recovery-codes', { method: 'POST', body: { password, code } }); setModal({ codes: r.recovery_codes }); }} />}
      {modal?.codes && <Modal title="Your new recovery codes" onClose={() => setModal(null)}><RecoveryCodes codes={modal.codes} onDone={() => { setModal(null); load(); }} /></Modal>}
    </section>
  );
}

const ACTIONS = {
  'policy.2fa_required': '🔐 required two-step sign-in for everyone',
  'policy.2fa_optional': 'made two-step sign-in optional',
  'invite.regenerated': '🔗 made a new invite link (the old one stopped working)',
  'team.branding_changed': '🎨 changed the branding',
  'team.renamed': '✏️ renamed the team',
  'team.timezone_changed': '🕒 changed the time zone',
  'member.role_changed': '👤 changed a role',
  'member.deactivated': '⏸️ paused someone\'s access',
  'member.reactivated': '▶️ restored someone\'s access',
  'member.removed': '🚪 removed someone from the team',
  'member.password_reset': '🔑 set a temporary password',
  'member.joined': '👋 joined the team',
  'backup.downloaded': '⬇️ downloaded a full backup',
  'backup.purged': '🗑️ replaced all backups',
};
const detailText = (e) => {
  const d = e.detail || {};
  if (e.action === 'member.role_changed') return `${d.user}: ${d.from} → ${d.to}`;
  if (e.action === 'team.renamed') return `“${d.from}” → “${d.to}”`;
  if (e.action === 'team.timezone_changed') return d.to;
  if (e.action === 'member.password_reset') return `${d.user}${d.two_factor_cleared ? ' (two-step sign-in reset)' : ''}`;
  if (e.action === 'member.removed') return `${d.user}${d.comments_deleted ? ' (with their comments)' : ''}`;
  return d.user || '';
};

/** Admins: require two-step sign-in, and see who changed what. */
export function TeamSecurity() {
  const { team, toast, updateTeam, workspacePlan } = useStore();
  const [log, setLog] = useState(null);
  const [more, setMore] = useState(true);
  const load = (before) => api(`/admin/audit${before ? `?before=${before}` : ''}`).then((l) => { setLog((x) => (before ? [...(x || []), ...l] : l)); setMore(l.length === 100); }).catch(() => setLog([]));
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = async (v) => {
    try { await updateTeam({ require_2fa: v }); toast(v ? 'Everyone in the team now needs two-step sign-in' : 'Two-step sign-in is optional again', 'success'); load(); } catch (e) { toast(e.message, 'error'); }
  };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Team security</h2><span className="tag accent">Admins</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
        <label className="check-line">
          <input type="checkbox" checked={!!team?.require_2fa} onChange={(e) => toggle(e.target.checked)} />
          <span><b>Require two-step sign-in for everyone in {team?.name}</b><small className="hint">People without it are asked to turn it on before they can open the team. Turn it on for yourself first.</small></span>
        </label>
        <div>
          <div className="sec-sub">Audit log</div>
          {!log ? <div className="hint">Loading…</div> : !log.length ? <div className="hint">Nothing yet. Security changes (roles, removals, invites, branding, backups) appear here.</div> : (
            <div className="sec-audit">
              {log.map((e) => (
                <div key={e.id} className="sec-audit-row">
                  <span className="when">{new Date(e.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <span><b>{e.actor_name || 'Someone'}</b> {ACTIONS[e.action] || e.action}{detailText(e) ? <span className="hint"> · {detailText(e)}</span> : null}</span>
                  <span className="hint ip">{e.ip}</span>
                </div>
              ))}
              {more && <button className="btn sm ghost" onClick={() => load(log.at(-1)?.id)}>Show older</button>}
            </div>
          )}
        </div>
        {workspacePlan?.capabilities?.advanced_audit && <AuditReport key={team.id} teamId={team.id} />}
      </div>
    </section>
  );
}

/** Shown instead of the team when its admins require two-step sign-in and this person hasn't turned it on. */
export function NeedsTwoFactor() {
  const { chooseTeam, teams, teamId, signOut } = useStore();
  const name = teams?.find((t) => t.id === teamId)?.name || 'This team';
  const [started, setStarted] = useState(false);
  return (
    <div className="auth"><div className="auth-art"><div /><div><h1>Your team, <span>protected.</span></h1><p>Two-step sign-in means a stolen password alone can't open your account.</p></div><div /></div>
      <div className="auth-form"><div className="auth-card">
        <h2>🔐 {name} needs two-step sign-in</h2>
        <p className="hint" style={{ margin: 0 }}>The team's admins ask everyone to protect their account with a sign-in code sent to their email. No extra app needed.</p>
        {started === 'app' ? <TwoFactorSetup onCancel={() => setStarted(false)} onDone={() => location.reload()} />
          : started ? <EmailTwoFactorSetup onCancel={() => setStarted(false)} onUseApp={() => setStarted('app')} onDone={() => location.reload()} />
          : <button className="btn primary" onClick={() => setStarted(true)}>Set it up now (takes a minute)</button>}
        <div className="auth-switch">
          {teams?.length > 1 && <button type="button" onClick={() => chooseTeam(null)}>Open another team</button>}
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
      </div></div>
    </div>
  );
}

/** New account: enter the code we emailed to confirm the address is really yours. */
export function VerifyEmail() {
  const { needsVerify, setNeedsVerify, signOut, setTeams, toast } = useStore();
  const [code, setCode] = useState('');
  const [hint, setHint] = useState(needsVerify?.email_hint || null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // Opened later (not right after sign-up): send a fresh code
  useEffect(() => { if (!needsVerify?.fresh) api('/me/verify-email/send', { method: 'POST' }).then((r) => { if (r.verified) location.reload(); else setHint(r.email_hint); }).catch(() => {}); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const verify = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api('/me/verify-email', { method: 'POST', body: { code } });
      if (r.teams) setTeams(r.teams);
      toast('✓ Email confirmed. Welcome to Agram!', 'success');
      // Start fresh so the team (and anything that waited for the check) loads properly
      setTimeout(() => location.reload(), 700);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <div className="auth"><div className="auth-art"><div /><div><h1>One last <span>step.</span></h1><p>Confirming your email keeps fake accounts out, and makes sure password resets and sign-in codes reach you.</p></div><div /></div>
      <div className="auth-form"><form className="auth-card" onSubmit={verify}>
        <h2>📧 Check your email</h2>
        <p className="hint" style={{ margin: 0 }}>We sent a 6-digit code to <b>{hint || 'your email'}</b>. Enter it to confirm your address. It works for 10 minutes; check spam if you don't see it.</p>
        <label className="field">Code<input className="input otp-input" autoFocus required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} placeholder="123 456" /></label>
        {err && <div className="error-text">{err}</div>}
        <button className="btn primary" style={{ justifyContent: 'center', padding: 11 }} disabled={busy || code.replace(/\s/g, '').length !== 6}>{busy ? 'Checking…' : 'Confirm email'}</button>
        <button type="button" className="link-btn" style={{ justifySelf: 'center' }} onClick={() => api('/me/verify-email/send', { method: 'POST' }).then((r) => { setHint(r.email_hint || hint); toast(`New code sent to ${r.email_hint || 'your email'}`); }).catch((e2) => setErr(e2.message))}>Send a new code</button>
        <div className="auth-switch">Wrong email address? <button type="button" onClick={signOut}>Sign out and start again</button></div>
      </form></div>
    </div>
  );
}
