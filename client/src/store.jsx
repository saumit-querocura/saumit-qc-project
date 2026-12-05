import { createContext, useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { kvSet, isNetworkError, loadSnapshot, saveSnapshot, queue, flushOutbox, onOutbox, outboxItems, clearOfflineData } from './offline.js';
import { api, connectRealtime, desktop, getServerUrl, getTeamId, getToken, newKey, setServerUrl, setTeamId, setToken } from './api.js';
import { celebrate, cheer, lastPointer } from './celebrate.js';
import { checkAchievements, chime, personalStats } from './achievements.js';
import { disablePush, enablePush, isAndroidApp, showPushNotification } from './push.js';
import { alarmKey, addAlarm, removeAlarm, snoozeAlarm as postponeAlarm, nextAlarm, recentReminder } from './alarm-state.js';

const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);

const byId = (list) => Object.fromEntries(list.map((x) => [x.id, x]));

const initial = {
  loaded: false, me: null, team: {}, users: {}, projects: {}, labels: {}, tasks: {},
  online: [], timer: null, unread: 0, notifications: null, connected: false, activity: [], templates: {}, views: {},
  conversations: {},
};

function reducer(s, a) {
  switch (a.type) {
    case 'calendar': return { ...s, calendar: a.calendar };
    case 'boot':
      return { ...s, loaded: true, calendar: a.data.calendar || { work_days: [1, 2, 3, 4, 5], holidays: [] }, me: a.data.me, team: a.data.team, users: byId(a.data.users), projects: byId(a.data.projects),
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
  const chooseTeam = useCallback((id, notice = null) => {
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
  const [route, setRoute] = useState({ view: 'home' });
  const routeRef = useRef(route);
  routeRef.current = route;
  // Lets automated checks move between pages (navigation only)
  useEffect(() => { window.__setRoute = setRoute; return () => { delete window.__setRoute; }; }, []);
  const [openTaskId, setOpenTaskId] = useState(null);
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
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 6000 : 4000);
  }, []);

  const signOut = useCallback(() => {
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
  const pendingOpen = useRef(null);
  const [, bumpOpen] = useState(0);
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
      const t = { team: q.get('team'), chat: q.get('chat'), task: q.get('task'), call: q.get('call'), page: q.get('page'), event: q.get('event'), view: ['inbox','digest'].includes(q.get('view')) ? q.get('view') : null };
      if (t.team || t.chat || t.task || t.call || t.page || t.event || t.view) {
        ['team', 'chat', 'task', 'call', 'page', 'event', 'view'].forEach((k) => q.delete(k));
        history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : ''));
        openTarget(t);
      }
    } catch { /* ignore */ }
    const onMsg = (e) => { if (e.data?.type === 'open') openTarget(e.data); };
    navigator.serviceWorker?.addEventListener('message', onMsg);
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg);
  }, [authed, openTarget]);
  useEf