import { useEffect, useMemo, useRef, useState } from 'react';
import { EmployeeInviteForm } from './BulkOnboarding.jsx';
import { useStore } from '../store.jsx';
import { api } from '../api.js';
import { Icon, Modal } from './ui.jsx';
import { confirmDelete } from './ConfirmDelete.jsx';
import { StarterPicker } from './Onboarding.jsx';
import { getLang } from '../i18n.js';
import { appName, brandCss, brandPreset, CORNERS, DEFAULT_LOGO, FONTS, logoOf, PRESETS, presetHighlight, PRODUCT, resizeLogo, resolveBrand, useDark } from '../brand.js';

/** Pull an invite code out of whatever was pasted: a full link, "?join=CODE", or the code itself. */
export function parseInviteCode(text) {
  const t = String(text || '').trim();
  const m = t.match(/(?:join[=/])([0-9a-f]{8,10})/i) || t.match(/\b([0-9a-f]{8,10})\b/i);
  return m ? m[1].toUpperCase() : t.replace(/[^0-9a-f]/gi, '').toUpperCase();
}
/** An invite code in this page's address (web: /?join=CODE or /join/CODE). */
export function inviteFromUrl() {
  try { return parseInviteCode(new URLSearchParams(location.search).get('join') || (location.pathname.match(/\/join\/([0-9a-f]+)/i) || [])[1] || '') || null; } catch { return null; }
}
export function inviteLink(code) {
  const base = /^https?:/.test(location.origin) && !location.hostname.match(/^(localhost|127\.)/) ? location.origin : (import.meta.env.VITE_XFACTOR_SERVER || location.origin);
  return `${base.replace(/\/+$/, '')}/?join=${code}`;
}

/** A team's logo, or its initials on its colour. */
/** "Agram", lettered like the logo (the gradient picks up the team's highlight colour on dark backgrounds). */
export const Wordmark = ({ className = '' }) => <span className={`wordmark ${className}`}>Agram</span>;

export function TeamMark({ team, size = 34, dark: forceDark }) {
  const b = resolveBrand(team?.brand);
  const dark = useDark();
  if (team?.brand?.logo) return <img className="team-mark" src={logoOf(team.brand, forceDark ?? dark)} alt="" style={{ width: size, height: size }} />;
  if (!team?.brand?.primary && (!team?.brand || team.brand.preset === 'querocura' || !Object.keys(team.brand).length)) return <img className="team-mark" src={DEFAULT_LOGO} alt="" style={{ width: size, height: size }} />;
  const initials = (team?.name || '?').split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  return <span className="team-mark initials" style={{ width: size, height: size, background: b.primary, fontSize: size * 0.4 }}>{initials}</span>;
}

/** Shown after sign-in when no team is open: pick one, create one, or join with an invite. */
export function TeamGate({ onExit }) {
  const { teams, chooseTeam, loadTeams, signOut, teamNotice, createTeam, createPersonalSpace, joinTeam, toast } = useStore();
  const [mode, setMode] = useState(null);
  const [creatingPersonal, setCreatingPersonal] = useState(false);
  const [personalError, setPersonalError] = useState('');
  const pending = inviteFromUrl();
  useEffect(() => { if (pending) setMode('join'); }, [pending]);
  const list = teams || [];
  const clearUrl = () => { try { history.replaceState(null, '', location.pathname.replace(/\/join\/[0-9a-f]+/i, '/')); } catch { /* ignore */ } };
  const opened = (r) => { loadTeams().catch(() => {}); chooseTeam(r.team.id); onExit?.(); };
  const createPersonal = async () => {
    setCreatingPersonal(true); setPersonalError('');
    try { opened(await createPersonalSpace()); } catch (error) { setPersonalError(error.message); }
    finally { setCreatingPersonal(false); }
  };
  const back = () => { if (onExit && pending) { clearUrl(); onExit(); } else setMode(null); };

  return (
    <div className="gate">
      <div className="gate-card">
        <div className="gate-head">
          <img src={DEFAULT_LOGO} alt="" />
          <div><h2>{list.length ? 'Choose a workspace' : `Welcome to ${PRODUCT}`}</h2><p className="hint">{list.length ? 'You can switch any time from the sidebar.' : 'Keep your own work private, or collaborate in a team workspace.'}</p></div>
        </div>
        {teamNotice && <div className="error-text">{teamNotice}</div>}
        {personalError && <div className="error-text" role="alert">{personalError}</div>}
        {teams === null && <div className="skeleton" style={{ height: 64 }} />}
        {list.length > 0 && (
          <div className="team-list">
            {list.map((t) => (
              <button key={t.id} className="team-row" onClick={() => { chooseTeam(t.id); onExit?.(); }} disabled={!t.active}>
                <TeamMark team={t} size={40} />
                <span className="tr-text"><b>{t.name}</b><small>{t.active ? (t.kind === 'personal' ? 'Private · Only you' : `${t.role === 'admin' ? 'Admin' : t.role === 'manager' ? 'Manager' : 'Member'} · ${t.members} ${t.members === 1 ? 'person' : 'people'}`) : 'Access paused by an admin'}</small></span>
                {t.unread + t.chat_unread > 0 && <span className="count hot">{t.unread + t.chat_unread}</span>}
                <Icon name="chevron" size={14} />
              </button>
            ))}
          </div>
        )}
        {!mode && (
          <div className="gate-actions">
            {teams !== null && !list.some((t) => t.kind === 'personal') && (
              <button className="host-choice" disabled={creatingPersonal} onClick={createPersonal}>
                <Icon name="lock" size={20} /><div><b>{creatingPersonal ? 'Creating Personal space…' : 'Create my Personal space'}</b><span>Your own tasks, calendar, notebooks and Journey. Only you can open it.</span></div>
              </button>
            )}
            <button className="host-choice" onClick={() => setMode('create')}><Icon name="plus" size={20} /><div><b>Create a new team</b><span>For your company, department, club or project. You become its admin and can give it your own logo and colours.</span></div></button>
            <button className="host-choice" onClick={() => setMode('join')}><Icon name="link" size={20} /><div><b>Join a team</b><span>Paste the invite link or code someone sent you.</span></div></button>
          </div>
        )}
        {mode === 'create' && <CreateTeamForm onCancel={() => setMode(null)} onDone={opened} create={createTeam} />}
        {mode === "join" && !pending && <button className="btn ghost sm" onClick={() => setMode("employee")}>Use an employee invite</button>}
        {mode === "employee" && <>
          <EmployeeInviteForm onDone={opened} />
          <button className="btn ghost sm" onClick={() => setMode("join")}>Back to other invites</button>
        </>}
        {mode === 'join' && <JoinTeamForm initial={pending || ''} onCancel={back} join={joinTeam} onDone={(r) => {
          try { history.replaceState(null, '', location.pathname.replace(/\/join\/[0-9a-f]+/i, '/')); } catch { /* ignore */ }
          toast(r.already ? `You're already in ${r.team.name}` : `Welcome to ${r.team.name}!`, 'success');
          opened(r);
        }} />}
        <div className="gate-foot">
          {onExit && <button className="btn ghost sm" onClick={() => { clearUrl(); onExit(); }}>Back to my workspace</button>}
          <button className="btn ghost sm" onClick={signOut}><Icon name="logout" size={13} /> Sign out</button>
        </div>
      </div>
    </div>
  );
}

const primaryLooks = ['querocura', 'forest', 'sunset', 'royal'];
const orderedLooks = [...primaryLooks.map((key) => PRESETS.find(p => p.key === key)), ...PRESETS.filter(p => !primaryLooks.includes(p.key))];

function PresetPicker({ value, onChange }) {
  return (
    <div className="preset-row" role="group" aria-label="Workspace look">
      {orderedLooks.map(p => (
        <button type="button" key={p.key} className={`preset ${value === p.key ? 'on' : ''}`}
          aria-pressed={value === p.key} onClick={() => onChange(p)}
          style={{ '--p': p.primary, '--s': p.sidebar, '--h': presetHighlight(p) }}>
          <i aria-hidden="true" /><span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}

function CreateTeamForm({ onCancel, onDone, create }) {
  const [name, setName] = useState('');
  const [preset, setPreset] = useState(PRESETS[0]);
  const [logo, setLogo] = useState(null);
  const [starter, setStarter] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      const brand = preset.key === 'querocura' ? { preset: 'querocura' } : { primary: preset.primary, secondary: preset.secondary, sidebar: preset.sidebar };
      onDone(await create({ name, brand: logo ? { ...brand, logo } : brand, starter: starter || undefined, lang: getLang() }));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <form className="gate-form" onSubmit={submit}>
      <label className="field">Team name<input className="input" autoFocus required maxLength={60} placeholder="e.g. Acme Marketing" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <div className="field">Look <span className="hint" style={{ fontWeight: 500 }}>(you can fine-tune everything later in Settings → Branding)</span>
        <PresetPicker value={preset.key} onChange={setPreset} />
      </div>
      <LogoPicker value={logo} onChange={setLogo} />
      <div className="field">Start with <span className="hint" style={{ fontWeight: 500 }}>(an example project you can edit or delete, so it isn't empty)</span>
        <StarterPicker value={starter} onChange={setStarter} />
      </div>
      {err && <div className="error-text">{err}</div>}
      <div className="gate-btns"><button type="button" className="btn ghost" onClick={onCancel}>Back</button><button className="btn primary" disabled={busy || !name.trim()}>{busy ? 'Creating…' : 'Create team'}</button></div>
    </form>
  );
}

function JoinTeamForm({ initial, onCancel, onDone, join }) {
  const [text, setText] = useState(initial);
  const [preview, setPreview] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const code = parseInviteCode(text);
  useEffect(() => {
    setPreview(null); setErr('');
    if (code.length < 8) return undefined;
    const t = setTimeout(() => api(`/invites/${code}`).then(setPreview).catch((e) => setErr(e.message)), 250);
    return () => clearTimeout(t);
  }, [code]);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { onDone(await join(code)); } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <form className="gate-form" onSubmit={submit}>
      <label className="field">Invite link or code<input className="input" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the link or code" /></label>
      {preview && <div className="invite-preview"><TeamMark team={preview} size={44} /><div><b>{preview.name}</b><span className="hint">{preview.members} {preview.members === 1 ? 'person' : 'people'} · {appName(preview.brand)}</span></div></div>}
      {err && <div className="error-text">{err}</div>}
      <div className="gate-btns"><button type="button" className="btn ghost" onClick={onCancel}>Back</button><button className="btn primary" disabled={busy || !preview}>{busy ? 'Joining…' : preview ? `Join ${preview.name}` : 'Join'}</button></div>
    </form>
  );
}

export function LogoPicker({ value, onChange, label = 'Logo', hint = 'PNG, JPG, WebP or SVG. A square logo on a transparent background looks best.' }) {
  const ref = useRef(null);
  const [err, setErr] = useState('');
  const pick = async (e) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try { setErr(''); onChange(await resizeLogo(f)); } catch (e2) { setErr(e2.message); }
  };
  return (
    <div className="field">
      {label}
      <div className="logo-pick">
        <span className="logo-box">{value ? <img src={value} alt="" /> : <Icon name="image" size={20} />}</span>
        <button type="button" className="btn sm" onClick={() => ref.current?.click()}>{value ? 'Change' : 'Upload logo'}</button>
        {value && <button type="button" className="btn sm ghost" onClick={() => onChange('')}>Remove</button>}
        <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={pick} />
      </div>
      <span className="hint">{hint}</span>
      {err && <span className="error-text">{err}</span>}
    </div>
  );
}

/** Sidebar header: the open team's logo and name; click to switch teams. */
export function TeamSwitcher({ compact = false }) {
  const { team, teams, chooseTeam, teamId } = useStore();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const h = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const closeOnEscape = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', closeOnEscape);
    document.addEventListener('mousedown', h);
    return () => { document.removeEventListener('keydown', closeOnEscape); document.removeEventListener('mousedown', h); };
  }, [open]);
  const others = (teams || []).filter((t) => t.id !== teamId);
  const otherUnread = others.reduce((n, t) => n + (t.unread || 0) + (t.chat_unread || 0), 0);
  const brand = team.brand || {};
  const menuId = compact ? 'phone-team-list-menu' : 'team-list-menu';
  return (
    <div className={compact ? "team-switch team-switch-compact" : "team-switch"} ref={ref}>
      <button className="brand" onClick={() => setOpen(!open)} aria-expanded={open} aria-controls={open ? menuId : undefined} title={compact ? "Switch workspace" : "View all teams"}>
        <TeamMark team={team} size={compact ? 32 : 36} />
        {compact ? <span className="phone-workspace-copy"><small>{team.kind === 'personal' ? 'Private workspace' : 'Workspace'}</small><strong>{team.name}</strong></span> : <div className="brand-text">
          <div className={`brand-name${brand.logo && !brand.app_name ? ' brand-name-team' : ''}`}>{brand.app_name || (brand.logo ? team.name : <Wordmark />)}</div>
          <div className="brand-team" title={brand.tagline || undefined}>{brand.tagline || (brand.app_name || !brand.logo ? team.name : 'Workspace')}</div>
        </div>}
        {otherUnread > 0 && <span className="team-activity-alert" aria-label={`${otherUnread} unread updates in other teams`}><span className="team-activity-dot" aria-hidden="true" />{!compact && <span className="team-activity-copy">{otherUnread} new across your other teams</span>}</span>}
        <Icon name="chevron" size={12} className="ts-chev" />
      </button>
      {open && (
        <div className="ts-menu" id={menuId}>
          <div className="ts-label">Your workspaces</div>
          {(teams || []).map((t) => (
            <button key={t.id} className={`ts-item ${t.id === teamId ? 'on' : ''}`} disabled={!t.active} onClick={() => { setOpen(false); if (t.id !== teamId) chooseTeam(t.id); }}>
              <TeamMark team={t} size={26} /><span className="ts-item-name">{t.name}{t.kind === 'personal' ? ' · Private' : ''}</span>
              {(t.unread + t.chat_unread > 0 || t.id === teamId) && <span className="ts-item-indicators">
                {t.unread + t.chat_unread > 0 && <span className="team-unread" aria-label={`${t.unread + t.chat_unread} new updates`}>{t.unread + t.chat_unread} new</span>}
                {t.id === teamId && <Icon name="check" size={13} />}
              </span>}
            </button>
          ))}
          <div className="ts-sep" />
          <button className="ts-item" onClick={() => { setOpen(false); chooseTeam(null); }}><span className="ts-plus"><Icon name="plus" size={13} /></span><span className="ts-item-name">{(teams || []).some((t) => t.kind === 'personal') ? 'Create or join a team' : 'Add a workspace'}</span></button>
        </div>
      )}
    </div>
  );
}

const ZONES = (() => { try { return Intl.supportedValuesOf('timeZone'); } catch { return ['UTC']; } })();

/** Settings → Team: name, time zone, invite, leave or delete. */
export function TeamSettings() {
  const { team, isAdmin, updateTeam, leaveTeam, deleteTeam, chooseTeam, loadTeams, toast, userList } = useStore();
  const [name, setName] = useState(team.name);
  const [tz, setTz] = useState(team.timezone);
  const [del, setDel] = useState(false);
  const personal = team.kind === 'personal';
  const leave = async () => {
    if (!(await confirmDelete({ title: `Leave ${team.name}?`, what: team.name, removes: ['You lose access to its tasks and projects until someone invites you again', 'Your tasks there stay, unassigned from you'], confirmLabel: 'Leave team', backupNote: false }))) return;
    await leaveTeam().catch(() => null) && (await loadTeams().catch(() => {}), chooseTeam(null));
  };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">{personal ? 'Personal space' : 'Team'}</h2><span className="hint">{personal ? 'Private · Only you' : `${userList.filter((u) => u.active).length} people`}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
        {isAdmin ? (
          <>
            <div style={{ display: 'flex', gap: 10, alignItems: 'end', flexWrap: 'wrap' }}>
              <label className="field" style={{ flex: 1, minWidth: 220 }}>{personal ? 'Workspace name' : 'Team name'}<input className="input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></label>
              <label className="field" style={{ flex: 1, minWidth: 220 }}>Time zone <span className="hint" style={{ fontWeight: 500 }}>(for “today”, due dates and the morning brief)</span>
                <select className="input" value={tz} onChange={(e) => setTz(e.target.value)}>{ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select>
              </label>
              <button className="btn primary" disabled={!name.trim() || (name === team.name && tz === team.timezone)} onClick={() => updateTeam({ name, timezone: tz }).then(() => { loadTeams().catch(() => {}); toast('Workspace updated', 'success'); }).catch(() => {})}>Save</button>
            </div>
          </>
        ) : <span className="hint">{team.name} · time zone {team.timezone?.replace(/_/g, ' ')}</span>}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!personal && <button className="btn sm" onClick={leave}><Icon name="logout" size={13} /> Leave team</button>}
          {isAdmin && <button className="btn sm danger" onClick={() => setDel(true)}><Icon name="trash" size={13} /> {personal ? 'Delete Personal space…' : 'Delete team…'}</button>}
        </div>
      </div>
      {del && <DeleteTeamModal team={team} onClose={() => setDel(false)} run={async (confirm) => { await deleteTeam(confirm); toast(`${team.name} was deleted`); await loadTeams().catch(() => {}); chooseTeam(null); }} />}
    </section>
  );
}

function DeleteTeamModal({ team, onClose, run }) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={team.kind === 'personal' ? 'Delete this Personal space permanently?' : 'Delete this team permanently?'} onClose={onClose} footer={<>
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn danger solid" disabled={typed !== team.name || busy} onClick={() => { setBusy(true); run(typed).catch(() => setBusy(false)); }}><Icon name="trash" size={13} /> {team.kind === 'personal' ? 'Delete Personal space' : 'Delete team'}</button>
    </>}>
      <div className="cd-list"><span>{team.kind === 'personal' ? 'This permanently erases your workspace data:' : 'This erases, for everyone:'}</span><ul><li>Every task, project, comment, file of time logged and template in {team.name}</li><li>All of its backups</li><li>Your account and other workspaces stay</li></ul></div>
      <label className="field">Type <b>{team.name}</b> to confirm<input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus /></label>
      <p className="cd-warn"><Icon name="trash" size={13} /> This cannot be undone or recovered.</p>
    </Modal>
  );
}

/** Settings → Branding: the team's logo, colours, name for the app, font and corners, with a live preview. */
export function BrandingSettings() {
  const { team, updateTeam, toast, loadTeams } = useStore();
  const saved = team.brand || {};
  const [b, setB] = useState(saved);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setB(team.brand || {}); }, [team.brand]);
  const r = resolveBrand(b);
  const dirty = JSON.stringify(b) !== JSON.stringify(saved);
  const set = (patch) => setB((x) => ({ ...x, ...patch }));
  const save = async () => {
    setBusy(true);
    const clean = { ...b };
    ['logo', 'logo_dark', 'app_name', 'tagline', 'primary', 'secondary', 'sidebar', 'preset'].forEach((k) => { if (clean[k] === undefined) clean[k] = ''; });
    try { await updateTeam({ brand: clean }); loadTeams().catch(() => {}); toast('Your new look is live for everyone in the team', 'success'); } catch { /* toast shown */ } finally { setBusy(false); }
  };
  const applyPreset = (p) => setB((x) => {
    const { preset, ...rest } = x;
    return p.key === 'querocura' ? { ...rest, preset: 'querocura', primary: undefined, secondary: undefined, sidebar: undefined } : { ...rest, primary: p.primary, secondary: p.secondary, sidebar: p.sidebar };
  });
  const color = (k, label, hint) => (
    <label className="color-field">
      <input type="color" value={r[k]} onChange={(e) => set({ primary: r.primary, secondary: r.secondary, sidebar: r.sidebar, preset: undefined, [k]: e.target.value })} />
      <span><b>{label}</b><small>{hint}</small></span>
      <code>{r[k]}</code>
    </label>
  );
  return (
    <section className="panel brand-panel" id="settings-branding" tabIndex={-1}>
      {dirty && <style className="live-brand-preview">{brandCss(b)}</style>}
      <div className="panel-h"><h2 className="h3">Branding</h2><span className="tag accent">Admins</span></div>
      <div className="panel-b brand-grid">
        <div className="brand-controls">
          <span className="hint">Make {PRODUCT} look like your own app. Everyone in {team.name} sees your logo, colours and name, on Windows and in the browser.</span>
          <LogoPicker value={b.logo || ''} onChange={(v) => set({ logo: v })} hint="Use a transparent PNG, WebP or SVG so the logo sits directly on the Home greeting. Without a logo, Home shows the Agram mark." />
          <div className="field">Workspace look
            <small className="hint" style={{ fontWeight: 500 }}>Preview a look across the app. Save to apply it to everyone in the team.</small>
            <PresetPicker value={brandPreset(b)?.key} onChange={applyPreset} />
          </div>
          <div className="color-grid">
            {color('primary', 'Main colour', 'Buttons, links, highlights')}
            {color('secondary', 'Light accent', 'Glows and highlights on dark areas')}
            {color('sidebar', 'Sidebar', 'Navigation background')}
          </div>
          <div className="field-row">
            <label className="field">App name <span className="hint" style={{ fontWeight: 500 }}>(instead of “{PRODUCT}”)</span><input className="input" maxLength={40} placeholder={`e.g. ${team.name.split(' ')[0]} Tasks`} value={b.app_name || ''} onChange={(e) => set({ app_name: e.target.value })} /></label>
            <label className="field">Tagline<input className="input" maxLength={80} placeholder="e.g. Care that moves fast" value={b.tagline || ''} onChange={(e) => set({ tagline: e.target.value })} /><small className="hint" style={{ fontWeight: 500 }}>Shown in the sidebar, on Home and on your invite page</small></label>
          </div>
          <label className={`check-line ${b.app_name ? '' : 'disabled'}`}>
            <input type="checkbox" checked={!!b.hide_xfactor && !!b.app_name} disabled={!b.app_name} onChange={(e) => set({ hide_xfactor: e.target.checked })} />
            <span><b>Hide the {PRODUCT} name</b><small className="hint">{b.app_name ? `Everywhere inside the app, “${PRODUCT}” becomes “${b.app_name}”. The Windows app itself (Start menu, tray) keeps its name.` : 'Choose an app name first.'}</small></span>
          </label>
          <div className="field-row">
            <div className="field">Font<div className="seg">{Object.entries(FONTS).map(([k, f]) => <button type="button" key={k} className={r.font === k ? 'on' : ''} style={{ fontFamily: f.display }} onClick={() => set({ font: k })}>{f.label}</button>)}</div></div>
            <div className="field">Corners<div className="seg">{Object.entries(CORNERS).map(([k, c]) => <button type="button" key={k} className={r.corners === k ? 'on' : ''} onClick={() => set({ corners: k })}>{c.label}</button>)}</div></div>
          </div>
          <LogoPicker label="Logo for dark mode (optional)" hint="Use a light version on dark surfaces, including the Home greeting in any theme." value={b.logo_dark || ''} onChange={(v) => set({ logo_dark: v })} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn primary" disabled={!dirty || busy} onClick={save}>{busy ? 'Saving…' : 'Save branding'}</button>
            {dirty && <button className="btn ghost" onClick={() => setB(saved)}>Discard changes</button>}
          </div>
        </div>
        <BrandPreview brand={b} team={team} />
      </div>
    </section>
  );
}

function BrandPreview({ brand, team }) {
  const r = useMemo(() => resolveBrand(brand), [brand]);
  return (
    <div className="brand-preview" aria-hidden="true" style={{ borderRadius: CORNERS[r.corners].r }}>
      <div className="bp-side">
        <div className="bp-brand"><TeamMark team={{ ...team, brand }} size={26} /><span><b style={{ fontFamily: FONTS[r.font].display }}>{brand.app_name || team.name}</b>{brand.tagline && <small className="bp-tag">{brand.tagline}</small>}</span></div>
        <i className="bp-new">+ New task</i>
        {['Home', 'My Day', 'My work', 'Inbox'].map((x, i) => <i key={x} className={`bp-nav ${i === 0 ? 'on' : ''}`}>{x}</i>)}
      </div>
      <div className="bp-main">
        <b style={{ fontFamily: FONTS[r.font].display }}>Good morning</b>
        <div className="bp-card"><i className="bp-check" /> Send the weekly report</div>
        <div className="bp-card"><i className="bp-check on" /> Book the venue</div>
        <span className="bp-btn" style={{ borderRadius: CORNERS[r.corners].sm }}>Mark done</span>
      </div>
      <small className="bp-cap">Preview · {logoOf(brand) === DEFAULT_LOGO ? 'default logo' : 'your logo'}</small>
    </div>
  );
}
