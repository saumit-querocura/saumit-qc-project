import { db, now, tx } from './db.js';
import { previewEnterpriseBlueprint } from './enterprise-blueprint.js';

export class EnterpriseReviewError extends Error {
  constructor(status, message) { super(message); this.status=status; }
}
const reject=(status, message)=>{throw new EnterpriseReviewError(status,message);};
const state=()=>db.prepare('SELECT * FROM enterprise_setup WHERE singleton=1').get();
const labelsByWorkflow=Object.freeze({
  standard:[['Enterprise: Intake','#2563eb'],['Enterprise: Blocked','#be123c']],
  approval:[['Enterprise: Needs review','#7c3aed'],['Enterprise: Returned','#b45309'],['Enterprise: Blocked','#be123c']],
  multi_stage:[['Enterprise: Intake','#2563eb'],['Enterprise: Ready for review','#7c3aed'],['Enterprise: Blocked','#be123c']],
  custom:[],
});

function changes(blueprint) {
  const family=blueprint.templateVersions.workflow.split('@')[0];
  return (labelsByWorkflow[family]??[]).map(([name,color])=>{
    const existing=db.prepare('SELECT id, color FROM labels WHERE name=?').get(name);
    return {name,color,action:existing?'keep':'create',existing:existing?{id:existing.id,color:existing.color}:null};
  });
}
const parse = v=>v===null?null:JSON.parse(v);
function decode(row) {
  if (!row) return {revision:0, status:'empty'};
  if (row.status==='discarded') return {revision:row.revision,status:'empty'};
  const blueprint=parse(row.blueprint_json), approval=parse(row.approval_json), applied=parse(row.applied_json);
  const proposed=changes(blueprint);
  return {revision:row.revision,status:row.status,updatedAt:row.updated_at,input:parse(row.source_json),blueprint,
    proposed,approval,applied,approvalStale:row.status==='approved'&&JSON.stringify(approval.changes)!==JSON.stringify(proposed)};
}
// Read the same workspace-scoped database snapshot for the draft and its label diff.
export const readEnterpriseReview=()=>tx(()=>decode(state()));
function expected(row, revision) {
  if (!Number.isSafeInteger(revision) || revision<0) reject(400,'Provide the revision you opened.');
  if ((row?.revision??0)!==revision) reject(409,'Another change was made to this blueprint. Reload the saved revision before continuing.');
}
function log(actor, action, revision, extra={}) {
  // Keep the audit and the mutation in the same transaction. Never store answers or vendor data here.
  db.prepare('INSERT INTO audit_log (actor_id, actor_name, action, detail) VALUES (?, ?, ?, ?)').run(
    actor.id,actor.name,action,JSON.stringify({revision,...extra}));
}
export function saveEnterpriseReview(actor, revision, input) {
  const blueprint=previewEnterpriseBlueprint(input);
  return tx(()=>{
    expected(state(),revision);
    const next=revision+1;
    db.prepare(`INSERT INTO enterprise_setup (singleton,revision,status,source_json,blueprint_json,updated_at)
      VALUES (1,?,'draft',?,?,?) ON CONFLICT(singleton) DO UPDATE SET revision=excluded.revision,
      status=excluded.status,source_json=excluded.source_json,blueprint_json=excluded.blueprint_json,
      approval_json=NULL,applied_json=NULL,updated_at=excluded.updated_at`).run(next,JSON.stringify(input),JSON.stringify(blueprint),now());
    log(actor,'enterprise.blueprint_saved',next);
    return decode(state());
  });
}
export function discardEnterpriseReview(actor, revision) {
  return tx(()=>{
    const row=state();expected(row,revision);
    if (!row || row.status==='discarded') reject(409,'There is no saved blueprint to discard.');
    const next=revision+1;
    db.prepare(`UPDATE enterprise_setup SET revision=?,status='discarded',source_json=NULL,blueprint_json=NULL,
      approval_json=NULL,applied_json=NULL,updated_at=? WHERE singleton=1`).run(next,now());
    log(actor,'enterprise.blueprint_discarded',next);
    return decode(state());
  });
}
// Approve only the label diff the admin saw, never the entire organisation blueprint.
export function approveEnterpriseReview(actor, revision, seen) {
  return tx(()=>{
    const row=state();expected(row,revision);
    if (!row || !['draft','approved'].includes(row.status)) reject(409,'Save a draft before approving changes.');
    const proposed=changes(parse(row.blueprint_json));
    if (JSON.stringify(seen)!==JSON.stringify(proposed)) reject(409,'Workspace labels changed. Reload the review and check the new changes.');
    if (!proposed.some(x=>x.action==='create')) reject(409,'There are no new labels to approve.');
    const approval={reviewedAt:now(),changes:proposed};
    const next=revision+1;
    db.prepare("UPDATE enterprise_setup SET revision=?,status='approved',approval_json=?,updated_at=? WHERE singleton=1")
      .run(next,JSON.stringify(approval),approval.reviewedAt);
    log(actor,'enterprise.labels_approved',next,{count:proposed.filter(x=>x.action==='create').length});
    return decode(state());
  });
}
export function applyEnterpriseReview(actor, revision) {
  return tx(()=>{
    const row=state();
    // A network retry of the exact approved revision returns the committed result.
    if (row?.status==='applied'&&parse(row.applied_json).approvedRevision===revision)
      return {review:decode(row),created:[]};
    expected(row,revision);
    if (row?.status!=='approved') reject(409,'Approve the label changes first.');
    const approval=parse(row.approval_json), actual=changes(parse(row.blueprint_json));
    if (JSON.stringify(approval.changes)!==JSON.stringify(actual))
      reject(409,'Workspace labels changed after approval. Reload and review the current changes again.');
    const created=actual.filter(x=>x.action==='create').map(({name,color})=>{
      const info=db.prepare('INSERT INTO labels(name,color) VALUES(?,?)').run(name,color);
      return {id:Number(info.lastInsertRowid),name,color};
    });
    const applied={approvedRevision:revision,appliedAt:now(),created};
    const next=revision+1;
    db.prepare("UPDATE enterprise_setup SET revision=?,status='applied',applied_json=?,updated_at=? WHERE singleton=1")
      .run(next,JSON.stringify(applied),applied.appliedAt);
    log(actor,'enterprise.labels_applied',next,{count:created.length});
    return {review:decode(state()),created};
  });
}
