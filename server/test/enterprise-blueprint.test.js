import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { previewEnterpriseBlueprint as preview, questionnaire } from '../src/enterprise-blueprint.js';

const evidence = {edition:'Jira Cloud',objects:['tasks'],direction:'two_way',frequency:'realtime',api:'unsure',admin:'no',test:'no',migration:'yes'};
const example = {
  schemaVersion:1, questionnaireVersion:questionnaire.questionnaireVersion,
  answers:{name:'Atlas Services',industry:'technology',licensedSeats:500,structure:'hierarchical',depth:'3-5',
    location:['branches','schedules'],onboarding:'csv',workflow:'approval',reporting:'executive',branding:'corporate',
    auth:'microsoft',migration:'tasks',infrastructure:'dedicated',support:'enhanced',launch:'month',integrations:['jira']},
  connectors:{jira:evidence},
};

test('versioned answers create a deterministic and non-provisioning blueprint', ()=>{
  const result=preview(example);
  assert.deepEqual(preview(structuredClone(example)),result);
  assert.equal(result.status,'draft');
  assert.equal(result.organisation.licensedSeats,500);
  assert.equal(result.organisation.depth,'3-5');
  assert.equal(result.organisation.tree.children[0].children[0].label,'Engineering');
  assert.equal(result.workflow.enforceApprovals,false);
  assert.ok(result.workflow.stages.includes('Decision: approve or return'));
  assert.equal(result.permissions.grantsCreated,false);
  assert.equal(result.permissions.xpEnabled,false);
  assert.match(result.permissions.visibility,/No automatic parent/);
  assert.equal(result.billing.status,'not_quoted');
  assert.equal(result.connections[0].active,false);
  assert.equal(result.connections[0].status,'Pending authorisation');
  assert.ok(result.connections[0].next.some(t=>t.includes('Verify API access')));
  assert.ok(result.connections[0].next.some(t=>t.includes('outbound')));
  assert.ok(result.review.some(t=>t.title==='Launch dependencies'));
  assert.equal(result.review.find(t=>t.title==='Identity').status,'Planned or scoped');
});

test('flat, subsidiary and matrix structures retain distinct membership boundaries', ()=>{
  for (const structure of ['flat','departmental','matrix','multi_subsidiary']) {
    const data=structuredClone(example); data.answers.structure=structure;
    if (structure==='flat') delete data.answers.depth;
    const draft=preview(data);
    assert.equal(draft.organisation.tree.children[0].label, {
      flat:'Shared workspace',departmental:'Engineering',matrix:'Functional teams',multi_subsidiary:'Subsidiary workspace 1',
    }[structure]);
  }
});

test('reject stale schema, invalid counts, duplicate or conflicting choices and role or credential fields', ()=>{
  const cases=[
    [d=>{d.schemaVersion=2},'schemaVersion'],
    [d=>{d.questionnaireVersion='unknown'},'schemaVersion'],
    [d=>{d.answers.licensedSeats=1.5},'licensedSeats'],
    [d=>{d.answers.licensedSeats='500'},'licensedSeats'],
    [d=>{d.answers.licensedSeats=0},'licensedSeats'],
    [d=>{d.answers.integrations=['jira','jira']},'integrations'],
    [d=>{d.answers.location=['branches','none']},'location'],
    [d=>{d.answers.structure='flat'},'depth'],
    [d=>{d.answers.role='admin'},'answers'],
    [d=>{d.answers.name='x\nsecret'},'name'],
    [d=>{d.connectors.jira.apiKey='test-placeholder'},'jira'],
    [d=>{d.connectors.jira.objects=[]},'jira.objects'],
    [d=>{d.connectors.jira.objects=['tasks','tasks']},'jira.objects'],
    [d=>{delete d.connectors.jira},'connectors'],
    [d=>{d.connectors.microsoft=evidence},'connectors'],
  ];
  for (const [change,field] of cases) {
    const data=structuredClone(example);change(data);
    assert.throws(()=>preview(data),{field},field);
  }
});

test('HTTP preview is signed-in, explicit workspace and active Enterprise admin only; no changes on request',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'agram-blueprint-'));
  const socket=createServer();
  await new Promise(resolve=>socket.listen(0,'127.0.0.1',resolve));
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const env={...process.env,PORT:String(port),QC_DATA_DIR:directory,QC_VERIFY_EMAIL:'off',QC_DIGEST:'off',QC_BACKUPS:'off',QC_EARLY_ACCESS_PLAN_SELECTION:'on'};
  const child=spawn(process.execPath,['--no-warnings','src/index.js'],{env,stdio:['ignore','ignore','pipe']});
  let stderr='';child.stderr.on('data',chunk=>stderr+=chunk);
  t.after(async()=>{if(child.exitCode==null&&child.signalCode==null)await new Promise(resolve=>{child.once('exit',resolve);child.kill();});rmSync(directory,{recursive:true,force:true});});
  const url='http://127.0.0.1:'+port+'/api';
  let ready=false;
  for(let i=0;i<100;i++){
    try{if((await fetch(url+'/health')).ok){ready=true;break;}}catch{}
    if(child.exitCode!=null)break;
    await new Promise(resolve=>setTimeout(resolve,50));
  }
  assert.ok(ready,stderr);
  async function call(method,path,{body,token,team,status=200}={}){
    const res=await fetch(url+path,{method,headers:{'Content-Type':'application/json',...(token&&{Authorization:'Bearer '+token}),...(team&&{'X-Team':String(team)})},body:body===undefined?undefined:JSON.stringify(body)});
    assert.equal(res.status,status,`${method} ${path}: ${res.status}`);
    if(res.ok&&path.startsWith('/enterprise-blueprint'))assert.equal(res.headers.get('cache-control'),'no-store');
    return res.json();
  }
  const signup = (name)=>call('POST','/auth/register',{body:{name,email:name+'@example.test',password:'three fresh blue lanterns'},status:201});
  const a=await signup('Admin'), b=await signup('Member'), c=await signup('Other');
  const make=async token=>(await call('POST','/teams',{token,status:201,body:{name:'Team'}})).team.id;
  const team=await make(a.token), outsider=await make(c.token);
  const endpoint='/enterprise-blueprint/preview';
  await call('POST',endpoint,{team,body:example,status:401});
  await call('POST',endpoint,{token:a.token,team,body:example,status:403});
  await call('PATCH','/plans/workspace',{token:a.token,team,body:{plan:'enterprise'}});
  await call('PATCH','/plans/workspace',{token:c.token,team:outsider,body:{plan:'enterprise'}});
  const before=await call('GET','/bootstrap',{token:a.token,team});
  await call('POST','/teams/join',{token:b.token,body:{code:before.team.invite_code}});
  const plan=await call('GET','/plans/me',{token:a.token,team});
  await call('POST',endpoint,{token:a.token,body:example,status:400});
  await call('POST',endpoint,{token:b.token,team,body:example,status:403});
  await call('POST',endpoint,{token:a.token,team:outsider,body:example,status:403});
  const personal=(await call('POST','/teams/personal',{token:a.token,status:201,body:{}})).team.id;
  await call('POST',endpoint,{token:a.token,team:personal,body:example,status:403});
  assert.equal((await call('GET','/enterprise-blueprint/questionnaire',{token:a.token,team})).questionnaireVersion,example.questionnaireVersion);
  assert.equal((await call('POST',endpoint,{token:a.token,team,body:{...example,schemaVersion:4},status:400})).field,'schemaVersion');
  const first=await call('POST',endpoint,{token:a.token,team,body:example});
  assert.deepEqual(await call('POST',endpoint,{token:a.token,team,body:example}),first);
  assert.deepEqual(await call('GET','/plans/me',{token:a.token,team}),plan);
  assert.equal((await call('GET','/bootstrap',{token:a.token,team})).team.name,before.team.name);
  const saved='/enterprise-blueprint/saved';
  const owner={token:a.token,team};
  await call('GET',saved,{token:b.token,team,status:403});
  assert.deepEqual(await call('GET',saved,{token:c.token,team:outsider}),{revision:0,status:'empty'});
  const one=await call('PUT',saved,{...owner,body:{revision:0,input:example}});
  assert.equal(one.status,'draft');
  assert.deepEqual(await call('GET',saved,owner),one);
  await call('PUT',saved,{...owner,body:{revision:0,input:example},status:409});
  await call('POST',saved+'/apply',{...owner,body:{revision:one.revision},status:409});
  assert.equal(one.proposed.length,3);
  assert.ok(one.proposed.every(x=>x.action==='create'));
  const tampered=one.proposed.map((x,i)=>i?x:{...x,name:'Other label'});
  await call('POST',saved+'/approve',{...owner,body:{revision:one.revision,proposed:tampered},status:409});
  const proposal=await call('POST',saved+'/approve',{...owner,body:{revision:one.revision,proposed:one.proposed}});
  assert.equal(proposal.status,'approved');
  const existing=await call('POST','/labels',{...owner,body:{name:one.proposed[0].name.toUpperCase(),color:'#012345'},status:201});
  const refreshed=await call('GET',saved,owner);
  assert.ok(refreshed.approvalStale);
  assert.equal(refreshed.proposed[0].existing.id,existing.id);
  await call('POST',saved+'/apply',{...owner,body:{revision:proposal.revision},status:409});
  const renewed=await call('POST',saved+'/approve',{...owner,body:{revision:refreshed.revision,proposed:refreshed.proposed}});
  const applied=await call('POST',saved+'/apply',{...owner,body:{revision:renewed.revision}});
  assert.equal(applied.status,'applied');
  assert.equal(applied.applied.created.length,2);
  assert.deepEqual(await call('POST',saved+'/apply',{...owner,body:{revision:renewed.revision}}),applied);
  const labelsAfter=(await call('GET','/bootstrap',owner)).labels;
  assert.equal(labelsAfter.find(label=>label.id===existing.id).color,'#012345');
  for(const label of applied.applied.created) assert.ok(labelsAfter.some(x=>x.id===label.id));
  assert.deepEqual(await call('GET',saved,{token:c.token,team:outsider}),{revision:0,status:'empty'});
  const wiped=await call('DELETE',saved,{...owner,body:{revision:applied.revision}});
  assert.deepEqual(wiped,{revision:applied.revision+1,status:'empty'});
  assert.deepEqual((await call('GET','/bootstrap',owner)).labels,labelsAfter);
  await call('PUT',saved,{...owner,body:{revision:0,input:example},status:409});
  await call('PATCH','/plans/workspace',{token:a.token,team,body:{plan:'business'}});
  await call('POST',endpoint,{token:a.token,team,body:example,status:403});
});
