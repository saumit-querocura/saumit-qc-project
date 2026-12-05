import { useCallback, useEffect, useRef, useState } from 'react';
import { api, getServerUrl, getToken } from '../api.js';
import { useStore } from '../store.jsx';
import { Icon, Modal } from './ui.jsx';
import './student-verification.css';

async function imageRequest(path, init = {}) {
  const token = getToken();
  if (!token) throw new Error('Sign in first.');
  const response = await fetch(getServerUrl() + '/api/student' + path, {
    ...init, cache:'no-store', headers:{ Authorization:'Bearer ' + token, ...init.headers },
  });
  if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Could not complete that step.');
  return response;
}
async function photo(source, width, height) {
  if (Math.min(width,height)<240) throw new Error('Use a sharper photo, at least 240 pixels on each side.');
  const size=Math.min(1,1440/Math.max(width,height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(width*size); canvas.height=Math.round(height*size);
  const ctx=canvas.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  const {data}=ctx.getImageData(0,0,canvas.width,canvas.height);
  let min=255,max=0,total=0,count=0;
  // Light and contrast only, no face detection, comparison or recognition.
  for(let i=0;i<data.length;i+=256) {
    const light=.2126*data[i] + .7152*data[i+1] + .0722*data[i+2];
    min=Math.min(min,light); max=Math.max(max,light); total+=light; count++;
  }
  if(total/count<27 || total/count>243 || max-min<22) throw new Error('The photo is too dark, bright, or blank. Try again in even light.');
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob ? resolve(blob) :
    reject(new Error('Could not prepare photo. Try another photo.')),'image/jpeg',.85));
}
function usePreview(blob) {
  const [src,setSrc]=useState('');
  useEffect(()=>{
    const next=blob?URL.createObjectURL(blob):'';
    setSrc(next); return ()=>{if(next) URL.revokeObjectURL(next);};
  },[blob]);
  return src;
}
function StudentReview() {
  const [code,setCode]=useState('');
  const [grant,setGrant]=useState('');
  const [cases,setCases]=useState([]);
  const [selected,setSelected]=useState(null);
  const [id,setId]=useState(null);
  const [live,setLive]=useState(null);
  const [basis,setBasis]=useState('');
  const [seen,setSeen]=useState(false);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const idSrc=usePreview(id), liveSrc=usePreview(live);
  const headers=(key=grant)=>({'X-Student-Review-Grant':key});
  const work=async(fn)=>{
    setError('');setBusy(true);
    try {await fn();} catch(e){setError(e.message);} finally{setBusy(false);}
  };
  const refresh=async (key)=>setCases(await (await imageRequest('/review',{headers:headers(key)})).json());
  const clear=()=>{setSelected(null);setId(null);setLive(null);setSeen(false);setBasis('');};
  useEffect(()=>{
    if(!grant)return;
    const timer=setTimeout(()=>{setGrant('');setCases([]);clear();},5*60_000);
    return ()=>clearTimeout(timer);
  },[grant]);
  if(!grant) return <form className="sv-stack" onSubmit={e=>{e.preventDefault();void work(async()=>{
    const result=await api('/student/review/unlock',{method:'POST',body:{code},teamId:null,retries:0});
    setCode(''); await refresh(result.grant); setGrant(result.grant);
  });}}>
    <p className="hint">Student evidence is private. Unlock this queue with your authenticator.</p>
    <label>Authenticator code<input className="input" value={code} onChange={e=>setCode(e.target.value)} inputMode="numeric" autoComplete="one-time-code" maxLength={6}/></label>
    {error&&<p className="sv-error" role="alert">{error}</p>}
    <button className="btn primary" disabled={busy||!/^\d{6}$/.test(code)}>Unlock review</button>
  </form>;
  if(!selected) return <div className="sv-stack">
    <p className="hint">{cases.length ? 'Open an application to review its enrollment evidence.' : 'No applications waiting for review.'}</p>
    {cases.map(c=><button className="btn" key={c.challenge} disabled={busy} onClick={()=>work(async()=>{
      const [a,b]=await Promise.all(['id-card','live-photo'].map(kind=>imageRequest(`/review/${c.challenge}/${kind}`,{headers:headers()}).then(r=>r.blob())));
      setId(a);setLive(b);setSelected(c);
    })}>{c.name} · {c.institution}</button>)}
    {error&&<p className="sv-error" role="alert">{error}</p>}
  </div>;
  const decide=(decision)=>work(async()=>{
    await imageRequest(`/review/${selected.challenge}/decision`,{method:'POST',
      headers:{...headers(),'Content-Type':'application/json'},body:JSON.stringify({decision,basis,checked_code:seen})});
    clear();await refresh(grant);
  });
  return <div className="sv-stack">
    <button className="btn" disabled={busy} onClick={clear}>Back to queue</button>
    <strong>{selected.name} · {selected.institution}</strong>
    <p className="hint">Confirm current enrollment. Reject government IDs and other unrelated proof. Check for code <b>{selected.code}</b> in the live photo. Do not compare faces.</p>
    <div className="sv-previews"><figure><figcaption>Student ID</figcaption><img alt="Student ID evidence" src={idSrc}/></figure>
      <figure><figcaption>Live photo</figcaption><img alt="Live photo evidence" src={liveSrc}/></figure></div>
    <label>Enrollment confirmation<select className="input" value={basis} onChange={e=>setBasis(e.target.value)}>
      <option value="">Not yet confirmed</option><option value="institution-confirmed">Confirmed by the institution</option>
      <option value="institutional-account-confirmed">Current enrollment confirmed through an institutional account</option>
    </select></label>
    <label className="sv-check"><input type="checkbox" checked={seen} onChange={e=>setSeen(e.target.checked)}/> I can read the correct fresh code in the photo.</label>
    {error&&<p className="sv-error" role="alert">{error}</p>}
    <div className="sv-actions"><button className="btn" disabled={busy} onClick={()=>decide('declined')}>Decline</button>
      <button className="btn primary" disabled={busy||!basis||!seen} onClick={()=>decide('approved')}>Approve student access</button></div>
  </div>;
}

function StudentForm({onClose}) {
  const [status,setStatus]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [adult,setAdult]=useState(false);
  const [consent,setConsent]=useState(false);
  const [school,setSchool]=useState('');
  const [challenge,setChallenge]=useState(null);
  const [id,setId]=useState(null);
  const [live,setLive]=useState(null);
  const [camera,setCamera]=useState(false);
  const [review,setReview]=useState(false);
  const [withdraw,setWithdraw]=useState(false);
  const video=useRef(null), stream=useRef(null), mounted=useRef(true);
  const idSrc=usePreview(id),liveSrc=usePreview(live);
  const stop=useCallback(()=>{
    stream.current?.getTracks().forEach(t=>t.stop());
    stream.current=null;
  },[]);
  const run=async fn=>{
    setBusy(true);setError('');
    try {await fn();} catch(e){if(mounted.current)setError(e.message);} finally {if(mounted.current)setBusy(false);}
  };
  useEffect(()=>{
    mounted.current=true;
    api('/student/verification',{teamId:null,retries:0}).then(x=>{if(mounted.current)setStatus(x);})
      .catch(e=>{if(mounted.current)setError(e.message);});
    return ()=>{mounted.current=false;stop();};
  },[stop]);
  useEffect(()=>{if(camera&&video.current&&stream.current)video.current.srcObject=stream.current;},[camera]);
  const start=()=>run(async()=>{
    if(!navigator.mediaDevices?.getUserMedia) throw new Error('Camera access is unavailable here. Ask Agram support about an alternative.');
    const result=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:960}},audio:false});
    if(!mounted.current){result.getTracks().forEach(t=>t.stop());return;}
    stop();stream.current=result;setCamera(true);
  });
  const capture=()=>run(async()=>{
    const frame=video.current;
    if(!frame?.videoWidth) throw new Error('Wait for the camera preview before taking the photo.');
    setLive(await photo(frame,frame.videoWidth,frame.videoHeight));
    stop();setCamera(false);
  });
  const select=e=>{
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    void run(async()=>{
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12*1024*1024) throw new Error('Choose a JPEG, PNG, or WebP under 12 MB.');
      const bitmap=await createImageBitmap(file);
      try {setId(await photo(bitmap,bitmap.width,bitmap.height));} finally {bitmap.close();}
    });
  };
  const submit=()=>run(async()=>{
    for(const [kind,blob] of [['id-card',id],['live-photo',live]]) {
      await imageRequest(`/challenge/${challenge.id}/evidence/${kind}`,{method:'PUT',body:blob,headers:{'Content-Type':'image/jpeg'}});
    }
    const data=await api(`/student/challenge/${challenge.id}/submit`,{method:'POST',teamId:null,retries:0,body:{institution:school}});
    setStatus(s=>({...s,...data}));window.dispatchEvent(new Event('qc:student-verification-changed'));setId(null);setLive(null);setChallenge(null);
  });
  const current=status?.status;
  const allowed=status?.enabled&&!['pending','approved'].includes(current);
  return <Modal title={review?'Student review':'Agram for students'} onClose={onClose} wide>
    {review ? <StudentReview/> : <div className="sv-stack">
      <p className="hint">Verified students get Personal Premium at no charge. A reviewer checks enrollment. Agram does not scan or compare your face.</p>
      {!status && !error && <p role="status">Checking availability…</p>}
      {status && !status.enabled && !['pending','approved'].includes(current) && <p className="sv-note">Student verification isn’t open yet. Free Personal is available now.</p>}
      {current==='pending' && <p className="sv-note">Your application is waiting for review.</p>}
      {current==='approved' && <p className="sv-note">Student access verified until {new Date(status.verified_until).toLocaleDateString()}.</p>}
      {current==='declined' && <p className="sv-note">Enrollment couldn’t be verified. You can submit current evidence again.</p>}
      {current==='expired' && <p className="sv-note">Your previous verification or application expired. You can apply again.</p>}
      {allowed&&!challenge&&<>
        <p>Use a current school, college, or university ID and take a live photo holding up a one-time code. Do not upload a government ID. Cover addresses, dates of birth, and any unrelated identifiers.</p>
        <p className="hint">Only designated reviewers can view your photos. Evidence is deleted after a decision, or after {status.evidence_days} day{status.evidence_days===1?'':'s'} if still pending.</p>
        <label className="sv-check"><input type="checkbox" checked={adult} onChange={e=>setAdult(e.target.checked)}/> I’m at least 18.</label>
        <label className="sv-check"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/> I agree to use these photos only to check my student eligibility.</label>
        <button className="btn primary" disabled={busy||!adult||!consent} onClick={()=>run(async()=>setChallenge(await api('/student/challenge',{method:'POST',teamId:null,retries:0,body:{adult,consent}})))}>Start verification</button>
        <p className="hint">Under 18 or unable to take a photo? Continue with Free Personal for now.</p>
      </>}
      {allowed&&challenge&&<>
        <label>School, college, or university<input className="input" value={school} onChange={e=>setSchool(e.target.value)} maxLength={110} autoComplete="organization"/></label>
        <label>Current student ID<input className="input" type="file" accept="image/jpeg,image/png,image/webp" onChange={select} disabled={busy}/></label>
        {idSrc&&<img className="sv-thumb" alt="Student ID preview" src={idSrc}/>}
        <p className="sv-note">Write <strong>{challenge.code}</strong> on paper. Hold the code next to you in the camera frame. The code expires in 15 minutes.</p>
        {camera&&<video ref={video} aria-label="Live camera preview" autoPlay playsInline muted/>}
        <div className="sv-actions">
          {!camera ? <button className="btn" disabled={busy} onClick={start}><Icon name="video" size={16}/>{live?'Retake live photo':'Open camera'}</button> :
            <><button className="btn primary" disabled={busy} onClick={capture}>Take photo</button><button className="btn" onClick={()=>{stop();setCamera(false);}}>Close camera</button></>}
        </div>
        {liveSrc&&<img className="sv-thumb" alt="Live photo preview" src={liveSrc}/>}
        <button className="btn primary" disabled={busy||!id||!live||school.trim().length<3} onClick={submit}>{busy?'Working…':'Submit for review'}</button>
        <button className="btn ghost" disabled={busy} onClick={()=>{stop();setCamera(false);setChallenge(null);setId(null);setLive(null);}}>Start over</button>
      </>}
      {error&&<p className="sv-error" role="alert">{error}</p>}
      {['pending','approved'].includes(current)&&(!withdraw
        ? <button className="btn" onClick={()=>setWithdraw(true)}>{current==='pending'?'Withdraw application':'Remove student verification'}</button>
        : <div className="sv-actions"><button className="btn" onClick={()=>setWithdraw(false)}>Keep it</button>
          <button className="btn" disabled={busy} onClick={()=>run(async()=>{
            const next=await api('/student/verification',{method:'DELETE',teamId:null,retries:0});
            setStatus(s=>({...s,...next}));window.dispatchEvent(new Event('qc:student-verification-changed'));setWithdraw(false);
          })}>Confirm removal</button></div>)}
      {status?.reviewer&&<button className="btn" onClick={()=>{stop();setCamera(false);setReview(true);}}>Review student applications</button>}
    </div>}
  </Modal>;
}
export default function StudentVerificationLayer() {
  const {authed}=useStore();
  const [open,setOpen]=useState(false);
  useEffect(()=>{
    if(!authed){setOpen(false);return;}
    const openForm=()=>setOpen(true);
    window.addEventListener('qc:verify-student',openForm);
    return ()=>window.removeEventListener('qc:verify-student',openForm);
  },[authed]);
  return authed&&open?<StudentForm onClose={()=>setOpen(false)}/>:null;
}
