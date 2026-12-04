import { useEffect, useRef, useState } from 'react';
import { api, newKey } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon } from './ui.jsx';
import './cross-team-messages.css';

function MessageAlert({ alert, onDismiss, onOpen }) {
  const [expanded,setExpanded] = useState(false);
  const [body,setBody] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [uncertain,setUncertain] = useState(false);
  const field = useRef(null), reply = useRef(null);
  const key = useRef(null), sending = useRef(false);
  const { toast } = useStore();
  useEffect(() => { if (expanded) field.current?.focus(); }, [expanded]);

  async function send(event) {
    event.preventDefault();
    if (sending.current || !body.trim()) return;
    sending.current = true;
    setBusy(true); setError('');
    key.current ||= newKey();
    try {
      await api(`/conversations/${alert.conversation_id}/messages`, {
        method:'POST', teamId:alert.team_id, teamEvents:false, retries:1,
        body:{ body:body.trim(), client_key:key.current, reply_to_id:alert.message_id },
      });
      toast(`Reply sent to ${alert.team_name}`, 'success');
      onDismiss();
    } catch (err) {
      const lost = !err.status || err.status >= 500;
      setUncertain(lost);
      setError(lost ? 'Agram couldn’t confirm the reply. Retry to send it only once.' : err.message || 'The reply couldn’t be sent.');
      if (!lost) key.current = null;
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <article className="xtm-card">
    <div className="xtm-card-heading">
      <div><b>{alert.sender}</b><span>{alert.team_name}{alert.conversation ? ` · ${alert.conversation}` : ''}</span></div>
      <button type="button" className="icon-btn" aria-label="Dismiss message alert" onClick={onDismiss} disabled={busy}><Icon name="close" size={16}/></button>
    </div>
    {alert.preview && <p className="xtm-preview">{alert.preview}</p>}
    {!expanded ? <div className="xtm-actions">
      <button type="button" ref={reply} className="btn sm" onClick={()=>setExpanded(true)}><Icon name="reply" size={15}/> Reply</button>
      <button type="button" className="btn sm ghost" onClick={onOpen}>Open chat</button>
    </div> : <form className="xtm-form" onSubmit={send}>
      <label><span>Reply in {alert.team_name}</span><textarea ref={field} className="input" rows={2} maxLength={8000} value={body}
        readOnly={busy||uncertain} onChange={e=>setBody(e.target.value)} placeholder="Write a reply…" /></label>
      {error && <p role="alert" className="xtm-error">{error}</p>}
      <div className="xtm-actions">
        <button type="submit" className="btn primary sm" disabled={!body.trim()||busy}><Icon name="send" size={15}/>{busy?'Sending…':uncertain?'Retry reply':'Send reply'}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={()=>{setExpanded(false);requestAnimationFrame(()=>reply.current?.focus());}}>Collapse reply</button>
      </div>
    </form>}
  </article>;
}

export default function CrossTeamMessages() {
  const { teamChatAlerts, dismissTeamChatAlert, openTeamChatAlert } = useStore();
  const [open,setOpen] = useState(true);
  if (!teamChatAlerts.length) return null;
  return <section className="xtm" aria-label="Messages from other teams">
    <button type="button" className="xtm-trigger btn sm" aria-expanded={open} aria-controls="xtm-alerts" onClick={()=>setOpen(x=>!x)}>
      <Icon name="chat" size={16}/><span>Messages from other teams</span><b>{teamChatAlerts.length}</b>
      <Icon name={open?'shrink':'expand'} size={14}/>
    </button>
    <div className="xtm-announcement" role="status">{teamChatAlerts.length} {teamChatAlerts.length===1?'message':'messages'} from other teams.</div>
    <div className="xtm-stack" id="xtm-alerts" hidden={!open}>
      {teamChatAlerts.map(n=><MessageAlert key={n.key} alert={n}
        onDismiss={()=>dismissTeamChatAlert(n.key)}
        onOpen={()=>{dismissTeamChatAlert(n.key);openTeamChatAlert(n);}}/>)}
    </div>
  </section>;
}
