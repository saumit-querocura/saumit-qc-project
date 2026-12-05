import { Router } from 'express';
import { requireRole } from '../auth.js';
import { currentTeam, currentTeamId } from '../db.js';
import { workspacePlan } from '../plans.js';
import { BlueprintInputError, previewEnterpriseBlueprint, questionnaire } from '../enterprise-blueprint.js';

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
export default router;
