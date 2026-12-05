import { Router } from 'express';
import { requireRole } from '../auth.js';
import { currentTeam, currentTeamId } from '../db.js';
import { workspacePlan } from '../plans.js';
import { BlueprintInputError, previewEnterpriseBlueprint, questionnaire } from '../enterprise-blueprint.js';

import { broadcast } from '../realtime.js';
import { EnterpriseReviewError, readEnterpriseReview, saveEnterpriseReview, discardEnterpriseReview,
  approveEnterpriseReview, applyEnterpriseReview } from '../enterprise-review.js';

const router=Router();
router.use((_req,res,next)=>{res.set('Cache-Control','no-store');next();});
router.use(requireRole('admin'));
router.use((req,res,next)=>{
  const id=req.get('X-Team');
  if (!id || !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)) || Number(id)!==currentTeamId())
    return res.status(400).json({error:'Choose the Enterprise workspace explicitly.'});
  if (currentTeam()?.kind !== 'team' || workspacePlan().plan !== 'enterprise')
    return res.status(403).json({error:'Enterprise setup is only available to administrators of an Enterprise workspace.'});
  next();
});
router.get('/questionnaire',(_req,res)=>res.json(questionnaire));
router.post('/preview',(req,res)=>{
  try { res.json(previewEnterpriseBlueprint(req.body)); }
  catch(e){
    if (!(e instanceof BlueprintInputError)) throw e;
    res.status(400).json({error:e.message,field:e.field});
  }
});
const only = (body,keys) => body && typeof body==='object' && !Array.isArray(body)
  && Object.keys(body).length===keys.length && keys.every(k=>Object.hasOwn(body,k));
const handle = (fn) => (req,res,next) => {
  try { res.json(fn(req)); }
  catch(e) {
    if(e instanceof EnterpriseReviewError) return res.status(e.status).json({error:e.message});
    if(e instanceof BlueprintInputError) return res.status(400).json({error:e.message,field:e.field});
    return next(e);
  }
};
const badRequest = () => { throw new EnterpriseReviewError(400,'Unrecognised setup review fields.'); };
router.get('/saved',handle(()=>readEnterpriseReview()));
router.put('/saved',handle(req=>{
  if (!only(req.body,['revision','input'])) badRequest();
  return saveEnterpriseReview(req.user,req.body.revision,req.body.input);
}));
router.delete('/saved',handle(req=>{
  if (!only(req.body,['revision'])) badRequest();
  return discardEnterpriseReview(req.user,req.body.revision);
}));
router.post('/saved/approve',handle(req=>{
  if (!only(req.body,['revision','proposed']) || !Array.isArray(req.body.proposed) || req.body.proposed.length>5) badRequest();
  return approveEnterpriseReview(req.user,req.body.revision,req.body.proposed);
}));
router.post('/saved/apply',handle(req=>{
  if (!only(req.body,['revision'])) badRequest();
  const result=applyEnterpriseReview(req.user,req.body.revision);
  for(const label of result.created) broadcast('label:updated',label);
  return result.review;
}));
export default router;
