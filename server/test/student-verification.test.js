import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';

const root=mkdtempSync(join(tmpdir(),'agram-student-proof-'));
const data=join(root,'account'), proof=join(root,'proof');
mkdirSync(proof,{mode:0o700});
Object.assign(process.env,{QC_DATA_DIR:data,QC_STUDENT_EVIDENCE_DIR:proof,
  QC_STUDENT_EVIDENCE_KEY:'a9'.repeat(32),QC_STUDENT_VERIFICATION:'on',
  QC_STUDENT_REVIEWERS:'reviewer@example.test',QC_STUDENT_EVIDENCE_DAYS:'2',QC_STUDENT_VERIFICATION_DAYS:'60'});
const { accounts, closeAll }=await import('../src/db.js');
const { requireAuth, signToken }=await import('../src/auth.js');
const { stopHashing }=await import('../src/hashing.js');
const { seal, totpAt }=await import('../src/security.js');
const { default:router, sweepStudentEvidence, closeStudentEvidence, safeJpeg }=await import('../src/student-verification.js');
const a=readFileSync(new URL('./fixtures/student-proof-0.jpg',import.meta.url));
const b=readFileSync(new URL('./fixtures/student-proof-1.jpg',import.meta.url));

test('student capture is private, session bound, reviewed by a freshly authenticated operator, and purged',async t=>{
  assert.equal(safeJpeg(a),true); assert.equal(safeJpeg(a.subarray(0,a.length-2)),false);
  const insert=accounts.prepare("INSERT INTO users(name,email,password_hash,email_verified) VALUES (?,?,'synthetic',1)");
  const applicantId=Number(insert.run('Test Student','student@example.test').lastInsertRowid);
  const otherId=Number(insert.run('Other Student','other@example.test').lastInsertRowid);
  const reviewerId=Number(insert.run('Verifier','reviewer@example.test').lastInsertRowid);
  const secret='JBSWY3DPEHPK3PXP';
  accounts.prepare('UPDATE users SET totp_enabled=1,totp_secret=? WHERE id=?').run(seal(Buffer.from(secret)).toString('base64'),reviewerId);
  const sign=id=>signToken(accounts.prepare('SELECT * FROM users WHERE id=?').get(id));
  const student=sign(applicantId), anotherSession=sign(applicantId), other=sign(otherId), reviewer=sign(reviewerId);
  const app=express();
  app.use(express.json({limit:'1mb'}));
  app.use('/api/student',requireAuth,router);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  let privateDb;
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    privateDb?.close(); stopHashing(); closeStudentEvidence(); closeAll();
    rmSync(root,{recursive:true,force:true});
  });
  const base='http://127.0.0.1:'+server.address().port+'/api/student';
  const send=(user,method,url,body,headers={})=>fetch(base+url,{method,
    headers:{...(user?{Authorization:'Bearer '+user}:{}),...(body!==undefined?{'Content-Type':Buffer.isBuffer(body)?'image/jpeg':'application/json'}:{}),...headers},
    body:Buffer.isBuffer(body)?body:body===undefined?undefined:JSON.stringify(body),
  });
  assert.equal((await send(null,'GET','/verification')).status,401);
  process.env.QC_STUDENT_VERIFICATION='off';
  assert.equal((await send(student,'GET','/verification').then(r=>r.json())).enabled,false);
  assert.equal((await send(student,'POST','/challenge',{adult:true,consent:true})).status,503);
  process.env.QC_STUDENT_VERIFICATION='on';
  assert.equal((await send(student,'POST','/challenge',{adult:false,consent:true})).status,400);
  const c=await send(student,'POST','/challenge',{adult:true,consent:true}).then(r=>r.json());
  const upload=(who,kind,buf)=>send(who,'PUT',`/challenge/${c.id}/evidence/${kind}`,buf);
  assert.equal((await upload(other,'id-card',a)).status,410);
  assert.equal((await upload(anotherSession,'id-card',a)).status,410);
  assert.equal((await upload(student,'id-card',a)).status,200);
  assert.equal((await upload(student,'live-photo',a)).status,400);
  assert.equal((await upload(student,'live-photo',b)).status,200);
  privateDb=new DatabaseSync(join(proof,'student-evidence.sqlite'));
  const encrypted=privateDb.prepare('SELECT encrypted FROM evidence WHERE kind=?').get('id-card').encrypted;
  assert.notDeepEqual(Buffer.from(encrypted),a);
  assert.equal((await send(student,'POST',`/challenge/${c.id}/submit`,{institution:'Northstar College'})).status,201);
  sweepStudentEvidence();
  assert.equal((await upload(student,'id-card',a)).status,410);
  assert.equal((await send(student,'GET','/review')).status,403);
  assert.equal((await send(reviewer,'GET',`/review/${c.id}/id-card`)).status,403);
  const auth=await send(reviewer,'POST','/review/unlock',{code:totpAt(secret,Math.floor(Date.now()/30000))});
  assert.equal(auth.status,200);
  const key={'X-Student-Review-Grant':(await auth.json()).grant};
  const queue=await send(reviewer,'GET','/review',undefined,key).then(r=>r.json());
  assert.equal(queue[0].code,c.code);
  const photo=await send(reviewer,'GET',`/review/${c.id}/id-card`,undefined,key);
  assert.equal(photo.headers.get('cache-control'),'no-store');
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),a);
  assert.equal((await send(reviewer,'POST',`/review/${c.id}/decision`,{decision:'approved',checked_code:true},key)).status,400);
  const decision=await send(reviewer,'POST',`/review/${c.id}/decision`,{decision:'approved',checked_code:true,basis:'institution-confirmed'},key);
  assert.equal(decision.status,200);
  const status=await send(student,'GET','/verification').then(r=>r.json());
  assert.equal(status.status,'approved');assert.ok(Date.parse(status.verified_until)>Date.now());
  assert.equal(privateDb.prepare('SELECT COUNT(*) AS n FROM evidence').get().n,0);
  assert.equal((await send(reviewer,'GET',`/review/${c.id}/id-card`,undefined,key)).status,404);
  assert.equal((await send(student,'DELETE','/verification')).status,200);
  assert.equal((await send(student,'GET','/verification').then(r=>r.json())).status,'none');
});
