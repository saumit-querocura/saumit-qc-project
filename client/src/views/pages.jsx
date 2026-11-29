import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, desktop, getServerUrl, setServerUrl } from '../api.js';
import { timeAgo, todayStr } from '../lib.js';
import { Avatar, Icon, Modal, Swatches } from '../components/ui.jsx';

// ---------------------------------------------------------------------------
export function Inbox() {
  const { notifications, loadNotifications, markRead, users, setOpenTaskId, tasks, setRoute } = useStore();
  const [filter, setFilter] = useState('all');
  useEffect(() => { loadNotifications().catch(() => {}); }, [loadNotifications]);
  if (!notifications) return <div className="content"><div className="hint">Loading…</div></div>;
  const list = notifications.filter((n) => filter === 'all' || (filter === 'unread' ? !n.read : n.type === filter));
  const icon = { assigned: 'user', mention: 'comment', comment: 'comment', status: 'check', unblocked: 'link', digest: 'activity' };
  return (
    <div className="content">
      <div style={{ display: 'flex', gap: 10, marginBottom: 14, alignItems: 'center' }}>
        <div className="seg">
          {[['all', 'All'], ['unread', 'Unread'], ['assigned', 'Assigned'], ['mention', 'Mentions'], ['digest', 'Briefs']].map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
        <span style={{ flex: 1 }} />
        <button className="btn sm" onClick={() => markRead()} disabled={!notifications.some((n) => !n.read)}><Icon name="check" size={13} /> Mark all read</button>
      </div>
      <div className="panel" style={{ overflow: 'hidden' }}>
        {list.map((n) => (
          <div key={n.id} className={`notif ${n.read ? '' : 'unread'}`} onClick={() => { if (!n.read) markRead([n.id]); if (n.task_id && tasks[n.task_id]) setOpenTaskId(n.task_id); else if (n.type === 'digest') setRoute({ view: 'digest' }); }}>
            {n.type === 'digest' ? <span className="avatar" style={{ width: 32, height: 32, background: 'var(--navy)', color: 'var(--mint)' }}><Icon name="activity" size={16} /></span> : <Avatar user={users[n.actor_id]} size={32} />}
            <div className="msg">{n.message}<small><Icon name={icon[n.type] || 'inbox'} size={11} /> {timeAgo(n.created_at)}</small></div>
            {!n.read && <i className="unread-dot" />}
          </div>
        ))}
        {!list.length && <div className="empty"><b>Inbox zero</b>When someone assigns you a task or mentions you, it shows up here.</div>}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Team() {
  const { userList, taskList, online, setRoute, isAdmin, updateUser, me, api: callApi, toast } = useStore();
  const [tempPw, setTempPw] = useState(null);
  const stats = useMemo(() => {
    const today = todayStr();
    const m = {};
    for (const u of userList) m[u.id] = { open: 0, overdue: 0, done: 0 };
    for (const t of taskList) for (const uid of t.assignee_ids) {
      if (!m[uid]) continue;
      if (t.status === 'done') m[uid].done++;
      else { m[uid].open++; if (t.due_date && t.due_date < today) m[uid].overdue++; }
    }
    return m;
  }, [userList, taskList]);
  return (
    <div className="content">
      <p className="hint" style={{ marginTop: 0 }}>Everyone who signs in is part of the main team. Click a person to see and assign their work.</p>
      <div className="team-grid">
        {userList.map((u) => (
          <div key={u.id} className="panel member" style={u.active ? null : { opacity: 0.6 }}>
            <div className="top">
              <Avatar user={u} size={44} showPresence />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>{u.name}</b> <span className={`role-badge ${u.role}`}>{u.role}</span>
                <small>{u.title || u.email}</small>
                <small>{!u.active ? 'Deactivated' : online.includes(u.id) ? <span style={{ color: '#2fbf71', fontWeight: 700 }}>● Online</span> : u.last_seen ? `Last seen ${timeAgo(u.last_seen)}` : 'Not signed in yet'}</small>
              </div>
            </div>
            <div className="nums">
              <div><b>{stats[u.id]?.open}</b><small>Open</small></div>
              <div><b style={stats[u.id]?.overdue ? { color: 'var(--coral)' } : null}>{stats[u.id]?.overdue}</b><small>Overdue</small></div>
              <div><b style={{ color: 'var(--teal)' }}>{stats[u.id]?.done}</b><small>Done</small></div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm primary" onClick={() => setRoute({ view: 'person', id: u.id })}>View tasks</button>
              {isAdmin && u.id !== me.id && (
                <>
                  <select className="select sm" value={u.role} onChange={(e) => updateUser(u.id, { role: e.target.value })} aria-label="Role">
                    <option value="member">Member</option><option value="manager">Manager</option><option value="admin">Admin</option>
                  </select>
                  <button className="btn sm" onClick={() => updateUser(u.id, { active: !u.active })}>{u.active ? 'Deactivate' : 'Reactivate'}</button>
                  <button className="btn sm ghost" onClick={() => callApi(`/users/${u.id}/reset-password`, { method: 'POST' }).then((r) => setTempPw({ user: u, pw: r.temporary_password })).catch(() => {})}>Reset password</button>
                </>
              )}
            </div>
          </div>
        ))}
      </div>
      {tempPw && (
        <Modal title="Temporary password" onClose={() => setTempPw(null)} footer={<button className="btn primary" onClick={() => { navigator.clipboard?.writeText(tempPw.pw); toast('Copied'); }}>Copy</button>}>
          <p style={{ margin: 0 }}>Share this temporary password with <b>{tempPw.user.name}</b>. They should change it in Settings after signing in.</p>
          <div className="invite"><code>{tempPw.pw}</code></div>
        </Modal>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Settings({ theme, setTheme }) {
  const { me, team, isAdmin, canManage, updateMe, updateTeam, labelList, deleteLabel, createLabel, toast, signOut } = useStore();
  const [profile, setProfile] = useState({ name: me.name, title: me.title || '', color: me.color });
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [teamName, setTeamName] = useState(team.name);
  const [newLabel, setNewLabel] = useState({ name: '', color: '#7c6fdb' });
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');

  const exportCsv = async () => {
    const res = await api('/export.csv', { raw: true });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `querocura-tasks-${todayStr()}.csv`;
    a.click();
  };

  return (
    <div className="content">
      <div className="settings-grid">
        <section className="panel">
          <div className="panel-h"><h3>Your profile</h3></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
              <Avatar user={{ ...me, ...profile }} size={52} />
              <div className="hint">{me.email}<br />Role: <b style={{ textTransform: 'capitalize' }}>{me.role}</b></div>
            </div>
            <div className="field-row">
              <label className="field">Name<input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
              <label className="field">Job title<input className="input" value={profile.title} placeholder="e.g. Care coordinator" onChange={(e) => setProfile({ ...profile, title: e.target.value })} /></label>
            </div>
            <div className="field">Avatar colour<Swatches value={profile.color} onChange={(color) => setProfile({ ...profile, color })} /></div>
            <div><button className="btn primary" onClick={() => updateMe(profile).then(() => toast('Profile saved', 'success')).catch(() => {})}>Save profile</button></div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-h"><h3>Appearance & notifications</h3></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div className="seg" style={{ justifySelf: 'start' }}>
              {[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'settings']].map(([k, l, i]) => (
                <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)}><Icon name={i} size={13} />{l}</button>
              ))}
            </div>
            {!desktop && perm !== 'unsupported' && (
              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                <span className="hint">Desktop notifications: <b>{perm}</b></span>
                {perm !== 'granted' && <button className="btn sm" onClick={() => Notification.requestPermission().then(setPerm)}>Enable</button>}
              </div>
            )}
            {desktop && <span className="hint">Windows notifications are on. You'll get a toast when someone assigns you a task, mentions you, or updates your work.</span>}
          </div>
        </section>

        <section className="panel">
          <div className="panel-h"><h3>Change password</h3></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div className="field-row">
              <label className="field">Current password<input type="password" className="input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></label>
              <label className="field">New password<input type="password" className="input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} placeholder="At least 8 characters" /></label>
            </div>
            <div><button className="btn" disabled={!pw.current_password || pw.new_password.length < 8} onClick={() => updateMe(pw).then(() => { setPw({ current_password: '', new_password: '' }); toast('Password changed', 'success'); }).catch(() => {})}>Update password</button></div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-h"><h3>Labels</h3></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {labelList.map((l) => (
                <span key={l.id} className="chip label" style={{ '--c': l.color, padding: '4px 6px 4px 10px' }}>{l.name}
                  {canManage && <button className="icon-btn" style={{ width: 18, height: 18 }} onClick={() => confirm(`Delete label “${l.name}”?`) && deleteLabel(l.id)} aria-label={`Delete ${l.name}`}><Icon name="close" size={11} /></button>}
                </span>
              ))}
              {!labelList.length && <span className="hint">No labels yet.</span>}
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input className="input sm" placeholder="New label" value={newLabel.name} onChange={(e) => setNewLabel({ ...newLabel, name: e.target.value })} />
              <Swatches value={newLabel.color} onChange={(color) => setNewLabel({ ...newLabel, color })} />
              <button className="btn sm" disabled={!newLabel.name.trim()} onClick={() => createLabel(newLabel.name.trim(), newLabel.color).then(() => setNewLabel({ ...newLabel, name: '' }))}>Add label</button>
            </div>
          </div>
        </section>

        {isAdmin && (
          <section className="panel">
            <div className="panel-h"><h3>Team administration</h3><span className="role-badge admin">admin</span></div>
            <div className="panel-b" style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', gap: 10, alignItems: 'end' }}>
                <label className="field" style={{ flex: 1 }}>Team name<input className="input" value={teamName} onChange={(e) => setTeamName(e.target.value)} /></label>
                <button className="btn" onClick={() => updateTeam({ name: teamName }).then(() => toast('Team renamed', 'success'))}>Save</button>
              </div>
              <DigestSettings />
              <div className="field">
                Team invite code
                <div className="invite">
                  <code>{team.invite_code}</code>
                  <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(team.invite_code); toast('Invite code copied'); }}>Copy</button>
                  <button className="btn sm ghost" onClick={() => confirm('Generate a new code? The old one will stop working.') && updateTeam({ regenerate_invite: true })}>Regenerate</button>
                </div>
                <span className="hint">New colleagues need this code to create an account and join the main team.</span>
              </div>
            </div>
          </section>
        )}

        <section className="panel">
          <div className="panel-h"><h3>Data & connection</h3></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <div className="server-line"><Icon name="link" size={14} /> Team server <code>{getServerUrl()}</code></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={exportCsv}><Icon name="download" size={14} /> Export all tasks (CSV)</button>
              <button className="btn danger" onClick={signOut}><Icon name="logout" size={14} /> Sign out</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

function DigestSettings() {
  const { api: callApi, toast } = useStore();
  const [cfg, setCfg] = useState(null);
  useEffect(() => { callApi('/digest/settings').then(setCfg).catch(() => {}); }, [callApi]);
  if (!cfg) return null;
  const save = (patch) => callApi('/digest/settings', { method: 'PATCH', body: patch }).then((c) => { setCfg(c); toast('Morning brief settings saved', 'success'); }).catch(() => {});
  return (
    <div className="field">
      Morning brief
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontWeight: 500 }}>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={cfg.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> Send every member a morning brief</label>
        <select className="select sm" value={cfg.hour} disabled={!cfg.enabled} onChange={(e) => save({ hour: Number(e.target.value) })} aria-label="Brief time">
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>)}
        </select>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={cfg.weekdays_only} disabled={!cfg.enabled} onChange={(e) => save({ weekdays_only: e.target.checked })} /> Weekdays only</label>
      </div>
      <span className="hint">A short notification with each person's plan, due and overdue work, and blockers. It's generated on the team server, using the server's time zone.</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
export function Login() {
  const { signedIn } = useStore();
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ name: '', email: '', password: '', invite_code: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [health, setHealth] = useState(null);
  const [server, setServer] = useState(getServerUrl());
  const [editServer, setEditServer] = useState(false);

  const check = () => {
    setHealth(null);
    api('/health').then((h) => { setHealth(h); if (h.needs_setup) setMode('register'); }).catch((e) => setHealth({ error: e.message }));
  };
  useEffect(check, []);

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      const r = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: f });
      signedIn(r.token);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const first = health?.needs_setup;

  return (
    <div className="auth">
      <div className="auth-art">
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <img src="./logo.png" alt="" style={{ width: 46, height: 42, objectFit: 'contain' }} />
          <div className="brand-name" style={{ fontSize: 22 }}>Quero<span>Cura</span> Tasks</div>
        </div>
        <div>
          <h1>Care runs on <span>teamwork.</span></h1>
          <p>The QueroCura internal workspace for planning, assigning and tracking everything the team does, live for everyone.</p>
          <ul>
            <li><i>✓</i> Assign work to anyone on the main team</li>
            <li><i>✓</i> Board, list and calendar views with drag & drop</li>
            <li><i>✓</i> Dependencies, subtasks, checklists and time tracking</li>
            <li><i>✓</i> Live updates, @mentions and Windows notifications</li>
          </ul>
        </div>
        <small style={{ color: '#8f8cab' }}>Internal use only · QueroCura</small>
      </div>
      <div className="auth-form">
        <form className="auth-card" onSubmit={submit}>
          <h2>{first ? 'Set up your team' : mode === 'login' ? 'Welcome back' : 'Join the main team'}</h2>
          <p className="hint" style={{ margin: 0 }}>
            {first ? 'No accounts exist yet. The first account becomes the team admin.' : mode === 'login' ? 'Sign in with your QueroCura account.' : 'Create your account with the invite code from your admin.'}
          </p>
          {mode === 'register' && <label className="field">Full name<input className="input" required value={f.name} onChange={set('name')} autoComplete="name" /></label>}
          <label className="field">Email<input className="input" type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
          <label className="field">Password<input className="input" type="password" required minLength={mode === 'register' ? 8 : undefined} value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
          {mode === 'register' && !first && <label className="field">Team invite code<input className="input" required value={f.invite_code} onChange={set('invite_code')} style={{ textTransform: 'uppercase', letterSpacing: '0.1em' }} /></label>}
          {err && <div className="error-text">{err}</div>}
          <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy || health?.error}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : first ? 'Create admin account' : 'Create account'}</button>
          {!first && (
            <div className="auth-switch">
              {mode === 'login' ? <>New to the team? <button type="button" onClick={() => setMode('register')}>Create an account</button></> : <>Already have an account? <button type="button" onClick={() => setMode('login')}>Sign in</button></>}
            </div>
          )}
          {editServer ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <input className="input sm" style={{ flex: 1 }} value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.20:4300" />
              <button type="button" className="btn sm" onClick={() => { setServerUrl(server); setEditServer(false); check(); }}>Connect</button>
            </div>
          ) : (
            <div className="server-line">
              <i className="dot" style={{ borderRadius: '50%', background: health?.error ? 'var(--coral)' : health ? 'var(--teal)' : 'var(--line-strong)' }} />
              <span>{health?.error ? 'Offline' : health ? health.team : 'Checking…'}</span>
              <code title={getServerUrl()}>{getServerUrl()}</code>
              <button type="button" className="btn ghost sm" onClick={() => setEditServer(true)}>Change</button>
            </div>
          )}
          {health?.error && <div className="hint">{health.error}. Make sure the team server is running, or change the address above.</div>}
        </form>
      </div>
    </div>
  );
}
