import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { kvSet, isNetworkError, loadSnapshot, saveSnapshot, queue, flushOutbox, onOutbox, outboxItems, clearOfflineData } from './offline.js';
import { api, connectRealtime, desktop, getServerUrl, getTeamId, getToken, newKey, setTeamId, setToken } from './api.js';
import { celebrate, cheer, lastPointer } from './celebrate.js';
import { checkAchievements, chime, personalStats } from './achievements.js';
import { disablePush, enablePush, isAndroidApp, isPhonePushClient, showPushNotification } from './push.js';
import { alarmKey, addAlarm, removeAlarm, snoozeAlarm as postponeAlarm, nextAlarm, recentReminder } from './alarm-state.js';
import { forgetOpeningPlace, openingPlace, clearPlace, usePlaceHistory } from './place-history.js';
import { placeFromLink, placeLink } from './places.js';
import { goToSection } from './section-transition.js';

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));

const initial = {
  loaded: false, me: null, team: {}, workspacePlan: null, users: {}, projects: {}, labels: {}, tasks: {},
  online: [], timer: null, unread: 0, notifications: null, connected: false, activity: [], templates: {}, views: {},
  conversations: {},
};

function reducer(s, a) {
  switch (a.type) {
    case 'calendar': return { ...s, calendar: a.calendar };
    case 'workspace:plan': return { ...s, workspacePlan: a.plan };
    case 'boot':
      return { ...s, loaded: true, callsOn: a.data.calls !== false, calendar: a.data.calendar || { work_days: [1, 2, 3, 4, 5], holidays: [] }, me: a.data.me, team: a.data.team, workspacePlan: a.data.workspace_plan || null, users: byId(a.data.users), projects: byId(a.data.projects),
        labels: byId(a.data.labels), tasks: byId(a.tasks), online: a.data.online, timer: a.data.timer, unread: a.data.unread, templates: byId(a.data.templates || []), views: byId(a.data.views || []) };
    case 'reset': return initial;
    case 'conversations': return { ...s, conversations: byId(a.list) };
    case 'conversation': return { ...s, conversations: { ...s.conversations, [a.c.id]: { ...s.conversations[a.c.id], ...a.c } } };
    case 'conversation:seen': {
      const c = s.conversations[a.p.conversation_id];
      return c ? { ...s, conversations: { ...s.conversations, [c.id]: { ...c, reads: { ...c.reads, [a.p.user_id]: Math.max(c.reads?.[a.p.user_id] || 0, a.p.last_id) } } } } : s;
    }
    case 'conversation:read': return s.conversations[a.id] ? { ...s, conversations: { ...s.conversations, [a.id]: { ...s.conversations[a.id], unread: 0 } } } : s;
    case 'message:new': {
      const c = s.conversations[a.m.conversation_id];
      if (!c) return s;
      const unread = a.mine || a.open ? 0 : (c.unread || 0) + 1;
      return { ...s, conversations: { ...s.conversations, [c.id]: { ...c, last_message: a.m, last_message_at: a.m.created_at, unread } } };
    }
    case 'task': return a.task ? { ...s, tasks: { ...s.tasks, [a.task.id]: { ...s.tasks[a.task.id], ...a.task } } } : s;
    case 'tasks': return { ...s, tasks: { ...s.tasks, ...byId(a.tasks) } };
    case 'task:deleted': {
      const tasks = { ...s.tasks };
      delete tasks[a.id];
      for (const t of Object.values(tasks)) if (t.parent_id === a.id) delete tasks[t.id];
      const gone = (x) => x.task_id === a.id || !!(x.task_id && !tasks[x.task_id] && s.tasks[x.task_id]);
      const notifications = s.notifications?.filter((n) => !gone(n));
      return { ...s, tasks, activity: s.activity.filter((x) => !gone(x)), notifications, unread: notifications ? notifications.filter((n) => !n.read).length : s.unread };
    }
    case 'user': return { ...s, users: { ...s.users, [a.user.id]: a.user }, me: s.me?.id === a.user.id ? { ...s.me, ...a.user } : s.me };
    case 'project': return { ...s, projects: { ...s.projects, [a.project.id]: a.project } };
    case 'project:deleted': {
      const p = { ...s.projects }; delete p[a.id];
      const tasks = { ...s.tasks };
      for (const t of Object.values(tasks)) if (t.project_id === a.id) tasks[t.id] = { ...t, project_id: null };
      return { ...s, projects: p, tasks };
    }
    case 'user:deleted': {
      // Tasks they were on are re-sent by the server without them.
      const users = { ...s.users }; delete users[a.id];
      return { ...s, users };
    }
    case 'notification:deleted': {
      const notifications = a.id == null ? [] : s.notifications?.filter((n) => n.id !== a.id);
      return { ...s, notifications, unread: a.unread };
    }
    case 'label': return { ...s, labels: { ...s.labels, [a.label.id]: a.label } };
    case 'label:deleted': { const l = { ...s.labels }; delete l[a.id]; return { ...s, labels: l }; }
    case 'template': return { ...s, templates: { ...s.templates, [a.template.id]: a.template } };
    case 'template:deleted': { const t = { ...s.templates }; delete t[a.id]; return { ...s, templates: t }; }
    case 'view': return { ...s, views: { ...s.views, [a.view.id]: a.view } };
    case 'view:deleted': { const v = { ...s.views }; delete v[a.id]; return { ...s, views: v }; }
    case 'online': return { ...s, online: a.online };
    case 'timer': return { ...s, timer: a.timer };
    case 'team': return { ...s, team: { ...s.team, ...a.team } };
    case 'connected': return { ...s, connected: a.value };
    case 'offline-copy': return { ...s, offlineCopy: a.value };
    case 'notifications': return { ...s, notifications: a.list, unread: a.list.filter((n) => !n.read).length };
    case 'notification': return { ...s, notifications: s.notifications ? [a.n, ...s.notifications] : null, unread: s.unread + 1 };
    case 'unread': return { ...s, unread: a.value, notifications: s.notifications?.map((n) => (a.ids ? (a.ids.includes(n.id) ? { ...n, read: 1 } : n) : { ...n, read: 1 })) };
    case 'activity': return { ...s, activity: [a.entry, ...s.activity].slice(0, 100) };
    case 'activity:list': return { ...s, activity: a.list };
    default: return s;
  }
}

export function StoreProvider({ children }) {
  const [s, dispatch] = useReducer(reducer, initial);
  const [authed, setAuthed] = useState(!!getToken());
  // Teams: one account can be in many. `teamId` is the one this window shows.
  const [teamId, setTeamIdState] = useState(getTeamId());
  const [teams, setTeams] = useState(null);
  const [teamNotice, setTeamNotice] = useState(null);
  const teamIdRef = useRef(teamId);
  teamIdRef.current = teamId;
  // The screen in the address (…/app#/3/project/12) when Agram was opened, see places.js
  const [opening] = useState(openingPlace);
  const [route, setRouteNow] = useState(() => (getToken() && opening && opening.team === getTeamId() ? opening.route : { view: 'home' }));
  const routeRef = useRef(route);
  routeRef.current = route;
  const [openTaskId, setOpenTaskId] = useState(null);
  const chooseTeam = useCallback((id, notice = null) => {
    if (id !== teamIdRef.current) { // the other workspace has its own projects, people and tasks
      const at = routeRef.current;
      setRouteNow(['project', 'person', 'saved'].includes(at.view) ? { view: 'home' } : { view: at.view });
      setOpenTaskId(null);
    }
    setTeamId(id);
    setTeamIdState(id);
    setTeamNotice(notice);
    dispatch({ type: 'reset' });
    if (id) api(`/teams/${id}/open`, { method: 'POST' }).catch(() => {});
  }, []);
  const loadTeams = useCallback(async () => {
    const me = await api('/me');
    setTeams(me.teams);
    return me.teams;
  }, []);
  const nativeChat = useRef(null);
  const signedInToken = authed ? getToken() : null;
  const signedInServer = getServerUrl();
  const [toasts, setToasts] = useState([]);
  // Going to another section animates the change (section-transition.js); staying on the page doesn't
  // how: 'replace' keeps the page you leave out of Back (it is gone, or only led here); 'back' is an "all chats" kind of button
  const how = useRef(null);
  const setRoute = useCallback((to, mode = null, also = null) => {
    const prev = routeRef.current;
    const next = to.view === 'settings' && !to.tab && prev.view === 'settings' ? prev : to;
    goToSection(prev, next, () => { how.current = mode; routeRef.current = next; setRouteNow(next); also?.(); });
  }, []);
  // Lets automated checks move between pages (navigation only, without the animation)
  useEffect(() => { window.__setRoute = setRouteNow; return () => { delete window.__setRoute; }; }, []);
  const [focusTaskId, setFocusTaskId] = useState(null);
  const listeners = useRef(new Set());
  const stateRef = useRef(s);
  stateRef.current = s;

  // Alarm state is independent of the active team. Do not persist message bodies on disk.
  const [alarms, setAlarms] = useState([]);
  const [alarmClock, setAlarmClock] = useState(Date.now);
  const seenAlarms = useRef(new Set());
  const queueReminder = useCallback((n, fallbackTeam, fallbackUser) => {
    if (!getToken() || n.type !== 'reminder') return;
    const team = Number(n.team_id || fallbackTeam || teamIdRef.current);
    const user = Number(n.user_id || fallbackUser || stateRef.current.me?.id);
    if (!user || !team || !n.id) return;
    const key = alarmKey(getServerUrl(), user, team, n.id);
    if (seenAlarms.current.has(key)) return;
    // Only dismissed alarms are acknowledged. A reload can recover an unread queued alarm.
    const storageKey = 'qc.alarmDismissed.' + alarmKey(getServerUrl(), user, team, '');
    try {
      const prior = JSON.parse(localStorage.getItem(storageKey) || '[]');
      if (Array.isArray(prior) && prior.includes(String(n.id))) return;
    } catch { /* private browsing: in-memory dedup still works */ }
    seenAlarms.current.add(key);
    if (seenAlarms.current.size > 500) seenAlarms.current.delete(seenAlarms.current.values().next().value);
    const now = Date.now();
    setAlarms(q => addAlarm(q, { ...n, key, team_id: team, user_id: user, wakeAt: now }));
    setAlarmClock(now);
  }, []);
  const testAlarm = useCallback(() => {
    const now = Date.now();
    setAlarms(q => addAlarm(q, { key: 'preview-' + now, test: true, message: 'This is your Agram reminder alarm. Try snoozing or dismissing it.', wakeAt: now }));
    setAlarmClock(now);
  }, []);
  const dismissAlarm = useCallback(key => {
    const alarm = alarms.find(a => a.key === key);
    if (alarm && !alarm.test) {
      const storageKey = 'qc.alarmDismissed.' + alarmKey(getServerUrl(), alarm.user_id, alarm.team_id, '');
      try {
        const prior = JSON.parse(localStorage.getItem(storageKey) || '[]');
        localStorage.setItem(storageKey, JSON.stringify([...(Array.isArray(prior) ? prior : []), String(alarm.id)].slice(-100)));
      } catch { /* in-memory dedup still works */ }
    }
    setAlarms(q => removeAlarm(q, key));
  }, [alarms]);
  const snoozeAlarm = useCallback(key => {
    const now = Date.now();
    setAlarms(q => postponeAlarm(q, key, now));
    setAlarmClock(now);
  }, []);
  useEffect(() => {
    if (!alarms.length) return;
    const id = setInterval(() => setAlarmClock(Date.now()), 1000);
    const wake = () => setAlarmClock(Date.now());
    window.addEventListener('focus', wake);
    document.addEventListener('visibilitychange', wake);
    return () => { clearInterval(id); window.removeEventListener('focus', wake); document.removeEventListener('visibilitychange', wake); };
  }, [alarms.length]);
  // A task completed while its alarm was queued or snoozed no longer needs to ring.
  useEffect(() => {
    if (!s.loaded) return;
    setAlarms(q => {
      const next = q.filter(n => n.test || n.team_id !== teamId || !n.task_id || s.tasks[n.task_id]?.status !== 'done');
      return next.length === q.length ? q : next;
    });
  }, [s.tasks, s.loaded, teamId]);
  const activeAlarm = nextAlarm(alarms, alarmClock);

  const toast = useCallback((message, kind = 'info', action) => {
    // Offline is shown once, in the banner at the top, not as a pop-up for every request
    if (kind === 'error' && /^You're offline$|^Can't reach the team server/.test(String(message)) && typeof navigator !== 'undefined' && !navigator.onLine) return;
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, kind, action }].slice(-3)); // at most three at a time, newest last
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' || action?.keep ? 7000 : 4000);
  }, []);

  const signOut = useCallback((why) => {
    // Signed out by choice: the next person here starts at Home. (A session that ran out comes back to the same screen.)
    if (why?.expired !== true) { clearPlace(); setRouteNow({ view: 'home' }); setOpenTaskId(null); }
    api('/auth/logout', { method: 'POST', retries: 0 }).catch(() => {}); // ends this device's session on the server
    clearOfflineData().catch(() => {}); // nothing of this person's work stays on the device
    disablePush();
    setAlarms([]);
    seenAlarms.current.clear();
    setToken(null);
    setAuthed(false);
    nativeChat.current = null;
    desktop?.chatNotificationSession?.(null);
    setTeams(null);
    dispatch({ type: 'reset' });
  }, []);

  // The open team requires two-step sign-in and this person hasn't turned it on
  const [needs2fa, setNeeds2fa] = useState(null);
  const [needsVerify, setNeedsVerify] = useState(null); // new account: confirm the email address first
  useEffect(() => { setNeeds2fa(null); }, [teamId]);
  useEffect(() => {
    const h = (e) => setNeeds2fa(e.detail || {});
    const t = (e) => toast(e.detail);
    window.addEventListener('qc:needs-2fa', h);
    const v = (e) => setNeedsVerify(e.detail || {});
    window.addEventListener('qc:verify-email', v);
    window.addEventListener('qc:toast', t);
    return () => { window.removeEventListener('qc:verify-email', v); window.removeEventListener('qc:needs-2fa', h); window.removeEventListener('qc:toast', t); };
  }, [toast]);

  // Removed from the open team, or it was deleted: go back to the team picker
  useEffect(() => {
    const h = (e) => {
      if (!teamIdRef.current) return;
      chooseTeam(null, e.detail?.reason === 'deactivated' ? e.detail.error : e.detail?.reason === 'not_member' ? 'You are no longer a member of that team.' : null);
      loadTeams().catch(() => {});
    };
    window.addEventListener('qc:team-lost', h);
    return () => window.removeEventListener('qc:team-lost', h);
  }, [chooseTeam, loadTeams]);

  // Opened from a notification (?team=…&chat=…|task=…|call=…), or a notification was clicked while open
  const pendingOpen = useRef(opening ? { place: opening } : null);
  const [, bumpOpen] = useState(0);
  const [reconcile, setReconcile] = useState(0); // bump to put the address back in step when the screen itself didn't change
  const openTarget = useCallback((t) => {
    if (!t) return;
    pendingOpen.current = t;
    if (t.team && Number(t.team) !== teamIdRef.current) chooseTeam(Number(t.team));
    else bumpOpen((n) => n + 1);
  }, [chooseTeam]);
  useEffect(() => {
    if (!signedInToken || !desktop?.chatNotification || !desktop?.onChatNotificationAction) return;
    const scope = newKey();
    nativeChat.current = { scope, token:signedInToken, server:signedInServer };
    desktop.chatNotificationSession(scope);
    const pending = new Set();
    const dispose = desktop.onChatNotificationAction(async event => {
      if (event?.scope !== scope || nativeChat.current?.scope !== scope ||
          getToken() !== signedInToken || getServerUrl() !== signedInServer ||
          ![event.team_id,event.conversation_id].every(n => Number.isSafeInteger(n) && n > 0)) return;
      if (event.kind === 'open') {
        setFocusTaskId(null);
        openTarget({team:event.team_id, chat:event.conversation_id});
      } else if (event.kind === 'reply' && Number.isSafeInteger(event.message_id) && event.message_id > 0 &&
          typeof event.id === 'string' && /^[a-f0-9-]{36}$/.test(event.id) && typeof event.body === 'string' &&
          event.body.trim() && event.body.length <= 8000 && !pending.has(event.id)) {
        pending.add(event.id);
        let ok = false;
        try {
          await api(`/conversations/${event.conversation_id}/messages`, { method:'POST', teamId:event.team_id,
            teamEvents:false, retries:2, body:{ body:event.body, client_key:event.id, reply_to_id:event.message_id } });
          ok = true;
        } catch { /* Report once outside the app window, without exposing the text. */ }
        finally {
          pending.delete(event.id);
          desktop.finishChatNotification?.({scope,id:event.id,ok});
        }
      }
    });
    return () => {
      nativeChat.current = null;
      desktop.chatNotificationSession(null);
      dispose?.();
    };
  }, [signedInToken, signedInServer, openTarget]);

  const showChatNotification = useCallback(alert => {
    const {team_id,conversation_id,message_id}=alert||{};
    if (![team_id,conversation_id,message_id].every(n=>Number.isSafeInteger(n)&&n>0)) return false;
    const chat = nativeChat.current;
    if (chat && chat.token === getToken() && chat.server === getServerUrl()) {
      desktop.chatNotification({...alert,scope:chat.scope});
      return true;
    }
    return false;
  }, []);

  useEffect(() => {
    if (!authed) return;
    try {
      const q = new URLSearchParams(location.search);
      const t = { team: q.get('team'), chat: q.get('chat'), task: q.get('task'), call: q.get('call'), page: q.get('page'), event: q.get('event'), view: ['inbox','digest','plans'].includes(q.get('view')) ? q.get('view') : null, sharedChat: q.get('shared_chat'), form: q.get('form') };
      if (t.team || t.chat || t.task || t.call || t.page || t.event || t.view || t.sharedChat || t.form || q.has('template')) {
        ['team', 'chat', 'task', 'call', 'page', 'event', 'view', 'shared_chat', 'form', 'template'].forEach((k) => q.delete(k));
        history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : ''));
        openTarget(t);
      }
    } catch { /* ignore */ }
    const onMsg = (e) => { if (e.data?.type === 'open') openTarget(e.data); };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [authed, openTarget]);
  useEffect(() => {
    const t = pendingOpen.current;
    if (!authed || !t) return;
    if (t.place && t.place.team !== teamId) { // a link into another workspace
      if (!teams) return;
      if (teams.some((x) => x.id === t.place.team && x.active !== false)) { chooseTeam(t.place.team); return; }
      pendingOpen.current = null;
      forgetOpeningPlace();
      toast('That link is for a workspace you’re not in. Ask the person who sent it to invite you.', 'info');
      // The screen hasn't changed, so put the address back to where we still are (otherwise it keeps the bad link).
      how.current = 'replace';
      setReconcile((n) => n + 1);
      return;
    }
    if (!s.loaded || (t.team && Number(t.team) !== teamId)) return;
    pendingOpen.current = null;
    forgetOpeningPlace();
    bumpOpen((n) => n + 1);
    if (t.place) { land(t.place); return; }
    if (t.sharedChat && Number(t.sharedChat) > 0) setRoute({ view: 'shared', id: Number(t.sharedChat) });
    else if (t.form && Number(t.form) > 0) setRoute({ view: 'workflows', form: Number(t.form) });
    else if (t.chat) setRoute({ view: 'messages', id: Number(t.chat) });
    else if (t.page) setRoute({ view: 'notebooks', page: Number(t.page) });
    else if (t.task) setOpenTaskId(Number(t.task));
    else if (t.event) setRoute({ view: 'events', id: Number(t.event) });
    else if (['inbox', 'digest', 'plans'].includes(t.view)) setRoute({ view: t.view });
    // (a call rings by itself as soon as this window connects)
  });
  const land = ({ route: to, task }) => {
    const withTask = () => { setFocusTaskId(null); setOpenTaskId(task || null); }; // together with the screen, never before it
    const has = { project: s.projects, person: s.users, saved: s.views, messages: s.conversations }[to.view];
    if (to.id && has && !has[to.id]) {
      toast('That was deleted, or it isn’t shared with you', 'info');
      setRoute({ view: to.view === 'messages' ? 'messages' : 'home' }, 'replace', withTask);
    } else setRoute(to, null, withTask);
  };
  const openPlace = (place) => {
    if (place.team === teamId && s.loaded) land(place);
    else openTarget({ place });
  };
  usePlaceHistory({ ready: authed && !!teamId && s.loaded && !pendingOpen.current, teamId, route, taskId: openTaskId, reconcile, how, onPlace: openPlace });
  // A link to somewhere in this same Agram (in a chat, a comment or a page) opens here, not in a new window
  const openPlaceRef = useRef(openPlace);
  openPlaceRef.current = openPlace;
  useEffect(() => {
    if (!authed) return undefined;
    const onClick = (e) => {
      if (e.defaultPrevented || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      const place = placeFromLink(e.target.closest?.('a[href]')?.href, getServerUrl());
      if (place) { e.preventDefault(); openPlaceRef.current(place); }
    };
    // Browsers have Alt+← and Alt+→ already
    const onKey = (e) => {
      if (!desktop || !e.altKey || e.ctrlKey || e.shiftKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      if (e.key === 'ArrowLeft') history.back(); else history.forward();
    };
    document.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', onClick); document.removeEventListener('keydown', onKey); };
  }, [authed]);
  const copyLink = useCallback((to = routeRef.current, task = null) => {
    const link = placeLink(getServerUrl(), teamIdRef.current, to, task);
    if (!link) return;
    Promise.resolve().then(() => navigator.clipboard.writeText(link))
      .then(() => toast('Link copied. It opens for people who can already see this.', 'success'))
      .catch(() => toast('Couldn’t copy the link', 'error'));
  }, [toast]);

  // Signed in: know which teams this person is in (for the picker and the switcher)
  useEffect(() => {
    if (!authed) return;
    loadTeams().then((list) => {
      if (teamIdRef.current && !list.some((t) => t.id === teamIdRef.current)) chooseTeam(null);
      else if (!teamIdRef.current && list.length === 1) chooseTeam(list[0].id);
    }).catch(() => {});
  }, [authed, loadTeams, chooseTeam]);

  useEffect(() => {
    const h = () => signOut({ expired: true });
    window.addEventListener('qc:signed-out', h);
    return () => window.removeEventListener('qc:signed-out', h);
  }, [signOut]);

  const bootData = useRef(null);
  const boot = useCallback(async () => {
    const bootTeam = teamIdRef.current, bootToken = getToken();
    let data, tasks, convs;
    try {
      [data, tasks, convs] = await Promise.all([api('/bootstrap', { retries: 1 }), api('/tasks?parent=any', { retries: 1 }), api('/conversations').catch(() => [])]);
    } catch (e) {
      // No connection: open the copy kept on this device, and keep trying in the background
      if (!isNetworkError(e)) throw e;
      const snap = await loadSnapshot(teamIdRef.current);
      if (!snap) throw e;
      bootData.current = snap.data;
      dispatch({ type: 'boot', data: snap.data, tasks: snap.tasks });
      dispatch({ type: 'conversations', list: snap.convs || [] });
      dispatch({ type: 'offline-copy', value: snap.saved_at });
      return;
    }
    bootData.current = data;
    dispatch({ type: 'boot', data, tasks });
    dispatch({ type: 'conversations', list: convs });
    dispatch({ type: 'offline-copy', value: null });
    saveSnapshot(teamIdRef.current, { data, tasks, convs }).catch(() => {});
    // Quietly keep the details (checklists, comments) of my open tasks on the device too, for offline use
    setTimeout(async () => {
      const mine = tasks.filter((t) => t.assignee_ids?.includes(data.me.id) && t.status !== 'done').sort((x, y) => (y.updated_at || '').localeCompare(x.updated_at || '')).slice(0, 30);
      for (const t of mine) {
        try { kvSet(`task:${t.id}`, await api(`/tasks/${t.id}`, { retries: 0 })); } catch { break; }
        await new Promise((r) => setTimeout(r, 150));
      }
    }, 4000);
    enablePush();
    if (data.teams) setTeams(data.teams);
    desktop?.setBadge?.(data.unread);
    // Catch up on notifications that arrived while this device was offline or the app was closed
    if (data.unread > 0) {
      try {
        const list = await api('/notifications');
        if (getToken() !== bootToken || teamIdRef.current !== bootTeam) return;
        list.filter(n => recentReminder(n) && (!n.task_id || tasks.find(t => t.id === n.task_id)?.status !== 'done')).reverse().forEach(n => queueReminder(n, bootTeam, data.me.id));
        dispatch({ type: 'notifications', list });
        const key = `qc.lastNotified.${data.me.id}`;
        const last = Number(localStorage.getItem(key) || 0);
        const fresh = list.filter((n) => n.type !== 'reminder' && !n.read && n.id > last).reverse();
        if (last && fresh.length) {
          if (fresh.length <= 3) fresh.forEach((n) => showSystemNotification({ ...n, team_id: bootTeam }, () => n.task_id && setOpenTaskId(n.task_id)));
          else showSystemNotification({ type: 'summary', message: `You have ${fresh.length} new updates: assignments, mentions and more. Open your Inbox to catch up.` }, () => setRoute({ view: 'inbox' }));
        }
        if (list[0]) localStorage.setItem(key, String(Math.max(last, list[0].id)));
      } catch { /* non-fatal */ }
    }
  }, [queueReminder]);

  useEffect(() => {
    if (!authed || !teamId) return;
    boot().catch((e) => { if (!e.reason) toast(e.message, 'error'); });
    const stop = connectRealtime((msg) => {
      const { type, payload } = msg;
      if (type === 'message:elsewhere') {
        const {team_id,conversation_id,message_id}=payload||{};
        if (team_id === teamIdRef.current || ![team_id,conversation_id,message_id].every(n=>Number.isSafeInteger(n)&&n>0)) return;
        if (showChatNotification(payload)) return;
        const title = [payload.sender, payload.team_name].filter(Boolean).join(' · ');
        showSystemNotification({ type: 'message', title, message: payload.preview, team_id, conversation_id },
          () => openTarget({ team:team_id, chat:conversation_id }));
        return;
      }
      // Something happened in one of my other teams: tell me, and count it on that team
      if (type === 'notification' && payload.team_id && payload.team_id !== teamIdRef.current) {
        loadTeams().catch(() => {});
        if (payload.type === 'reminder') queueReminder(payload);
        else showSystemNotification({ ...payload, message: `${payload.team_name}: ${payload.message}` },
          () => openTarget({ team: payload.team_id, task: payload.task_id }));
        return;
      }
      // Someone is calling me in another of my teams: offer to switch (the call rings there on arrival)
      if (type === 'team:activity') { loadTeams().catch(() => {}); return; }
      if (type === 'call:elsewhere') {
        if (payload.team_id === teamIdRef.current) return;
        const go = () => chooseTeam(payload.team_id);
        desktop?.notify?.({ title: `${payload.caller} is calling you`, body: `${payload.team_name}: switch to answer`, urgent: true });
        toast(`📞 ${payload.caller} is calling you in ${payload.team_name}`, 'notify', { label: 'Switch & answer', run: go });
        return;
      }
      // Shared chats (with other organisations) are not tied to the team that is open: the screen listens for these.
      if (typeof type === 'string' && type.startsWith('shared:')) {
        window.dispatchEvent(new CustomEvent('qc:shared', { detail: { type, payload } }));
        const r = routeRef.current;
        if (type === 'shared:message' && payload?.author_id !== stateRef.current.me?.id && !(r.view === 'shared' && r.id === payload?.chat_id && document.hasFocus()))
          toast(`${payload?.author?.name || 'Someone'}${payload?.author?.org ? ` (${payload.author.org})` : ''}: ${String(payload?.body || '').slice(0, 80)}`, 'notify', { label: 'Open', run: () => setRoute({ view: 'shared', id: payload.chat_id }) });
        return;
      }
      if (typeof type === 'string' && type.startsWith('workflow:')) { window.dispatchEvent(new CustomEvent('qc:team-event', { detail: { type, payload } })); return; }
      if (type === 'teams:changed' || type === 'team:deleted') { loadTeams().catch(() => {}); if (type === 'team:deleted') chooseTeam(null, 'That team was deleted by its admin.'); return; }
      if (type === 'team:updated') setTeams((list) => list?.map((t) => (t.id === payload.id ? { ...t, ...payload } : t)));
      if (type === 'message:new') {
        const st = stateRef.current;
        const mine = payload.user_id === st.me?.id;
        const r = routeRef.current;
        const open = r.view === 'messages' && r.id === payload.conversation_id && document.hasFocus();
        if (!st.conversations[payload.conversation_id]) api('/conversations').then((list) => dispatch({ type: 'conversations', list })).catch(() => {});
        dispatch({ type: 'message:new', m: payload, mine, open });
        if (!mine && !open && payload.kind !== 'call') {
          const who = st.users[payload.user_id]?.name || 'Someone';
          const c = st.conversations[payload.conversation_id];
          const where = c?.kind === 'team' ? ' in Everyone' : c?.kind === 'group' ? ` in ${c.name || 'a group'}` : '';
          const text = payload.kind === 'file' ? `sent a file: ${payload.body}` : payload.body;
          const go = () => setRoute({ view: 'messages', id: payload.conversation_id });
          if (!showChatNotification({team_id:teamIdRef.current,team_name:st.team?.name,conversation_id:payload.conversation_id,
            message_id:payload.id,sender:`${who}${where}`,preview:text.replace(/@\[([^\]]+)\]\(\d+\)/g,'@$1').slice(0,200)})) {
            showSystemNotification({ type:'message', title:`${who}${where}`, message:text.replace(/@\[([^\]]+)\]\(\d+\)/g,'@$1').slice(0,240), team_id:teamIdRef.current, conversation_id:payload.conversation_id }, go);
          }
        }
      }
      if (type === 'conversation:read') dispatch({ type: 'conversation:seen', p: payload });
      if (type === 'conversation:updated') api('/conversations').then((list) => dispatch({ type: 'conversations', list })).catch(() => {});
      if (type === 'task:created' || type === 'task:updated') dispatch({ type: 'task', task: payload });
      else if (type === 'task:deleted') dispatch({ type: 'task:deleted', id: payload.id });
      else if (type === 'user:updated') dispatch({ type: 'user', user: payload });
      else if (type === 'project:updated') dispatch({ type: 'project', project: payload });
      else if (type === 'user:deleted') dispatch({ type: 'user:deleted', id: payload.id });
      else if (type === 'project:deleted') dispatch({ type: 'project:deleted', id: payload.id });
      else if (type === 'label:updated') dispatch({ type: 'label', label: payload });
      else if (type === 'label:deleted') dispatch({ type: 'label:deleted', id: payload.id });
      else if (type === 'presence') dispatch({ type: 'online', online: payload.online });
      else if (type === 'import:done') boot().catch(() => {});
      else if (type === 'template:updated') dispatch({ type: 'template', template: payload });
      else if (type === 'template:deleted') dispatch({ type: 'template:deleted', id: payload.id });
      else if (type === 'view:updated') dispatch({ type: 'view', view: payload });
      else if (type === 'view:deleted') dispatch({ type: 'view:deleted', id: payload.id });
      else if (type === 'team:updated') dispatch({ type: 'team', team: payload });
      else if (type === 'workspace:plan' && Number(payload?.id) === teamIdRef.current) dispatch({ type: 'workspace:plan', plan: payload });
      else if (type === 'team:calendar') dispatch({ type: 'calendar', calendar: payload });
      else if (type === 'activity') dispatch({ type: 'activity', entry: payload });
      else if (type === 'notification') {
        dispatch({ type: 'notification', n: payload });
        try { localStorage.setItem(`qc.lastNotified.${payload.user_id}`, String(payload.id)); } catch { /* ignore */ }
        const open = payload.task_id ? () => setOpenTaskId(payload.task_id) : payload.type === 'digest' ? () => setRoute({ view: 'digest' }) : null;
        if (payload.type === 'reminder') queueReminder(payload, teamIdRef.current, stateRef.current.me?.id);
        else {
          showSystemNotification(payload, () => open?.());
          toast(payload.message, 'notify', open ? { label: payload.task_id ? 'Open' : 'View digest', run: open } : null);
        }
      }
      listeners.current.forEach((fn) => fn(msg));
    }, (value) => {
      dispatch({ type: 'connected', value });
      // Back online: send what was done offline first, then load the latest
      if (value) flushOutbox(teamIdRef.current).catch(() => {}).finally(() => boot().catch(() => {}));
    }, { crossTeamChat: !!desktop?.chatNotification ||
      (typeof Notification !== 'undefined' && Notification.permission === 'granted') });
    return stop;
  }, [authed, teamId, boot, toast, chooseTeam, loadTeams, queueReminder, showChatNotification, openTarget]);

  useEffect(() => { desktop?.setBadge?.(s.unread); }, [s.unread]);

  // ---- offline: keep a fresh copy of the team's work on this device, and sync the outbox -----------------
  useEffect(() => {
    if (!s.loaded || !teamId || !bootData.current || s.offlineCopy) return undefined;
    const t = setTimeout(() => saveSnapshot(teamId, { data: { ...bootData.current, me: s.me, users: Object.values(s.users), projects: Object.values(s.projects) }, tasks: Object.values(s.tasks), convs: Object.values(s.conversations || {}) }).catch(() => {}), 3000);
    return () => clearTimeout(t);
  }, [s.tasks, s.loaded, teamId, s.offlineCopy]); // eslint-disable-line react-hooks/exhaustive-deps
  const [outboxCount, setOutboxCount] = useState(0);
  useEffect(() => {
    if (!teamId) return undefined;
    outboxItems(teamId).then((l) => setOutboxCount(l.length)).catch(() => {});
    const off = onOutbox((ev) => {
      outboxItems(teamIdRef.current).then((l) => setOutboxCount(l.length)).catch(() => {});
      if (ev.type === 'sent' && ev.item.kind === 'task-create') { dispatch({ type: 'task:deleted', id: ev.item.ref }); if (ev.result?.id) dispatch({ type: 'task', task: ev.result }); }
      if (ev.type === 'sent' && ev.item.kind === 'task' && ev.result?.id) dispatch({ type: 'task', task: ev.result });
      if (ev.type === 'failed') toast(`A change made offline couldn't be saved (${ev.item.label || 'change'}): ${ev.error}`, 'error');
      if (ev.type === 'flushed' && ev.sent) toast(`✓ Back online: ${ev.sent} ${ev.sent === 1 ? 'change' : 'changes'} made offline ${ev.sent === 1 ? 'is' : 'are'} saved`, 'success');
    });
    const online = () => flushOutbox(teamIdRef.current).catch(() => {});
    window.addEventListener('online', online);
    const iv = setInterval(() => { if (navigator.onLine) online(); }, 20000);
    return () => { off(); window.removeEventListener('online', online); clearInterval(iv); };
  }, [teamId, toast]);
  const offlineToastAt = useRef(0);
  const savedOffline = useCallback(() => {
    if (Date.now() - offlineToastAt.current > 60e3) { offlineToastAt.current = Date.now(); toast("You're offline. Saved on this device: it will sync when you're back online."); }
  }, [toast]);

  /** Celebrate any newly earned achievement (computed on this device). */
  const announceAchievements = useCallback(() => {
    const st = stateRef.current;
    if (!st.me || st.workspacePlan?.capabilities?.journey === false) return;
    for (const a of checkAchievements(personalStats(Object.values(st.tasks), st.me.id), st.me.id)) {
      chime('achievement');
      celebrate();
      toast(`${a.icon} Achievement unlocked: ${a.title}. ${a.text}.`, 'success');
    }
  }, [toast]);
  useEffect(() => { if (s.loaded) announceAchievements(); }, [s.loaded, announceAchievements]);

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);

  // ---- actions ---------------------------------------------------------------
  const actions = useMemo(() => {
    const run = async (p) => { try { return await p; } catch (e) { toast(e.message, 'error'); throw e; } };
    return {
      async createTask(data, { clientKey = newKey(), onlineOnly = false, teamId = teamIdRef.current } = {}) {
        const labelIds = [...(data.label_ids || [])];
        for (const name of data.label_names || []) {
          const l = await run(api('/labels', { method: 'POST', body: { name }, teamId }));
          dispatch({ type: 'label', label: l });
          labelIds.push(l.id);
        }
        const { label_names, ...rest } = data;
        const body = { ...rest, label_ids: labelIds, client_key: clientKey };
        try {
          const t = await api('/tasks', { method: 'POST', body, teamId });
          dispatch({ type: 'task', task: t });
          return t;
        } catch (e) {
          if (onlineOnly || !isNetworkError(e)) { toast(e.message, 'error'); throw e; }
          // Offline: show it straight away and create it on the server when the connection is back
          const st = stateRef.current;
          const temp = { id: -Date.now(), title: body.title, description: body.description || '', status: body.status || 'todo', priority: body.priority || 'medium', project_id: body.project_id || null, parent_id: body.parent_id || null,
            due_date: body.due_date || null, start_date: body.start_date || null, due_time: body.due_time || null, start_time: body.start_time || null, assignee_ids: body.assignee_ids || [], label_ids: labelIds, assignments: [], blocked_by: [],
            creator_id: st.me.id, visibility: body.visibility || 'team', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), subtask_total: 0, subtask_done: 0, checklist_total: 0, checklist_done: 0, comment_count: 0, offline: true };
          dispatch({ type: 'task', task: temp });
          await queue({ team: teamId, method: 'POST', path: '/tasks', body, kind: 'task-create', ref: temp.id, label: `new task “${body.title}”` });
          savedOffline();
          return temp;
        }
      },
      async updateTask(id, changes) {
        const prev = stateRef.current.tasks[id];
        if (prev) dispatch({ type: 'task', task: { ...prev, ...changes, id } }); // optimistic
        try {
          const t = await api(`/tasks/${id}`, { method: 'PATCH', body: changes });
          dispatch({ type: 'task', task: t });
          if (changes.status === 'done' && prev && prev.status !== 'done') {
            celebrate(lastPointer.x != null ? lastPointer : null);
            const me = stateRef.current.me;
            const today = new Date().toDateString();
            const n = Object.values(stateRef.current.tasks).filter((x) => x.assignee_ids.includes(me.id) && x.completed_at && new Date(x.completed_at).toDateString() === today).length;
            toast(`${cheer()} ${n > 0 ? `${n} done today.` : ''}`, 'success', { label: 'Undo', keep: true, run: () => {
              // Back to where it was; the next copy of a repeating task goes away again
              api(`/tasks/${id}`, { method: 'PATCH', body: { status: prev.status, ...(t.next_task_id ? { undo_next: t.next_task_id } : {}) } })
                .then((back) => { dispatch({ type: 'task', task: back }); toast(`“${back.title}” is open again`); }, (e) => toast(e.message, 'error'));
            } });
            chime();
            setTimeout(() => announceAchievements(), 900);
          }
          return t;
        } catch (e) {
          if (isNetworkError(e) && id > 0) {
            await queue({ team: teamIdRef.current, method: 'PATCH', path: `/tasks/${id}`, body: changes, kind: 'task', ref: id, label: `“${prev?.title || 'task'}”` });
            savedOffline();
            return { ...prev, ...changes, id };
          }
          if (prev) dispatch({ type: 'task', task: prev });
          toast(e.message, 'error');
          throw e;
        }
      },
      async bulkUpdate(ids, changes) {
        const list = await run(api('/tasks/bulk', { method: 'POST', body: { ids, changes } }));
        dispatch({ type: 'tasks', tasks: list });
        toast(`Updated ${list.length} task${list.length === 1 ? '' : 's'}`, 'success');
      },
      async bulkDelete(ids) {
        await run(api('/tasks/bulk', { method: 'POST', body: { ids, action: 'delete' } }));
        ids.forEach((id) => dispatch({ type: 'task:deleted', id }));
        toast(`${ids.length} task${ids.length === 1 ? '' : 's'} deleted permanently`);
      },
      async deleteTask(id) {
        await run(api(`/tasks/${id}`, { method: 'DELETE' }));
        dispatch({ type: 'task:deleted', id });
        toast('Task deleted permanently');
      },
      async acceptTask(id) {
        const t = await run(api(`/tasks/${id}/accept`, { method: 'POST' }));
        dispatch({ type: 'task', task: t });
        toast('Accepted. It is on your list now.', 'success');
      },
      async declineTask(id, reason) {
        const t = await run(api(`/tasks/${id}/decline`, { method: 'POST', body: { reason } }));
        dispatch({ type: 'task', task: t });
        toast('Declined. The assigner has been told why.');
      },
      async nudge(id, message) {
        const r = await run(api(`/tasks/${id}/nudge`, { method: 'POST', body: { message } }));
        toast(`Nudge sent to ${r.nudged} ${r.nudged === 1 ? 'person' : 'people'}`, 'success');
      },
      async testNotification() { await run(api('/notifications/test', { method: 'POST' })); },
      // My Day (dates are the person's local day)
      async getMyDay(day) { return run(api(`/my-day?day=${day}`)); },
      async addToMyDay(taskId, day, quiet) { const r = await run(api('/my-day', { method: 'POST', body: { day, task_id: taskId } })); if (!quiet) toast('Added to My Day', 'success'); return r; },
      async removeFromMyDay(taskId, day) { return run(api(`/my-day/${taskId}?day=${day}`, { method: 'DELETE' })); },
      async orderMyDay(day, taskIds) { return run(api('/my-day/order', { method: 'PATCH', body: { day, task_ids: taskIds } })); },
      // Reminders
      async addReminder(taskId, when, note) {
        const r = await run(api('/reminders', { method: 'POST', body: { task_id: taskId, remind_at: when.toISOString(), note } }));
        toast(`Reminder set for ${when.toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' })}`, 'success');
        return r;
      },
      async listReminders() { return run(api('/reminders')); },
      async deleteReminder(id) { return run(api(`/reminders/${id}`, { method: 'DELETE' })); },
      // Templates
      async saveTemplate(name, fromTaskId) { const t = await run(api('/templates', { method: 'POST', body: { name, from_task_id: fromTaskId } })); dispatch({ type: 'template', template: t }); toast(`Saved template “${name}”`, 'success'); return t; },
      async deleteTemplate(id) { await run(api(`/templates/${id}`, { method: 'DELETE' })); dispatch({ type: 'template:deleted', id }); },
      async useTemplate(id, overrides, teamId = teamIdRef.current) { const t = await run(api(`/templates/${id}/use`, { method: 'POST', body: overrides, teamId })); dispatch({ type: 'task', task: t }); return t; },
      // Saved views
      async saveView(name, config, shared) { const v = await run(api('/views', { method: 'POST', body: { name, config, shared } })); dispatch({ type: 'view', view: v }); toast(`Saved view “${name}”`, 'success'); return v; },
      async deleteView(id) { await run(api(`/views/${id}`, { method: 'DELETE' })); dispatch({ type: 'view:deleted', id }); },
      async saveProjectNotes(id, notes) { const p = await run(api(`/projects/${id}/notes`, { method: 'PATCH', body: { notes } })); dispatch({ type: 'project', project: p }); return p; },
      async createLabel(name, color) {
        const l = await run(api('/labels', { method: 'POST', body: { name, color } }));
        dispatch({ type: 'label', label: l });
        return l;
      },
      async deleteLabel(id) { await run(api(`/labels/${id}`, { method: 'DELETE' })); dispatch({ type: 'label:deleted', id }); },
      async saveProject(p) {
        const out = await run(api(p.id ? `/projects/${p.id}` : '/projects', { method: p.id ? 'PATCH' : 'POST', body: p }));
        dispatch({ type: 'project', project: out });
        return out;
      },
      async deleteProject(id, withTasks = false) {
        const r = await run(api(`/projects/${id}${withTasks ? '?with_tasks=1' : ''}`, { method: 'DELETE' }));
        if (withTasks) Object.values(stateRef.current.tasks).filter((t) => t.project_id === id).forEach((t) => dispatch({ type: 'task:deleted', id: t.id }));
        dispatch({ type: 'project:deleted', id });
        toast(withTasks ? `Project and ${r.deleted_tasks} task${r.deleted_tasks === 1 ? '' : 's'} deleted permanently` : 'Project deleted permanently');
      },
      async deleteUser(id, deleteComments = false) {
        await run(api(`/users/${id}${deleteComments ? '?delete_comments=1' : ''}`, { method: 'DELETE' }));
        dispatch({ type: 'user:deleted', id });
        toast('Removed from the team');
      },
      async createTeam(body) { return run(api('/teams', { method: 'POST', body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...body } })); },
      async createPersonalSpace() { return run(api('/teams/personal', { method: 'POST', body: { timezone: Intl.DateTimeFormat().resolvedOptions().timeZone } })); },
      async joinTeam(code) { return run(api('/teams/join', { method: 'POST', body: { code } })); },
      async leaveTeam() { const r = await run(api('/team/leave', { method: 'POST' })); toast('You left the team'); return r; },
      async deleteTeam(confirmName) { return run(api('/team', { method: 'DELETE', body: { confirm_name: confirmName } })); },
      async deleteNotification(id) {
        const r = await run(api(`/notifications/${id}`, { method: 'DELETE' }));
        dispatch({ type: 'notification:deleted', id, unread: r.unread });
      },
      async loadConversations() { dispatch({ type: 'conversations', list: await run(api('/conversations')) }); },
      async startChat(userIds, name) {
        const c = await run(api('/conversations', { method: 'POST', body: { user_ids: userIds, name } }));
        dispatch({ type: 'conversation', c });
        setRoute({ view: 'messages', id: c.id });
        return c;
      },
      markChatRead(id, lastId) { dispatch({ type: 'conversation:read', id }); return api(`/conversations/${id}/read`, { method: 'POST', body: { last_id: lastId } }).catch(() => {}); },
      async transferTask(id, toUserId, note, fromUserId) {
        const t = await run(api(`/tasks/${id}/transfer`, { method: 'POST', body: { to_user_id: toUserId, note, from_user_id: fromUserId } }));
        dispatch({ type: 'task', task: t });
        toast('Task transferred', 'success');
        return t;
      },
      async clearNotifications() {
        await run(api('/notifications', { method: 'DELETE' }));
        dispatch({ type: 'notification:deleted', id: null, unread: 0 });
        toast('Inbox cleared');
      },
      async startTimer(taskId) { const t = await run(api(`/tasks/${taskId}/timer/start`, { method: 'POST' })); dispatch({ type: 'timer', timer: t }); },
      async stopTimer() { await run(api('/timer/stop', { method: 'POST' })); dispatch({ type: 'timer', timer: null }); },
      async loadNotifications() { dispatch({ type: 'notifications', list: await run(api('/notifications')) }); },
      async markRead(ids) {
        const r = await run(api('/notifications/read', { method: 'POST', body: { ids } }));
        dispatch({ type: 'unread', value: r.unread, ids });
      },
      async loadActivity() { dispatch({ type: 'activity:list', list: await run(api('/activity?limit=60')) }); },
      async updateMe(body) {
        const { token, ...u } = await run(api('/me', { method: 'PATCH', body }));
        if (token) setToken(token);
        dispatch({ type: 'user', user: u });
        return u;
      },
      async updateUser(id, body) { const u = await run(api(`/users/${id}`, { method: 'PATCH', body })); dispatch({ type: 'user', user: u }); return u; },
      async updateTeam(body) { const t = await run(api('/team', { method: 'PATCH', body })); dispatch({ type: 'team', team: t }); return t; },
      api: (path, opts) => run(api(path, opts)),
    };
  }, [toast, savedOffline]);

  /** After sign-in or sign-up: open the team they just joined, the one they used last, or their only team. */
  const signedIn = useCallback((token, list, openTeam) => {
    setToken(token);
    if (list) setTeams(list);
    const pick = openTeam || (list?.some((t) => t.id === getTeamId()) ? getTeamId() : list?.length === 1 ? list[0].id : null);
    chooseTeam(pick || null);
    setAuthed(true);
  }, [chooseTeam]);

  // Refresh live entitlements without remounting the workspace or its drafts.
  const syncPlanSnapshot = useCallback(snapshot => {
    const active = teamIdRef.current;
    const token = getToken(), server = getServerUrl();
    if (!active || !token) return;
    const publish = workspace => {
      if (token === getToken() && server === getServerUrl() && active === teamIdRef.current && workspace?.id === active) {
        dispatch({ type: 'workspace:plan', plan: workspace });
      }
    };
    if (snapshot.workspace?.id === active) publish(snapshot.workspace);
    else api('/plans/me', { teamId: active, retries: 0, teamEvents: false }).then(data => publish(data.workspace)).catch(() => {});
  }, []);
  const value = {
    ...s, syncPlanSnapshot, copyLink, activeAlarm: authed ? activeAlarm : null, alarmCount: alarms.length, testAlarm, dismissAlarm, snoozeAlarm, openAlarmTask: (n) => { dismissAlarm(n.key); setFocusTaskId(null); if (n.task_id) openTarget({ team: n.team_id, task: n.task_id }); else if (n.link?.startsWith('event:')) openTarget({ team: n.team_id, event: Number(n.link.slice(6)) }); }, authed, signedIn, signOut, needs2fa, needsVerify, setNeedsVerify, outboxCount, savedOffline, teamId, teams, chooseTeam, loadTeams, setTeams, teamNotice, announceAchievements, toast, toasts, setToasts, route, setRoute, openTaskId, setOpenTaskId, focusTaskId, setFocusTaskId, subscribe, ...actions,
    taskList: useMemo(() => Object.values(s.tasks), [s.tasks]),
    userList: useMemo(() => Object.values(s.users).sort((a, b) => a.name.localeCompare(b.name)), [s.users]),
    projectList: useMemo(() => Object.values(s.projects).sort((a, b) => a.name.localeCompare(b.name)), [s.projects]),
    labelList: useMemo(() => Object.values(s.labels).sort((a, b) => a.name.localeCompare(b.name)), [s.labels]),
    templateList: useMemo(() => Object.values(s.templates).sort((a, b) => a.name.localeCompare(b.name)), [s.templates]),
    viewList: useMemo(() => Object.values(s.views).sort((a, b) => a.position - b.position), [s.views]),
    canManage: s.me && ['admin', 'manager'].includes(s.me.role),
    isAdmin: s.me?.role === 'admin',
    conversationList: useMemo(() => Object.values(s.conversations).sort((a, b) => (a.kind === 'team' ? -1 : b.kind === 'team' ? 1 : String(b.last_message_at).localeCompare(String(a.last_message_at)))), [s.conversations]),
    chatUnread: useMemo(() => Object.values(s.conversations).reduce((n, c) => n + (c.unread || 0), 0), [s.conversations]),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function showSystemNotification(n, onClick) {
  const title = n.title || { reminder: 'Reminder', digest: 'Your morning brief', assigned: 'New task for you', mention: 'You were mentioned', nudge: 'Friendly nudge', declined: 'Task declined', accepted: 'Task accepted', test: `${document.title.split(' · ')[0] || 'Agram'} notifications`, message: 'New message', deadline: 'Deadline changed', call: 'Incoming call' }[n.type] || document.title.split(' · ')[0] || 'Agram';
  if (desktop?.notify) return desktop.notify({ title, body: n.message, taskId: n.task_id, view: n.type === 'digest' ? 'digest' : n.type === 'summary' ? 'inbox' : n.type === 'message' ? 'messages' : null });
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (!isAndroidApp() && document.hasFocus() && !(n.type === 'assigned' && isPhonePushClient()) && !['test', 'message'].includes(n.type)) return;
  const kind = ['message', 'call', 'reminder'].includes(n.type) ? n.type : 'notification';
  const tag = n.conversation_id ? `chat-${n.team_id}-${n.conversation_id}`
    : n.call_id ? `call-${n.call_id}` : n.id ? `n-${n.team_id}-${n.id}` : '';
  const payload = { kind, ...(n.type === 'assigned' ? { event_type: 'assigned' } : {}),
    body:n.message, tag, call_id:n.call_id, team_id:n.team_id,
    conversation_id:n.conversation_id, task_id:n.task_id, link:n.link,
    view:n.type === 'digest' ? 'digest' : 'inbox' };
  void showPushNotification(title, payload).then(shown => {
    if (shown || isAndroidApp()) return;
    try {
      const notif = new Notification(title, { body:n.message, icon:'./logo.png', ...(tag ? { tag } : {}) });
      notif.onclick = () => { window.focus(); onClick?.(); notif.close(); };
    } catch { /* no browser constructor support */ }
  });
}
