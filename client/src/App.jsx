import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from './store.jsx';
import { useWindowsStats } from './product-stats.js';
import { ProductStatsShortcut } from './components/ProductStats.jsx';
import { api, desktop, getServerUrl } from './api.js';
import { fmtMinutes } from './lib.js';
import { Avatar, Icon, Toasts } from './components/ui.jsx';
import TaskDrawer from './components/TaskDrawer.jsx';
import FocusMode from './components/FocusMode.jsx';
import { ShortcutsSheet } from './components/Guides.jsx';
import { AppTour } from './components/Tour.jsx';
import { VersionBanner, WhatsNew } from './components/Launch.jsx';
import { CommandPalette, ProjectModal, QuickAdd } from './components/overlays.jsx';
import TasksView from './views/TasksView.jsx';
import Dashboard from './views/Dashboard.jsx';
import Home from './views/Home.jsx';
import Delegated from './views/Delegated.jsx';
import MyDay from './views/MyDay.jsx';
import ProjectOverview from './views/ProjectOverview.jsx';
import { ErrorBoundary, HostErrorBanner, OfflineBanner, NotifyPrompt, UpdateBanner } from './components/reliability.jsx';
import { Achievements, Inbox, Login, Settings, Team } from './views/pages.jsx';
import Digest from './views/Digest.jsx';
import Messages from './views/Messages.jsx';
import Files from './views/Files.jsx';
import Notebooks from './views/Notebooks.jsx';
import Events from './views/Events.jsx';
import { NeedsTwoFactor, VerifyEmail } from './components/Security.jsx';
import { CallLayer } from './components/Calls.jsx';
import { ConfirmDeleteHost, confirmDelete } from './components/ConfirmDelete.jsx';
import { inviteFromUrl, TeamGate, TeamSwitcher } from './components/Teams.jsx';
import { HelpCentre, PageTip } from './components/Onboarding.jsx';
import { hasTeamPalette, logoOf, useDark, useTeamBrand } from './brand.js';

function useAccent(branded) {
  const read = () => { try { return localStorage.getItem('qc.accent') || 'teal'; } catch { return 'teal'; } };
  const [accent, setAccentState] = useState(read);
  // A team with its own colours keeps them for everyone; personal accents apply to unbranded teams.
  useEffect(() => { document.documentElement.setAttribute('data-accent', branded ? 'teal' : accent); }, [accent, branded]);
  const setAccent = (a) => { setAccentState(a); try { localStorage.setItem('qc.accent', a); } catch { /* ignore */ } };
  return [accent, setAccent];
}

function useTheme() {
  const read = () => { try { return localStorage.getItem('qc.theme') || 'system'; } catch { return 'system'; } };
  const [theme, setThemeState] = useState(read);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.setAttribute('data-theme', theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme);
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  const setTheme = (t) => { setThemeState(t); try { localStorage.setItem('qc.theme', t); } catch { /* ignore */ } };
  return [theme, setTheme];
}

export default function App() {
  const store = useStore();
  useWindowsStats(store.authed);
  const [theme, setTheme] = useTheme();
  const branded = hasTeamPalette(store.team?.brand);
  const [accent, setAccent] = useAccent(branded);
  useTeamBrand(store.authed && store.teamId && store.loaded ? store.team : null);
  // An invite link opened while already signed in: offer to join that team first.
  // (only when already signed in at load; sign-up and sign-in from an invite link join the team themselves)
  const [joining, setJoining] = useState(() => !!store.authed && !!inviteFromUrl());
  if (!store.authed) return <><Login /><Toasts /><ConfirmDeleteHost /></>;
  if (store.needsVerify) return <><VerifyEmail /><Toasts /></>;
  if (!store.teamId || joining) return <><TeamGate onExit={store.teamId ? () => setJoining(false) : null} /><Toasts /><ConfirmDeleteHost /></>;
  if (store.needs2fa) return <><NeedsTwoFactor /><Toasts /></>;
  if (!store.loaded) return <><Connecting /><Toasts /></>;
  return <Shell theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} />;
}

function Shell({ theme, setTheme, accent, setAccent }) {
  const { route, setRoute, openTaskId, setOpenTaskId, focusTaskId, setFocusTaskId, me, team, users, projects, views, connected } = useStore();
  const [quickAdd, setQuickAdd] = useState(null);
  const [eventDraft, setEventDraft] = useState(null);
  const openEvent = useCallback((text = '') => { setQuickAdd(null); setEventDraft({ text, key: Date.now() }); setRoute({ view: 'events' }); }, [setRoute]);
  const [palette, setPalette] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => { const h = () => setHelp(true); window.addEventListener('qc:help', h); return () => window.removeEventListener('qc:help', h); }, []);
  const [projectModal, setProjectModal] = useState(null);
  const toggleTheme = useCallback(() => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'), [setTheme]);
  const openQuickAdd = useCallback((preset) => setQuickAdd(preset || {}), []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); return; }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || quickAdd || palette || focusTaskId || shortcuts) return;
      if (e.key === 'n' || e.key === 'c') { e.preventDefault(); openQuickAdd(scopePreset(route, me)); }
      if (e.key === 'f' && openTaskId) { e.preventDefault(); setFocusTaskId(openTaskId); }
      if (e.key === '?') { e.preventDefault(); setShortcuts(true); }
      if (e.key === '/') { e.preventDefault(); setPalette(true); }
      if (e.key === 'g') window.__qcG = Date.now();
      else if (window.__qcG && Date.now() - window.__qcG < 1000) {
        const map = { y: 'myday', h: 'home', d: 'dashboard', m: 'my', a: 'all', i: 'inbox', t: 'team', s: 'settings', r: 'digest', e: 'delegated' };
        if (map[e.key]) setRoute({ view: map[e.key] });
        window.__qcG = 0;
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [quickAdd, palette, route, me, openQuickAdd, setRoute, openTaskId, focusTaskId, shortcuts, setFocusTaskId]);

  // Desktop app: clicking a Windows notification opens the task; tray "New task"
  useEffect(() => {
    if (!desktop) return;
    const offs = [
      desktop.onOpenTask?.((id) => setOpenTaskId(Number(id))),
      desktop.onOpenView?.((view) => setRoute({ view })),
      desktop.onNewTask?.(() => openQuickAdd({})),
    ];
    return () => offs.forEach((o) => typeof o === 'function' && o());
  }, [setOpenTaskId, openQuickAdd, setRoute]);

  const scopes = useMemo(() => ({
    all: { key: 'all', filter: (t) => !t.archived_at },
    my: { key: 'my', filter: (t) => !t.archived_at && t.assignee_ids.includes(me.id), hide: ['assignee'] },
    project: (id) => ({ key: `project-${id}`, filter: (t) => !t.archived_at && t.project_id === id, hide: ['project'] }),
    person: (id) => ({ key: `person-${id}`, filter: (t) => !t.archived_at && t.assignee_ids.includes(id), hide: ['assignee'] }),
    saved: (v) => ({ key: `saved-${v.id}`, filter: (t) => !t.archived_at, initial: v.config }),
  }), [me.id]);

  const scope = useMemo(() => {
    if (route.view === 'all' || route.view === 'my') return scopes[route.view];
    if (route.view === 'project') return scopes.project(route.id);
    if (route.view === 'person') return scopes.person(route.id);
    if (route.view === 'saved' && views[route.id]) return scopes.saved(views[route.id]);
    return null;
  }, [route, scopes, views]);

  const header = {
    home: ['', ''],
    dashboard: ['Insights', 'How the team is doing'],
    my: ['My work', 'Everything assigned to you'],
    delegated: ['Delegated', 'Work you assigned to other people'],
    myday: ['My Day', 'Your plan for today'],
    saved: [views[route.id]?.name, views[route.id]?.shared ? 'Shared view' : 'Your saved view'],
    all: ['Team board', 'Every task across the team'],
    inbox: ['Inbox', 'Assignments, mentions and updates'],
    achievements: ['Achievements', 'Your milestones and progress'],
    declined: ['Declined tasks', 'Assignments your team could not take'],
    archived: ['Archived tasks', 'Tasks kept for reference'],
    messages: ['Messages', 'Chats and calls with your team'],
    events: ['Events', 'Plan time together'],
    files: ['Files', 'Every document shared on tasks and in chats'],
    notebooks: route.id ? ['', ''] : ['Notebooks', 'Notes for you, for a few people, or for the whole team'],
    digest: ['Digest', 'Summaries, standups and what needs attention'],
    team: ['People', 'Everyone in this team'],
    settings: ['Settings', ''],
    project: [projects[route.id]?.name, projects[route.id]?.description],
    person: [users[route.id] ? `${users[route.id].name}${route.id === me.id ? ' (you)' : ''}` : '', users[route.id]?.title || 'Assigned tasks'],
  }[route.view] || [''];

  let body;
  const projectTab = route.tab || 'tasks';
  if (route.view === 'project' && projects[route.id] && projectTab === 'overview') body = <ProjectOverview project={projects[route.id]} onQuickAdd={openQuickAdd} />;
  else if (scope) body = <TasksView key={scope.key} scope={scope} defaultView={route.view === 'my' ? 'list' : 'board'} defaultGroup={route.view === 'my' || route.view === 'person' ? 'due' : 'status'} onQuickAdd={(p) => openQuickAdd({ ...scopePreset(route, me), ...p })} />;
  else if (route.view === 'inbox') body = <Inbox />;
  else if (route.view === 'messages') body = <Messages />;
  else if (route.view === 'events') body = <Events draft={eventDraft} onDraftUsed={() => setEventDraft(null)} />;
  else if (route.view === 'files') body = <Files />;
  else if (route.view === 'notebooks') body = <Notebooks />;
  else if (route.view === 'team') body = <Team onQuickAdd={openQuickAdd} />;
  else if (route.view === 'digest') body = <Digest />;
  else if (route.view === 'settings') body = <Settings theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} />;
  else if (route.view === 'dashboard') body = <Dashboard onQuickAdd={openQuickAdd} />;
  else if (route.view === 'achievements') body = <div className="content"><Achievements /></div>;
  else if (route.view === 'declined') body = <TaskCollection kind="declined" />;
  else if (route.view === 'archived') body = <TaskCollection kind="archived" />;
  else if (route.view === 'delegated') body = <Delegated onQuickAdd={openQuickAdd} />;
  else if (route.view === 'myday') body = <MyDay />;
  else body = <Home onQuickAdd={openQuickAdd} />;

  return (
    <div className="app">
      <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
      <Sidebar onNewProject={() => setProjectModal({})} onEditProject={(p) => setProjectModal(p)} toggleTheme={toggleTheme} onNewTask={() => openQuickAdd(scopePreset(route, me))} onNewEvent={() => openEvent()} />
      <main className="main" id="main-content" tabIndex={-1}>
        <header className={`topbar ${route.view === 'home' || (route.view === 'notebooks' && route.id) ? 'bare' : ''} ${route.view === 'notebooks' && route.id ? 'nb-topbar' : ''}`}>
          <div style={{ minWidth: 0 }}>
            {route.view === 'home' && <div className="workspace-location"><span>{team.name}</span><span aria-hidden="true">/</span><b>Home</b></div>}
            {(header[0] || route.view === 'project' || route.view === 'person') && <h1>
              {route.view === 'project' && projects[route.id] && <i className="dot" style={{ background: projects[route.id].color, width: 12, height: 12 }} />}
              {route.view === 'person' && users[route.id] && <Avatar user={users[route.id]} size={28} showPresence />}
              {header[0]}
              {route.view === 'project' && projects[route.id] && (
                <button className="icon-btn" title="Edit project" onClick={() => setProjectModal(projects[route.id])}><Icon name="edit" size={14} /></button>
              )}
              {route.view === 'saved' && views[route.id] && <SavedViewMenu view={views[route.id]} />}
            </h1>}
            {header[1] && <div className="sub">{header[1]}</div>}
          </div>
          {route.view === 'project' && projects[route.id] && (
            <div className="seg page-tabs">
              <button className={projectTab === 'overview' ? 'on' : ''} onClick={() => setRoute({ ...route, tab: 'overview' })}>Overview</button>
              <button className={projectTab === 'tasks' ? 'on' : ''} onClick={() => setRoute({ ...route, tab: 'tasks' })}>Tasks</button>
            </div>
          )}
          <span className="spacer" />
          <TimerPill />
          <button className="search-trigger" aria-label="Search anything" onClick={() => setPalette(true)}><Icon name="search" size={14} /> <span className="st-label">Search anything</span> <span className="kbd">Ctrl K</span></button>
          <button className="icon-btn help-btn" onClick={() => setHelp(true)} title="Help and how-tos"><Icon name="help" size={17} /></button>
          <div className={`conn ${connected ? '' : 'off'}`} title={connected ? 'Live: everyone sees changes instantly' : 'Reconnecting to the team server…'}><i /><span>{connected ? 'Live' : 'Reconnecting'}</span></div>
          <ProductStatsShortcut />
        </header>
        <HostErrorBanner />
        <OfflineBanner />
        <UpdateBanner />
        <VersionBanner />
        <NotifyPrompt />
        <PageTip view={route.view} />
        <ErrorBoundary key={route.view + (route.view === 'notebooks' ? '' : route.id || '')}><div className="view-enter">{body}</div></ErrorBoundary>
      </main>
      {openTaskId && !focusTaskId && <TaskDrawer key={openTaskId} id={openTaskId} onClose={() => setOpenTaskId(null)} />}
      {focusTaskId && <FocusMode key={focusTaskId} id={focusTaskId} onClose={() => setFocusTaskId(null)} />}
      {quickAdd && <QuickAdd preset={quickAdd} onClose={() => setQuickAdd(null)} onEvent={openEvent} />}
      {palette && <CommandPalette onClose={() => setPalette(false)} onQuickAdd={openQuickAdd} toggleTheme={toggleTheme} />}
      {projectModal && <ProjectModal project={projectModal.id ? projectModal : null} onClose={() => setProjectModal(null)} />}
      {shortcuts && <ShortcutsSheet onClose={() => setShortcuts(false)} />}
      {help && <HelpCentre onClose={() => setHelp(false)} onShortcuts={() => { setHelp(false); setShortcuts(true); }} onTour={() => { setHelp(false); window.dispatchEvent(new Event('qc:tour')); }} />}
      <AppTour />
      <WhatsNew />
      <TabBar onNewTask={() => openQuickAdd(scopePreset(route, me))} />
      <Toasts />
      <ConfirmDeleteHost />
      <CallLayer />
    </div>
  );
}

/** Bottom navigation for narrow screens (browser on a phone). */
function TabBar({ onNewTask }) {
  const { route, setRoute, unread, chatUnread, chooseTeam, teams } = useStore();
  const [more, setMore] = useState(false);
  const go = (view) => { setMore(false); setRoute({ view }); };
  const tab = (view, icon, label, badge) => (
    <button className={route.view === view ? 'on' : ''} aria-current={route.view === view ? 'page' : undefined} onClick={() => go(view)}>
      <Icon name={icon} size={19} />{label}{badge > 0 && <span className="badge">{badge}</span>}
    </button>
  );
  const others = [['inbox', 'inbox', 'Inbox', unread], ['declined', 'inbox', 'Declined tasks'], ['archived', 'archive', 'Archived tasks'], ['achievements', 'star', 'Achievements'], ['events', 'calendar', 'Events'], ['myday', 'sun', 'My Day'], ['all', 'board', 'Team board'], ['delegated', 'sub', 'Delegated'], ['notebooks', 'book', 'Notebooks'], ['files', 'paperclip', 'Files'], ['digest', 'activity', 'Digest'], ['dashboard', 'flag', 'Insights'], ['team', 'team', 'People'], ['settings', 'settings', 'Settings']];
  const inMore = others.some(([v]) => v === route.view);
  return (
    <>
      <nav className="tabbar" aria-label="Main">
        {tab('home', 'home', 'Home')}
        {tab('messages', 'chat', 'Messages', chatUnread)}
        <button className="add" onClick={onNewTask} aria-label="New task"><span className="plus"><Icon name="plus" size={20} stroke={2.6} /></span></button>
        {tab('my', 'user', 'My work')}
        <button aria-expanded={more} aria-controls={more ? 'more-navigation' : undefined} className={inMore || more ? 'on' : ''} onClick={() => setMore(!more)}><Icon name="more" size={19} />More{unread > 0 && <span className="badge">{unread}</span>}</button>
      </nav>
      {more && (
        <>
          <div className="scrim sheet-scrim" onClick={() => setMore(false)} />
          <nav className="more-sheet" id="more-navigation" aria-label="More">
            {others.map(([v, i, l, b]) => (
              <button key={v} className={`${route.view === v ? 'on' : ''} ${['delegated', 'digest', 'dashboard'].includes(v) ? 'adv' : ''}`} onClick={() => go(v)}><Icon name={i} size={18} /><span>{l}</span>{b > 0 && <span className="badge">{b}</span>}</button>
            ))}
            <a href={desktop ? `${getServerUrl()}/home.html` : '/home.html'} target="_blank" rel="noopener noreferrer">Visit Agram website ↗</a>
            <button onClick={() => { setMore(false); window.dispatchEvent(new Event('qc:help')); }}><Icon name="help" size={18} /><span>Help</span></button>
            {teams?.length > 0 && <button onClick={() => { setMore(false); chooseTeam(null); }}><Icon name="team" size={18} /><span>Switch team</span></button>}
          </nav>
        </>
      )}
    </>
  );
}

/** Signed in, but the team server hasn't answered yet: keep trying and say what to check. */
function Connecting() {
  const { signOut, teams, teamId, chooseTeam } = useStore();
  const opening = teams?.find((t) => t.id === teamId);
  const dark = useDark();
  const [slow, setSlow] = useState(false);
  const [host, setHost] = useState(null);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    desktop?.hostStatus?.().then(setHost).catch(() => {});
    return () => clearTimeout(t);
  }, []);
  const hostFailed = host?.enabled && !host.running;
  return (
    <div className="connecting">
      <div className="connecting-card">
        <img src={logoOf(opening?.brand, dark)} alt="" className={hostFailed ? '' : 'breathing'} />
        <h2>{hostFailed ? "The team server didn't start" : opening ? `Opening ${opening.name}…` : 'Connecting to your team…'}</h2>
        {hostFailed ? (
          <>
            <p className="error-text">{host.error || 'Something stopped the team server on this computer from starting.'}</p>
            <button className="btn primary" onClick={() => desktop.relaunch()}>Restart Agram</button>
            <p className="hint">Your team's data is safe on this computer; nothing was lost.</p>
          </>
        ) : slow ? (
          <>
            <p className="muted">This is taking longer than usual. Agram keeps trying by itself. Please check that:</p>
            <ul className="connect-tips">
              <li>this device is connected to the internet,</li>
              {desktop?.hostStatus && host?.enabled === false && !import.meta.env.VITE_XFACTOR_STORE && <li>if your team hosts Agram on its own computer, that computer is on.</li>}
            </ul>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
              <button className="btn" onClick={() => location.reload()}>Try again now</button>
              {teams?.length > 1 && <button className="btn ghost" onClick={() => chooseTeam(null)}>Switch team</button>}
              <button className="btn ghost" onClick={signOut}>Sign out</button>
            </div>
          </>
        ) : <p className="muted">One moment.</p>}
      </div>
    </div>
  );
}

function scopePreset(route, me) {
  if (route.view === 'project') return { project_id: route.id };
  if (route.view === 'person') return { assignee_ids: [route.id] };
  if (route.view === 'my') return { assignee_ids: [me.id] };
  // Simple mode: new tasks are yours unless you pick someone, so they show up in My work
  if (document.documentElement.hasAttribute('data-simple') && ['home', 'myday'].includes(route.view)) return { assignee_ids: [me.id] };
  return {};
}

function Sidebar({ onNewProject, onEditProject, toggleTheme, onNewTask, onNewEvent }) {
  const { route, setRoute, me, team, unread, chatUnread, taskList, projectList, viewList, canManage, signOut } = useStore();
  const myOpen = taskList.filter((t) => t.assignee_ids.includes(me.id) && t.status !== 'done').length;
  const delegatedWaiting = taskList.filter((t) => t.status !== 'done' && t.assignments?.some((a) => a.assigned_by === me.id && a.user_id !== me.id && a.state === 'pending')).length;
  const projectCounts = useMemo(() => {
    const m = {};
    for (const t of taskList) if (t.project_id && t.status !== 'done' && !t.parent_id) m[t.project_id] = (m[t.project_id] || 0) + 1;
    return m;
  }, [taskList]);
  const [showArchived, setShowArchived] = useState(false);
  const ADV = ['delegated', 'digest', 'dashboard'];
  const item = (view, icon, label, count, hot) => (
    <button className={`nav-item ${route.view === view ? 'active' : ''} ${ADV.includes(view) ? 'adv' : ''}`} aria-current={route.view === view ? 'page' : undefined} data-tour={`nav-${view}`} onClick={() => setRoute({ view })}>
      <Icon name={icon} size={16} /> {label}
      {count > 0 && <span className={`count ${hot ? 'hot' : ''}`}>{count}</span>}
    </button>
  );
  const active = projectList.filter((p) => !p.archived);
  const archived = projectList.filter((p) => p.archived);
  return (
    <nav className="sidebar">
      <TeamSwitcher />
      <button className="new-task-btn" data-tour="new-task" onClick={onNewTask}><Icon name="plus" size={16} stroke={2.4} /> New task <span className="kbd dark">N</span></button>
      <button className="new-event-btn" onClick={onNewEvent}><Icon name="calendar" size={16} /> New event</button>
      {item('home', 'home', 'Home')}
      <a className="nav-item website-link" href={desktop ? `${getServerUrl()}/home.html` : '/home.html'} target="_blank" rel="noopener noreferrer">Visit Agram website ↗</a>
      {item('myday', 'sun', 'My Day')}
      {item('my', 'user', 'My work', myOpen)}
      {item('delegated', 'sub', 'Delegated', delegatedWaiting)}
      {item('inbox', 'inbox', 'Inbox', unread, true)}
      {item('declined', 'inbox', 'Declined tasks')}
      {item('achievements', 'star', 'Achievements')}

      <div className="nav-section">Team</div>
      {item('all', 'board', 'Team board')}
      {item('events', 'calendar', 'Events')}
      {item('messages', 'chat', 'Messages', chatUnread, true)}
      {item('notebooks', 'book', 'Notebooks')}
      {item('files', 'paperclip', 'Files')}
      {item('archived', 'archive', 'Archived tasks')}
      {item('digest', 'activity', 'Digest')}
      {item('dashboard', 'flag', 'Insights')}
      {item('team', 'team', 'People')}

      {viewList.length > 0 && (
        <div className="adv">
          <div className="nav-section">Views</div>
          {viewList.map((v) => (
            <button key={v.id} className={`nav-item ${route.view === 'saved' && route.id === v.id ? 'active' : ''}`} onClick={() => setRoute({ view: 'saved', id: v.id })}>
              <Icon name={v.shared ? 'team' : 'star'} size={15} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</span>
            </button>
          ))}
        </div>
      )}

      <div className="nav-section">
        Projects
        {canManage && <button onClick={onNewProject} title="New project" aria-label="New project"><Icon name="plus" size={14} /></button>}
      </div>
      {active.map((p) => (
        <button key={p.id} className={`nav-item ${route.view === 'project' && route.id === p.id ? 'active' : ''}`} onClick={() => setRoute({ view: 'project', id: p.id })}
          onDoubleClick={() => canManage && onEditProject(p)}>
          <i className="dot" style={{ background: p.color }} /> <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
          {projectCounts[p.id] > 0 && <span className="count">{projectCounts[p.id]}</span>}
        </button>
      ))}
      {!active.length && <div style={{ padding: '4px 10px', fontSize: 12.5, color: 'var(--sidebar-muted)' }}>{canManage ? 'Create a project to group related work.' : 'No projects yet.'}</div>}
      {archived.length > 0 && (
        <>
          <button className="nav-item" style={{ fontSize: 12, color: 'var(--sidebar-muted)' }} onClick={() => setShowArchived(!showArchived)}>
            <Icon name="archive" size={14} /> {showArchived ? 'Hide' : 'Show'} archived ({archived.length})
          </button>
          {showArchived && archived.map((p) => (
            <button key={p.id} className={`nav-item ${route.view === 'project' && route.id === p.id ? 'active' : ''}`} style={{ opacity: 0.6 }} onClick={() => setRoute({ view: 'project', id: p.id })}>
              <i className="dot" style={{ background: p.color }} /> {p.name}
            </button>
          ))}
        </>
      )}

      <div className="sidebar-foot">
        <button className="icon-btn-dark" style={{ padding: 0 }} onClick={() => setRoute({ view: 'settings' })} title="Settings"><Avatar user={me} size={32} /></button>
        <div className="who"><b>{me.name}</b><small>{me.role}</small></div>
        <button className="icon-btn-dark" onClick={toggleTheme} title="Toggle theme"><Icon name="moon" size={16} /></button>
        <button className="icon-btn-dark" onClick={() => setRoute({ view: 'settings' })} title="Settings"><Icon name="settings" size={16} /></button>
        <button className="icon-btn-dark" onClick={signOut} title="Sign out"><Icon name="logout" size={16} /></button>
      </div>
    </nav>
  );
}

function TimerPill() {
  const { timer, tasks, stopTimer, setOpenTaskId } = useStore();
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timer) return;
    const iv = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(iv);
  }, [timer]);
  if (!timer) return null;
  const secs = Math.max(0, Math.floor((Date.now() - new Date(timer.started_at)) / 1000));
  const z = (n) => String(n).padStart(2, '0');
  return (
    <div className="timer-pill" title={`Tracking time · ${fmtMinutes(secs / 60)}`}>
      <Icon name="clock" size={13} />
      <span style={{ cursor: 'pointer' }} onClick={() => setOpenTaskId(timer.task_id)}>{tasks[timer.task_id]?.title || 'Task'}</span>
      <b>{Math.floor(secs / 3600)}:{z(Math.floor((secs % 3600) / 60))}:{z(secs % 60)}</b>
      <button onClick={stopTimer}>Stop</button>
    </div>
  );
}

function SavedViewMenu({ view }) {
  const { deleteView, me, isAdmin, setRoute } = useStore();
  if (view.user_id !== me.id && !isAdmin) return null;
  return (
    <button className="icon-btn" title="Delete this view" onClick={async () => { if (await confirmDelete({ title: 'Delete this saved view?', what: view.name, removes: ['Only the saved filter. The tasks themselves stay'], backupNote: false })) deleteView(view.id).then(() => setRoute({ view: 'all' })); }}><Icon name="trash" size={14} /></button>
  );
}

function TaskCollection({ kind }) {
  const { taskList, setOpenTaskId, updateTask, toast } = useStore();
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (kind === 'archived') api('/tasks?parent=any&archived=1').then(setItems).catch(() => setItems([]));
    else api('/tasks/declined').then(setItems).catch(() => setItems([]));
  }, [kind, taskList]);
  return <div className="content"><div className="soft-panel collection-list">
    {items.length ? items.map((item) => <div className="collection-row" key={item.id}>
      <button onClick={() => kind === 'declined' && setOpenTaskId(item.task_id)}><b>{item.title || item.message}</b>{kind === 'declined' && <small>{item.person || 'Someone'} declined{item.reason ? `: ${item.reason}` : ''} · {new Date(item.created_at).toLocaleDateString()}</small>}{item.archived_at && <small>Archived {new Date(item.archived_at).toLocaleDateString()}</small>}</button>
      {kind === 'archived' && <button className="btn sm" onClick={() => updateTask(item.id, { archived_at: false }).then(() => setItems((list) => list.filter((x) => x.id !== item.id))).catch((e) => toast(e.message, 'error'))}>Restore</button>}
    </div>) : <p className="muted">{kind === 'archived' ? 'No archived tasks.' : 'No declined assignments.'}</p>}
  </div></div>;
}
