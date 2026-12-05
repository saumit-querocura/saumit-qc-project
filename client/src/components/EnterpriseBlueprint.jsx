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

function Draft({ data, edit }) {
  const save=()=>{
    const blob=new Blob([JSON.stringify(data,null,2)+'\n'],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');
    a.href=url;a.download='agram-enterprise-blueprint.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  return <div className="eb-draft">
    <div className="eb-review-header">
      <div><p className="eb-eyebrow">DRAFT · NOT APPLIED</p><h3>{data.organisation.name}</h3>
        <p>{data.organisation.industry} · {data.organisation.structure} · {data.organisation.licensedSeats.toLocaleString()} requested licences</p>
        {data.organisation.depth && <p>Requested hierarchy: {data.organisation.depth} levels</p>}
      </div>
      <div className="eb-actions"><button type="button" className="btn" onClick={edit}>Edit answers</button><button type="button" className="btn primary" onClick={save}>Download blueprint</button></div>
    </div>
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

export function EnterpriseBlueprint({ teamId, workspaceName }) {
  const [schema,setSchema]=useState(null);
  const [open,setOpen]=useState(false);
  const [step,setStep]=useState(0);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [draft,setDraft]=useState(null);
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
  async function start(){
    setOpen(true);setError('');focus.current=true;
    if(schema)return;
    setBusy(true);
    try{setSchema(await call('/questionnaire'));}catch(e){setError(e.message);}finally{setBusy(false);}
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
      const result=await call('/preview',{method:'POST',body:{schemaVersion:schema.schemaVersion,questionnaireVersion:schema.questionnaireVersion,
        answers:{...answers,licensedSeats:Number(answers.licensedSeats)},connectors:connections}});
      focus.current=true;setDraft(result);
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
      <p>Describe your organisation to get a proposed team structure, workflows and rollout checklist. This only makes a draft. It does not change this workspace.</p>
      {!open&&<button type="button" className="btn primary eb-start" onClick={start}>Start Enterprise questionnaire</button>}
      {error&&<p className="eb-error" role="alert">{error}</p>}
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
      {draft&&<div><h3 ref={heading} tabIndex={-1}>Review your blueprint</h3><Draft data={draft} edit={()=>{focus.current=true;setDraft(null);setStep(0);}}/></div>}
    </div>
  </section>;
}
