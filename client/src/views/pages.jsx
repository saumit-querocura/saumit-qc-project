import FoldlingDock from '../components/FoldlingDock.jsx';
import { AmbientFilm } from '../components/HomeFilm.jsx';
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, BUILT_IN_SERVER, desktop, getServerUrl, setServerUrl, setToken } from '../api.js';
import { timeAgo, todayStr } from '../lib.js';
import { Avatar, Icon, Modal, MoreMenu, Swatches } from '../components/ui.jsx';
import { BackupSettings, HostingSettings, NotificationSettings, UpdateSettings } from '../components/reliability.jsx';
import ImportCsv from '../components/ImportCsv.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { InviteModal } from '../components/Launch.jsx';
import { BulkOnboarding } from '../components/BulkOnboarding.jsx';
import { EnterpriseBlueprint } from '../components/EnterpriseBlueprint.jsx';
import { BrandingSettings, inviteFromUrl, inviteLink, parseInviteCode, TeamMark, TeamSettings, Wordmark } from '../components/Teams.jsx';
import { appName, brandPreset, hasTeamPalette, PRODUCT } from '../brand.js';
import { startCall } from '../components/Calls.jsx';
import { SecuritySettings, TeamSecurity } from '../components/Security.jsx';
import { EaseSettings } from '../components/Ease.jsx';
import { CalendarSettings } from '../components/CalendarSettings.jsx';
import ProductStatsSettings from '../components/ProductStats.jsx';
import TaskWorkflowSettings from '../components/TaskWorkflowSettings.jsx';
import { CallSettings, DeleteAccount, EmailSettings, MyData, StarterSettings } from '../components/Onboarding.jsx';
import { getLang, languages, setLang } from '../i18n.js';
import { ACHIEVEMENTS, personalStats, setSound, soundOn, unlockedIds, chime } from '../achievements.js';
import { SettingsPlans } from './Plans.jsx';
import './settings-page.css';
import './inbox.css';

// ---------------------------------------------------------------------------
const NOTICE_KIND = {
  assigned: ['Assignment','work'], accepted: ['Accepted','check'], declined: ['Declined','close'],
  nudge: ['Nudge','bolt'], mention: ['Mention','chat'], comment: ['Comment','chat'],
  status: ['Task update','check'], deadline:['Deadline changed','calendar'], event:['Event invitation','calendar'], notebook:['Shared page','file'], unblocked: ['Unblocked','link'], digest: ['Brief','activity'],
  summary: ['Brief','activity'], reminder: ['Reminder','calendar'], message: ['Message','chat'],
  test: ['Test','inbox'],
};
const NOTICE_FILTERS = [
  ['all','All'], ['unread','Unread'], ['tasks','Tasks'], ['mentions','Mentions'],
  ['reminders','Events & reminders'], ['briefs','Briefs'],
];
const NOTICE_TYPES = {
  tasks:['assigned','accepted','declined','nudge','status','unblocked','deadline'],
  mentions:['mention'], reminders:['reminder','event'], briefs:['digest','summary'],
};
const noticeMatches = (n,k) => k === 'all' || (k === 'unread' ? !n.read : NOTICE_TYPES[k]?.includes(n.type));

function dayLabel(iso) {
  const d = new Date(iso); const today = new Date(); const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  if (Date.now() - d.getTime() < 7 * 864e5) return 'Earlier this week';
  return 'Older';
}

function inboxTarget(n,tasks) {
  const match = /^(chat|page|event):([1-9]\d*)$/.exec(n.link || '');
  const id = match && Number(match[2]);
  if (match && Number.isSafeInteger(id)) {
    if (match[1] === 'chat') return { label:'Open chat',route:{view:'messages',id} };
    if (match[1] === 'page') return { label:'Open page',route:{view:'notebooks',page:id} };
    return { label:'Open event',route:{view:'events',id} };
  }
  if (n.task_id && tasks[n.task_id]) return { label:'Open task',task:n.task_id };
  if (n.type === 'digest' || n.type === 'summary') return { label:'Open brief',route:{view:'digest'} };
  return null;
}

export function Inbox() {
  const { notifications, loadNotifications, markRead, users, setOpenTaskId, tasks, setRoute, me, acceptTask, deleteNotification, clearNotifications } = useStore();
  const [filter, setFilter] = useState('all');
  const [failed, setFailed] = useState(false);
  const [running, setRunning] = useState(null);
  const reload = () => { setFailed(false); loadNotifications().catch(() => setFailed(true)); };
  useEffect(() => { let active = true; loadNotifications().catch(() => { if (active) setFailed(true); }); return () => { active=false; }; }, [loadNotifications]);
  const run = async (id, fn) => {
    if (running != null) return;
    setRunning(id);
    try { await fn(); } catch { /* Store shows the request error, leaving the row unchanged. */ } finally { setRunning(null); }
  };
  if (!notifications) return <div className="content">
    {failed ? <div className="soft-panel empty-art"><b>Could not load your Inbox</b><button className="btn" onClick={reload}>Try again</button></div> :
      <div className="skeleton-list" role="status" aria-label="Loading your Inbox">{[0,1,2,3].map(i=><div key={i} className="skeleton" />)}</div>}
  </div>;

  const list = notifications.filter(n=>noticeMatches(n,filter));
  const groups = [];
  for (const n of list) {
    const label = dayLabel(n.created_at);
    if (!groups.length || groups.at(-1).label !== label) groups.push({label,items:[]});
    groups.at(-1).items.push(n);
  }
  const unread = notifications.filter(n=>!n.read).length;
  const open = (n,target) => {
    if (!n.read) markRead([n.id]).catch(() => {});
    if (target.task) setOpenTaskId(target.task);
    else setRoute(target.route);
  };
  return <div className="content inbox inbox-polished">
    <section className="inbox-overview" aria-label="Inbox overview">
      <div className="inbox-summary">
        <span className="inbox-summary-icon" aria-hidden="true"><Icon name="inbox" size={25} /></span>
        <div><p className="inbox-caption">Workspace activity</p><strong>{unread === 0 ? 'You’re caught up' : `${unread} unread ${unread === 1 ? 'update' : 'updates'}`}</strong>
          <small>Assignments, mentions and reminders in this workspace.</small></div>
      </div>
      <div className="inbox-bulk">
        <button className="btn sm" onClick={()=>setRoute({view:'decisions'})}><Icon name="flag" size={15} /> Decision trail</button>
        <button className="btn sm" disabled={!unread || running != null} onClick={()=>run('all',()=>markRead())}>
          <Icon name="check" size={14} /> Mark all read
        </button>
        <button className="btn sm ghost" disabled={!notifications.length || running != null} onClick={() => run('clear',async()=>{
          if (await confirmDelete({title:'Clear your whole Inbox?',what:'Your Inbox notifications',removes:['Every notification in your Inbox (only yours: tasks are not affected)'],confirmLabel:'Clear Inbox',backupNote:false})) await clearNotifications();
        })}><Icon name="trash" size={14} /> Clear all</button>
      </div>
    </section>
    <div className="inbox-filters" role="group" aria-label="Filter notifications">
      {NOTICE_FILTERS.map(([key,label])=><button className="inbox-filter" key={key} type="button" aria-pressed={filter===key} onClick={()=>setFilter(key)}>
        {label}{key==='unread' && unread>0 && <span>{unread}</span>}
      </button>)}
    </div>
    {groups.map(g=><section key={g.label} className="inbox-group inbox-section" aria-label={g.label}>
      <h2>{g.label}</h2>
      <ul className="inbox-notices">
        {g.items.map(n=>{
          const task=tasks[n.task_id], actor=users[n.actor_id];
          const pending=n.type==='assigned' && task && task.status!=='done' && task.assignments?.some(a=>a.user_id===me.id && a.state==='pending');
          const target=inboxTarget(n,tasks);
          const [kind,icon]=NOTICE_KIND[n.type] || ['Update','inbox'];
          const stamp=new Date(n.created_at);
          return <li className={`inbox-notice ${!n.read ? 'is-unread' : ''}`} key={n.id}>
            <span className="inbox-notice-icon" aria-hidden="true">{actor ? <Avatar user={actor} size={34} /> : <Icon name={icon} size={18} />}</span>
            <div className="inbox-notice-text">
              <div className="inbox-notice-meta"><span className="inbox-kind">{kind}</span>
                {!n.read && <span className="inbox-new">Unread</span>}
                <time dateTime={n.created_at} title={stamp.toLocaleString()}>{timeAgo(n.created_at)}</time>
              </div>
              <p>{n.message}</p>
              {task?.status==='done' && <small className="inbox-notice-done">Completed task</small>}
            </div>
            <div className="inbox-notice-actions">
              {pending && <button className="btn primary sm" disabled={running!=null} onClick={()=>run(n.id,async()=>{
                await acceptTask(task.id);
                if (!n.read) await markRead([n.id]);
              })}>Accept task</button>}
              {target && <button className="btn sm ghost inbox-open" onClick={()=>open(n,target)}>{target.label}<Icon name="chevron" size={13} /></button>}
              {!n.read && <button className="icon-btn" title="Mark as read" aria-label="Mark as read" disabled={running!=null} onClick={()=>run(n.id,()=>markRead([n.id]))}><Icon name="check" size={16} /></button>}
              <button className="icon-btn" title="Delete notification" aria-label="Delete notification" disabled={running!=null} onClick={()=>run(n.id,()=>deleteNotification(n.id))}><Icon name="trash" size={15} /></button>
            </div>
          </li>;
        })}
      </ul>
    </section>)}
    {!list.length && <div className="soft-panel empty-art">
      <span className="zero-art orbit-buddy-fallback"><Icon name="inbox" size={30} /></span>
      <OrbitBuddy className="orbit-buddy-mobile" kind="mail" />
      <b>{filter==='unread' ? "You're all caught up" : filter==='all' ? 'Nothing here yet' : 'No updates in this filter'}</b>
      <span>{filter==='all' ? 'Assignments, mentions and reminders will appear here.' : 'Other updates stay in your Inbox.'}</span>
      {filter!=='all' && <button className="btn sm" onClick={()=>setFilter('all')}>Show all updates</button>}
    </div>}
    <FoldlingDock id="inbox-landing" />
  </div>;
}

// ---------------------------------------------------------------------------
export function Team({ onQuickAdd }) {
  const { userList, taskList, online, setRoute, isAdmin, updateUser, deleteUser, me, api: callApi, toast, team, startChat } = useStore();
  const [tempPw, setTempPw] = useState(null);
  const [showInactive, setShowInactive] = useState(false);
  const [inviting, setInviting] = useState(false);
  const stats = useMemo(() => {
    const today = todayStr();
    const monthAgo = new Date(Date.now() - 30 * 864e5).toISOString();
    const m = {};
    for (const u of userList) m[u.id] = { open: 0, overdue: 0, done: 0, active: 0 };
    for (const t of taskList) for (const uid of t.assignee_ids) {
      if (!m[uid]) continue;
      if (t.status === 'done') { if (t.completed_at >= monthAgo) m[uid].done++; }
      else { m[uid].open++; if (t.status === 'in_progress') m[uid].active++; if (t.due_date && t.due_date < today) m[uid].overdue++; }
    }
    return m;
  }, [userList, taskList]);
  const maxOpen = Math.max(4, ...Object.values(stats).map((x) => x.open));
  const people = userList.filter((u) => u.active || showInactive).sort((a, b) => (online.includes(b.id) - online.includes(a.id)) || a.name.localeCompare(b.name));
  const inactive = userList.filter((u) => !u.active).length;

  return (
    <div className="content">
      <div className="people-head">
        <p className="muted" style={{ margin: 0 }}>{userList.filter((u) => u.active).length} people in {team.name} · {online.length} online now</p>
        <span style={{ display: 'flex', gap: 8 }}>
          {inactive > 0 && <button className="btn ghost sm" onClick={() => setShowInactive(!showInactive)}>{showInactive ? 'Hide' : 'Show'} deactivated ({inactive})</button>}
          {isAdmin && <button className="btn sm primary" onClick={() => setInviting(true)}><Icon name="plus" size={13} /> Invite people</button>}
        </span>
      </div>
      <div className="team-grid">
        {people.map((u) => {
          const st = stats[u.id] || {};
          const isOnline = online.includes(u.id);
          return (
            <div key={u.id} className={`soft-panel person ${u.active ? '' : 'inactive'}`}>
              <div className="person-top">
                <Avatar user={u} size={52} showPresence />
                <div className="person-id">
                  <div className="person-name"><b>{u.name}</b>{u.id === me.id && <span className="muted small">(you)</span>}</div>
                  <span className="muted small">{u.title || u.email}</span>
                  <span className="person-meta">
                    {u.role !== 'member' && <span className={`role-badge ${u.role}`}>{u.role}</span>}
                    <span className={`presence-text ${isOnline ? 'on' : ''}`}>{!u.active ? 'Deactivated' : isOnline ? 'Online' : u.last_seen ? `Seen ${timeAgo(u.last_seen)}` : 'Not signed in yet'}</span>
                  </span>
                </div>
                {isAdmin && u.id !== me.id && (
                  <MoreMenu items={[
                    ...['member', 'manager', 'admin'].filter((r) => r !== u.role).map((r) => ({ label: `Make ${r}`, icon: 'user', run: () => updateUser(u.id, { role: r }).then(() => toast(`${u.name.split(' ')[0]} is now ${r === 'admin' ? 'an admin' : `a ${r}`}`)) })),
                    { label: 'Reset password', icon: 'lock', run: () => callApi(`/users/${u.id}/reset-password`, { method: 'POST' }).then((r) => setTempPw({ user: u, pw: r.temporary_password })).catch(() => {}) },
                    { label: u.active ? 'Pause access' : 'Reactivate', icon: u.active ? 'close' : 'check', danger: u.active, run: () => { if (!u.active || confirm(`Pause ${u.name}'s access? They won't be able to open ${team.name} until you reactivate them.`)) updateUser(u.id, { active: !u.active }); } },
                    { label: 'Remove from team…', icon: 'trash', danger: true, run: async () => {
                      const keep = [`Their access to ${team.name} (their account and any other teams stay)`, 'They are taken off every task they were on', 'Their notifications, My Day, reminders, time logged and private views here'];
                      const choice = await confirmDelete({
                        title: `Remove ${u.name} from ${team.name}?`,
                        what: `${u.name} · ${u.email}`,
                        options: [
                          { value: 'keep', label: 'Keep their comments', hint: 'Shown as “Former member” so discussions still make sense', removes: keep },
                          { value: 'all', label: 'Delete their comments too', hint: 'Every comment they wrote is erased', removes: [...keep, 'Every comment they wrote'] },
                        ],
                        confirmLabel: 'Remove from team',
                      });
                      if (choice) deleteUser(u.id, choice === 'all').catch(() => {});
                    } },
                  ]} />
                )}
              </div>
              <div className="load">
                <div className="load-bar" title={`${st.open} open, ${st.overdue} overdue`}>
                  <i style={{ width: `${(st.overdue / maxOpen) * 100}%`, background: 'var(--coral)' }} />
                  <i style={{ width: `${((st.open - st.overdue) / maxOpen) * 100}%`, background: 'var(--accent)' }} />
                </div>
                <div className="load-nums">
                  <span><b>{st.open}</b> open</span>
                  {st.overdue > 0 && <span className="danger"><b>{st.overdue}</b> overdue</span>}
                  <span><b>{st.done}</b> done this month</span>
                </div>
              </div>
              <div className="person-actions">
                {u.active && <button className="btn sm primary" onClick={() => onQuickAdd({ assignee_ids: [u.id] })}><Icon name="plus" size={13} /> Assign a task</button>}
                {u.active && u.id !== me.id && <button className="btn sm" title={`Message ${u.name}`} onClick={() => startChat([u.id]).catch(() => {})}><Icon name="chat" size={13} /></button>}
                {u.active && u.id !== me.id && <button className="btn sm" title={`Call ${u.name}`} onClick={() => startCall({ to: [u.id], video: false })}><Icon name="phone" size={13} /></button>}
                <button className="btn sm ghost" onClick={() => setRoute({ view: 'person', id: u.id })}>View work <Icon name="chevron" size={12} /></button>
              </div>
            </div>
          );
        })}
      </div>
      {inviting && <InviteModal onClose={() => setInviting(false)} />}
      {tempPw && (
        <Modal title="Temporary password" onClose={() => setTempPw(null)} footer={<button className="btn primary" onClick={() => { navigator.clipboard?.writeText(tempPw.pw); toast('Copied'); }}>Copy</button>}>
          <p style={{ margin: 0 }}>Share this temporary password with <b>{tempPw.user.name}</b>. They should change it in Settings after signing in.</p>
          <div className="invite"><code>{tempPw.pw}</code></div>
        </Modal>
      )}
    </div>
  );
}

/** Center-crops and shrinks a photo to 256×256 JPEG before upload. */
function resizePhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) return reject(new Error('Please choose an image file'));
    const img = new Image();
    img.onload = () => {
      const size = 256, c = document.createElement('canvas');
      c.width = c.height = size;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
      URL.revokeObjectURL(img.src);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Could not read that image'));
    img.src = URL.createObjectURL(file);
  });
}

// ---------------------------------------------------------------------------
const ACCENTS = [['teal', '#087cc4', 'Agram'], ['violet', '#6b8050', 'Moss'], ['blue', '#2f7392', 'Blue'], ['coral', '#c65e4a', 'Coral'], ['amber', '#a77c33', 'Amber']];

export function Achievements() {
  const { taskList, me, teamId, workspacePlan } = useStore();
  const [journeyState, setJourney] = useState(null);
  const response = journeyState?.teamId === teamId ? journeyState.data : null;
  const disabled = workspacePlan?.capabilities?.journey === false || response?.enabled === false;
  const journey = !disabled && Array.isArray(response?.achievements) ? response : null;
  useEffect(() => {
    let active = true;
    if (workspacePlan?.capabilities?.journey === false) return;
    const load = () => api('/journey/me', { teamId }).then((data) => { if (active) setJourney({ teamId, data }); }).catch(() => {});
    load();
    const interval = setInterval(load, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [me.id, taskList, teamId, workspacePlan?.capabilities?.journey]);
  const st = useMemo(() => personalStats(taskList, me.id), [taskList, me.id]);
  const have = unlockedIds(me.id);
  const n = ACHIEVEMENTS.filter((a) => have[a.id]).length;
  if (disabled) return <section className="panel achievements-panel"><div className="panel-h"><h2 className="h3">Journey is off in this workspace</h2></div><p className="panel-b muted">This workspace tracks delivery and collaboration without XP, levels or ranks.</p></section>;
  return (
    <section className="panel achievements-panel">
      <div className="panel-h"><h2 className="h3">Your achievements</h2><span className="muted small">{st.total} tasks done in total</span></div>
      <div className="achievement-summary">
        {journey && <div className="journey-overview">
          <div className="journey-level"><span>LEVEL {journey.level}</span><strong>{journey.rank}</strong><small>{journey.xp} XP earned · {journey.to_next} XP to next level</small></div>
          <div className="journey-track" role="progressbar" aria-label="Progress to next level" aria-valuenow={journey.progress_pct} aria-valuemin="0" aria-valuemax="100"><div aria-hidden="true" style={{ width: `${journey.progress_pct}%` }} /></div>
          <p>{journey.streak} workday streak · {journey.on_time} on-time finishes · {journey.achievements.filter((a) => a.unlocked_at).length} earned badges</p>
        </div>}
        <div className="achievement-intro">
          <span className="achievement-count" aria-label={`${n} of ${ACHIEVEMENTS.length} achievements earned`}>{n}<small>/{ACHIEVEMENTS.length}</small></span>
          <div><strong>Milestones</strong><p>{n ? 'See what you’ve unlocked.' : 'Your first milestone will appear here when you earn it.'}</p></div>
        </div>
      </div>
      <div className="panel-b badges">
        {ACHIEVEMENTS.map((a) => (
          <div key={a.id} className={`badge-tile ${have[a.id] ? 'on' : ''}`} title={have[a.id] ? `Unlocked ${new Date(have[a.id]).toLocaleDateString()}` : 'Not unlocked yet'}>
            <span className="b-icon">{have[a.id] ? a.icon : '🔒'}</span>
            <b>{a.title}</b>
            <small>{a.text}</small>
          </div>
        ))}
        {journey?.achievements.filter((a) => !ACHIEVEMENTS.some((old) => old.id === a.id)).map((a) => <div key={a.id} className={`badge-tile ${a.unlocked_at ? 'on' : ''}`} title={a.unlocked_at ? `Unlocked ${new Date(a.unlocked_at).toLocaleDateString()}` : 'Not unlocked yet'}><span className="b-icon">{a.unlocked_at ? '✦' : '🔒'}</span><b>{a.title}</b><small>{a.description}</small></div>)}
      </div>
      <FoldlingDock id="achievement-shelf" />
    </section>
  );
}

function SettingsGroup({ id, title, description, icon, children }) {
  return <section className="settings-group" aria-labelledby={`settings-${id}`}>
    <header className="settings-group-header">
      <span className="settings-group-icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
      <div>
        <h2 id={`settings-${id}`} tabIndex={-1}>{title}</h2>
        <p>{description}</p>
      </div>
    </header>
    <div className="settings-group-body">{children}</div>
  </section>;
}

export function Settings({ theme, setTheme, accent, setAccent }) {
  const { me, team, isAdmin, canManage, updateMe, updateTeam, labelList, deleteLabel, createLabel, toast, signOut, templateList, deleteTemplate, setRoute, workspacePlan } = useStore();
  const [profile, setProfile] = useState({ name: me.name, title: me.title || '', color: me.color });
  const [pw, setPw] = useState({ current_password: '', new_password: '' });
  const [newLabel, setNewLabel] = useState({ name: '', color: '#7c6fdb' });
  const [inviting, setInviting] = useState(false);

  const exportCsv = async () => {
    const res = await api('/export.csv', { raw: true });
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `x-factor-tasks-${todayStr()}.csv`;
    a.click();
  };

  const personalSpace = team.kind === 'personal';
  const workspaceTitle = personalSpace ? 'Personal workspace' : 'Workspace';
  const enterpriseSetup = isAdmin && !personalSpace && workspacePlan?.plan === 'enterprise';
  const groups = [
    ['plan-details', 'Plans & access', 'tag'],
    ...(enterpriseSetup ? [['enterprise-setup', 'Enterprise setup', 'team']] : []),
    ['personal-settings', 'Personal', 'user'],
    ['workspace-tools', workspaceTitle, 'team'],
    ['account-security', 'Security', 'lock'],
    ['data-devices', 'Data & devices', 'download'],
  ];
  const jump = id => {
    const heading = document.getElementById(`settings-${id}`);
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'start' });
  };

  return (
    <div className="content settings-page">
      <div className="settings-layout">
        <nav className="settings-index" aria-label="Settings sections">
          <span className="settings-index-caption">On this page</span>
          {groups.map(([id, label, icon]) => <button type="button" key={id} onClick={() => jump(id)}>
            <Icon name={icon} size={16} /><span>{label}</span>
          </button>)}
        </nav>
        <div className="settings-grid">
        <SettingsGroup id="plan-details" title="Plans & access" icon="tag" description="Manage your personal plan and the plan for this workspace.">
          <SettingsPlans />
        </SettingsGroup>
        {enterpriseSetup && <SettingsGroup id="enterprise-setup" title="Enterprise onboarding" icon="team" description="Draft how your organisation will work in Agram.">
          <EnterpriseBlueprint key={me.id + ':' + team.id} teamId={team.id} workspaceName={team.name} />
        </SettingsGroup>}
        <SettingsGroup id="personal-settings" title="Personal" icon="user" description="Make Agram work and feel the way you want.">
        <section className="panel">
          <div className="panel-h"><h2 className="h3" id="settings-profile" tabIndex={-1}>Your profile</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
              <Avatar user={{ ...me, ...profile }} size={64} />
              <div style={{ display: 'grid', gap: 6 }}>
                <div className="hint">{me.email} · <b style={{ textTransform: 'capitalize' }}>{me.role}</b></div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <label className="btn sm">
                    <Icon name="user" size={13} /> {me.avatar ? 'Change photo' : 'Upload a photo'}
                    <input type="file" accept="image/*" hidden onChange={async (e) => {
                      const f = e.target.files?.[0]; e.target.value = '';
                      if (!f) return;
                      try { const avatar = await resizePhoto(f); await updateMe({ avatar }); toast('Photo updated', 'success'); } catch (err) { toast(err.message || 'Could not use that image', 'error'); }
                    }} />
                  </label>
                  {me.avatar && <button className="btn sm ghost" onClick={() => updateMe({ avatar: null }).then(() => toast('Photo removed'))}>Remove</button>}
                </div>
              </div>
            </div>
            <div className="field-row">
              <label className="field">Name<input className="input" value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} /></label>
              <label className="field">Job title<input className="input" value={profile.title} placeholder="e.g. Accounts manager" onChange={(e) => setProfile({ ...profile, title: e.target.value })} /></label>
            </div>
            <div className="field">Avatar colour<Swatches value={profile.color} onChange={(color) => setProfile({ ...profile, color })} /></div>
            <div><button className="btn primary" onClick={() => updateMe(profile).then(() => toast('Profile saved', 'success')).catch(() => {})}>Save profile</button></div>
          </div>
        </section>

        <div id="settings-preferences" tabIndex={-1}><EaseSettings /></div>
        <section className="panel">
          <div className="panel-h"><h2 className="h3">Appearance</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div className="seg" role="group" aria-label="Color mode" style={{ justifySelf: 'start' }}>
              {[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'settings']].map(([k, l, i]) => (
                <button key={k} className={theme === k ? 'on' : ''} aria-pressed={theme === k} onClick={() => setTheme(k)}><Icon name={i} size={13} />{l}</button>
              ))}
            </div>
            <p className="hint" style={{ margin: 0 }}>Light is the default. Your choice is saved to your account.</p>
            <label className="field" style={{ justifySelf: 'start' }}>Language
              <select className="input sm" value={getLang()} onChange={(e) => setLang(e.target.value)} data-no-tr>{Object.entries(languages).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            </label>
            <div className="appearance-look">
              <div><b>{personalSpace ? 'Workspace colours' : 'Workspace look'}</b><span className="hint">{brandPreset(team.brand)?.name || 'Custom'}{!personalSpace && ' · Set by team admins'}</span></div>
              {isAdmin && !personalSpace && workspacePlan?.capabilities?.workspace_branding !== false && <button type="button" className="btn sm" onClick={() => {
                const target = document.getElementById('settings-branding');
                target?.focus({ preventScroll: true });
                target?.scrollIntoView({ block: 'start' });
              }}>Change workspace look</button>}
            </div>
            {!hasTeamPalette(team.brand) && <div className="field">Personal accent
              <div className="accent-row">
                {ACCENTS.map(([k, c, l]) => (
                  <button key={k} className={`accent-chip ${accent === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setAccent(k)} aria-pressed={accent === k}><i />{l}</button>
                ))}
              </div>
            </div>}
            <label className="toggle-row"><input type="checkbox" defaultChecked={soundOn()} onChange={(e) => { setSound(e.target.checked); if (e.target.checked) chime(); }} /> Play a soft sound when I finish a task</label>
          </div>
        </section>

        <NotificationSettings />
        </SettingsGroup>

        <SettingsGroup id="workspace-tools" title={workspaceTitle} icon="team"
          description={personalSpace ? 'Labels, templates and working days for your private space.' : 'Tools and preferences for this workspace.'}>

        <section className="panel">
          <div className="panel-h"><h2 className="h3" id="settings-workspace" tabIndex={-1}>Labels</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {labelList.map((l) => (
                <span key={l.id} className="chip label" style={{ '--c': l.color, padding: '4px 6px 4px 10px' }}>{l.name}
                  {canManage && <button className="icon-btn" style={{ width: 18, height: 18 }} onClick={async () => { if (await confirmDelete({ title: 'Delete this label?', what: l.name, removes: ['The label is taken off every task (the tasks stay)'], backupNote: false })) deleteLabel(l.id); }} aria-label={`Delete ${l.name}`}><Icon name="close" size={11} /></button>}
                </span>
              ))}
              {!labelList.length && <span className="hint">No labels yet.</span>}
            </div>
            <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <input className="input sm" aria-label="New label" placeholder="New label" value={newLabel.name} onChange={(e) => setNewLabel({ ...newLabel, name: e.target.value })} />
              <Swatches value={newLabel.color} onChange={(color) => setNewLabel({ ...newLabel, color })} />
              <button className="btn sm" disabled={!newLabel.name.trim()} onClick={() => createLabel(newLabel.name.trim(), newLabel.color).then(() => setNewLabel({ ...newLabel, name: '' }))}>Add label</button>
            </div>
          </div>
        </section>

        {templateList.length > 0 && (
          <section className="panel">
            <div className="panel-h"><h2 className="h3">Templates</h2><span className="hint">{templateList.length} saved</span></div>
            <div className="panel-b tpl-list">
              {templateList.map((t) => (
                <div key={t.id} className="tpl-row">
                  <Icon name="copy" size={14} />
                  <b>{t.name}</b>
                  <span className="muted small">{[t.data?.checklist?.length && `${t.data.checklist.length} checklist items`, t.data?.subtasks?.length && `${t.data.subtasks.length} subtasks`].filter(Boolean).join(' · ')}</span>
                  {(t.created_by === me.id || canManage) && (
                    <button className="icon-btn" style={{ marginLeft: 'auto' }} title="Delete template" aria-label={`Delete template ${t.name}`}
                      onClick={async () => { if (await confirmDelete({ title: 'Delete this template?', what: t.name, removes: ['Only the template. Tasks already made from it stay'], backupNote: false })) deleteTemplate(t.id).then(() => toast('Template deleted')).catch(() => {}); }}>
                      <Icon name="trash" size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <TeamSettings />
        {isAdmin && team.kind !== 'personal' && (workspacePlan?.capabilities?.workspace_branding === false
          ? <section className="panel"><div className="panel-h"><h2 className="h3">Workspace branding</h2></div><div className="panel-b">
              <p className="hint">Editing your team’s logo and palette is part of Teams Pro, Business and Enterprise. Existing branding is preserved.</p>
              <button className="btn sm" onClick={() => setRoute({ view:'plans' })}>See branding in plans</button>
            </div></section>
          : <BrandingSettings />)}
        <TaskWorkflowSettings />
        <StarterSettings />
        <EmailSettings />
        <CallSettings />

        {isAdmin && team.kind !== 'personal' && (
          <section className="panel">
            <div className="panel-h"><h2 className="h3">Invites & morning brief</h2><span className="role-badge admin">admin</span></div>
            <div className="panel-b" style={{ display: 'grid', gap: 16 }}>
              <DigestSettings />
              <div className="field">
                Team invite code
                <div className="invite">
                  <code>{team.invite_code}</code>
                  <button className="btn sm" onClick={() => { navigator.clipboard?.writeText(inviteLink(team.invite_code)); toast('Invite link copied'); }}><Icon name="link" size={13} /> Copy invite link</button>
                  <a className="btn sm wa" href={`https://wa.me/?text=${encodeURIComponent(`Join ${team.name} on Agram: ${inviteLink(team.invite_code)}`)}`} target="_blank" rel="noreferrer">Share on WhatsApp</a>
                  <button className="btn sm ghost" onClick={() => confirm('Generate a new code? The old link and code will stop working.') && updateTeam({ regenerate_invite: true })}>Regenerate</button>
                </div>
                <span className="hint">Anyone with the link or code can join {team.name}. People who already use Agram for another team just add this one.</span>
                <div><button className="btn sm primary" onClick={() => setInviting(true)}><Icon name="copy" size={13} /> Copy an invite message</button></div>
                {inviting && <InviteModal onClose={() => setInviting(false)} />}
              </div>
            </div>
          </section>
        )}

        {isAdmin && workspacePlan?.capabilities?.bulk_onboarding &&
          <BulkOnboarding key={team.id} teamId={team.id} teamName={team.name} />}
        {isAdmin && <CalendarSettings />}

        </SettingsGroup>

        <SettingsGroup id="account-security" title="Account security" icon="lock" description="Manage passwords, sign-ins and account recovery.">
        <section className="panel">
          <div className="panel-h"><h2 className="h3" id="settings-password" tabIndex={-1}>Change password</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div className="field-row">
              <label className="field">Current password<input type="password" autoComplete="current-password" className="input" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} /></label>
              <label className="field">New password<input type="password" autoComplete="new-password" className="input" value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} placeholder="At least 8 characters" /></label>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" disabled={!pw.current_password || pw.new_password.length < 8} onClick={() => updateMe(pw).then(() => { setPw({ current_password: '', new_password: '' }); toast('Password changed', 'success'); }).catch(() => {})}>Update password</button>
              <button className="btn ghost" title="For example if a laptop or phone was lost" onClick={() => { if (confirm('Sign out of Agram on every other computer and phone? This one stays signed in.')) api('/me/sign-out-everywhere', { method: 'POST' }).then((r) => { setToken(r.token); toast('Signed out everywhere else', 'success'); }).catch((e) => toast(e.message, 'error')); }}>Sign out of all other devices</button>
            </div>
          </div>
        </section>

        <div id="settings-security" tabIndex={-1}><SecuritySettings /></div>
        {isAdmin && <TeamSecurity />}
        </SettingsGroup>

        <SettingsGroup id="data-devices" title="Data & devices" icon="download" description="Find exports, data controls and connection settings.">
        <MyData />
        <UpdateSettings />
        <HostingSettings />
        {isAdmin && <BackupSettings />}
        {canManage && <ImportCsv />}
        <ProductStatsSettings />
        <section className="panel">
          <div className="panel-h"><h2 className="h3" id="settings-connection" tabIndex={-1}>Data & connection</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <div className="server-line"><Icon name="link" size={14} /> Team server <code>{getServerUrl()}</code></div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn" onClick={exportCsv}><Icon name="download" size={14} /> Export all tasks (CSV)</button>
              <button className="btn" onClick={() => { try { localStorage.removeItem(`qc.welcomed.${me.id}`); } catch { /* ignore */ } location.reload(); }}><Icon name="star" size={14} /> Replay the welcome tour</button>
              <button className="btn danger" onClick={signOut}><Icon name="logout" size={14} /> Sign out</button>
            </div>
          </div>
        </section>
        <DeleteAccount />
        </SettingsGroup>

        </div>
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
/** Finds the team server: the saved/built-in address first, then (desktop) the office network. */
export async function locateServer() {
  const tryHealth = async () => { try { const h = await api('/health', { retries: 0 }); return h.app === 'x-factor' || h.ok ? h : null; } catch { return null; } };
  const remember = (x) => { try { localStorage.setItem('qc.team_id', x.team_id || ''); } catch { /* ignore */ } };
  const h = await tryHealth();
  if (h) { remember(h); return { state: 'ok', health: h }; }
  // The remembered address didn't answer: try the team's public address built into the app.
  if (BUILT_IN_SERVER && getServerUrl() !== BUILT_IN_SERVER) {
    const saved = getServerUrl();
    setServerUrl(BUILT_IN_SERVER);
    const hb = await tryHealth();
    if (hb) { remember(hb); return { state: 'ok', health: hb }; }
    setServerUrl(saved);
  }
  if (!desktop?.discover) return { state: 'none' };
  const found = await desktop.discover().catch(() => []);
  let known = null;
  try { known = localStorage.getItem('qc.team_id'); } catch { /* ignore */ }
  const mine = found.filter((f) => !known || f.team_id === known);
  const list = mine.length ? mine : found;
  const unique = [...new Map(list.map((f) => [f.team_id, f])).values()];
  if (unique.length === 1) {
    setServerUrl(unique[0].url);
    const h2 = await tryHealth();
    if (h2) { try { localStorage.setItem('qc.team_id', h2.team_id || ''); } catch { /* ignore */ } return { state: 'ok', health: h2, found: true }; }
  }
  if (unique.length > 1) return { state: 'choose', servers: unique };
  return { state: 'none' };
}

const STORE_BUILD = !!import.meta.env.VITE_XFACTOR_STORE;

export function Login() {
  const { signedIn } = useStore();
  const urlInvite = inviteFromUrl();
  const resetToken = (() => { try { return new URLSearchParams(location.search).get('reset'); } catch { return null; } })();
  const wantsSignup = (() => { try { return new URLSearchParams(location.search).has('signup'); } catch { return false; } })(); // from the website's "Start your team"
  const [mode, setMode] = useState(resetToken ? 'reset' : urlInvite || wantsSignup ? 'register' : 'login');
  const [forgotSent, setForgotSent] = useState(false);
  const [ticket, setTicket] = useState(null); // between the password and the two-step code
  const [f, setF] = useState({ name: '', email: '', password: '', invite_code: urlInvite || '' });
  const [invite, setInvite] = useState(null);
  useEffect(() => {
    const code = parseInviteCode(f.invite_code);
    if (code.length < 8 || mode !== 'register') { setInvite(null); return undefined; }
    const t = setTimeout(() => api(`/invites/${code}`).then(setInvite).catch(() => setInvite(null)), 300);
    return () => clearTimeout(t);
  }, [f.invite_code, mode]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [conn, setConn] = useState({ state: 'checking' });
  const [server, setServer] = useState(getServerUrl());
  const [editServer, setEditServer] = useState(false);

  const check = async () => {
    setConn({ state: 'checking' });
    const hs = await desktop?.hostStatus?.().catch(() => null);
    if (hs?.enabled && !hs.running) { setConn({ state: 'hostError', error: hs.error }); return; }
    const r = await locateServer();
    setConn(r);
    setServer(getServerUrl());
  };
  useEffect(() => { check(); }, []);

  const [hostingHere, setHostingHere] = useState(false);
  useEffect(() => { desktop?.hostStatus?.().then((s) => setHostingHere(!!s?.running)).catch(() => {}); }, [conn.state]);
  /** Undo "Host the team on this computer" and go back to finding the team. */
  const leaveHosting = async () => {
    setConn({ state: 'checking' });
    try { await desktop.disableHost(); } catch { /* ignore */ }
    setServerUrl(null);
    try { localStorage.removeItem('qc.team_id'); } catch { /* ignore */ }
    setHostingHere(false);
    setMode('login');
    await check();
  };
  const host = async () => {
    setConn({ state: 'starting' });
    try {
      await desktop.enableHost();
      setServerUrl('http://localhost:4300');
      await check();
    } catch (e) { setConn({ state: 'none', error: e.message }); }
  };

  const submit = async (e) => {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'forgot') { await api('/auth/forgot', { method: 'POST', body: { email: f.email } }); setForgotSent(true); return; }
      if (mode === 'reset') {
        const r = await api('/auth/reset', { method: 'POST', body: { token: resetToken, password: f.password } });
        try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ }
        if (r.two_factor) { setTicket(r); setMode('code'); return; }
        signedIn(r.token, r.teams);
        return;
      }
      let r;
      if (mode === 'code') {
        r = await api('/auth/2fa', { method: 'POST', body: { ticket: ticket.ticket, code: f.code } });
        if (r.used_recovery_code) setTimeout(() => window.dispatchEvent(new CustomEvent('qc:toast', { detail: 'You used a recovery code. Each one works once: make new ones in Settings → Security if you are running low.' })), 1500);
      } else {
        const body = mode === 'login' ? { email: f.email, password: f.password } : { ...f, invite_code: parseInviteCode(f.invite_code) || undefined };
        try {
          r = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body });
        } catch (e1) {
          // Windows app pointed at another server (an old address, or this computer hosting its own after a
          // reinstall): if the account works on the team's main address, use that instead of "wrong password".
          if (!(mode === 'login' && desktop && BUILT_IN_SERVER && getServerUrl() !== BUILT_IN_SERVER && e1.status === 401)) throw e1;
          const before = getServerUrl();
          setServerUrl(BUILT_IN_SERVER);
          try { r = await api('/auth/login', { method: 'POST', body, retries: 0 }); } catch { setServerUrl(before); throw e1; }
          window.dispatchEvent(new CustomEvent('qc:toast', { detail: `Found your account at ${BUILT_IN_SERVER.replace(/^https?:\/\//, '')}: this app now uses your team's main address.` }));
        }
        // Two-step sign-in is on: ask for the code from the authenticator app
        if (r.two_factor) { setTicket(r); setF((x) => ({ ...x, code: '' })); setMode('code'); return; }
      }
      // Signing in from an invite link: join that team too
      const code = parseInviteCode(f.invite_code);
      if ((mode === 'login' || mode === 'code') && code.length >= 8) {
        try {
          setToken(r.token);
          const j = await api('/teams/join', { method: 'POST', body: { code } });
          r.teams = j.teams; r.joined = j.team.id;
        } catch { /* invite no longer valid: just sign in */ }
      }
      if (r.joined) { try { history.replaceState(null, '', location.pathname.replace(/\/join\/[0-9a-f]+/i, '/')); } catch { /* ignore */ } }
      signedIn(r.token, r.teams, r.joined);
      if (r.verify_email) window.dispatchEvent(new CustomEvent('qc:verify-email', { detail: { email_hint: r.email_hint, fresh: true } }));
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const health = conn.health;
  const canHost = !!desktop?.enableHost && !STORE_BUILD && !health?.cloud;

  const manual = editServer ? (
    <div style={{ display: 'flex', gap: 8 }}>
      <input className="input sm" style={{ flex: 1 }} value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.20:4300" />
      <button type="button" className="btn sm" onClick={() => { setServerUrl(server); setEditServer(false); check(); }}>Connect</button>
    </div>
  ) : null;

  let body;
  if (conn.state === 'checking' || conn.state === 'starting') {
    body = (
      <div className="auth-card">
        <div className="finding"><span className="radar" /><b>{conn.state === 'starting' ? 'Starting the team server on this computer…' : 'Looking for your team…'}</b><span className="hint">{conn.state === 'starting' ? 'If Windows asks, choose “Allow” so colleagues can connect.' : 'Checking the office network for Agram.'}</span></div>
      </div>
    );
  } else if (conn.state === 'hostError') {
    body = (
      <div className="auth-card">
        <h2>The team server didn't start</h2>
        <p className="error-text" style={{ margin: 0 }}>{conn.error || 'Something stopped the team server on this computer from starting.'}</p>
        <button className="btn primary" style={{ justifyContent: 'center', padding: 11 }} onClick={() => desktop.relaunch()}>Restart Agram</button>
        <p className="hint" style={{ margin: 0 }}>Your team's data is safe; it's stored on this computer and nothing was lost.</p>
      </div>
    );
  } else if (conn.state === 'choose') {
    body = (
      <div className="auth-card">
        <h2>Choose your team</h2>
        <p className="hint" style={{ margin: 0 }}>More than one Agram team was found on this network.</p>
        {conn.servers.map((sv) => (
          <button key={sv.team_id} className="server-choice" onClick={() => { setServerUrl(sv.url); check(); }}>
            <b>{sv.team}</b><span className="hint">hosted on {sv.host} · {sv.address}</span><Icon name="chevron" size={14} />
          </button>
        ))}
      </div>
    );
  } else if (conn.state === 'none') {
    body = (
      <div className="auth-card">
        <h2>{canHost ? 'No team found yet' : `Can't reach ${PRODUCT}`}</h2>
        {canHost ? (
          <>
            <p className="hint" style={{ margin: 0 }}>If your team already uses Agram, make sure you're on the office network and the host computer is switched on with Agram open, then search again.</p>
            <button className="btn primary" style={{ justifyContent: 'center', padding: 11 }} onClick={check}><Icon name="search" size={14} /> Search again</button>
            <div className="or"><span>or, if you're setting Agram up for the team</span></div>
            <button className="host-choice" onClick={host}>
              <Icon name="home" size={20} />
              <div><b>Host the team on this computer</b><span>This computer keeps the team's data and colleagues connect to it automatically. Keep it switched on during work hours.</span></div>
            </button>
          </>
        ) : <>
          <p className="hint" style={{ margin: 0 }}>{PRODUCT} at <code>{getServerUrl().replace(/^https?:\/\//, '')}</code> isn't answering. Check your internet connection, then try again.</p>
          <button className="btn primary" style={{ justifyContent: 'center', padding: 11 }} onClick={check}>Try again</button>
        </>}
        {conn.error && <div className="error-text">{conn.error}</div>}
        {manual || <button type="button" className="btn ghost sm" style={{ justifySelf: 'center' }} onClick={() => setEditServer(true)}>Enter the server address manually</button>}
      </div>
    );
  } else {
    body = (
      mode === 'code' ? (
        <form className="auth-card" onSubmit={submit}>
          <h2>Two-step sign-in</h2>
          <p className="hint" style={{ margin: 0 }}>
            {ticket?.email_hint
              ? (ticket.emailed ? <>We emailed a 6-digit code to <b>{ticket.email_hint}</b>. It works for 10 minutes; check spam if you don't see it.</> : <>We couldn't send the email just now. Try “Send a new code”, or use a recovery code.</>)
              : 'Open your authenticator app and enter the 6-digit code for Agram.'}
            {ticket?.methods?.includes('app') && ticket?.email_hint ? ' You can also use your authenticator app.' : ''}
            {' '}Lost access? Enter a recovery code, or ask a team admin to reset your password.
          </p>
          <label className="field">Code<input className="input otp-input" required autoFocus inputMode="text" autoComplete="one-time-code" maxLength={12} value={f.code || ''} onChange={set('code')} placeholder="123 456" /></label>
          {err && <div className="error-text">{err}</div>}
          <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy || !(f.code || '').trim()}>{busy ? 'Checking…' : 'Verify and sign in'}</button>
          {ticket?.email_hint && <button type="button" className="link-btn" style={{ justifySelf: 'center' }} onClick={async () => { setErr(''); try { await api('/auth/2fa/resend', { method: 'POST', body: { ticket: ticket.ticket } }); setTicket({ ...ticket, emailed: true }); setErr(''); window.dispatchEvent(new CustomEvent('qc:toast', { detail: `New code sent to ${ticket.email_hint}` })); } catch (e3) { setErr(e3.message); } }}>Send a new code</button>}
          <div className="auth-switch"><button type="button" onClick={() => { setMode('login'); setErr(''); setTicket(null); }}>Back to sign in</button></div>
        </form>
      ) : mode === 'forgot' || mode === 'reset' ? (
        <form className="auth-card" onSubmit={submit}>
          <h2>{mode === 'reset' ? 'Choose a new password' : 'Forgot your password?'}</h2>
          {mode === 'forgot' && !forgotSent && <p className="hint" style={{ margin: 0 }}>{health?.password_reset ? "Enter your email and we'll send you a link to choose a new one." : "Password reset by email isn't set up on this server. Ask your team admin to set a temporary password for you (People → ⋯ → Reset password)."}</p>}
          {mode === 'forgot' && forgotSent && <div className="invite-preview"><Icon name="inbox" size={22} /><div><b>Check your email</b><span className="hint">If {f.email} has an account, a link is on its way. It works for one hour.</span></div></div>}
          {mode === 'forgot' && health?.password_reset && !forgotSent && <label className="field">Email<input className="input" type="email" required autoFocus value={f.email} onChange={set('email')} autoComplete="email" /></label>}
          {mode === 'reset' && <label className="field">New password<input className="input" type="password" required minLength={8} autoFocus value={f.password} onChange={set('password')} autoComplete="new-password" placeholder="At least 8 characters" /></label>}
          {err && <div className="error-text">{err}</div>}
          {(mode === 'reset' || (health?.password_reset && !forgotSent)) && <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy}>{busy ? 'Please wait…' : mode === 'reset' ? 'Save and sign in' : 'Send reset link'}</button>}
          <div className="auth-switch"><button type="button" onClick={() => { setMode('login'); setForgotSent(false); setErr(''); try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }}>Back to sign in</button></div>
        </form>
      ) : (
      <form className="auth-card" onSubmit={submit}>
        <h2>{mode === 'login' ? 'Welcome back' : invite ? `Join ${invite.name}` : 'Create your account'}</h2>
        {invite && mode === 'register' && (
          <div className="invite-preview"><TeamMark team={invite} size={44} /><div><b>{invite.name}</b><span className="hint">invited you · {invite.members} {invite.members === 1 ? 'person' : 'people'}</span></div></div>
        )}
        {hostingHere && mode === 'login' && (
          <div className="host-here-note" role="note">
            <b>This computer is running its own {PRODUCT} team server</b>
            <span className="hint">You're signing in to the team kept on this computer. If your account is on your team's usual address (the one you use on the web), stop hosting here and {PRODUCT} will find it.</span>
            <button type="button" className="btn sm" onClick={leaveHosting}>Stop hosting on this computer</button>
          </div>
        )}
        <p className="hint" style={{ margin: 0 }}>
          {mode === 'login' ? `Sign in with your ${PRODUCT} account. One account works for every team you're in.` : invite ? 'Create your account and you\'re straight in.' : 'Free to start. After this you can create a team for your company or group, or join one.'}
        </p>
        {mode === 'register' && <label className="field">Full name<input className="input" required value={f.name} onChange={set('name')} autoComplete="name" /></label>}
        <label className="field">Email<input className="input" type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label className="field">Password<input className="input" type="password" required minLength={mode === 'register' ? 8 : undefined} value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
        {mode === 'login' && <button type="button" className="link-btn" onClick={() => { setMode('forgot'); setErr(''); }}>Forgot password?</button>}
        {mode === 'register' && !urlInvite && <label className="field">Invite link or code <span className="hint" style={{ fontWeight: 500 }}>(optional)</span><input className="input" value={f.invite_code} onChange={set('invite_code')} placeholder="If someone invited you, paste it here" /></label>}
        {err && <div className="error-text">{err}</div>}
        <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : invite ? `Create account & join` : 'Create account'}</button>
        {mode === 'register' && <span className="hint" style={{ textAlign: 'center', fontSize: 12 }}>By creating an account you agree to the <a href={`${getServerUrl()}/terms.html`} target="_blank" rel="noreferrer">Terms</a> and <a href={`${getServerUrl()}/privacy.html`} target="_blank" rel="noreferrer">Privacy policy</a>.</span>}
        <div className="auth-switch">
          {mode === 'login' ? <>New here? <button type="button" onClick={() => setMode('register')}>Create an account</button></> : <>Already have an account? <button type="button" onClick={() => setMode('login')}>Sign in</button></>}
        </div>
        {/* Which server this is: only useful in the Windows app (on the website, the server is the page itself) */}
        {manual || (!health?.cloud && desktop && (
          <div className="server-line">
            <i className="dot" style={{ borderRadius: '50%', background: 'var(--teal)' }} />
            <span>{health.team || 'Server'}</span>
            <code title={getServerUrl()}>{getServerUrl().replace(/^https?:\/\//, '')}</code>
            <button type="button" className="btn ghost sm" onClick={() => setEditServer(true)}>Change</button>
          </div>
        ))}
        {health?.cloud && desktop && !manual && <button type="button" className="btn ghost sm" style={{ justifySelf: 'center', opacity: 0.7 }} onClick={() => setEditServer(true)}>Use a self-hosted server</button>}
      </form>
      )
    );
  }

  const brand = invite?.brand;
  return (
    <main className="auth">
      <div className="auth-art">
        <AmbientFilm />
        <div className="auth-brand">
          {invite ? <TeamMark team={invite} size={40} /> : <img src="./logo.png" alt="" className="auth-logo" />}
          <div>{invite ? <><b>{invite.name}</b><small>{brand?.tagline || appName(brand)}</small></> : <Wordmark />}</div>
        </div>
        <div className="auth-intro">
          <h1>A shared desk<br /><em>for your team.</em></h1>
          <p>Plan tasks, talk with your team and keep decisions in one workspace.</p>
        </div>
        <img className="auth-board" src="./site/img/board.webp?v=2180" alt="" />
      </div>
      <div className="auth-form">
        <div className="auth-arrival">
          <header className="auth-tools">
            <span className="auth-mobile-brand"><strong>{invite?.name || PRODUCT}</strong></span>
            <div className="auth-language">
              <svg className="auth-language-globe" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <circle cx="12" cy="12" r="9" /><ellipse cx="12" cy="12" rx="4" ry="9" /><path d="M3 12h18" />
              </svg>
              <select className="input sm" value={getLang()} onChange={(e) => setLang(e.target.value)} aria-label="Language" data-no-tr>{Object.entries(languages).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
              <span className="auth-language-chevron" aria-hidden="true" />
            </div>
          </header>
          <div className="auth-orbit">
            <div className="auth-orbit-mark" aria-hidden="true">
              <svg viewBox="0 0 320 120" preserveAspectRatio="xMidYMid meet" width="320" height="120">
                <ellipse className="auth-orbit-track" cx="160" cy="60" rx="145" ry="36" transform="rotate(-13 160 60)" />
                <ellipse className="auth-orbit-track auth-orbit-track-dashed" cx="160" cy="60" rx="120" ry="47" transform="rotate(12 160 60)" />
                <circle cx="43" cy="85" r="3" fill="#42d9ff" />
                <circle cx="260" cy="88" r="2.5" fill="#a992ff" />
                <path d="M251 15v12m-6-6h12M70 25v8m-4-4h8" stroke="#badbff" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              {invite ? <TeamMark team={invite} size={62} /> : <img src="./logo.png" alt="" width="76" height="76" fetchPriority="high" />}
            </div>
            <p>Your team, in focus.</p>
          </div>
        </div>
        {body}
        <footer className="auth-foot">
          <a href={`${getServerUrl()}/privacy.html`} target="_blank" rel="noreferrer">Privacy</a>
          <a href={`${getServerUrl()}/terms.html`} target="_blank" rel="noreferrer">Terms</a>
        </footer>
      </div>
    </main>
  );
}
