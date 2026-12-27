import AuthorizeApp, { authorizeRequestFromUrl } from './components/AuthorizeApp.jsx';
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { withThemeRipple } from './theme-ripple.js';
import { useStore } from './store.jsx';
import { useWindowsStats } from './product-stats.js';
import { ProductStatsShortcut } from './components/ProductStats.jsx';
import { api, desktop, getServerUrl } from './api.js';
import { useAppearance } from './appearance.js';
import { fmtMinutes, initials } from './lib.js';
import { Avatar, Icon, Modal, Toasts } from './components/ui.jsx';
import FoldlingPerch from './components/FoldlingPerch.jsx';
import { FOLDLING_WIDE_STAGE, isWideFoldlingStage } from './components/foldling-surface.js';
import { canWanderIn } from './components/foldling-wander.js';
import FoldlingDock from './components/FoldlingDock.jsx';
import TaskDrawer from './components/TaskDrawer.jsx';
import FocusMode from './components/FocusMode.jsx';
import { ShortcutsSheet } from './components/Guides.jsx';
import { AppTour } from './components/Tour.jsx';
import TemplateOpener from './components/TemplateOpener.jsx';
import { VersionBanner, WhatsNew } from './components/Launch.jsx';
import { CommandPalette, ProjectModal, QuickAdd } from './components/overlays.jsx';
import TasksView from './views/TasksView.jsx';
import Home from './views/Home.jsx';
import Integrations from './components/Integrations.jsx';
import Workflows from './views/Workflows.jsx';
import Search from './views/Search.jsx';
import { EarlyAccessGate, useAccountPlanGate } from './views/EarlyAccessPlans.jsx';
import MyDay from './views/MyDay.jsx';
import { ErrorBoundary, OfflineBanner, NotifyPrompt, UpdateBanner } from './components/reliability.jsx';
import { Achievements, Inbox, Login, Settings, Team } from './views/pages.jsx';
import Messages from './views/Messages.jsx';
import { NeedsTwoFactor, VerifyEmail } from './components/Security.jsx';
import { CallLayer } from './components/Calls.jsx';
import { ConfirmDeleteHost, confirmDelete } from './components/ConfirmDelete.jsx';
import { inviteFromUrl, TeamGate, TeamSwitcher } from './components/Teams.jsx';
import { HelpCentre, PageTip } from './components/Onboarding.jsx';
import { GuideHost } from './components/HowItWorks.jsx';
import { hasTeamPalette, logoOf, useDark, usePageTitle, useTeamBrand } from './brand.js';
import WelcomeQuestions from './components/WelcomeQuestions.jsx';
import { LanguageButton, LanguagePickerHost } from './components/LanguagePicker.jsx';
import { pendingSharedInvite, SharedInviteDialog, SharedInviteNotice, useSharedUnread } from './components/SharedInvite.jsx';

// Screens used less often load when first opened, keeping the first start quick. They are fetched in the
// background once Agram is idle, so the offline copy (service worker) still has every screen.
const screens = {
  Dashboard: () => import('./views/Dashboard.jsx'),
  Plans: () => import('./views/Plans.jsx'),
  Delegated: () => import('./views/Delegated.jsx'),
  ProjectOverview: () => import('./views/ProjectOverview.jsx'),
  Digest: () => import('./views/Digest.jsx'),
  Files: () => import('./views/Files.jsx'),
  Notebooks: () => import('./views/Notebooks.jsx'),
  Events: () => import('./views/Events.jsx'),
  DecisionTrail: () => import('./views/DecisionTrail.jsx'),
  SharedChats: () => import('./views/SharedChats.jsx'),
};
const Dashboard = lazy(screens.Dashboard);
const Plans = lazy(screens.Plans);
const Delegated = lazy(screens.Delegated);
const ProjectOverview = lazy(screens.ProjectOverview);
const Digest = lazy(screens.Digest);
const Files = lazy(screens.Files);
const Notebooks = lazy(screens.Notebooks);
const Events = lazy(screens.Events);
const DecisionTrail = lazy(screens.DecisionTrail);
const SharedChats = lazy(screens.SharedChats);
// A shared chat invite in the address is kept for this tab straight away, so signing in doesn't lose it.
if (typeof window !== 'undefined') pendingSharedInvite();
if (typeof window !== 'undefined') {
  const prefetch = () => Object.values(screens).forEach((load) => load().catch(() => {}));
  window.addEventListener('load', () => (window.requestIdleCallback ? requestIdleCallback(prefetch, { timeout: 8000 }) : setTimeout(prefetch, 3000)), { once: true });
}


function useAccent(branded) {
  const read = () => { try { return localStorage.getItem('qc.accent') || 'teal'; } catch { return 'teal'; } };
  const [accent, setAccentState] = useState(read);
  // A team with its own colours keeps them for everyone; personal accents apply to unbranded teams.
  useEffect(() => { document.documentElement.setAttribute('data-accent', branded ? 'teal' : accent); }, [accent, branded]);
  const setAccent = (a) => { setAccentState(a); try { localStorage.setItem('qc.accent', a); } catch { /* ignore */ } };
  return [accent, setAccent];
}

export default function App() {
  const store = useStore();
  useWindowsStats(store.authed);
  const [theme, setThemeNow] = useAppearance(store.authed);
  const branded = hasTeamPalette(store.team?.brand);
  const [accent, setAccentNow] = useAccent(branded);
  // A new theme or colour spreads out from where it was picked
  const setTheme = useCallback((mode) => (mode === theme ? setThemeNow(mode) : withThemeRipple(() => setThemeNow(mode))), [theme, setThemeNow]);
  const setAccent = useCallback((a) => (a === accent ? setAccentNow(a) : withThemeRipple(() => setAccentNow(a))), [accent, setAccentNow]);
  useTeamBrand(store.authed && store.teamId && store.loaded ? store.team : null);
  // An invite link opened while already signed in: offer to join that team first.
  // (only when already signed in at load; sign-up and sign-in from an invite link join the team themselves)
  const [joining, setJoining] = useState(() => !!store.authed && !!inviteFromUrl());
  const [authorizing, setAuthorizing] = useState(authorizeRequestFromUrl);
  // The browser's own bar takes the colour of the page (the sign-in screens are always dark)
  useEffect(() => {
    const frame = requestAnimationFrame(() => document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
      store.authed ? getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f3eee4' : '#07060a'));
    return () => cancelAnimationFrame(frame);
  }, [store.authed, theme, store.team?.brand]);
  const planGate = useAccountPlanGate({ authed: store.authed, secure: !store.needsVerify && !store.needs2fa, teamId: store.teamId });
  if (!store.authed) return <><Login /><SharedInviteNotice /><Toasts /><ConfirmDeleteHost /></>;
  if (store.needsVerify) return <><VerifyEmail /><Toasts /></>;
  if (store.needs2fa) return <><NeedsTwoFactor /><Toasts /></>;
  // An AI assistant or another app asked to connect (OAuth): show the approval screen first
  if (authorizing) return <><AuthorizeApp requestId={authorizing} onDone={() => setAuthorizing(null)} /><Toasts /></>;
  if (planGate.status !== 'ready') return <><EarlyAccessGate gate={planGate} onSignOut={store.signOut}
    onSaved={snapshot => { planGate.accepted(snapshot); store.syncPlanSnapshot(snapshot); }} /><Toasts /></>;
  if (!store.teamId || joining) return <><TeamGate onExit={store.teamId ? () => setJoining(false) : null} /><SharedInviteNotice signedIn /><Toasts /><ConfirmDeleteHost /></>;
  if (!store.loaded) return <><Connecting /><Toasts /></>;
  return <Shell theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} />;
}

function Shell({ theme, setTheme, accent, setAccent }) {
  // Unsent chat text follows navigation, but stays in the signed-in app's memory.
  const chatDrafts = useRef(new Map());
  const { route, setRoute, openTaskId, setOpenTaskId, focusTaskId, setFocusTaskId, me, team, users, projects, views, connected, callsOn, copyLink } = useStore();
  const [quickAdd, setQuickAdd] = useState(null);
  const [eventDraft, setEventDraft] = useState(null);
  const openEvent = useCallback((text = '', source = null, extra = {}) => { setQuickAdd(null); setEventDraft({ ...extra, text, source, teamId: team.id }); setRoute({ view: 'events' }); }, [setRoute, team.id]);
  const [palette, setPalette] = useState(false);
  const paletteOpener = useRef(null);
  const navSequence = useRef(0);
  const openSearch = useCallback(() => {
    paletteOpener.current = document.activeElement;
    setPalette(true);
  }, []);
  const closeSearch = useCallback((restore = true) => {
    setPalette(false);
    if (restore) requestAnimationFrame(() => {
      const opener = paletteOpener.current;
      if (opener?.isConnected && opener.getClientRects().length) opener.focus({preventScroll:true});
      else document.querySelector('.workspace-shell .main')?.focus({preventScroll:true});
    });
  }, []);

  const [shortcuts, setShortcuts] = useState(false);
  const [sharedInvite, setSharedInvite] = useState(() => pendingSharedInvite());
  const [help, setHelp] = useState(false);
  const [roomPerch, setRoomPerch] = useState(null);
  const [wideFoldlings, setWideFoldlings] = useState(isWideFoldlingStage);
  useEffect(() => {
    const mq = window.matchMedia(FOLDLING_WIDE_STAGE);
    const sync = () => {
      const wide = isWideFoldlingStage();
      document.documentElement.toggleAttribute('data-wide-foldlings', wide);
      setWideFoldlings(wide);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => { mq.removeEventListener('change', sync); document.documentElement.removeAttribute('data-wide-foldlings'); };
  }, []);
  useEffect(() => { const h = () => setHelp(true); window.addEventListener('qc:help', h); return () => window.removeEventListener('qc:help', h); }, []);
  const [projectModal, setProjectModal] = useState(null);
  const toggleTheme = useCallback(() => setTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'), [setTheme]);
  const openQuickAdd = useCallback((preset) => setQuickAdd(preset || {}), []);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) { navSequence.current = 0; return; }
      const inDialog = !!document.querySelector('[role="dialog"][aria-modal="true"]');
      const typing = document.activeElement?.matches('input,textarea,select,[contenteditable]') || document.activeElement?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'k' && (!inDialog || palette)) {
        navSequence.current = 0;
        e.preventDefault();
        if (palette) closeSearch(); else openSearch();
        return;
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey || inDialog || quickAdd || palette || focusTaskId || shortcuts || e.repeat) {
        navSequence.current = 0; return;
      }
      const map = { y:'myday', h:'home', d:'dashboard', m:'my', a:'all', i:'inbox', t:'team', s:'settings', r:'digest', e:'delegated' };
      if (navSequence.current && Date.now() - navSequence.current < 1000 && map[e.key]) {
        navSequence.current = 0; e.preventDefault(); setRoute({view:map[e.key]}); return;
      }
      navSequence.current = e.key === 'g' ? Date.now() : 0;
      if (e.key === 'n' || e.key === 'c') { e.preventDefault(); openQuickAdd(scopePreset(route, me)); }
      if (e.key === 'f' && openTaskId) { e.preventDefault(); setFocusTaskId(openTaskId); }
      if (e.key === '?') { e.preventDefault(); setShortcuts(true); }
      if (e.key === '/') { e.preventDefault(); openSearch(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [quickAdd, palette, route, me, openQuickAdd, setRoute, openTaskId, focusTaskId, shortcuts, setFocusTaskId, openSearch, closeSearch]);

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
    decisions: ['Decision trail', 'Your private follow-up list'],
    achievements: ['Achievements', 'Your milestones and progress'],
    declined: ['Declined tasks', 'Assignments your team could not take'],
    archived: ['Archived tasks', 'Tasks kept for reference'],
    messages: ['Messages', callsOn === false ? 'Chats with your team' : 'Chats and calls with your team'],
    shared: ['Shared chats', 'Chats with people from other organisations'],
    events: ['Events', 'Plan time together'],
    files: ['Files', 'Every document shared on tasks and in chats'],
    notebooks: route.id ? ['', ''] : ['Notebooks', 'Notes for you, for a few people, or for the whole team'],
    digest: ['Digest', 'Summaries, standups and what needs attention'],
    team: ['People', 'Everyone in this team'],
    settings: ['Settings', ''],
    integrations: ['Integrations & AI', 'Connect your AI assistant and the tools you already use'],
    search: ['Search', 'Messages, tasks, notebook pages, files and people'],
    workflows: route.form ? ['Form', 'Send your answers to the team'] : ['Workflows', 'Let Agram do the routine steps for you'],
    plans: ['Plans & access', 'For you and your workspace'],
    project: [projects[route.id]?.name, projects[route.id]?.description],
    person: [users[route.id] ? `${users[route.id].name}${route.id === me.id ? ' (you)' : ''}` : '', users[route.id]?.title || 'Assigned tasks'],
  }[route.view] || [''];

  let body;
  usePageTitle(route.view === 'home' ? '' : header[0] || (route.view === 'notebooks' ? 'Notebooks' : ''));
  const projectTab = route.tab || 'tasks';
  const foldlingsSuspended = !!(openTaskId || focusTaskId || quickAdd || palette || projectModal || shortcuts || help);
  const foldlingRoom = route.view === 'notebooks' && (route.id || route.page) ? null : route.view;
  const useRoomPerch = wideFoldlings && !['home', 'all', 'messages'].includes(foldlingRoom) && canWanderIn(foldlingRoom);
  const roomNook = ['team', 'digest', 'archived', 'declined', 'person', 'saved'].includes(foldlingRoom) ? foldlingRoom + '-margin' : null;
  if (route.view === 'project' && projects[route.id] && projectTab === 'overview') body = <ProjectOverview project={projects[route.id]} onQuickAdd={openQuickAdd} />;
  else if (scope) body = <TasksView key={scope.key} scope={scope} defaultView={route.view === 'my' ? 'list' : 'board'} defaultGroup={route.view === 'my' || route.view === 'person' ? 'due' : 'status'} onQuickAdd={(p) => openQuickAdd({ ...scopePreset(route, me), ...p })} />;
  else if (route.view === 'inbox') body = <Inbox />;
  else if (route.view === 'decisions') body = <DecisionTrail key={team.id} />;
  else if (route.view === 'messages') body = <Messages drafts={chatDrafts.current} onQuickAdd={openQuickAdd} onEvent={openEvent} />;
  else if (route.view === 'shared') body = <SharedChats />;
  else if (route.view === 'events') body = <Events key={team.id} draft={eventDraft?.teamId === team.id ? eventDraft : null} onDraftUsed={() => setEventDraft(null)} />;
  else if (route.view === 'files') body = <Files />;
  else if (route.view === 'notebooks') body = <Notebooks />;
  else if (route.view === 'team') body = <Team onQuickAdd={openQuickAdd} />;
  else if (route.view === 'digest') body = <Digest />;
  else if (route.view === 'plans') body = <Plans />;
  else if (route.view === 'integrations') body = <div className="content"><Integrations key={team.id} /></div>;
  else if (route.view === 'search') body = <div className="content"><Search key={team.id} /></div>;
  else if (route.view === 'workflows') body = <div className="content"><Workflows key={team.id} /></div>;
  else if (route.view === 'settings') body = <Settings theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} />;
  else if (route.view === 'dashboard') body = <Dashboard onQuickAdd={openQuickAdd} />;
  else if (route.view === 'achievements') body = <div className="content"><Achievements /></div>;
  else if (route.view === 'declined') body = <TaskCollection kind="declined" />;
  else if (route.view === 'archived') body = <TaskCollection kind="archived" />;
  else if (route.view === 'delegated') body = <Delegated onQuickAdd={openQuickAdd} />;
  else if (route.view === 'myday') body = <MyDay />;
  else body = <Home onQuickAdd={openQuickAdd} onEvent={openEvent} foldlingsSuspended={foldlingsSuspended} theme={theme} />;

  return (
    <div className="app workspace-shell">
      <a className="skip-link" href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById('main-content')?.focus(); }}>Skip to content</a>
      <Sidebar onNewProject={() => setProjectModal({})} onEditProject={(p) => setProjectModal(p)} toggleTheme={toggleTheme} onNewTask={() => openQuickAdd(scopePreset(route, me))} onNewEvent={() => openEvent()} />
      <main className="main" id="main-content" tabIndex={-1}>
        <div className="phone-workspace" aria-label="Workspace controls">
          <TeamSwitcher compact />
          <button className="icon-btn" aria-label="Search workspace" onClick={openSearch}><Icon name="search" size={20} /></button>
          <button className="icon-btn phone-profile" aria-label={me.avatar ? `Settings for ${me.name}` : `${initials(me.name)}, settings for ${me.name}`} title="Open settings" onClick={() => setRoute({ view: 'settings' })}><span aria-hidden="true"><Avatar user={me} size={29} /></span></button>
        </div>
        <header className={`topbar ${route.view === 'home' || (route.view === 'notebooks' && route.id) ? 'bare' : ''} ${route.view === 'notebooks' && route.id ? 'nb-topbar' : ''}`}>
          <div className="topbar-heading" style={{ minWidth: 0 }}>
            <div className="topbar-title">
              {route.view === 'home' && <div className="workspace-location"><Icon name="home" size={16} /><span className="workspace-name" title={team.name}>{team.name}</span><Icon name="chevron" size={11} /><b>Home</b></div>}
              {(header[0] || route.view === 'project' || route.view === 'person') && <h1>
                {route.view === 'project' && projects[route.id] && <i className="dot" style={{ background: projects[route.id].color, width: 12, height: 12 }} />}
                {route.view === 'person' && users[route.id] && <Avatar user={users[route.id]} size={28} showPresence />}
                {header[0]}
                {route.view === 'project' && projects[route.id] && (
                  <button className="icon-btn" title="Edit project" onClick={() => setProjectModal(projects[route.id])}><Icon name="edit" size={14} /></button>
                )}
                {route.view === 'project' && projects[route.id] && (
                  <button className="icon-btn" title="Copy link to this project" aria-label="Copy link to this project" onClick={() => copyLink()}><Icon name="link" size={14} /></button>
                )}
                {route.view === 'saved' && views[route.id] && <SavedViewMenu view={views[route.id]} />}
              </h1>}
              {header[1] && <div className="sub">{header[1]}</div>}
            </div>
            <FoldlingPerch roomPerch={useRoomPerch ? roomPerch : undefined} view={foldlingRoom} suspended={foldlingsSuspended} />
          </div>
          {route.view === 'project' && projects[route.id] && (
            <div className="seg page-tabs">
              <button className={projectTab === 'overview' ? 'on' : ''} aria-pressed={projectTab === 'overview'} onClick={() => setRoute({ ...route, tab: 'overview' })}>Overview</button>
              <button className={projectTab === 'tasks' ? 'on' : ''} aria-pressed={projectTab === 'tasks'} onClick={() => setRoute({ ...route, tab: 'tasks' })}>Tasks</button>
            </div>
          )}
          <span className="spacer" />
          <TimerPill />
          <button className="search-trigger" aria-keyshortcuts="Control+K" onClick={openSearch}><Icon name="search" size={14} /> <span className="st-label">Search anything</span> <span className="kbd" aria-hidden="true">Ctrl K</span></button>
          <button className="icon-btn help-btn" onClick={() => setHelp(true)} title="Help and how-tos"><Icon name="help" size={17} /></button>
          <div className={`conn ${connected ? '' : 'off'}`} title={connected ? 'Live: everyone sees changes instantly' : 'Reconnecting to the team server…'}><i /><span>{connected ? 'Live' : 'Reconnecting'}</span></div>
          <ProductStatsShortcut />
        </header>
        <OfflineBanner />
        <UpdateBanner />
        <VersionBanner />
        <NotifyPrompt />
        <PageTip view={route.view} />
        <ErrorBoundary key={route.view + (['notebooks', 'messages', 'shared'].includes(route.view) ? '' : route.id || '')}><div className="view-enter">{useRoomPerch && <div className="room-foldling-stop" data-stage-room={foldlingRoom} ref={setRoomPerch} />}<Suspense fallback={<div className="view-loading" role="status"><span className="sr-only">Loading…</span></div>}>{body}</Suspense>{roomNook && <FoldlingDock id={roomNook} compact />}</div></ErrorBoundary>
      </main>
      {openTaskId && !focusTaskId && <TaskDrawer key={openTaskId} id={openTaskId} onClose={() => setOpenTaskId(null)} />}
      {focusTaskId && <FocusMode key={focusTaskId} id={focusTaskId} onClose={() => setFocusTaskId(null)} />}
      {quickAdd && (!quickAdd.source || quickAdd.teamId === team.id) && <QuickAdd preset={quickAdd} onClose={() => setQuickAdd(null)} onEvent={openEvent} />}
      {palette && <CommandPalette key={team.id} onClose={closeSearch} onQuickAdd={openQuickAdd} toggleTheme={toggleTheme} />}
      {projectModal && <ProjectModal project={projectModal.id ? projectModal : null} onClose={() => setProjectModal(null)} />}
      {shortcuts && <ShortcutsSheet onClose={() => setShortcuts(false)} />}
      {help && <HelpCentre onClose={() => setHelp(false)} onShortcuts={() => { setHelp(false); setShortcuts(true); }} onTour={() => { setHelp(false); window.dispatchEvent(new Event('qc:tour')); }} />}
      <WelcomeQuestions theme={theme} setTheme={setTheme} accent={accent} setAccent={setAccent} />
      <AppTour />
      <TemplateOpener />
      <GuideHost />
      <WhatsNew />
      <TabBar onNewTask={() => openQuickAdd(scopePreset(route, me))} onNewEvent={() => openEvent()} />
      <Toasts />
      <LanguagePickerHost />
      {sharedInvite && <SharedInviteDialog token={sharedInvite} onClose={() => setSharedInvite(null)} />}
      <ConfirmDeleteHost />
      <CallLayer />
    </div>
  );
}

const PHONE_SECTIONS = [
  ['Workspace', [['inbox', 'inbox', 'Inbox'], ['shared', 'external', 'Shared chats'], ['events', 'calendar', 'Events'], ['all', 'board', 'Team board'], ['team', 'team', 'People']]],
  ['Your work', [['myday', 'sun', 'My Day'], ['delegated', 'sub', 'Delegated'], ['declined', 'declined', 'Declined tasks'], ['archived', 'archive', 'Archived tasks'], ['achievements', 'star', 'Achievements']]],
  ['Team tools', [['notebooks', 'book', 'Notebooks'], ['files', 'files', 'Files'], ['digest', 'activity', 'Digest'], ['dashboard', 'insights', 'Insights'], ['workflows', 'bolt', 'Workflows'], ['integrations', 'sparkle', 'Integrations & AI']]],
];

/** Phone controls, using the same routes, permissions and theme as the desktop rail. */
function TabBar({ onNewTask, onNewEvent }) {
  const { route, setRoute, unread, chatUnread, projectList, workspacePlan } = useStore();
  const [sheet, setSheet] = useState(null);
  const closeButton = useRef(null);
  const launcher = useRef(null);
  const close = useCallback((restoreFocus = true) => {
    setSheet(null);
    if (restoreFocus) requestAnimationFrame(() => launcher.current?.focus());
  }, []);
  useEffect(() => {
    if (!sheet) return;
    closeButton.current?.focus();
    const narrow = window.matchMedia('(max-width: 820px)');
    const resized = () => { if (!narrow.matches) close(false); };
    narrow.addEventListener('change', resized);
    return () => {
      narrow.removeEventListener('change', resized);
    };
  }, [close, sheet]);
  const go = (view, id) => { close(false); setRoute(id ? { view, id } : { view }); };
  const show = (event, mode) => { launcher.current = event.currentTarget; setSheet(mode); };
  const badge = (n) => n > 0 && <span className="badge" aria-label={`${n} unread`}>{n > 99 ? '99+' : n}</span>;
  const tab = (view, icon, label, n) => (
    <button className={route.view === view ? 'on' : ''} aria-current={route.view === view ? 'page' : undefined} onClick={() => go(view)}>
      <span className="phone-tab-icon"><Icon name={icon} size={20} /></span><span className="phone-tab-label">{label}</span>{badge(n)}
    </button>
  );
  const moreActive = !['home', 'my', 'messages'].includes(route.view);
  const activeProjects = projectList.filter(p => !p.archived);
  return (
    <>
      <nav className="tabbar" aria-label="Main" inert={sheet ? true : undefined}>
        {tab('home', 'home', 'Home')}
        {tab('messages', 'chat', 'Messages', chatUnread)}
        <button className="add" onClick={(e) => show(e, 'create')} aria-label="Create" aria-haspopup="dialog" aria-expanded={sheet === 'create'}><span className="plus"><Icon name="plus" size={22} stroke={2.4} /></span></button>
        {tab('my', 'work', 'My work')}
        <button aria-haspopup="dialog" aria-expanded={sheet === 'more'} className={moreActive ? 'on' : ''} onClick={(e) => show(e, 'more')}><span className="phone-tab-icon"><Icon name="more" size={20} /></span><span className="phone-tab-label">More</span>{badge(unread)}</button>
      </nav>
      {sheet && <Modal title={sheet === 'create' ? 'Create' : 'Explore workspace'} onClose={close}
        className="phone-sheet" closeRef={closeButton} trapFocus>
        {sheet === 'create' ? <div className="phone-create-options">
          <button onClick={() => { close(false); onNewTask(); }}><i><Icon name="checklist" size={20} /></i><span><strong>New task</strong><small>Capture work or set a deadline</small></span><Icon name="chevron" size={14} /></button>
          <button onClick={() => { close(false); onNewEvent(); }}><i><Icon name="calendar" size={20} /></i><span><strong>New event</strong><small>Put time on the team calendar</small></span><Icon name="chevron" size={14} /></button>
        </div> : <div className="phone-menu">
          <LanguageButton variant="row" onBeforeOpen={() => close(false)} />
          {PHONE_SECTIONS.map(([label, links]) => <section className="phone-menu-section" key={label}>
            <h3>{label}</h3><div className="phone-menu-grid">{links.filter(([v]) => v !== 'achievements' || workspacePlan?.capabilities?.journey !== false).map(([v, i, l]) =>
              <button key={v} aria-current={route.view === v ? 'page' : undefined} onClick={() => go(v)}>
                <Icon name={i} size={18} /><span>{l}</span>{v === 'inbox' && badge(unread)}
              </button>)}</div>
          </section>)}
          {activeProjects.length > 0 && <section className="phone-menu-section"><h3>Projects</h3><div className="phone-menu-grid">
            {activeProjects.map(p => <button key={p.id} aria-current={route.view === 'project' && route.id === p.id ? 'page' : undefined} onClick={() => go('project', p.id)}><span className="dot" style={{ background: p.color }} /><span>{p.name}</span></button>)}
          </div></section>}
          <section className="phone-menu-section"><h3>Account &amp; support</h3><div className="phone-menu-grid">
            <button onClick={() => go('settings')}><Icon name="settings" size={18} /><span>Settings</span></button>
            <button aria-current={route.view === 'plans' ? 'page' : undefined} onClick={() => go('plans')}><Icon name="tag" size={18} /><span>Plans &amp; access</span></button>
            <button onClick={() => { close(false); window.dispatchEvent(new Event('qc:help')); }}><Icon name="help" size={18} /><span>Help</span></button>
            <a href={desktop ? `${getServerUrl()}/home.html` : '/home.html'} target="_blank" rel="noopener noreferrer"><Icon name="external" size={18} /><span>Agram website</span></a>
          </div></section>
        </div>}
      </Modal>}
    </>
  );
}

/** Signed in, but the team server hasn't answered yet: keep trying and say what to check. */
function Connecting() {
  const { signOut, teams, teamId, chooseTeam } = useStore();
  const opening = teams?.find((t) => t.id === teamId);
  const dark = useDark();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="connecting">
      <div className="connecting-card">
        <img src={logoOf(opening?.brand, dark)} alt="" className="breathing" />
        <h2>{opening ? `Opening ${opening.name}…` : 'Connecting to your team…'}</h2>
        {slow ? (
          <>
            <p className="muted">This is taking longer than usual. Agram keeps trying by itself. Please check that:</p>
            <ul className="connect-tips">
              <li>this device is connected to the internet,</li>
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
  const { route, setRoute, me, unread, chatUnread, taskList, projectList, viewList, canManage, signOut, workspacePlan } = useStore();
  const myOpen = taskList.filter((t) => t.assignee_ids.includes(me.id) && t.status !== 'done').length;
  const sharedUnread = useSharedUnread();
  const delegatedWaiting = taskList.filter((t) => t.status !== 'done' && t.assignments?.some((a) => a.assigned_by === me.id && a.user_id !== me.id && a.state === 'pending')).length;
  const projectCounts = useMemo(() => {
    const m = {};
    for (const t of taskList) if (t.project_id && t.status !== 'done' && !t.parent_id) m[t.project_id] = (m[t.project_id] || 0) + 1;
    return m;
  }, [taskList]);
  const [showArchived, setShowArchived] = useState(false);
  const [showTools, setShowTools] = useState(() => {
    try { return localStorage.getItem('qc.sidebar.extra.' + me.id) === '1'; } catch { return false; }
  });
  useEffect(() => {
    if (['declined', 'archived', 'digest', 'achievements'].includes(route.view)) setShowTools(true);
  }, [route.view]);
  const toggleTools = () => {
    const next = !showTools;
    setShowTools(next);
    try { localStorage.setItem('qc.sidebar.extra.' + me.id, next ? '1' : '0'); } catch { /* Storage unavailable */ }
  };
  const ADV = ['delegated', 'digest', 'dashboard'];
  const item = (view, icon, label, count, hot) => (
    <button className={`nav-item ${route.view === view ? 'active' : ''} ${ADV.includes(view) ? 'adv' : ''}`} aria-current={route.view === view ? 'page' : undefined} data-tour={`nav-${view}`} onClick={() => setRoute({ view })}>
      <Icon name={icon} size={16} /> <span className="nav-label">{label}</span>
      {count > 0 && <span className={`count ${hot ? 'hot' : ''}`}>{count}</span>}
    </button>
  );
  const active = projectList.filter((p) => !p.archived);
  const archived = projectList.filter((p) => p.archived);
  return (
    <aside className="sidebar">
      <TeamSwitcher />
      <div className="sidebar-create">
        <button className="new-task-btn" data-tour="new-task" onClick={onNewTask}><Icon name="plus" size={17} stroke={2.4} /> New task <span className="kbd dark" aria-hidden="true">N</span></button>
        <button className="new-event-btn" onClick={onNewEvent} aria-label="New event" title="New event"><Icon name="calendar" size={17} /></button>
      </div>
      <nav className="sidebar-nav" aria-label="Workspace">
        <div className="nav-section">Workspace</div>
        {item('home', 'home', 'Home')}
        {item('messages', 'chat', 'Messages', chatUnread, true)}
        {item('shared', 'external', 'Shared chats', sharedUnread, true)}
        {item('inbox', 'inbox', 'Inbox', unread, true)}
        {item('events', 'calendar', 'Events')}

        <div className="nav-section">My work</div>
        {item('myday', 'sun', 'My Day')}
        {item('my', 'work', 'My work', myOpen)}
        {item('delegated', 'sub', 'Delegated', delegatedWaiting)}

        <div className="nav-section">Team</div>
        {item('all', 'board', 'Team board')}
        {item('notebooks', 'book', 'Notebooks')}
        {item('files', 'files', 'Files')}
        {item('dashboard', 'insights', 'Insights')}
        {item('team', 'team', 'People')}
        <button className={`nav-item nav-integrations ${route.view === 'workflows' ? 'active' : ''}`} aria-current={route.view === 'workflows' ? 'page' : undefined} onClick={() => setRoute({ view: 'workflows' })}>
          <Icon name="bolt" size={16} /> <span className="nav-label">Workflows</span><span className="nav-new">New</span>
        </button>
        <button className={`nav-item nav-integrations ${route.view === 'integrations' ? 'active' : ''}`} aria-current={route.view === 'integrations' ? 'page' : undefined} data-tour="nav-integrations" onClick={() => setRoute({ view: 'integrations' })}>
          <Icon name="sparkle" size={16} /> <span className="nav-label">Integrations & AI</span><span className="nav-new">New</span>
        </button>

        {viewList.length > 0 && (
          <div className="adv">
            <div className="nav-section">Views</div>
            {viewList.map((v) => (
              <button key={v.id} className={`nav-item ${route.view === 'saved' && route.id === v.id ? 'active' : ''}`} aria-current={route.view === 'saved' && route.id === v.id ? 'page' : undefined} onClick={() => setRoute({ view: 'saved', id: v.id })}>
                <Icon name={v.shared ? 'team' : 'star'} size={15} /> <span className="nav-label">{v.name}</span>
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
            aria-current={route.view === 'project' && route.id === p.id ? 'page' : undefined} onDoubleClick={() => canManage && onEditProject(p)}>
            <i className="dot" style={{ background: p.color }} /> <span className="nav-label">{p.name}</span>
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
                <i className="dot" style={{ background: p.color }} /> <span className="nav-label">{p.name}</span>
              </button>
            ))}
          </>
        )}

        <button type="button" className="nav-item sidebar-tools-toggle" onClick={toggleTools}
          aria-expanded={showTools} aria-controls="workspace-extra-links">
          <Icon name="more" size={16} /> <span className="nav-label">More tools</span><Icon name="chevron" size={13} />
        </button>
        <div id="workspace-extra-links" className="sidebar-extra-links" hidden={!showTools}>
          {item('declined', 'declined', 'Declined tasks')}
          {item('archived', 'archive', 'Archived tasks')}
          {item('digest', 'activity', 'Digest')}
          {workspacePlan?.capabilities?.journey !== false && item('achievements', 'star', 'Achievements')}
        </div>
        <a className="nav-item website-link" href={desktop ? `${getServerUrl()}/home.html` : '/home.html'} target="_blank" rel="noopener noreferrer">Visit Agram website <Icon name="external" size={14} /></a>
      </nav>
      <div className="sidebar-foot">
        <LanguageButton variant="sidebar" />
        <button type="button" className="sidebar-settings" aria-current={route.view === 'settings' ? 'page' : undefined}
          onClick={() => setRoute({ view: 'settings' })}>
          <Icon name="settings" size={17} /> <span>Settings</span>
        </button>
        <div className="sidebar-account">
          <button className="sidebar-profile" onClick={() => setRoute({ view: 'settings' })} title="Open profile settings">
            <span aria-hidden="true"><Avatar user={me} size={32} /></span>
            <span className="who"><b>{me.name}</b><small>{me.role}</small></span>
          </button>
          <button className="icon-btn-dark" onClick={toggleTheme} title="Toggle theme"><Icon name="moon" size={16} /></button>
          <button className="icon-btn-dark" onClick={signOut} title="Sign out"><Icon name="logout" size={16} /></button>
        </div>
      </div>
    </aside>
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
