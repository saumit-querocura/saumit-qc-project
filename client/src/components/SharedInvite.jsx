// Opening an invite to a shared chat (a chat with people from other organisations), and the unread count for the
// sidebar. Kept small and loaded with the app; the shared chats screen itself loads when first opened.
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon, Modal } from './ui.jsx';
import { defaultOption, optionLabel, optionUsable, retentionLabel, sharedTokenFrom } from '../shared-chat-lib.js';

const KEY = 'qc.sharedInvite';
/** The invite in this page's address, kept for this browser tab so signing up or choosing a team doesn't lose it. */
export function pendingSharedInvite() {
  const fromUrl = typeof location !== 'undefined' ? sharedTokenFrom(location.search) : null;
  try {
    if (fromUrl) {
      sessionStorage.setItem(KEY, fromUrl);
      const q = new URLSearchParams(location.search);
      q.delete('shared');
      history.replaceState(null, '', location.pathname + (q.toString() ? `?${q}` : ''));
    }
    return fromUrl || sessionStorage.getItem(KEY) || null;
  } catch { return fromUrl; }
}
const forget = () => { try { sessionStorage.removeItem(KEY); } catch { /* storage unavailable */ } };

/** Total unread messages across shared chats, kept up to date as messages arrive. */
/** Your shared chats with other organisations, kept fresh as messages arrive. null until loaded. */
export function useSharedChats() {
  const { teamId } = useStore();
  const [state, setState] = useState(null);
  const load = useCallback(() => {
    api('/shared-chats', { teamEvents: false }).then((r) => setState({ chats: r.chats || [], invites: r.invites || [] })).catch(() => {});
  }, []);
  useEffect(() => {
    if (!teamId) return undefined;
    load();
    let t;
    const later = (e) => { if (e?.detail?.type === 'shared:typing') return; clearTimeout(t); t = setTimeout(load, 400); };
    window.addEventListener('qc:shared', later);
    window.addEventListener('qc:shared-read', later);
    return () => { clearTimeout(t); window.removeEventListener('qc:shared', later); window.removeEventListener('qc:shared-read', later); };
  }, [teamId, load]);
  return state;
}

export function useSharedUnread() {
  const s = useSharedChats();
  return s ? s.chats.reduce((n, c) => n + (c.unread || 0), 0) + s.invites.length : 0;
}

/** Someone opened an invite link: show who is inviting them, and let them join as their team or just themselves. */
export function SharedInviteDialog({ token, onClose }) {
  const { setRoute, me } = useStore();
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);

  useEffect(() => {
    api(`/shared-invites/${encodeURIComponent(token)}`, { teamEvents: false })
      .then((p) => { setPreview(p); setChoice(defaultOption(p.options)); })
      .catch((e) => setError(e.message));
  }, [token]);

  const close = () => { forget(); onClose(); };
  const accept = async () => {
    if (!choice) return;
    setBusy(true); setError('');
    try {
      const r = await api(`/shared-invites/${encodeURIComponent(token)}/accept`, { method: 'POST', teamEvents: false, body: { as: choice.as, team_id: choice.team_id } });
      forget();
      window.dispatchEvent(new CustomEvent('qc:shared', { detail: { type: 'shared:changed', payload: {} } }));
      if (r.status === 'pending') setDone(r.message);
      else { onClose(); setRoute({ view: 'shared', id: r.chat.id }); }
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const decline = async () => {
    setBusy(true);
    try { await api(`/shared-invites/${encodeURIComponent(token)}/decline`, { method: 'POST', teamEvents: false }); } catch { /* already gone */ }
    close();
  };

  const open = preview?.state === 'open' && preview.email_matches && preview.chat;
  const closedText = preview && ({
    used: 'This invite has already been used. If that was you, the chat is in Shared chats.',
    expired: 'This invite has expired. Ask the person who sent it for a new one.',
    revoked: 'This invite was cancelled.',
  }[preview.state] || (!preview.email_matches ? `This invite was sent to ${preview.email_hint}. You’re signed in as ${me?.email}. Sign in with the invited address, and confirm it, to accept.` : 'This chat is no longer available.'));

  return (
    <Modal title={done ? 'Request sent' : open ? `Join “${preview.chat.name}”` : 'Shared chat invite'} onClose={close} trapFocus
      footer={done ? <button className="btn primary" onClick={close}>Done</button>
        : open ? <>
          <button className="btn ghost" onClick={decline} disabled={busy}>Decline</button>
          <button className="btn primary" onClick={accept} disabled={busy || !choice || !optionUsable(choice)}>{choice?.outcome === 'request' ? 'Ask to join' : 'Join chat'}</button>
        </> : <button className="btn" onClick={close}>Close</button>}>
      {!preview && !error && <p className="muted">Opening the invite…</p>}
      {done && <p>{done}</p>}
      {!done && preview && !open && <p>{closedText}</p>}
      {!done && open && <>
        <div className="sc-invite-head">
          <span className="sc-org-mark" aria-hidden="true"><Icon name="external" size={18} /></span>
          <div>
            <b>{preview.from.by ? `${preview.from.by} from ${preview.from.org}` : preview.from.org} invited you</b>
            {preview.chat.purpose && <p className="muted">{preview.chat.purpose}</p>}
          </div>
        </div>
        {preview.from.note && <blockquote className="sc-note">{preview.from.note}</blockquote>}
        <p className="sc-facts">
          <span><Icon name="team" size={14} /> {preview.organisations.join(', ')}</span>
          <span><Icon name="lock" size={14} /> {preview.files_allowed ? 'Files allowed' : 'Messages only, no files'}</span>
          {preview.host_retention_days != null && <span><Icon name="clock" size={14} /> {preview.from.org} keeps messages for {retentionLabel(preview.host_retention_days).toLowerCase()}</span>}
        </p>
        <fieldset className="sc-options">
          <legend>Join as</legend>
          {preview.options.map((o) => {
            const l = optionLabel(o);
            const on = choice && choice.as === o.as && choice.team_id === o.team_id;
            return (
              <label key={o.as + (o.team_id || '')} className={`sc-option ${on ? 'on' : ''} ${optionUsable(o) ? '' : 'off'}`}>
                <input type="radio" name="sc-as" checked={!!on} disabled={!optionUsable(o)} onChange={() => setChoice(o)} />
                <span><b>{l.title}</b><small>{l.note}</small></span>
              </label>
            );
          })}
        </fieldset>
        <p className="muted sc-small">Everyone in the chat sees your name and organisation. Only people from your own organisation see your email address.</p>
      </>}
      {error && <p className="error-text" role="alert">{error}</p>}
    </Modal>
  );
}

/** A note on the sign-in and team screens, so someone who opened an invite link knows what to do to get to the chat. */
export function SharedInviteNotice({ signedIn }) {
  const [token, setToken] = useState(() => { try { return sessionStorage.getItem(KEY); } catch { return null; } });
  if (!token) return null;
  return (
    <div className="shared-invite-notice" role="status">
      <Icon name="external" size={16} />
      <span>
        <b>You’ve been invited to a shared chat.</b>{' '}
        {signedIn ? 'Open any team or your personal space and the invite opens straight away.' : 'Sign in, or create an account, with the email address the invite was sent to.'}
      </span>
      <button className="icon-btn" aria-label="Dismiss" onClick={() => { forget(); setToken(null); }}><Icon name="close" size={14} /></button>
    </div>
  );
}
