import { confirmDelete } from './ConfirmDelete.jsx';
import { askForNotifications, isAndroidApp } from '../push.js';
import { isNativeAndroid, nativeAndroidStatus, sendNativeAndroidTest } from '../android-notifications.js';
import { Component, useEffect, useState } from 'react';
import { useStore } from '../store.jsx';
import { api, BUILT_IN_SERVER, desktop } from '../api.js';
import { Icon } from './ui.jsx';

/** Keeps one broken screen from taking down the whole app. */
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch(error, info) { console.error('UI error', error, info?.componentStack); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="content">
        <div className="soft-panel empty-art" style={{ maxWidth: 520, margin: '40px auto' }}>
          <Icon name="flag" size={30} />
          <b>This screen hit a problem</b>
          <span>Your work is saved on the team server. Reload to carry on.</span>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button className="btn primary" onClick={() => location.reload()}>Reload</button>
            <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
          </div>
          <code className="muted small" style={{ marginTop: 10 }}>{String(this.state.error?.message || this.state.error).slice(0, 200)}</code>
        </div>
      </div>
    );
  }
}

/** Shown when the live connection has been down for a few seconds. */
export function OfflineBanner() {
  const { connected, outboxCount, offlineCopy } = useStore();
  const [show, setShow] = useState(false);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    if (connected) { setShow(false); return; }
    const t = setTimeout(() => setShow(true), 3000);
    return () => clearTimeout(t);
  }, [connected]);
  useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  if (!show && !(outboxCount > 0 && !connected)) return null;
  const waiting = outboxCount > 0 ? ` ${outboxCount} ${outboxCount === 1 ? 'change is' : 'changes are'} saved on this device and will sync automatically.` : ' You can keep working: changes are saved on this device and sync when you are back.';
  return (
    <div className="offline-banner" role="status">
      <span className="pulse" />
      <span>
        <b>{online ? 'Reconnecting to the team server…' : "You're offline."}</b>
        {waiting}
        {offlineCopy && <span className="hint"> {`Showing your work as of ${new Date(offlineCopy).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`}</span>}
      </span>
    </div>
  );}

/** Browser only: ask once (politely) to turn on desktop notifications. The desktop app has them built in. */
export function NotifyPrompt() {
  const android = isAndroidApp();
  const key = android ? 'qc.androidNotifyPrompt' : 'qc.notifyPrompt';
  const [state, setState] = useState(() => {
    if (isNativeAndroid()) return 'na';
    if (desktop || typeof Notification === 'undefined') return 'na';
    try { if (localStorage.getItem(key) === 'dismissed') return 'dismissed'; } catch { /* ignore */ }
    return Notification.permission;
  });
  if (state !== 'default') return null;
  const dismiss = () => { try { localStorage.setItem(key, 'dismissed'); } catch { /* ignore */ } setState('dismissed'); };
  return (
    <div className="notify-prompt">
      <Icon name="inbox" size={16} />
      <span><b>{android ? 'Allow Agram notifications' : 'Turn on desktop notifications'}</b> {android ? 'for messages, calls, and reminders, even when the app is closed.' : 'so you know when someone assigns you a task, mentions you, or nudges you.'}</span>
      <button className="btn sm primary" onClick={() => askForNotifications().then(setState)}>Turn on</button>
      <button className="btn sm ghost" onClick={dismiss}>Not now</button>
    </div>
  );
}

/** Settings card: notification status, test button, and (desktop) start with Windows. */
export function NotificationSettings() {
  const { testNotification, testAlarm, toast } = useStore();
  const native = isNativeAndroid();
  const [perm, setPerm] = useState(native ? 'checking' : typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const [autoStart, setAutoStart] = useState(null);
  useEffect(() => { desktop?.getAutoStart?.().then(setAutoStart).catch(() => {}); }, []);
  const android = isAndroidApp();
  useEffect(() => {
    const sync = () => {
      if (native) void nativeAndroidStatus().then(setPerm);
      else if (typeof Notification !== 'undefined') setPerm(Notification.permission);
    };
    sync();
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', sync);
    return () => { window.removeEventListener('focus', sync); document.removeEventListener('visibilitychange', sync); };
  }, [native]);
  const mac = desktop?.platform === 'darwin';
  const status = desktop ? (desktop.platform === 'darwin' ? 'Uses macOS notification settings' : 'On: Windows notifications') : perm === 'checking' ? 'Checking…' : perm === 'unavailable' ? 'Not connected' : perm === 'granted' ? 'On' : perm === 'denied' ? (android ? 'Blocked by Android' : 'Blocked by the browser') : perm === 'unsupported' ? 'Not supported in this browser' : 'Off';
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">{android ? 'Agram notifications' : 'Desktop notifications'}</h2><span className={`tag ${desktop || perm === 'granted' ? 'accent' : 'warn'}`}>{status}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">{android ? (native
          ? 'Agram sends Android notifications directly for messages, calls, tasks, and reminders. Manage them in Android Settings under Agram.'
          : 'This version uses browser push on Android. Chrome may be shown as the sender.') : "You're notified when someone assigns you a task, accepts or declines one you assigned, mentions you, nudges you, or comments on your work, and with your morning brief."}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {!desktop && (perm === 'default' || (native && perm === 'unavailable')) && <button className="btn primary sm" onClick={() => askForNotifications().then(setPerm)}>{perm === 'unavailable' ? 'Retry setup' : 'Turn on'}</button>}
          {!desktop && perm === 'denied' && <span className="hint">{android ? 'Open Android Settings → Apps → Agram → Notifications to allow them, then reopen Agram.' : "Allow notifications for this site in your browser's address-bar settings, then reload."}</span>}
          <button className="btn sm" onClick={() => (native ? sendNativeAndroidTest() : testNotification())
            .then(() => toast('Test requested. Check the notification shade.')).catch(error => { if (native) toast(error.message, 'error'); })}
            disabled={android && perm !== 'granted'}><Icon name="bolt" size={13} /> Send test notification</button>
        </div>
        <div className="alarm-setting"><div><b>Reminder alarms</b><p className="hint">Task reminders open full screen in the installed app and fill the browser window on the web. Snooze for 5 minutes or dismiss. If the browser is closed, a system notification is used instead.</p></div><button className="btn sm" onClick={testAlarm}><Icon name="clock" size={15} /> Try alarm</button></div>
        {desktop && autoStart && !autoStart.managedByWindows && (
          <>
            <label className="toggle-row"><input type="checkbox" checked={autoStart.enabled && !autoStart.blockedByWindows} disabled={autoStart.saving}
              onChange={(e) => {
                const want = e.target.checked;
                setAutoStart({ ...autoStart, enabled: want, saving: true });
                desktop.setAutoStart(want).then((st) => {
                  setAutoStart(st);
                  if (st.enabled !== want) toast(mac ? 'Review Login Items in System Settings.' : "Windows didn't accept the change. Try again, or use Windows startup settings.", 'error');
                  else toast(want ? 'Agram will start when you sign in' : 'Agram will no longer start when you sign in', 'success');
                }).catch(() => { setAutoStart({ ...autoStart, saving: false }); toast("Couldn't change the startup setting", 'error'); });
              }} /> Start Agram when I sign in {mac ? 'to my Mac' : 'to Windows'}</label>
            {autoStart.blockedByWindows && (
              <div className="trust-box">
                <span><b>Windows has switched Agram off in its Startup apps list.</b> Turn it back on there, then come back here.</span>
                <div><button className="btn sm primary" onClick={() => desktop.openStartupSettings?.()}>Open Windows startup settings</button> <button className="btn sm ghost" onClick={() => desktop.getAutoStart().then(setAutoStart)}>I've turned it on</button></div>
              </div>
            )}
            {autoStart.supported === false && <span className="hint">Starting at sign-in works in the installed app.</span>}
          </>
        )}
        {desktop && autoStart?.managedByWindows && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span className="hint">Agram starts when you sign in to Windows and stays in the system tray, so notifications always arrive.</span>
            <button className="btn ghost sm" onClick={() => desktop.setAutoStart(true)}>Windows startup settings</button>
          </div>
        )}
      </div>
    </section>
  );
}

/** Admin card: database health and backups. */
export function BackupSettings() {
  const { api: callApi, toast } = useStore();
  const [st, setSt] = useState(null);
  const [copyDir, setCopyDir] = useState('');
  useEffect(() => { callApi('/admin/status').then((s) => { setSt(s); setCopyDir(s.backup_copy?.dir || ''); }).catch(() => {}); }, [callApi]);
  const download = async () => {
    const { api } = await import('../api.js');
    const res = await api('/admin/backup/download', { raw: true });
    if (!res.ok) return toast('Backup failed', 'error');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await res.blob());
    a.download = `x-factor-backup-${new Date().toISOString().slice(0, 10)}.db`;
    a.click();
  };
  if (!st) return null;
  const fmt = (b) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Data safety</h2><span className={`tag ${st.integrity_ok ? 'accent' : 'danger'}`}>{st.integrity_ok ? 'Database healthy' : 'Integrity check failed'}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">{st.cloud ? 'Your team is backed up automatically every day; the last 14 copies are kept. You can also download a copy any time.' : <>The server backs up automatically every day and keeps the last 14 copies in <code>{st.backup_dir}</code>.</>}</span>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn sm" onClick={() => callApi('/admin/backup', { method: 'POST' }).then((r) => { setSt({ ...st, backups: r.backups }); toast('Backup created', 'success'); })}>Back up now</button>
          <button className="btn sm" onClick={download}><Icon name="download" size={13} /> Download a backup</button>
        </div>
        {!st.cloud && <div className="field">
          Second copy of backups <span className="hint" style={{ fontWeight: 500 }}>(recommended: a OneDrive / Google Drive folder or a USB drive)</span>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input className="input sm" style={{ flex: 1, minWidth: 220 }} placeholder={"C:\\Users\\you\\OneDrive\\Agram backups"} value={copyDir} onChange={(e) => setCopyDir(e.target.value)} />
            {desktop?.chooseFolder && <button className="btn sm" onClick={() => desktop.chooseFolder().then((d) => d && setCopyDir(d))}>Browse…</button>}
            <button className="btn sm primary" disabled={copyDir === (st.backup_copy?.dir || '')} onClick={() => callApi('/admin/backup-copy', { method: 'PATCH', body: { dir: copyDir } }).then((c) => { setSt({ ...st, backup_copy: c }); toast(c.dir ? 'Backups will also be copied there' : 'Second copy turned off', 'success'); }).catch(() => {})}>Save</button>
          </div>
          {st.backup_copy?.error && <span className="error-text">{st.backup_copy.error}</span>}
          {st.backup_copy?.dir && !st.backup_copy.error && <span className="hint">✓ Each daily backup is also saved in this folder. This only works on the computer that hosts the team.</span>}
        </div>}
        {st.backups.length > 0 && (
          <ul className="backup-list">{st.backups.slice(0, 5).map((b) => <li key={b.name}><span>{new Date(b.created_at).toLocaleString()}</span><span className="muted">{fmt(b.size)}</span></li>)}</ul>
        )}
        <div className="field">
          Remove deleted items from backups
          <span className="hint" style={{ fontWeight: 500 }}>Anything deleted permanently is erased from the live database straight away, but older backups still contain it. This replaces every backup{st.backup_copy?.dir ? ' (including the second copy folder)' : ''} with one fresh backup of the team as it is now.</span>
          <div><button className="btn sm danger" onClick={async () => {
            if (!(await confirmDelete({ title: 'Replace all backups with a fresh one?', what: `${st.backups.length} backup${st.backups.length === 1 ? '' : 's'}${st.backup_copy?.dir ? ' here and in the second copy folder' : ''}`, removes: ['Every older backup, and with them every item that was deleted before now', 'You can no longer restore the team to an earlier day'], confirmLabel: 'Replace backups', backupNote: false }))) return;
            callApi('/admin/backups/purge', { method: 'POST' }).then((r) => { setSt({ ...st, backups: r.backups }); toast(`Removed ${r.removed} old backup${r.removed === 1 ? '' : 's'}. A fresh backup was made.`, 'success'); }).catch(() => {});
          }}><Icon name="trash" size={13} /> Remove deleted items from backups</button></div>
        </div>
      </div>
    </section>
  );
}

/** Desktop: hosting the team on this computer, and how colleagues connect. */
export function HostingSettings() {
  const { toast, isAdmin } = useStore();
  const [st, setSt] = useState(null);
  useEffect(() => { desktop?.hostStatus?.().then(setSt).catch(() => {}); }, []);
  if (!desktop?.hostStatus || !st) return null;
  if (st.enabled && !st.running) {
    return (
      <section className="panel">
        <div className="panel-h"><h2 className="h3">Team server</h2><span className="tag danger">Not running</span></div>
        <div className="panel-b" style={{ display: 'grid', gap: 10 }}>
          <span className="error-text">{st.error || 'The team server on this computer could not start.'}</span>
          <div><button className="btn sm primary" onClick={() => desktop.relaunch()}>Restart Agram</button></div>
        </div>
      </section>
    );
  }
  if (!st.running) {
    return (
      <section className="panel">
        <div className="panel-h"><h2 className="h3">Team server</h2><span className="tag plain">Connected as a member</span></div>
        <div className="panel-b"><span className="hint">This computer connects to the team server hosted on another computer. It finds the server on the office network automatically, even if the server's address changes.</span></div>
      </section>
    );
  }
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">Team server</h2><span className="tag accent">Hosted on this computer</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">The team's data lives on this computer ({st.hostname}). <b>Keep it switched on and Agram running</b> (it stays in the system tray) during work hours. Colleagues on the same network are connected automatically when they open Agram.</span>
        {st.addresses.length > 0 && (
          <div className="field">If someone needs the address (for example from a browser):
            <div className="addr-list">{st.addresses.map((a) => (
              <button key={a.url} className="chip" onClick={() => { navigator.clipboard?.writeText(a.url); toast('Address copied'); }} title="Copy">{a.url}</button>
            ))}</div>
          </div>
        )}
        <PublicAddressCheck />
        <span className="hint">Data folder: <code>{st.dataDir}</code>. Daily backups are kept in its <code>backups</code> folder.</span>
        {isAdmin && (
          <div><button className="btn sm danger" onClick={() => {
            if (!confirm('Stop hosting the team on this computer? Colleagues will be disconnected until it is hosted again.')) return;
            desktop.disableHost().then(() => { setSt({ ...st, running: false }); toast('Hosting stopped. Restart Agram to connect to another host.'); });
          }}>Stop hosting</button></div>
        )}
      </div>
    </section>
  );
}

function useUpdateState() {
  const [st, setSt] = useState(null);
  useEffect(() => {
    if (!desktop?.updateStatus) return;
    desktop.updateStatus().then(setSt).catch(() => {});
    return desktop.onUpdate?.(setSt);
  }, []);
  return st;
}

function useTrust() {
  const [t, setT] = useState(null);
  useEffect(() => { desktop?.trustStatus?.().then(setT).catch(() => {}); }, []);
  const [busy, setBusy] = useState(false);
  const enable = async (mode) => { setBusy(true); try { const r = await desktop.trustCertificate(mode); setT(r); return r; } finally { setBusy(false); } };
  return [t, enable, busy];
}

/** Desktop: one-time step so updates verify, then a quiet banner once a new version has downloaded. */
export function UpdateBanner() {
  const st = useUpdateState();
  const [trust, enableTrust, trustBusy] = useTrust();
  const [later, setLater] = useState(false);
  const [dismissedTrust, setDismissedTrust] = useState(() => { try { return localStorage.getItem('qc.trustPrompt') === 'later'; } catch { return false; } });
  if (trust?.applicable && !trust.trusted && !dismissedTrust) {
    return (
      <div className="update-banner" role="status">
        <Icon name="download" size={16} />
        <span><b>Turn on automatic updates.</b> Windows will ask whether to trust QueroCura's certificate; click <b>Yes</b>. You only do this once, and new versions then install by themselves.{trust.error ? <em className="trust-err"> {trust.error}</em> : null}</span>
        <button className="btn sm primary" disabled={trustBusy} onClick={() => enableTrust('user').catch(() => {})}>{trustBusy ? 'Waiting for Windows…' : trust.error ? 'Try again' : 'Turn on'}</button>
        {trust.error && <button className="btn sm" disabled={trustBusy} onClick={() => enableTrust('machine').catch(() => {})}>Use administrator approval</button>}
        <button className="btn sm ghost" onClick={() => { try { localStorage.setItem('qc.trustPrompt', 'later'); } catch { /* ignore */ } setDismissedTrust(true); }}>Later</button>
      </div>
    );
  }
  if (!st || st.state !== 'ready' || later) return null;
  return (
    <div className="update-banner" role="status">
      <Icon name="download" size={16} />
      <span><b>Agram {st.next} is ready.</b> Restart to update; it only takes a few seconds. Otherwise it installs automatically when you're away.</span>
      <button className="btn sm primary" onClick={() => desktop.installUpdate()}>Restart now</button>
      <button className="btn sm ghost" onClick={() => setLater(true)}>Later</button>
    </div>
  );
}

/** Settings card: version and updates. */
export function UpdateSettings() {
  const st = useUpdateState();
  const [trust, enableTrust, trustBusy] = useTrust();
  if (!desktop?.updateStatus || !st) return null;
  if (desktop.platform === 'darwin') return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">App version</h2><span className="tag plain">Agram {st.version}</span></div>
      <div className="panel-b"><p className="hint">Mac updates are installed manually. Quit Agram before replacing it in Applications.</p>
        <a href="https://agram.querocura.com/mac.html" className="btn sm" target="_blank" rel="noreferrer">Check Mac downloads</a></div>
    </section>
  );
  const label = {
    idle: 'Automatic updates are on', checking: 'Checking for updates…', 'up-to-date': 'You have the latest version',
    downloading: `Downloading ${st.next || 'update'}… ${st.percent || 0}%`, ready: `Version ${st.next} is ready to install`,
    error: st.error || 'Could not check for updates', unsupported: 'Automatic updates run in the installed Windows app', store: 'Updates arrive automatically from the Microsoft Store',
  }[st.state] || st.state;
  return (
    <section className="panel">
      <div className="panel-h"><h2 className="h3">App version</h2><span className="tag plain">Agram {st.version}</span></div>
      <div className="panel-b" style={{ display: 'grid', gap: 12 }}>
        <span className="hint">{label}.{st.state !== 'store' && " Agram checks for new versions every few hours, downloads them in the background and installs them when you restart, or by itself when you're away."}</span>
        {st.state === 'downloading' && <div className="progress"><i style={{ width: `${st.percent || 0}%` }} /></div>}
        {st.state !== 'store' && <div style={{ display: 'flex', gap: 8 }}>
          {st.state === 'ready'
            ? <button className="btn sm primary" onClick={() => desktop.installUpdate()}>Restart and update</button>
            : <button className="btn sm" disabled={st.state === 'checking' || st.state === 'downloading' || st.state === 'unsupported'} onClick={() => desktop.checkForUpdates()}>Check for updates</button>}
        </div>}
        {trust?.applicable && !trust.trusted && (
          <div className="trust-box">
            <b>Automatic updates are not turned on for this PC yet.</b>
            <span className="hint">Agram is signed with QueroCura's own certificate. Trust it once and updates install by themselves. Windows asks you to confirm; click <b>Yes</b>.</span>
            {trust.error && <span className="error-text">{trust.error}</span>}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn sm primary" disabled={trustBusy} onClick={() => enableTrust('user').catch(() => {})}>{trustBusy ? 'Waiting for Windows…' : 'Turn on automatic updates'}</button>
              <button className="btn sm" disabled={trustBusy} onClick={() => enableTrust('machine').catch(() => {})}>Turn on with administrator approval</button>
            </div>
            <span className="hint">Agram minimises itself while Windows asks, so the box isn't hidden behind it.</span>
          </div>
        )}
        {trust?.applicable && trust.trusted && <span className="hint">✓ This PC trusts QueroCura's certificate, so updates are verified before they install.</span>}
        {st.notes && <p className="hint" style={{ margin: 0 }}>What's new: {st.notes}</p>}
      </div>
    </section>
  );
}

/** Desktop host: the team server on this computer failed to start. */
export function HostErrorBanner() {
  const [st, setSt] = useState(null);
  useEffect(() => { desktop?.hostStatus?.().then(setSt).catch(() => {}); }, []);
  if (!st?.enabled || st.running) return null;
  return (
    <div className="offline-banner" role="alert">
      <span className="pulse" />
      <span style={{ flex: 1 }}>{st.error || "The team server on this computer didn't start, so colleagues can't connect."}</span>
      <button className="btn sm primary" onClick={() => desktop.relaunch()}>Restart Agram</button>
    </div>
  );
}

/** Host: is the public address (Cloudflare Tunnel) really reaching this team? */
function PublicAddressCheck() {
  const [res, setRes] = useState(null);
  const check = async () => {
    setRes('checking');
    try {
      const mine = await api('/health', { retries: 0 });
      const r = await fetch(`${BUILT_IN_SERVER}/api/health`, { cache: 'no-store' });
      const theirs = await r.json();
      setRes(theirs.team_id && theirs.team_id === mine.team_id ? 'ok' : 'other');
    } catch { setRes('down'); }
  };
  useEffect(() => { if (BUILT_IN_SERVER) check(); }, []);
  if (!BUILT_IN_SERVER) return null;
  return (
    <div className="field">
      Address for colleagues anywhere
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', fontWeight: 500 }}>
        <code className="addr">{BUILT_IN_SERVER}</code>
        {res === 'ok' && <span className="tag accent">✓ Reaching this team from the internet</span>}
        {res === 'checking' && <span className="tag">Checking…</span>}
        {res === 'down' && <span className="tag danger">Not reachable yet</span>}
        {res === 'other' && <span className="tag danger">Points to a different team</span>}
        <button className="btn ghost sm" onClick={check}>Check again</button>
      </div>
      {res === 'down' && <span className="hint">Colleagues outside your network can't connect yet. Make sure Tailscale is running on this computer and Funnel is on (in an administrator Command Prompt: "C:\\Program Files\\Tailscale\\tailscale.exe" funnel --bg 4300).</span>}
    </div>
  );
}
