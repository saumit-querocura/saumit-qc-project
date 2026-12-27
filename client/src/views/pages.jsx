import Integrations from '../components/Integrations.jsx';
import FoldlingDock from '../components/FoldlingDock.jsx';
import OrbitBuddy from '../components/OrbitBuddy.jsx';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, desktop, getServerUrl, setToken } from '../api.js';
import { isNativeAndroid } from '../android-notifications.js';
import { clockText, timeAgo, todayStr } from '../lib.js';
import { Avatar, Icon, Modal, MoreMenu, Swatches } from '../components/ui.jsx';
import { BackupSettings, NotificationSettings, UpdateSettings } from '../components/reliability.jsx';
import ImportCsv from '../components/ImportCsv.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import { InviteModal, APP_VERSION } from '../components/Launch.jsx';
import { RINGTONES, previewRingtone, ringVolume, ringtone, setRingVolume, setRingtone } from '../ringtones.js';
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
import { LanguageButton } from '../components/LanguagePicker.jsx';
import { TypingSettings } from '../components/ScriptTyping.jsx';
import { ACCENTS } from '../accents.js';
import { ACHIEVEMENTS, personalStats, setSound, soundOn, unlockedIds, chime } from '../achievements.js';
import { SettingsPlans } from './Plans.jsx';
import './settings-page.css';
import './inbox.css';
import Art3d from '../components/Art3d.jsx';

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
  if (/^shared-admin:[1-9]\d*$/.test(n.link || '')) return { label:'Review request',route:{view:'shared',tab:'admin'} };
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
        <div><strong>{unread === 0 ? 'You’re caught up' : `${unread} unread ${unread === 1 ? 'update' : 'updates'}`}</strong></div>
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
      <Art3d name="inbox" className="orbit-buddy-fallback" />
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
  const { userList, taskList, online, setRoute, isAdmin, updateUser, deleteUser, me, api: callApi, toast, team, startChat, callsOn } = useStore();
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
        <p className="muted" style={{ margin: 0 }}>{userList.filter((u) => u.active).length} {userList.filter((u) => u.active).length === 1 ? 'person in' : 'people in'} {team.name} · {online.length} online now</p>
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
                {callsOn !== false && u.active && u.id !== me.id && <button className="btn sm" title={`Call ${u.name}`} onClick={() => startCall({ to: [u.id], video: false })}><Icon name="phone" size={13} /></button>}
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

/** Settings → Sounds & alarms: the ringtone for task alarms and reminders, and how loud it is. */
function RingtoneSettings() {
  const { testAlarm } = useStore();
  const [tone, setTone] = useState(ringtone);
  const [vol, setVol] = useState(ringVolume);
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Alarm ringtone</h2><span className="hint">Plays when a task alarm or reminder goes off</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
        <div className="ringtone-grid" role="radiogroup" aria-label="Alarm ringtone">
          {RINGTONES.map((r) => (
            <button key={r.id} type="button" role="radio" aria-checked={tone === r.id} className={`ringtone ${tone === r.id ? 'on' : ''}`}
              onClick={() => { setTone(r.id); setRingtone(r.id); previewRingtone(r.id, vol); }}>
              <span className="ringtone-play" aria-hidden="true"><Icon name="play" size={13} /></span>
              <span><b>{r.name}</b><small>{r.hint}</small></span>
            </button>
          ))}
        </div>
        <label className="field ringtone-volume">Volume
          <input type="range" min="0.1" max="1" step="0.05" value={vol} aria-label="Alarm volume"
            onChange={(e) => { const v = Number(e.target.value); setVol(v); setRingVolume(v); }}
            onPointerUp={() => previewRingtone(tone, vol)} onKeyUp={(e) => ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key) && previewRingtone(tone, vol)} />
        </label>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={testAlarm}><Icon name="clock" size={15} /> Try alarm</button>
          <span className="hint">Click a ringtone to hear it, or try a full-screen alarm. Your choice is kept on this device.</span>
        </div>
      </div>
    </section>
  );
}

/** Settings → About Agram */
function AboutAgram() {
  const { me } = useStore();
  const web = desktop ? `${getServerUrl()}` : '';
  return (
    <section className="panel about-agram">
      <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
        <div className="about-mark"><img src="./logo.png" alt="" width="44" height="44" /><div><b>Agram</b><span className="hint">Version {APP_VERSION} · A product of QueroCura</span></div></div>
        <p style={{ margin: 0 }}>Agram is where your team hands out work, talks it through and keeps what was decided, in one app.</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" onClick={() => { try { localStorage.setItem(`qc.seenVersion.${me.id}`, '1.5.0'); } catch { /* ignore */ } location.reload(); }}><Icon name="sparkle" size={14} /> See what’s new</button>
          <button className="btn" onClick={() => { try { localStorage.removeItem(`qc.welcome-questions.${me.id}`); } catch { /* ignore */ } location.reload(); }}><Icon name="user" size={14} /> Set my preferences again</button>
          <a className="btn" href={`${web}/home.html`} target="_blank" rel="noopener noreferrer"><Icon name="external" size={14} /> Agram website</a>
          <a className="btn ghost" href={`${web}/privacy.html`} target="_blank" rel="noopener noreferrer">Privacy policy</a>
          <a className="btn ghost" href={`${web}/terms.html`} target="_blank" rel="noopener noreferrer">Terms of service</a>
        </div>
      </div>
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
  const { me, team, isAdmin, canManage, updateMe, updateTeam, labelList, deleteLabel, createLabel, toast, signOut, templateList, deleteTemplate, setRoute, workspacePlan, callsOn, route } = useStore();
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
  // One topic per tab, chosen from the menu on the left (remembered on this device)
  const TABS = [
    ['You', [
      ['profile', 'Profile', 'user', 'Your name, photo and job title.'],
      ['appearance', 'Appearance', 'sun', 'Light or dark, accent colour and language.'],
      ['typing', 'Typing & keyboard', 'chat', 'Keyboard language, typing in English letters and word suggestions.'],
      ['sounds', 'Sounds & alarms', 'bell', 'Alarm ringtone, reminder sounds and volume.'],
      ['notifications', 'Notifications', 'inbox', 'What reaches your phone and computer, and when.'],
      ['ease', 'Accessibility', 'expand', 'Text size, contrast, motion and a simpler layout.'],
    ]],
    [workspaceTitle, [
      ['plans', 'Plans & access', 'tag', 'Your personal plan and the plan for this workspace.'],
      ...(enterpriseSetup ? [['enterprise', 'Enterprise setup', 'team', 'Draft how your organisation will work in Agram.', 'Enterprise onboarding']] : []),
      ...(personalSpace ? [] : [['team', 'Members & roles', 'team', 'Who is in the workspace and what they can do.']]),
      ...(isAdmin && !personalSpace ? [['invite', 'Invite people', 'link', 'Invite link, invite message and the morning brief.']] : []),
      ...(isAdmin && !personalSpace ? [['branding', 'Branding', 'sparkle', 'Your logo, colours, font and app name.']] : []),
      ['labels', 'Labels & templates', 'tag', 'Labels for tasks, and saved task templates.'],
      ...(canManage ? [['workflow', 'Task workflow', 'board', 'Statuses, starter projects and how tasks move.']] : []),
      ...(isAdmin ? [['calendar', 'Calendar & holidays', 'calendar', 'Working days and your holiday list.']] : []),
      ['integrations', 'Integrations & AI', 'sparkle', 'Connect AI assistants, other apps, webhooks and your calendar.'],
      ['email', 'Email', 'inbox', 'Emails Agram sends you.'],
      ...(callsOn !== false ? [['calls', 'Calls', 'phone', 'Call relay and today’s call time.']] : []),
    ]],
    ['Account', [
      ['password', 'Password & sign-in', 'lock', 'Change your password, or sign out everywhere else.'],
      ['security', 'Security', 'lock', 'Two-step sign-in, signed-in devices and security alerts.', 'Account security'],
      ['data', 'Data & devices', 'download', 'Exports, imports, updates and your account.'],
      ['about', 'About Agram', 'help', 'Version, what’s new and legal pages.'],
    ]],
  ];
  const allTabs = TABS.flatMap(([, list]) => list);
  const [tab, setTabState] = useState(() => { if (route?.tab && allTabs.some(([id]) => id === route.tab)) return route.tab; try { const t = localStorage.getItem('qc.settings.tab'); return allTabs.some(([id]) => id === t) ? t : 'profile'; } catch { return 'profile'; } });
  // Other screens can open a tab directly: setRoute({ view: 'settings', tab: 'branding' })
  useEffect(() => { if (route?.tab && allTabs.some(([id]) => id === route.tab)) { setTabState(route.tab); remember(route.tab); } }, [route?.tab]); // eslint-disable-line react-hooks/exhaustive-deps
  const remember = (id) => { try { localStorage.setItem('qc.settings.tab', id); } catch { /* ignore */ } };
  // A chosen tab moves keyboard and screen-reader focus to its heading (also when it's already open)
  const setTab = (id) => { setTabState(id); remember(id); setRoute({ view: 'settings', tab: id }); requestAnimationFrame(() => requestAnimationFrame(() => document.getElementById(`settings-tab-${id}`)?.focus({ preventScroll: true }))); };
  const active = allTabs.find(([id]) => id === tab) || allTabs[0];
  // Opened without a topic (or with one this person doesn't have): the address names the one on screen
  useEffect(() => { if (route.view === 'settings' && !allTabs.some(([id]) => id === route.tab)) setRoute({ view: 'settings', tab: active[0] }, 'replace'); }, [route, active[0]]); // eslint-disable-line react-hooks/exhaustive-deps
  const is = (id) => active[0] === id;

  return (
    <div className="content settings-page">
      <div className="settings-layout tabbed">
        <nav className="settings-index" aria-label="Settings sections">
          {TABS.map(([caption, list]) => <div className="settings-index-group" key={caption}>
            <span className="settings-index-caption">{caption}</span>
            {list.map(([id, label, icon]) => <button type="button" key={id} className={active[0] === id ? 'on' : ''} aria-current={active[0] === id ? 'page' : undefined} onClick={() => setTab(id)}>
              <Icon name={icon} size={16} /><span>{label}</span>
            </button>)}
          </div>)}
        </nav>
        <div className="settings-grid" key={active[0]}>
        <SettingsGroup id={`tab-${active[0]}`} title={active[4] || active[1]} icon={active[2]} description={active[3]}>
        {is('plans') && <SettingsPlans />}
        {is('integrations') && <Integrations />}
        {is('enterprise') && <EnterpriseBlueprint key={me.id + ':' + team.id} teamId={team.id} workspaceName={team.name} />}
        {is('profile') && <>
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
        </>}
        {is('appearance') && <>
        <section className="panel">
          <div className="panel-h"><h2 className="h3">Theme, colour and language</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 14 }}>
            <div className="seg" role="group" aria-label="Color mode" style={{ justifySelf: 'start' }}>
              {[['light', 'Light', 'sun'], ['dark', 'Dark', 'moon'], ['system', 'System', 'settings']].map(([k, l, i]) => (
                <button key={k} className={theme === k ? 'on' : ''} aria-pressed={theme === k} onClick={() => setTheme(k)}><Icon name={i} size={13} />{l}</button>
              ))}
            </div>
            <p className="hint" style={{ margin: 0 }}>Light is the default. Your choice is saved to your account.</p>
            <div className="field" style={{ justifySelf: 'stretch' }}>Language
              <LanguageButton variant="field" />
            </div>
            <div className="appearance-look">
              <div><b>{personalSpace ? 'Workspace colours' : 'Workspace look'}</b><span className="hint">{brandPreset(team.brand)?.name || 'Custom'}{!personalSpace && ' · Set by team admins'}</span></div>
              {isAdmin && !personalSpace && workspacePlan?.capabilities?.workspace_branding !== false && <button type="button" className="btn sm" onClick={() => setTab('branding')}>Change workspace look</button>}
            </div>
            {!hasTeamPalette(team.brand) && <div className="field">Personal accent
              <div className="accent-row">
                {ACCENTS.map(([k, c, l]) => (
                  <button key={k} className={`accent-chip ${accent === k ? 'on' : ''}`} style={{ '--c': c }} onClick={() => setAccent(k)} aria-pressed={accent === k}><i />{l}</button>
                ))}
              </div>
            </div>}
          </div>
        </section>
        </>}
        {is('typing') && <section className="panel">
          <div className="panel-h"><h2 className="h3">Typing in other languages</h2></div>
          <div className="panel-b"><TypingSettings /></div>
        </section>}
        {is('sounds') && <>
        <RingtoneSettings />
        <section className="panel">
          <div className="panel-h"><h2 className="h3">Other sounds</h2></div>
          <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
            <label className="toggle-row"><input type="checkbox" defaultChecked={soundOn()} onChange={(e) => { setSound(e.target.checked); if (e.target.checked) chime(); }} /> Play a soft sound when I finish a task</label>
          </div>
        </section>
        </>}
        {is('notifications') && <NotificationSettings />}
        {is('notifications') && isAdmin && personalSpace && <section className="panel"><div className="panel-b"><DigestSettings solo /></div></section>}
        {is('ease') && <div id="settings-preferences" tabIndex={-1}><EaseSettings /></div>}
        {is('team') && <TeamSettings />}
        {is('invite') && <>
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
        </>}
        {is('branding') && <>
        {isAdmin && team.kind !== 'personal' && (workspacePlan?.capabilities?.workspace_branding === false
          ? <section className="panel"><div className="panel-h"><h2 className="h3">Workspace branding</h2></div><div className="panel-b">
              <p className="hint">Editing your team’s logo and palette is part of Teams Pro, Business and Enterprise. Existing branding is preserved.</p>
              <button className="btn sm" onClick={() => setRoute({ view:'plans' })}>See branding in plans</button>
            </div></section>
          : <BrandingSettings />)}
        </>}
        {is('labels') && <>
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
        </>}
        {is('workflow') && <><TaskWorkflowSettings /><StarterSettings /></>}
        {is('calendar') && <CalendarSettings />}
        {is('email') && <EmailSettings />}
        {is('calls') && <CallSettings />}
        {is('password') && <>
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
        </>}
        {is('security') && <><div id="settings-security" tabIndex={-1}><SecuritySettings /></div>{isAdmin && <TeamSecurity />}</>}
        {is('data') && <>
        <MyData />
        <UpdateSettings />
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
        </>}
        {is('about') && <AboutAgram />}
        </SettingsGroup>
        </div>
      </div>
    </div>
  );
}

function DigestSettings({ solo = false }) {
  const { api: callApi, toast } = useStore();
  const [cfg, setCfg] = useState(null);
  useEffect(() => { callApi('/digest/settings').then(setCfg).catch(() => {}); }, [callApi]);
  if (!cfg) return null;
  const save = (patch) => callApi('/digest/settings', { method: 'PATCH', body: patch }).then((c) => { setCfg(c); toast('Morning brief settings saved', 'success'); }).catch(() => {});
  return (
    <div className="field">
      Morning brief
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', fontWeight: 500 }}>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={cfg.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> {solo ? 'Send me a morning brief' : 'Send every member a morning brief'}</label>
        <select className="select sm" value={cfg.hour} disabled={!cfg.enabled} onChange={(e) => save({ hour: Number(e.target.value) })} aria-label="Brief time">
          {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{clockText(`${h}:00`)}</option>)}
        </select>
        <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={cfg.weekdays_only} disabled={!cfg.enabled} onChange={(e) => save({ weekdays_only: e.target.checked })} /> Weekdays only</label>
      </div>
      <span className="hint">A short notification with each person's plan, due and overdue work, and blockers. It's generated on the team server, using the server's time zone.</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
/** Checks that the Agram server answers. */
export async function locateServer() {
  try {
    const h = await api('/health', { retries: 0 });
    if (h.app === 'x-factor' || h.ok) {
      try { localStorage.setItem('qc.team_id', h.team_id || ''); } catch { /* ignore */ }
      return { state: 'ok', health: h };
    }
  } catch { /* not answering */ }
  return { state: 'none' };
}

// A password box with a show/hide toggle (the toggle sits outside the label's text, so "Password" stays the field's name)
function PasswordField({ label = 'Password', value, onChange, autoComplete, minLength, autoFocus, placeholder }) {
  const [shown, setShown] = useState(false);
  return (
    <label className="field">{label}
      <span className="auth-secret">
        <input className="input" type={shown ? 'text' : 'password'} required minLength={minLength} autoFocus={autoFocus} value={value} onChange={onChange} autoComplete={autoComplete} placeholder={placeholder} />
        <button type="button" className="auth-reveal" aria-label={shown ? 'Hide password' : 'Show password'} aria-pressed={shown} onClick={() => setShown((v) => !v)}>
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{shown && <path d="M4 4l16 16" />}
          </svg>
        </button>
      </span>
    </label>
  );
}

const googleMark = <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="#4285F4" d="M21.35 12.22c0-.7-.06-1.36-.18-2H12v3.79h5.24a4.48 4.48 0 0 1-1.95 2.94v2.44h3.15c1.84-1.69 2.91-4.18 2.91-7.17Z"/><path fill="#34A853" d="M12 21.75c2.63 0 4.83-.87 6.44-2.36l-3.15-2.44c-.87.59-1.98.94-3.29.94-2.53 0-4.68-1.71-5.45-4.01H3.3v2.52a9.75 9.75 0 0 0 8.7 5.35Z"/><path fill="#FBBC05" d="M6.55 13.88a5.86 5.86 0 0 1 0-3.76V7.6H3.3a9.75 9.75 0 0 0 0 8.8l3.25-2.52Z"/><path fill="#EA4335" d="M12 6.11c1.43 0 2.7.49 3.72 1.46l2.79-2.79A9.3 9.3 0 0 0 12 2.25 9.75 9.75 0 0 0 3.3 7.6l3.25 2.52C7.32 7.82 9.47 6.11 12 6.11Z"/></svg>;

export function Login() {
  const { signedIn } = useStore();
  const urlInvite = inviteFromUrl();
  const resetToken = (() => { try { return new URLSearchParams(location.search).get('reset'); } catch { return null; } })();
  const wantsSignup = (() => { try { return new URLSearchParams(location.search).has('signup'); } catch { return false; } })(); // from the website's "Start your team"
  const [mode, setMode] = useState(resetToken ? 'reset' : urlInvite || wantsSignup ? 'register' : 'login');
  // Which website page and button led here ("solutions/team-chat-app:hero"), counted once the account exists
  const via = (() => {
    try {
      const v = new URLSearchParams(location.search).get('via');
      if (v) sessionStorage.setItem('qc.via', v.slice(0, 90));
      return v || sessionStorage.getItem('qc.via') || undefined;
    } catch { return undefined; }
  })();
  const [forgotSent, setForgotSent] = useState(false);
  const [ticket, setTicket] = useState(null); // between the password and the two-step code
  const [f, setF] = useState({ name: '', email: '', password: '', invite_code: urlInvite || '' });
  const [invite, setInvite] = useState(null);
  const [showInvite, setShowInvite] = useState(false); // most people have no code: keep the form short
  useEffect(() => {
    const code = parseInviteCode(f.invite_code);
    if (code.length < 8 || mode !== 'register') { setInvite(null); return undefined; }
    const t = setTimeout(() => api(`/invites/${code}`).then(setInvite).catch(() => setInvite(null)), 300);
    return () => clearTimeout(t);
  }, [f.invite_code, mode]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [conn, setConn] = useState({ state: 'checking' });
  const googleCompleteStarted = useRef(false);
  // Google in the Android and Windows apps: it opens in the browser, which then shows a code to type here.
  // Kept for a few minutes, because a phone may close the app while the browser is in front.
  const installedApp = !!desktop || isNativeAndroid();
  const [googleApp, setGoogleApp] = useState(() => {
    if (!installedApp || resetToken) return null;
    try { const g = JSON.parse(localStorage.getItem('qc.google-app')); return g?.handoff && Date.now() - g.at < 600000 ? g : null; } catch { return null; }
  });
  const keepGoogleApp = (g) => {
    setGoogleApp(g);
    try { if (g) localStorage.setItem('qc.google-app', JSON.stringify(g)); else localStorage.removeItem('qc.google-app'); } catch { /* ignore */ }
  };
  useEffect(() => { if (googleApp) setMode('google'); }, []);
  const startGoogleApp = async (from) => {
    setErr('');
    setBusy(true);
    try {
      const r = await api('/auth/google/app/start', { method: 'POST', body: { invite: parseInviteCode(f.invite_code) || undefined, from } });
      keepGoogleApp({ handoff: r.handoff, at: Date.now(), from });
      setF((x) => ({ ...x, code: '' }));
      setMode('google');
      if (desktop) window.open(r.url, '_blank'); else window.location.href = r.url; // both apps hand outside addresses to the browser
    } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const error = q.get('google_error');
    if (error) setErr(error);
    if (q.get('google') !== '1' || googleCompleteStarted.current) return;
    googleCompleteStarted.current = true;
    setBusy(true);
    api('/auth/google/complete', { method: 'POST' }).then((r) => {
      if (r.two_factor) { setTicket(r); setMode('code'); return; }
      signedIn(r.token, r.teams, r.joined);
    }).catch((e) => setErr(e.message)).finally(() => setBusy(false));
    history.replaceState(null, '', location.pathname);
  }, []);

  const check = async () => {
    setConn({ state: 'checking' });
    setConn(await locateServer());
  };
  useEffect(() => { check(); }, []);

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
      if (mode === 'google') {
        let g;
        try { g = await api('/auth/google/app/complete', { method: 'POST', body: { handoff: googleApp?.handoff, code: f.code } }); } catch (e3) {
          if (e3.status === 410) { keepGoogleApp(null); setMode(googleApp?.from || 'login'); }
          throw e3;
        }
        keepGoogleApp(null);
        if (g.two_factor) { setTicket(g); setF((x) => ({ ...x, code: '' })); setMode('code'); return; }
        signedIn(g.token, g.teams, g.joined);
        return;
      }
      let r;
      if (mode === 'code') {
        r = await api('/auth/2fa', { method: 'POST', body: { ticket: ticket.ticket, code: f.code } });
        if (r.used_recovery_code) setTimeout(() => window.dispatchEvent(new CustomEvent('qc:toast', { detail: 'You used a recovery code. Each one works once: make new ones in Settings → Security if you are running low.' })), 1500);
      } else {
        const body = mode === 'login' ? { email: f.email, password: f.password } : { ...f, invite_code: parseInviteCode(f.invite_code) || undefined, via };
        r = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body });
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
    } catch (e2) {
      setErr(e2.message);
      // No account with this email: straight to sign-up, with what they typed (and any invite) kept
      if (mode === 'login' && e2.data?.reason === 'no_account') setMode('register');
    } finally { setBusy(false); }
  };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const health = conn.health;
  const googleReady = (mode === 'login' || mode === 'register') && health?.google_sign_in && (!installedApp || health?.google_app_sign_in);

  let body;
  if (conn.state === 'checking') {
    body = (
      <div className="auth-card">
        <div className="finding"><span className="radar" /><b>Connecting to {PRODUCT}…</b></div>
      </div>
    );
  } else if (conn.state === 'none') {
    body = (
      <div className="auth-card">
        <h2>Can't reach {PRODUCT}</h2>
        <p className="hint" style={{ margin: 0 }}>{PRODUCT} at <code>{getServerUrl().replace(/^https?:\/\//, '')}</code> isn't answering. Check your internet connection, then try again.</p>
        <button className="btn primary" style={{ justifyContent: 'center', padding: 11 }} onClick={check}>Try again</button>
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
      ) : mode === 'google' ? (
        <form className="auth-card" onSubmit={submit}>
          <h2>Finish in your browser</h2>
          <p className="hint" style={{ margin: 0 }}>Choose your Google account in the browser that just opened. It then shows a 6-digit code: type it here.</p>
          <label className="field">Code<input className="input otp-input" required inputMode="numeric" autoComplete="one-time-code" maxLength={7} value={f.code || ''} onChange={set('code')} placeholder="123 456" /></label>
          {err && <div className="error-text" role="alert">{err}</div>}
          <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy || (f.code || '').replace(/\D/g, '').length !== 6}>{busy ? 'Checking…' : 'Sign in'}</button>
          <button type="button" className="link-btn" style={{ justifySelf: 'center' }} disabled={busy} onClick={() => startGoogleApp(googleApp?.from)}>Open Google again</button>
          <div className="auth-switch"><button type="button" onClick={() => { const back = googleApp?.from || 'login'; keepGoogleApp(null); setErr(''); setMode(back); }}>Use email instead</button></div>
        </form>
      ) : mode === 'forgot' || mode === 'reset' ? (
        <form className="auth-card" onSubmit={submit}>
          <h2>{mode === 'reset' ? 'Choose a new password' : 'Forgot your password?'}</h2>
          {mode === 'forgot' && !forgotSent && <p className="hint" style={{ margin: 0 }}>{health?.password_reset ? "Enter your email and we'll send you a link to choose a new one." : "Password reset by email isn't set up on this server. Ask your team admin to set a temporary password for you (People → ⋯ → Reset password)."}</p>}
          {mode === 'forgot' && forgotSent && <div className="invite-preview"><Icon name="inbox" size={22} /><div><b>Check your email</b><span className="hint">If {f.email} has an account, a link is on its way. It works for one hour.</span></div></div>}
          {mode === 'forgot' && health?.password_reset && !forgotSent && <label className="field">Email<input className="input" type="email" required autoFocus value={f.email} onChange={set('email')} autoComplete="email" /></label>}
          {mode === 'reset' && <PasswordField label="New password" minLength={8} autoFocus value={f.password} onChange={set('password')} autoComplete="new-password" placeholder="At least 8 characters" />}
          {err && <div className="error-text">{err}</div>}
          {(mode === 'reset' || (health?.password_reset && !forgotSent)) && <button className="btn primary" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy}>{busy ? 'Please wait…' : mode === 'reset' ? 'Save and sign in' : 'Send reset link'}</button>}
          <div className="auth-switch"><button type="button" onClick={() => { setMode('login'); setForgotSent(false); setErr(''); try { history.replaceState(null, '', location.pathname); } catch { /* ignore */ } }}>Back to sign in</button></div>
        </form>
      ) : (
      <form className="auth-card auth-main" onSubmit={submit}>
        <span className="auth-card-mark" aria-hidden="true">{invite ? <TeamMark team={invite} size={30} /> : <img src="./logo.png" alt="" width="30" height="30" />}</span>
        <h2>{mode === 'login' ? 'Welcome back' : invite ? `Join ${invite.name}` : 'Create your account'}</h2>
        {invite && mode === 'register' && (
          <div className="invite-preview"><TeamMark team={invite} size={44} /><div><b>{invite.name}</b><span className="hint">invited you · {invite.members} {invite.members === 1 ? 'person' : 'people'}</span></div></div>
        )}
        <p className="hint" style={{ margin: 0 }}>
          {mode === 'login' ? `Sign in with your ${PRODUCT} account. One account works for every team you're in.` : invite ? 'Create your account and you\'re straight in.' : 'Free to start. After this you can create a team for your company or group, or join one.'}
        </p>
        {googleReady && <>
          {installedApp
            ? <button type="button" className="btn auth-google" disabled={busy} onClick={() => startGoogleApp(mode)}>{googleMark}<span>Continue with Google</span></button>
            : <a className="btn auth-google" href={`${getServerUrl()}/api/auth/google/start${parseInviteCode(f.invite_code) ? `?invite=${encodeURIComponent(parseInviteCode(f.invite_code))}${mode === 'login' ? '&from=login' : ''}` : via ? `?via=${encodeURIComponent(via)}` : ''}`}>{googleMark}<span>Continue with Google</span></a>}
          <div className="auth-or" role="separator"><span>or with email</span></div>
        </>}
        {mode === 'register' && <label className="field">Full name<input className="input" required autoFocus={!!err} value={f.name} onChange={set('name')} autoComplete="name" /></label>}
        <label className="field">Email<input className="input" type="email" required value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <PasswordField minLength={mode === 'register' ? 8 : undefined} value={f.password} onChange={set('password')} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
        {mode === 'login' && <button type="button" className="link-btn" onClick={() => { setMode('forgot'); setErr(''); }}>Forgot password?</button>}
        {mode === 'register' && !urlInvite && !showInvite && !f.invite_code && <button type="button" className="link-btn" onClick={() => setShowInvite(true)}>Have an invite link or code?</button>}
        {mode === 'register' && !urlInvite && (showInvite || f.invite_code) && <label className="field"><span>Invite link or code <span className="hint" style={{ fontWeight: 500 }}>(optional)</span></span><input className="input" value={f.invite_code} onChange={set('invite_code')} placeholder="If someone invited you, paste it here" /></label>}
        {err && <div className="error-text">{err}</div>}
        <button className="btn primary auth-go" style={{ justifyContent: 'center', padding: '11px' }} disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : invite ? `Create account & join` : 'Create account'}{!busy && <svg className="auth-go-arrow" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" /></svg>}</button>
        {(mode === 'register' || googleReady) && <span className="hint" style={{ textAlign: 'center', fontSize: 12 }}>{mode === 'login' && <span>No account yet? Continuing with Google creates one. </span>}By creating an account you agree to the <a href={`${getServerUrl()}/terms.html`} target="_blank" rel="noreferrer">Terms</a> and <a href={`${getServerUrl()}/privacy.html`} target="_blank" rel="noreferrer">Privacy policy</a>.</span>}
        <div className="auth-switch">
          {mode === 'login' ? <>New here? <button type="button" onClick={() => { setMode('register'); setErr(''); }}>Create an account</button></> : <>Already have an account? <button type="button" onClick={() => { setMode('login'); setErr(''); }}>Sign in</button></>}
        </div>
      </form>
      )
    );
  }

  const brand = invite?.brand;
  return (
    <main className="auth">
      <div className="auth-art auth-cinema">
        <div className="auth-aurora" aria-hidden="true"><i /><i /><i /><i /></div>
        <div className="auth-grain" aria-hidden="true" />
        <div className="auth-brand">
          {invite ? <TeamMark team={invite} size={40} /> : <img src="./logo.png" alt="" className="auth-logo" />}
          <div>{invite ? <><b>{invite.name}</b><small>{brand?.tagline || appName(brand)}</small></> : <Wordmark />}</div>
        </div>
        <div className="auth-intro">
          <h1>Bring everything<br /><em>into focus.</em></h1>
          <p>One app where your team hands out work, talks it through and keeps what was decided.</p>
          <ul className="auth-points">
            <li><Icon name="checklist" size={18} /><span><b>Hand out work, and see it done</b>Owners, deadlines and reminders that people actually accept.</span><i className="auth-live auth-live-task" aria-hidden="true"><i /><i /></i></li>
            <li><Icon name="chat" size={18} /><span><b>Talk where the work is</b>Team and group chats right beside the tasks.</span><i className="auth-live auth-live-chat" aria-hidden="true"><i /><i /><i /></i></li>
            <li><Icon name="book" size={18} /><span><b>Keep what was decided</b>Notebooks for plans, notes and how-tos.</span><i className="auth-live auth-live-note" aria-hidden="true"><i /><i /><i /></i></li>
          </ul>
        </div>
        <p className="auth-note"><span aria-hidden="true" /> Free during early access · 22 languages · Your data stays private</p>
      </div>
      <div className="auth-form" onPointerMove={(e) => {
        const card = e.currentTarget.querySelector('.auth-card');
        if (!card || e.pointerType !== 'mouse') return;
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${Math.round(e.clientX - r.left)}px`);
        card.style.setProperty('--my', `${Math.round(e.clientY - r.top)}px`);
      }}>
        <div className="auth-sky" aria-hidden="true"><i /><i /><i /></div>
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
