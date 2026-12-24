// Guidance for newcomers: a personal getting-started list, a tip on each page the first time, and a help centre.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, desktop } from '../api.js';
import { flags } from '../achievements.js';
import { Icon, Modal } from './ui.jsx';
import { appName } from '../brand.js';
import { getLang } from '../i18n.js';
import { testRelays, summarise, KIND_LABEL } from '../relayTest.js';
import { GuideLibrary, openGuide } from './HowItWorks.jsx';

const seen = (k) => { try { return localStorage.getItem(k) === '1'; } catch { return true; } };
const mark = (k) => { try { localStorage.setItem(k, '1'); } catch { /* ignore */ } };

/** Everyone's first steps (members and admins alike), on Home until done or hidden. */
export function GettingStarted({ onQuickAdd }) {
  const { me, team, isAdmin, taskList, conversationList, setRoute, toast } = useStore();
  const key = `qc.started.${team.id}.${me.id}`;
  const [hidden, setHidden] = useState(() => seen(key));
  const adminFirst = isAdmin && !seen(`qc.launchDone.${team.id}`);
  const f = flags(me.id);
  const notifOn = !!desktop || (typeof Notification !== 'undefined' && Notification.permission === 'granted');
  const steps = useMemo(() => [
    { done: !!me.avatar, label: 'Add your photo', hint: 'So teammates recognise you on tasks and in chats', cta: 'Settings', run: () => setRoute({ view: 'settings', tab: 'profile' }) },
    { done: notifOn, label: 'Turn on notifications', hint: 'Get assignments, messages and calls even when the app is closed', cta: 'Turn on', run: () => setRoute({ view: 'settings', tab: 'notifications' }) },
    { done: taskList.some((t) => t.assignee_ids.includes(me.id) && (t.status !== 'todo' && t.status !== 'backlog' || t.progress_pct > 0)), label: 'Move a task forward', hint: 'Tick a checklist step, drag the progress bar, or mark something done', cta: 'My work', run: () => setRoute({ view: 'my' }) },
    { done: conversationList.some((c) => c.last_message?.user_id === me.id) || !!f.sentMessage, label: 'Say hello in Messages', hint: 'Everyone in the team is in the “Everyone” chat', cta: 'Messages', run: () => setRoute({ view: 'messages' }) },
    { done: !!f.plannedDay, label: 'Plan today in My Day', hint: 'Pick the few things that matter today', cta: 'My Day', run: () => setRoute({ view: 'myday' }) },
    { done: taskList.some((t) => t.creator_id === me.id), label: 'Create or assign a task', hint: 'Press N anywhere; give it a due date or a from → to period', cta: 'New task', run: () => onQuickAdd?.({}) },
  ], [me, notifOn, taskList, conversationList, f.sentMessage, f.plannedDay, setRoute, onQuickAdd]);
  const left = steps.filter((s) => !s.done).length;
  useEffect(() => { if (!left && !hidden) { mark(key); setHidden(true); toast(`You've got the hang of ${appName(team.brand)} 🎉`, 'success'); } }, [left, hidden, key, toast, team.brand]);
  if (hidden || adminFirst) return null;
  return (
    <section className="soft-panel launch getting-started">
      <header className="soft-h">
        <h2>Getting started</h2>
        <span className="muted">{`${steps.length - left} of ${steps.length}`}</span>
        <button className="btn ghost sm" style={{ marginLeft: 'auto' }} onClick={() => { mark(key); setHidden(true); }}>Hide</button>
      </header>
      <div className="progress" style={{ marginBottom: 12 }}><i style={{ width: `${((steps.length - left) / steps.length) * 100}%` }} /></div>
      <ol className="launch-steps">
        {steps.map((s) => (
          <li key={s.label} className={s.done ? 'done' : ''}>
            <span className="ls-check">{s.done ? <Icon name="check" size={13} stroke={3} /> : null}</span>
            <div><b>{s.label}</b><span className="muted small">{s.hint}</span></div>
            {!s.done && <button className="btn sm" onClick={s.run}>{s.cta}</button>}
          </li>
        ))}
      </ol>
    </section>
  );
}

const TIPS = {
  messages: ['chat', 'Chat with your team', 'Use “Everyone” for team news, or start a private or group chat with New. Type @ to mention someone, drop files in, and use Call for voice or video.'],
  all: ['board', 'The team board', 'Use Overdue, Blocked or In review to focus the board. Drag a card or use its Move control to change columns.'],
  myday: ['sun', 'How My Day works', 'Add the few tasks you want to move forward today. Your daily goal is to move 3 tasks forward; finishing is great, but any real step counts.'],
  delegated: ['sub', 'Work you handed out', 'Everything you assigned to others: who has accepted, what is waiting, what is at risk, and deadlines that moved (open a task to see why).'],
  notebooks: ['book', 'Notes that look great', 'Type / to insert a block or @ to mention someone.'],
  files: ['paperclip', 'Every document in one place', 'Files from tasks and chats collect here. Click where a file was shared to jump to its task or conversation.'],
  inbox: ['inbox', 'Your inbox', 'Assignments, mentions, deadline changes and reminders land here. Click one to open it; clear old ones whenever you like.'],
  team: ['team', 'Your teammates', 'See everyone’s workload, assign them a task, message them, or start a call.'],
};
/** A short explanation the first time someone opens a page. */
export function PageTip({ view }) {
  const { me, team, callsOn } = useStore();
  const tip = TIPS[view];
  const key = `qc.tip.${view}.${me.id}`;
  const [hidden, setHidden] = useState(() => seen(key));
  useEffect(() => { setHidden(seen(key)); }, [key]);
  if (!tip || hidden) return null;
  const [icon, title, full] = tip;
  // While calls are switched off on the server, don't point people at a Call button they can't see
  const text = callsOn === false ? full.replace(', and use Call for voice or video.', '.') : full;
  return (
    <div className="page-tip" data-tip-view={view} role="note">
      <span className="pt-icon"><Icon name={icon} size={16} /></span>
      <div><b>{title}</b><span className="pt-default-copy">{text}</span>
        {view === 'all' && <span className="pt-board-phone">Swipe or tap a status to jump between columns. Use the arrows on a card to move it.</span>}
      </div>
      <button className="btn sm" onClick={() => { mark(key); setHidden(true); }}>Got it</button>
      {team && null}
    </div>
  );
}

const FAQ = [
  ['Notebooks', 'Who can see my notebook?', 'You choose when you create it (and later under Share): Just me, Chosen people (each can edit or only view), or Whole team. Private notebooks are never shown to anyone else, admins included.'],
  ['Notebooks', 'How do I format a page?', 'Type / anywhere for blocks: headings, checklists, callouts, tables, images, dividers and code. Select text for bold, colours, highlights and links, or to turn it into a task. Paste or drop images straight in.'],
  ['Notebooks', 'What if two people edit the same page?', 'Changes save by themselves and appear for others live. If you both change it at the same moment, Agram asks whose version to keep. Every page has a history (clock icon) you can restore from.'],
  ['Getting started', 'How do I create a task and assign it?', 'Press N (or New task in the sidebar). Type a title, choose who it is for, pick an urgency, and either a “Due by” date or a “From → to” period. The person you assign gets a notification and accepts it.'],
  ['Getting started', 'How do I invite people?', 'Admins: People → Invite people, or Settings → Invites. Send the link; people who already use Agram for another team simply add yours to their account.'],
  ['Getting started', 'Can I be in more than one team?', 'Yes. Click your team’s name at the top of the sidebar to switch, or to create or join another team. One account works for all of them.'],
  ['Tasks', 'What does “At risk” mean?', 'The task is due within 2 days but less than half done, blocked, or nobody is on it. It shows before the task becomes overdue so there is time to act.'],
  ['Tasks', 'How is progress measured?', 'From the checklist and subtasks automatically, or drag the progress bar in the task to set it by hand. Finished tasks are 100%.'],
  ['Tasks', 'I need more time. How do I move a deadline?', 'Open the task, click its date and pick the new one. You will be asked why; the person who gave you the task is told the new date and your reason.'],
  ['Tasks', 'Can I hand a task to someone else?', 'Yes: open the task → Transfer. Add a note; they accept it, and whoever assigned it is told.'],
  ['Tasks', 'What counts towards my daily goal?', 'Moving 3 tasks forward: finishing one, ticking a checklist step, raising its progress, logging 5+ minutes, adding a document, or moving it to In progress or Review.'],
  ['Messages & calls', 'How do I call someone?', 'Open a chat and press Call (voice) or the camera button (video), or use the phone icon on the People page. You can share your screen during the call.'],
  ['Messages & calls', 'Will I get messages and calls when the app is closed?', 'In the Windows app, closing the window keeps it running in the tray. In a browser or on a phone, turn on notifications once in Settings: messages and calls then arrive as system notifications.'],
  ['Messages & calls', 'How do I share a document?', 'Drop it into a chat, or open a task → Documents → Add files. Everything also appears on the Files page.'],
  ['Your account', 'How do I change my photo, name or password?', 'Settings → Profile. Your name and photo are the same in every team you are in.'],
  ['Your account', 'I forgot my password', 'On the sign-in screen, click “Forgot password?” and we email you a link that works for an hour. If email isn’t set up on your server, a team admin can set a temporary password (People → ⋯ → Reset password).'],
  ['Your account', 'I lost my laptop or phone', 'Settings → Change password → “Sign out of all other devices”. Everywhere except the device you’re using is signed out at once.'],
  ['Your account', 'How do I delete my account?', 'Settings → Delete my account. You see exactly what happens in each of your teams first, and can choose to erase everything you added too.'],
  ['Your account', 'Can I use the app in Portuguese?', 'Yes: Settings → Appearance → Language (or the selector on the sign-in screen).'],
  ['Your account', 'How do I delete something for good?', 'Use Delete on the task, comment, file or message. It is erased permanently; admins can also clear old backups in Settings → Data safety.'],
  ['For admins', 'How do I make the app look like ours?', 'Settings → Branding: upload your logo, pick colours, a font and a name for the app. Everyone in your team sees it straight away.'],
  ['For admins', 'How do I start with example work?', 'Settings → Starter packs adds a ready-made project (marketing, events, software and more) you can edit or delete.'],
];
/** Searchable answers to common questions. */
export function HelpCentre({ onClose, onShortcuts, onTour }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const list = FAQ.filter(([, qq, a]) => !q || `${qq} ${a}`.toLowerCase().includes(q.toLowerCase()));
  const groups = [...new Set(list.map((x) => x[0]))];
  return (
    <Modal title="Help" onClose={onClose} wide footer={<>
      <button className="btn ghost" onClick={onTour}><Icon name="star" size={13} /> Replay the welcome tour</button>
      <button className="btn ghost" onClick={onShortcuts}><Icon name="bolt" size={13} /> Keyboard shortcuts</button>
      <span style={{ flex: 1 }} />
      <button className="btn primary" onClick={onClose}>Close</button>
    </>}>
      {!q && <GuideLibrary onOpen={(id) => { onClose(); openGuide(id); }} />}
      <input className="input" autoFocus placeholder="Search help, e.g. deadline, call, invite" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="faq">
        {groups.map((g) => (
          <section key={g}>
            <h5>{g}</h5>
            {list.filter((x) => x[0] === g).map(([, qq, a]) => (
              <div key={qq} className={`faq-item ${open === qq || q ? 'open' : ''}`}>
                <button onClick={() => setOpen(open === qq ? null : qq)}><Icon name="chevron" size={12} /> {qq}</button>
                {(open === qq || q) && <p>{a}</p>}
              </div>
            ))}
          </section>
        ))}
        {!list.length && <p className="hint">Nothing matches. Try another word, or ask in the Everyone chat.</p>}
      </div>
    </Modal>
  );
}

/** Pick a starter pack (used when creating a team, and in Settings). */
export function StarterPicker({ value, onChange, includeBlank = true }) {
  const [packs, setPacks] = useState([]);
  useEffect(() => { api(`/starters?lang=${getLang()}`).then(setPacks).catch(() => {}); }, []);
  return (
    <div className="starter-grid">
      {includeBlank && <button type="button" className={`starter ${!value ? 'on' : ''}`} onClick={() => onChange(null)}><i style={{ background: 'var(--line-strong)' }} /><b>Blank</b><small>Start empty</small></button>}
      {packs.map((p) => (
        <button type="button" key={p.key} className={`starter ${value === p.key ? 'on' : ''}`} onClick={() => onChange(p.key)}>
          <i style={{ background: p.color }} /><b>{p.name}</b><small>{p.project} · {p.tasks} example tasks</small>
        </button>
      ))}
    </div>
  );
}

/** Settings → Starter packs: add a ready-made project any time (admins and managers). */
export function StarterSettings() {
  const { canManage, api: callApi, toast, setRoute } = useStore();
  const [key, setKey] = useState(null);
  const [busy, setBusy] = useState(false);
  if (!canManage) return null;
  const add = () => { setBusy(true); callApi('/team/starter', { method: 'POST', body: { key, lang: getLang() } }).then((r) => { toast('Starter project added', 'success'); setRoute({ view: 'project', id: r.project_id }); }).catch(() => {}).finally(() => setBusy(false)); };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Starter packs</h2></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">Add a ready-made project with example tasks, checklists and dates. Edit it to fit, or delete the whole project later.</span>
        <StarterPicker value={key} onChange={setKey} includeBlank={false} />
        <div><button className="btn primary sm" disabled={!key || busy} onClick={add}>Add this project</button></div>
      </div>
    </section>
  );
}

/** Settings → Delete my account: shows exactly what happens in each team first. */
/** "Download my data": a copy of everything Agram keeps about you (LGPD / GDPR). */
export function MyData() {
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  const get = async () => {
    setBusy(true);
    try {
      const res = await api('/me/export', { raw: true });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Could not prepare your data');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await res.blob());
      a.download = `x-factor-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      toast('Your data was downloaded', 'success');
    } catch (e) { toast(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Your data</h2></div>
      <div className="panel-b" style={{ display: 'grid', gap: 10 }}>
        <span className="hint">Download a copy of everything Agram keeps about you in all your teams: your profile, tasks, comments, messages you sent, time logged, notebooks you own and more.</span>
        <div><button className="btn sm" disabled={busy} onClick={get}><Icon name="download" size={13} /> {busy ? 'Preparing…' : 'Download my data'}</button></div>
      </div>
    </section>
  );
}

export function DeleteAccount() {
  const { signOut, toast } = useStore();
  const [open, setOpen] = useState(false);
  const [plan, setPlan] = useState(null);
  const [pw, setPw] = useState('');
  const [erase, setErase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const start = () => { setOpen(true); setErr(''); api('/me/deletion').then((r) => setPlan(r.teams)).catch((e) => setErr(e.message)); };
  const blocked = plan?.filter((t) => t.action === 'needs_admin') || [];
  const go = async () => {
    setBusy(true); setErr('');
    try { await api('/me', { method: 'DELETE', body: { password: pw, erase_content: erase } }); toast('Your account was deleted'); signOut(); } catch (e) { setErr(e.message); setBusy(false); }
  };
  const what = { leave: 'You leave this team', delete_team: 'You are the only member, so the whole team and everything in it is deleted', needs_admin: 'You are the only admin: make someone else an admin first' };
  return (
    <section className="panel danger-zone">
      <div className="panel-h"><h2 className="h3">Delete my account</h2></div>
      <div className="panel-b" style={{ display: 'grid', gap: 10 }}>
        <span className="hint">Permanently delete your account and sign out everywhere. You will be removed from all your teams.</span>
        <div><button className="btn sm danger" onClick={start}><Icon name="trash" size={13} /> Delete my account…</button></div>
      </div>
      {open && (
        <Modal title="Delete your account permanently?" onClose={() => setOpen(false)} footer={<>
          <button className="btn ghost" onClick={() => setOpen(false)}>Cancel</button>
          <button className="btn danger solid" disabled={!plan || blocked.length > 0 || !pw || busy} onClick={go}><Icon name="trash" size={13} /> {busy ? 'Deleting…' : 'Delete my account'}</button>
        </>}>
          {!plan ? <div className="skeleton" style={{ height: 60 }} /> : (
            <div className="cd-list"><span>What happens in each of your teams:</span>
              <ul>{plan.map((t) => <li key={t.id} className={t.action === 'needs_admin' ? 'error-text' : ''}><b>{t.name}</b>: {what[t.action]}</li>)}{!plan.length && <li>You are not in any team.</li>}</ul>
            </div>
          )}
          <label className="toggle-row"><input type="checkbox" checked={erase} onChange={(e) => setErase(e.target.checked)} /> Also erase every comment, message and file I added (otherwise they stay, shown as “Former member”)</label>
          <label className="field">Type your password to confirm<input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" /></label>
          {err && <div className="error-text">{err}</div>}
          <p className="cd-warn"><Icon name="trash" size={13} /> This cannot be undone.</p>
        </Modal>
      )}
    </section>
  );
}

/** Settings → Email (admins): is password-reset email switched on, and a one-click test. */
export function EmailSettings() {
  const { isAdmin, api: callApi, toast } = useStore();
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (isAdmin) api('/admin/email').then(setSt).catch(() => {}); }, [isAdmin]);
  if (!isAdmin || !st) return null;
  const test = () => { setBusy(true); callApi('/admin/email/test', { method: 'POST' }).then((r) => toast(`Test email sent to ${r.to}. Check your inbox (and spam).`, 'success')).catch(() => {}).finally(() => setBusy(false)); };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Email</h2><span className={`tag ${st.enabled ? 'accent' : 'warn'}`}>{st.enabled ? 'On' : 'Off'}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 10 }}>
        {st.enabled ? (
          <span className="hint">“Forgot password?” emails are sent from <b>{st.from}</b>, with links to <b>{st.public_url}</b>.</span>
        ) : (
          <span className="hint">“Forgot password?” emails are off, so people who forget their password need an admin to set a temporary one. To switch it on, whoever runs the server adds: {st.missing.join(' and ')}. See store/SETUP.md.</span>
        )}
        {st.enabled && <div><button className="btn sm" disabled={busy} onClick={test}><Icon name="inbox" size={13} /> {busy ? 'Sending…' : 'Send me a test email'}</button></div>}
      </div>
    </section>
  );
}

/** Settings → Calls: is the relay on, does it work from this network, and (admins) send every call through it. */
export function CallSettings() {
  const { isAdmin, toast } = useStore();
  const [cfg, setCfg] = useState(null);
  const [test, setTest] = useState(null);
  const load = () => api('/calls/config').then(setCfg).catch(() => {});
  useEffect(() => { load(); }, [isAdmin]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cfg) return null;
  const runTest = async () => {
    setTest('running');
    try { setTest(await testRelays(cfg.iceServers)); } catch { setTest([]); }
  };
  const setRelayOnly = async (on) => {
    try {
      await api('/calls/policy', { method: 'PUT', body: { relay_only: on } });
      window.dispatchEvent(new Event('agram:calls-config'));
      toast(on ? 'Every call now goes through the relay' : 'Calls connect directly when they can', 'success');
      load();
    } catch (e) { toast(e.message, 'error'); }
  };
  const sum = Array.isArray(test) ? summarise(test) : null;
  const names = { cloudflare: 'Cloudflare', coturn: 'Agram relay (Oracle)', turn: 'Relay server', metered: 'Metered' };
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Calls</h2><span className={`tag ${cfg.relay ? 'accent' : 'warn'}`}>{cfg.relay ? (cfg.relay_only ? 'Always via relay' : 'Relay on') : 'Relay off'}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        {cfg.relay
          ? <span className="hint">Calls connect directly when they can, and through the relay when a network blocks direct calls, so they connect from anywhere.</span>
          : <span className="hint">Most calls connect directly. Without a relay, calls between some strict office or mobile networks take long to connect or don't connect at all.{isAdmin && ' Whoever runs the server can turn one on for free (store/SETUP.md, “Call relay”).'}</span>}
        {cfg.call_time?.limits_on && (
          <span className="hint" role="status">
            Your call time today: {cfg.call_time.voice.used_min} of {cfg.call_time.voice.limit_min} min of voice, {cfg.call_time.video.used_min} of {cfg.call_time.video.limit_min} min of video. Daily times are shared fairly from the call relay’s free monthly traffic, so they change with how many people use Agram, and reset at midnight.
          </span>
        )}
        {isAdmin && cfg.providers?.length > 0 && (
          <div className="relay-prov">
            {cfg.providers.map((p) => (
              <span key={p.name} className={`tag ${p.ok === false ? 'warn' : 'accent'}`} title={p.error || ''}>{p.ok === false ? '⚠' : '●'} {names[p.name] || p.name}{p.ok === false ? ': not answering' : ''}</span>
            ))}
            {cfg.providers.length > 1 && <span className="hint">If one stops answering, calls use the other.</span>}
          </div>
        )}
        {cfg.relay && (
          <div style={{ display: 'grid', gap: 8 }}>
            <div><button className="btn sm" onClick={runTest} disabled={test === 'running'}>{test === 'running' ? 'Testing…' : 'Test the relay from this network'}</button></div>
            {sum && (
              <div className={`relay-test ${sum.tone}`} role="status">
                <b>{sum.text}</b>
                <ul>
                  {[...new Map(test.map((r) => [r.kind, r])).values()].map((r) => (
                    <li key={r.kind}>{r.ok ? '✓' : '✕'} {KIND_LABEL[r.kind]}{r.ok ? ` · ${r.ms} ms` : ` · ${r.error || 'blocked here'}`}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
        {isAdmin && (
          <label className="check-line adv">
            <input type="checkbox" checked={!!cfg.relay_only} disabled={!cfg.relay} onChange={(e) => setRelayOnly(e.target.checked)} />
            <span><b>Always send calls through the relay</b><small className="hint">Nobody in a call can see anyone else's internet address (which can reveal their area). Calls may start a moment slower and use the relay's allowance.</small></span>
          </label>
        )}
      </div>
    </section>
  );
}
