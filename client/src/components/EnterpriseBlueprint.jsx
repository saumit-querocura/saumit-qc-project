import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api.js';
import './enterprise-blueprint.css';

const endpoint = '/enterprise-blueprint';

function Controls({ def, value, change }) {
  const id=useId();
  if (def.type==='multiple') {
    const options=Array.isArray(value)?value:[];
    return <fieldset className="eb-options">
      <legend>{def.label}</legend>
      <div className="eb-checks">
        {def.emptyLabel && <label className="eb-check"><input type="checkbox" checked={!options.length} onChange={()=>change([])} />{def.emptyLabel}</label>}
        {def.options.map(o=><label key={o.id} className="eb-check"><input type="checkbox" checked={options.includes(o.id)} onChange={e=>change(e.target.checked?[...options,o.id]:options.filter(v=>v!==o.id))} />{o.label}</label>)}
      </div>
    </fieldset>;
  }
  return <div className="field eb-field">
    <label htmlFor={id}>{def.label}{def.optional?' (optional)':''}</label>
    {def.type==='choice'
      ? <select id={id} className="input" value={value??''} onChange={e=>change(e.target.value)} required>
        <option value="" disabled>Choose one</option>
        {def.options.map(o=><option key={o.id} value={o.id}>{o.label}</option>)}
      </select>
      : <input id={id} className="input" type={def.type==='integer'?'number':'text'} min={def.min} max={def.max}
          step={def.type==='integer'?1:undefined} maxLength={def.maxLength} required={!def.optional}
          autoComplete="off" value={value??''} onChange={e=>change(e.target.value)} />}
  </div>;
}

const Tree = ({item})=><li><span>{item.label}</span> <small>{item.kind}</small>
  {!!item.children.length&&<ul>{item.children.map((child,i)=><Tree key={i} item={child}/>)}</ul>}
</li>;
const choiceNames={onboarding:'Onboarding',reporting:'Reporting',branding:'Branding',auth:'Authentication',migration:'Migration',infrastructure:'Infrastructure',support:'Support',launch:'Launch target'};

function Draft({ data, edit, children, applied, busy }) {
  const save=()=>{
    const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download='agram-enterprise-blueprint.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <div className="eb-draft">
    <div className="eb-review-header">
      <div><p className="eb-eyebrow">{applied?'BLUEPRINT · LABELS ONLY APPLIED':'DRAFT · NOT APPLIED'}</p><h3>{data.organisation.name}</h3>
        <p>{data.organisation.industry} · {data.organisation.structure} · {data.organisation.licensedSeats.toLocaleString()} requested licences</p>
        {data.organisation.depth && <p>Requested hierarchy: {data.organisation.depth} levels</p>}
      </div>
      <div className="eb-actions"><button type="button" className="btn" onClick={edit} disabled={busy}>Edit answers</button><button type="button" className="btn primary" onClick={save}>Download blueprint</button></div>
    </div>
    {children}
    <div className="eb-result-grid">
      <section><h4>Organisation blueprint</h4><p>{data.permissions.visibility}</p><ul className="eb-tree"><Tree item={data.organisation.tree}/></ul>
        {!!data.organisation.locations.length&&<p>Locations: {data.organisation.locations.join(', ')}</p>}
      </section>
      <section><h4>How work would move</h4><p>{data.workflow.name} · {data.workflow.starter}</p>
        {data.workflow.stages.length>0?<ol className="eb-stages">{data.workflow.stages.map(s=><li key={s}>{s}</li>)}</ol>:<p>Define your stages with the implementation team.</p>}
        {data.workflow.name!=='Standard'&&<p className="hint">Suggested stages only. No automated approval rules were enabled.</p>}
        <dl className="eb-dl">{Object.entries(data.choices).map(([key,v])=><div key={key}><dt>{choiceNames[key]}</dt><dd>{v}</dd></div>)}</dl></section>
    </div>
    <section className="eb-review"><h4>Before this can go live</h4><div className="eb-readiness">
      {data.review.map(item=><article key={item.title}><strong>{item.title}</strong><span className="eb-badge">{item.status}</span><p>{item.detail}</p></article>)}
    </div></section>
    <section className="eb-review"><h4>Integration readiness</h4>
      {!data.connections.length&&<p>No integrations requested.</p>}
      {data.connections.map(c=><details key={c.id}><summary>{c.label} <span className="eb-badge">{c.status}</span></summary>
        <p>{[c.edition,c.direction,c.frequency,c.objects.join(', ')].filter(Boolean).join(' · ')}</p>
        <ul>{c.next.map(n=><li key={n}>{n}</li>)}</ul>
      </details>)}
    </section>
    <section className="eb-review"><h4>Security rules for the proposed setup</h4><ul>{data.permissions.rules.map(r=><li key={r}>{r}</li>)}</ul><p>Enterprise has no workspace XP or ranks. No pricing or billing has been applied.</p></section>
  </div>;
}

function SavedReview({record,current,busy,save,approve,apply,discard,reload}) {
  const [confirm,setConfirm]=useState('');
  const newCount=record.proposed?.filter(x=>x.action==='create').length||0;
  useEffect(()=>setConfirm(''),[record.revision,current]);
  return <section className="eb-review eb-revision" aria-labelledby="enterprise-blueprint-review">
    <h4 id="enterprise-blueprint-review">Saved draft &amp; workspace changes</h4>
    {!current ? <>
      <p>Save this draft to resume it later. Other admins of this Enterprise workspace can see the saved answers. Saving does not change workspace settings.</p>
      {record.status!=='empty'&&<p>Saving replaces the current saved draft and clears its approval. Labels already created are never removed.</p>}
      <div className="eb-actions"><button type="button" className="btn primary" disabled={busy} onClick={save}>Save blueprint draft</button>
      {record.status!=='empty'&&<button type="button" className="btn" disabled={busy} onClick={reload}>Reload saved blueprint</button>}</div>
    </> : <>
      <p><strong>Revision {record.revision} · {record.status==='applied'?'Starter labels applied':record.status==='approved'?'Changes approved':'Saved for review'}</strong></p>
      <p>This release can create only the starter labels listed here. It never creates teams, users, roles, approvals, or connectors.</p>
      {record.status==='applied'
        ? <ul>{record.applied.created.map(label=><li key={label.id}>Created {label.name}</li>)}</ul>
        : record.proposed.length>0
          ? <ul>{record.proposed.map(label=><li key={label.name}><strong>{label.action==='keep'?'Keep':'Create'}:</strong> {label.name}</li>)}</ul>
          : <p>No starter labels are suggested for a custom workflow.</p>}
      {record.approvalStale&&<p role="status">Workspace labels changed after approval. Review this list again before applying it.</p>}
      {confirm==='discard'&&<p>Discard the saved answers and approval? Labels already created will remain.</p>}
      <div className="eb-actions">
        {newCount>0&&(record.status==='draft'||record.approvalStale)&&<button type="button" disabled={busy} className="btn primary" onClick={approve}>Approve label changes</button>}
        {record.status==='approved'&&!record.approvalStale&&<button type="button" disabled={busy} className="btn primary" onClick={apply}>Create {newCount} starter labels</button>}
        <button type="button" disabled={busy} className="btn" onClick={reload}>Reload saved blueprint</button>
        {confirm==='discard'?<>
          <button type="button" disabled={busy} className="btn" onClick={discard}>Confirm discard</button>
          <button type="button" disabled={busy} className="btn" onClick={()=>setConfirm('')}>Keep draft</button>
        </>:<button type="button" disabled={busy} className="btn" onClick={()=>setConfirm('discard')}>Discard saved draft</button>}
      </div>
    </>}
  </section>;
}

export function EnterpriseBlueprint({ teamId, workspaceName }) {
  const [schema,setSchema]=useState(null);
  const [open,setOpen]=useState(false);
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [draft,setDraft]=useState(null);
  const [draftInput,setDraftInput]=useState(null);
  const [record,setRecord]=useState({revision:0,status:'empty'});
  const [current,setCurrent]=useState(false);
  const [status,setStatus]=useState('');
  const [answers,setAnswers]=useState({name:workspaceName,location:[],integrations:[]});
  const [connections,setConnections]=useState({});
  const heading=useRef(null);
  const focus=useRef(false);
  useEffect(()=>{
    if(focus.current&&open&&(schema||draft)){focus.current=false;heading.current?.focus();}
  },[draft,open,schema,step]);
  const call=(path, options)=>api(endpoint+path,{...options,teamId,teamEvents:false});
  const change=(id,value)=>{
    setError('');
    setAnswers(old=>{const n={...old,[id]:value};if(id==='structure'&&value==='flat')delete n.depth;return n;});
    if(id==='integrations')setConnections(old=>Object.fromEntries(value.map(v=>[v,old[v]??{}])));
  };
  const blank=()=>({name:workspaceName,location:[],integrations:[]});
  function receive(saved) {
    setRecord(saved);
    setCurrent(saved.status!=='empty');
    if(saved.input){
      setAnswers(saved.input.answers);setConnections(saved.input.connectors);
      setDraftInput(saved.input);setDraft(saved.blueprint);
    }else{
      setAnswers(blank());setConnections({});setDraftInput(null);setDraft(null);setStep(0);
    }
  }
  async function start(){
    setOpen(true);setError('');setStatus('');focus.current=true;
    setBusy(true);
    try {
      const [form,saved]=await Promise.all([call('/questionnaire'),call('/saved')]);
      setSchema(form);receive(saved);
    } catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function reviewAction(path,method,body,message){
    setBusy(true);setError('');setStatus('');
    try { const saved=await call('/saved'+path,{method,body:{revision:record.revision,...body}});
      receive(saved);setStatus(message);
    } catch(e){setError(e.message);}finally{setBusy(false);}
  }
  async function submit(event){
    event.preventDefault();setError('');
    if(step<schema.sections.length-1){focus.current=true;setStep(step+1);return;}
    for(const connector of answers.integrations){
      if(!connections[connector]?.objects?.length){
        const name=schema.sections.at(-1).fields[0].options.find(o=>o.id===connector).label;
        setError('Choose the data to synchronise for '+name+'.');return;
      }
    }
    setBusy(true);
    try{
      const input={schemaVersion:schema.schemaVersion,questionnaireVersion:schema.questionnaireVersion,
        answers:{...answers,licensedSeats:Number(answers.licensedSeats)},connectors:connections};
      const result=await call('/preview',{method:'POST',body:input});
      focus.current=true;setCurrent(false);setDraftInput(input);setDraft(result);
    }catch(e){
      const path=e.data?.field;
      const i=schema.sections.findIndex(s=>s.fields.some(f=>f.id===path));
      if(i>=0&&i!==step){focus.current=true;setStep(i);}
      if(path==='schemaVersion')setSchema(null);
      setError(e.message);
    }finally{setBusy(false);}
  }
  const section=schema?.sections[step];
  const move=(next)=>{setError('');focus.current=true;setStep(next);};
  return <section className="panel eb" aria-labelledby="enterprise-setup-heading">
    <header className="panel-h"><h2 className="h3" id="enterprise-setup-heading">Enterprise setup</h2><span className="tag accent">Blueprint preview</span></header>
    <div className="panel-b eb-body">
      <p>Describe your organisation to get a proposed team structure, workflows and rollout checklist. Preview and save it before approving any supported workspace changes.</p>
      {!open&&<button type="button" className="btn primary eb-start" onClick={start}>Start Enterprise questionnaire</button>}
      {error&&<p className="eb-error" role="alert">{error}</p>}
      {status&&<p className="hint" role="status">{status}</p>}
      {open&&!schema&&(busy?<p role="status">Loading questionnaire…</p>:<button type="button" className="btn" onClick={start}>Reload questionnaire</button>)}
      {open&&schema&&!draft&&<form onSubmit={submit} aria-label="Enterprise questionnaire">
        <ol className="eb-progress" aria-label="Questionnaire progress">
          {schema.sections.map((s,i)=><li key={s.id} aria-current={i===step?'step':undefined}><span>{i+1}</span>{s.title}</li>)}
        </ol>
        <h3 ref={heading} tabIndex={-1}>{section.title}</h3>
        <p className="hint">{section.description}</p>
        <fieldset disabled={busy} className="eb-step" aria-label={section.title}>
          {section.fields.filter(f=>!f.hideWhen||answers[f.hideWhen.id]!==f.hideWhen.equals).map(f=>
            <Controls key={f.id} def={f} value={answers[f.id]} change={value=>change(f.id,value)} />)}
        </fieldset>
        {section.id==='connections'&&answers.integrations.map(id=>{
          const name=section.fields[0].options.find(o=>o.id===id).label;
          return <fieldset disabled={busy} className="eb-connector" key={id}><legend>{name}</legend><div className="eb-step">
            {schema.connectorFields.map(f=><Controls def={f} key={f.id} value={connections[id]?.[f.id]}
              change={val=>{setError('');setConnections(v=>({...v,[id]:{...v[id],[f.id]:val}}));}}/>)}
          </div></fieldset>;
        })}
        <div className="eb-actions">
          {step>0&&<button type="button" className="btn" onClick={()=>move(step-1)} disabled={busy}>Back</button>}
          <button type="submit" className="btn primary" disabled={busy}>{busy?'Building preview…':step<schema.sections.length-1?'Continue':'Generate blueprint preview'}</button>
        </div>
      </form>}
      {draft&&<div><h3 ref={heading} tabIndex={-1}>Review your blueprint</h3>
        <Draft data={draft} applied={current&&record.status==='applied'} busy={busy}
          edit={()=>{focus.current=true;setDraft(null);setStep(0);setError('');setStatus('');}}>
          <SavedReview record={record} current={current} busy={busy}
            save={()=>reviewAction('','PUT',{input:draftInput},'Blueprint draft saved.')}
            approve={()=>reviewAction('/approve','POST',{proposed:record.proposed},'Label changes approved. Nothing created yet.')}
            apply={()=>reviewAction('/apply','POST',{},'Starter labels created. No other settings changed.')}
            discard={()=>reviewAction('','DELETE',{},'Saved blueprint discarded. Existing labels kept.')}
            reload={start}/>
        </Draft>
      </div>}
    </div>
  </section>;
}
