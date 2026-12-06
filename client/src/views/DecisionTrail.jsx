import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useStore } from '../store.jsx';
import { renderMentions, STATUS } from '../lib.js';
import { Icon, Modal } from '../components/ui.jsx';
import { confirmDelete } from '../components/ConfirmDelete.jsx';
import './decision-trail.css';

export function SaveDecision({ messageId, replyId, teamId, onClose }) {
  const { setRoute, toast } = useStore();
  const [title,setTitle]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const submit=async e=>{
    e.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);setError('');
    try {
      await api('/decisions',{method:'POST',teamId,body:{message_id:messageId,reply_id:replyId,title}});
      onClose();setRoute({view:'decisions'});toast('Decision saved to your private trail','success');
    } catch(e) { setError(e.message);setBusy(false); }
  };
  return <Modal title="Track a decision" onClose={()=>{if(!busy)onClose();}} trapFocus className="decision-dialog"
    footer={<><button className="btn sm" onClick={onClose} disabled={busy}>Cancel</button><button className="btn primary" type="submit" form="track-decision" disabled={busy || !title.trim()}>{busy?'Saving…':'Save decision'}</button></>}>
    <p className="decision-dialog-note"><Icon name="lock" size={16} /> Only you can see this. The chat message stays where it is.</p>
    <form id="track-decision" onSubmit={submit}>
      <label className="field">What did you decide?<input className="input" value={title} maxLength={140} placeholder="e.g. Use the simpler onboarding flow" onChange={e=>setTitle(e.target.value)} /></label>
      {error && <p role="alert">{error}</p>}
    </form>
  </Modal>;
}

function DecisionSource({ record, teamId, onClose }) {
  const { users,setRoute }=useStore();
  const [source,setSource]=useState(null);
  const [status,setStatus]=useState('loading');
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let active=true;
    setStatus('loading');
    api(`/decisions/${record.id}/source`,{teamId,retries:0})
      .then(data=>{ if(active) {setSource(data);setStatus('ready');} })
      .catch(error=>{if(active) setStatus(error.status===404?'missing':'error');});
    return ()=>{active=false;};
  },[record.id,teamId,attempt]);
  return <Modal title="Source message" trapFocus onClose={onClose} className="decision-dialog" footer={status==='ready' &&
    <button className="btn primary" onClick={()=>{onClose();setRoute({view:'messages',id:source.conversation_id});}}>Open conversation</button>}>
    {status==='loading' && <p role="status">Loading the original message…</p>}
    {status==='missing' && <p role="status">The original message is no longer available. Your decision is still saved.</p>}
    {status==='error' && <p role="alert">Could not load the original message. <button className="btn sm" onClick={()=>setAttempt(a=>a+1)}>Try again</button></p>}
    {status==='ready' && <div className="decision-source">
      <span>{source.thread_reply?'Thread reply':'Message'} · {users[source.user_id]?.name || 'Former member'}</span>
      <blockquote>{renderMentions(source.body,users).map(part=>typeof part==='string'?part:'@'+part.mention).join('')}</blockquote>
      <time dateTime={source.created_at}>{new Date(source.created_at).toLocaleString()}</time>
    </div>}
  </Modal>;
}

function LinkDecisionTask({ record, teamId, onClose, onSaved }) {
  const { taskList }=useStore();
  const [q,setQ]=useState('');
  const [choice,setChoice]=useState(record.task_id || 0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const chosen=taskList.find(task=>task.id===choice);
  const matches=taskList.filter(task=>!task.archived_at && task.title.toLowerCase().includes(q.trim().toLowerCase())).slice(0,50);
  if (choice && !matches.some(task=>task.id===choice)) matches.unshift(chosen || {id:choice,title:record.task_title});
  const save=async()=>{
    setBusy(true);setError('');
    try { onSaved(await api(`/decisions/${record.id}`,{method:'PATCH',teamId,body:{task_id:choice || null}}));onClose(); }
    catch(e){setError(e.message);setBusy(false);}
  };
  return <Modal title="Link a follow-up task" trapFocus onClose={()=>{if(!busy)onClose();}} className="decision-dialog" footer={
    <button className="btn primary" onClick={save} disabled={busy || (choice || null) === record.task_id}>{busy?'Saving…':'Save link'}</button>}>
    <p className="decision-dialog-note"><Icon name="lock" size={16} /> The link is only visible in your Decision trail. The task and chat won’t change.</p>
    <label className="field">Find a task<input className="input" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search by title" /></label>
    <label className="field">Follow-up task<select className="select" value={choice} onChange={e=>setChoice(Number(e.target.value))}>
      <option value={0}>No linked task</option>
      {matches.map(task=><option key={task.id} value={task.id}>{task.title}</option>)}
    </select></label>
    {error && <p role="alert">{error}</p>}
  </Modal>;
}

const finished = row => row.resolved || row.task_status === 'done';
export default function DecisionTrail() {
  const { teamId,setRoute,setOpenTaskId,subscribe,toast }=useStore();
  const [data,setData]=useState(null);
  const [failed,setFailed]=useState(false);
  const [filter,setFilter]=useState('open');
  const [source,setSource]=useState(null);
  const [link,setLink]=useState(null);
  const [busy,setBusy]=useState(false);
  const request=useRef(0);
  const returnTo=useRef(null);
  const filters=useRef(null);
  const reload=useCallback(async()=>{
    const id=++request.current;
    try {
      const rows=await api('/decisions',{teamId,retries:0});
      if(id===request.current){setData(rows);setFailed(false);}
    } catch { if(id===request.current)setFailed(true); }
  },[teamId]);
  useEffect(()=>{
    reload();
    const off=subscribe(m=>{if(m.type.startsWith('task:')) reload();});
    return ()=>{request.current++;off();};
  },[reload,subscribe]);
  const show=(event,set,row)=>{returnTo.current=event.currentTarget;set(row);};
  const close=set=>{set(null);requestAnimationFrame(()=>returnTo.current?.focus({preventScroll:true}));};
  const update=row=>{request.current++;setData(rows=>rows.map(r=>r.id===row.id?row:r));};
  const toggle=async row=>{
    if(busy)return;
    setBusy(true);
    try {
      update(await api(`/decisions/${row.id}`,{method:'PATCH',teamId,body:{resolved:!row.resolved}}));
      if(filter!=='all') requestAnimationFrame(()=>filters.current?.querySelector('[aria-pressed="true"]')?.focus({preventScroll:true}));
    }
    catch(e){toast(e.message,'error');}finally{setBusy(false);}
  };
  const remove=async row=>{
    if(busy || !await confirmDelete({title:'Remove this decision?',what:row.title,removes:['The private decision record only. The source message and linked task stay unchanged.'],confirmLabel:'Remove decision',backupNote:false}))return;
    setBusy(true);
    try{await api(`/decisions/${row.id}`,{method:'DELETE',teamId});request.current++;setData(rows=>rows.filter(r=>r.id!==row.id));}
    catch(e){toast(e.message,'error');}finally{setBusy(false);}
  };
  const rows=(data || []).filter(row=>filter==='all' || (filter==='done'?finished(row):!finished(row)));
  return <div className="content decision-trail">
    <header className="decision-heading">
      <button className="btn ghost sm" onClick={()=>setRoute({view:'inbox'})}><Icon name="left" size={15} /> Inbox</button>
      <span><Icon name="lock" size={14} /> Only you</span>
      <h2>From decision to done.</h2>
      <p>Save what was agreed, link the work, and get back to the original message without searching chat again.</p>
    </header>
    <div className="decision-filters" ref={filters} role="group" aria-label="Decision status">
      {[['open','Open'],['done','Done'],['all','All']].map(([key,label])=><button className="btn ghost sm" type="button" key={key} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}</button>)}
    </div>
    {failed && <p role="alert">Could not load your decisions. <button className="btn sm" onClick={reload}>Try again</button></p>}
    {!data && !failed && <p role="status">Loading decisions…</p>}
    {data && !rows.length && <div className="decision-empty"><Icon name="flag" size={22} /><strong>{filter==='done'?'No completed decisions yet':filter==='open' && data.length?'No open decisions':'No decisions tracked yet'}</strong>
      <span>Use <b>Track decision</b> on a message or thread reply to save it here.</span></div>}
    {rows.length>0 && <ul className="decision-list">
      {rows.map(row=><li key={row.id}>
        <div className="decision-label"><span className="decision-state">{row.resolved?'Resolved':row.task_status==='done'?'Follow-up complete':row.task_id?'Task linked':'Needs follow-up'}</span>
          <strong>{row.title}</strong>
          {row.task_id && <button className="decision-task-link" onClick={()=>setOpenTaskId(row.task_id)}><Icon name="work" size={15} /> <span>{row.task_title}<small>{STATUS[row.task_status]?.label || row.task_status}</small></span><Icon name="chevron" size={13} /></button>}
        </div>
        <div className="decision-actions">
          <button className="btn ghost sm" onClick={e=>show(e,setSource,row)}><Icon name="chat" size={15} /> Original message</button>
          <button className="btn ghost sm" onClick={e=>show(e,setLink,row)}><Icon name="link" size={15} /> {row.task_id?'Change link':'Link task'}</button>
          {row.task_status!=='done' && <button className="btn ghost sm" disabled={busy} onClick={()=>toggle(row)}><Icon name="check" size={15} /> {row.resolved?'Reopen':'Resolve'}</button>}
          <button className="icon-btn" title="Remove decision" aria-label="Remove decision" disabled={busy} onClick={()=>remove(row)}><Icon name="trash" size={15} /></button>
        </div>
      </li>)}
    </ul>}
    {source && <DecisionSource record={source} teamId={teamId} onClose={()=>close(setSource)} />}
    {link && <LinkDecisionTask record={link} teamId={teamId} onSaved={update} onClose={()=>close(setLink)} />}
  </div>;
}
