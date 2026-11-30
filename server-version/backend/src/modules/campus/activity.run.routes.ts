import { StudentDevelopmentError } from '../student-development/plans'
import {catalogDiscoveryQueryFields} from '../scale/library/catalog-discovery'
import {schoolTrackingOptions,createNextSchoolTrackingActivity,removeSchoolTrackingDraftSource} from './personal-tracking'
import { Router } from 'express'
import { z, ZodError } from 'zod'
import { authenticateSchool } from '../../middleware/auth'
import { requireRecentSchoolMfa } from './mfa.middleware'
import { asyncHandler } from '../../middleware/asyncHandler'
import { success, forbidden, notFound } from '../../utils/response'
import { assessmentRunController } from '../assessment-run/run.controller'
import type { FrozenCompositionTrack } from '../assessment-run/educationCompositionExecution'
import { readOrdinarySelfWholeAccess } from '../assessment-run/ordinarySelfWholeAccess'
import { isInstrumentFinalSubmitError } from '../../services/instrumentFinalSubmit'
import { instrumentError } from '../../utils/response'
import { CampusActivityError,assertCampusActivityEditor } from './activity.service'
import {
  assertCampusActivityRunEditor,assertCampusActivityRunPublisher,
  createCampusActivityRunDraft,bindCampusActivityRun,
} from './activity.runs'
import { prisma } from '../../config/database'
import {listEducationAssessmentResources} from '../education-tools/assessment-resource.catalog'
import { cognitiveAbilitySchoolConsentVersion } from '../cognitive-ability/contract/school-consent'
import { readCognitiveAbilitySchoolParticipation, recordCognitiveAbilitySchoolParticipation } from '../cognitive-ability/runtime/entry-admission-school-consent'
import { RunStartAdmissionError } from '../assessment-run/startAdmission'
import { RunStartClaimError } from '../assessment-run/startClaim'


const router=Router()
router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next()})
const uuid=z.string().guid()
const path=z.object({organizationId:uuid,courseId:uuid})
const runPath=path.extend({runId:uuid})
const execPath=runPath.extend({executionId:uuid})
const wrap=(fn:(req:any,res:any)=>Promise<any>)=>asyncHandler(async(req,res)=>{
  try{return await fn(req,res)}
  catch(err){
    if (err instanceof StudentDevelopmentError) return instrumentError(res, err.code, '请核对学校演练环境、方案和分配范围。',
      err.code === 'REPORT_RESTRICTED' || err.code === 'PILOT_ONLY' ? 403 : 409)
    if(err instanceof CampusActivityError)return res.status(err.statusCode).json({
      code:err.code,message:'测评尚未获得学校活动授权',data:null,
    })
    if(err instanceof RunStartAdmissionError||err instanceof RunStartClaimError)return res.status(err.statusCode).json({
      code:err.code,message:'测评参与权限不可用',data:null,
    })
    if(err instanceof ZodError)return res.status(400).json({
      code:'CAMPUS_RUN_INPUT_INVALID',message:'测评请求格式不正确',data:null,
    })
    throw err
  }
})

const rehearsalPath = '/organizations/:organizationId/activities/:courseId/runs/:runId/student-development/rehearsal'
router.get(rehearsalPath, authenticateSchool, wrap(async (req, res) => {
  const { listRehearsalPlans } = await import('../student-development/rehearsal-prepare')
  const scope = { actor: req.user!, ...runPath.parse(req.params) }
  return success(res, await prisma.$transaction(tx => listRehearsalPlans(tx, scope)))
}))
router.post(rehearsalPath, authenticateSchool, requireRecentSchoolMfa, wrap(async (req, res) => {
  const { rehearsalInput, prepareRehearsalTrack } = await import('../student-development/rehearsal-prepare')
  const scope = { actor: req.user!, ...runPath.parse(req.params) }, input = rehearsalInput.parse(req.body)
  return success(res, await prisma.$transaction(tx => prepareRehearsalTrack(tx, scope, input), { timeout: 20_000 }))
}))

router.get('/organizations/:organizationId/activities/:courseId/run-resources',
  authenticateSchool,wrap(async(req,res)=>{
    await assertCampusActivityEditor({actor:req.user!,...path.parse(req.params)})
    return assessmentRunController.schoolActivityResources(req,res,path.parse(req.params))
  })
)
router.get('/organizations/:organizationId/activities/:courseId/runs/:runId/assessment-resources',
  authenticateSchool,wrap(async(req,res)=>{
    const scope=runPath.parse(req.params)
    await assertCampusActivityRunEditor({actor:req.user!,...scope})
    const query=z.object({expectedVersion:z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),cursor:uuid.optional(),...catalogDiscoveryQueryFields}).strict().parse(req.query)
    return success(res,await listEducationAssessmentResources({product:'SCHOOL',...scope,workflowId:scope.courseId,...query,actor:req.user!}))
  })
)

router.get('/organizations/:organizationId/activities/:courseId/runs/:runId/tracking',authenticateSchool,wrap(async(req,res)=>success(res,await schoolTrackingOptions({actor:req.user!,...runPath.parse(req.params)}))))
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/next-wave',authenticateSchool,wrap(async(req,res)=>success(res,await createNextSchoolTrackingActivity({actor:req.user!,...runPath.parse(req.params),...z.object({requestId:uuid}).strict().parse(req.body)}))))

router.delete('/organizations/:organizationId/activities/:courseId/runs/:runId/tracks/:trackId',authenticateSchool,wrap(async(req,res)=>success(res,await removeSchoolTrackingDraftSource({actor:req.user!,...runPath.extend({trackId:uuid}).parse(req.params),...z.object({expectedVersion:z.number().int().positive()}).strict().parse(req.body)}))))

router.post('/organizations/:organizationId/activities/:courseId/runs',
  authenticateSchool,wrap(async(req,res)=>{
    const data=z.object({
      name:z.string().trim().min(1).max(200),
      intakeDeadline:z.string().datetime().nullable().optional(),
    }).strict().parse(req.body)
    return success(res,await createCampusActivityRunDraft({
      actor:req.user!,...path.parse(req.params),
      name:data.name,intakeDeadline:data.intakeDeadline?new Date(data.intakeDeadline):null,
    }))
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/bind',
  authenticateSchool,wrap(async(req,res)=>{
    const data=z.object({runId:uuid}).strict().parse(req.body)
    return success(res,await bindCampusActivityRun({
      actor:req.user!,...path.parse(req.params),runId:data.runId,
    }))
  })
)

router.get('/organizations/:organizationId/activities/:courseId/runs/:runId',
  authenticateSchool,wrap(async(req,res)=>{
    await assertCampusActivityRunEditor({actor:req.user!,...runPath.parse(req.params)})
    return assessmentRunController.detail(req,res)
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/tracks',
  authenticateSchool,wrap(async(req,res)=>{
    // Ordinary attachment owns current editor/own activity, author, draft CAS
    // and source checks inside its single write transaction. Do not repeat the
    // same read-only editor preflight before that authoritative boundary.
    if(req.body&&Object.prototype.hasOwnProperty.call(req.body,'privateComposition'))return assessmentRunController.addTrack(req,res)
    const result=await assertCampusActivityRunEditor({
      actor:req.user!,...runPath.parse(req.params),
    })
    if(result.activity.status!=='DRAFT')return forbidden(res,'活动提交审核后不能再修改测评内容')
    return assessmentRunController.addTrack(req,res)
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/preview',
  authenticateSchool,wrap(async(req,res)=>{
    const result=await assertCampusActivityRunEditor({actor:req.user!,...runPath.parse(req.params)})
    if(!['DRAFT','SUBMITTED','OPEN'].includes(result.activity.status))
      return forbidden(res,'活动不可预览')
    return assessmentRunController.preview(req,res)
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/publish',
  authenticateSchool,requireRecentSchoolMfa,wrap(async(req,res)=>{
    const result=await assertCampusActivityRunPublisher({actor:req.user!,...runPath.parse(req.params)})
    if(result.activity.status!=='OPEN')return forbidden(res,'须先开放活动后再发布测评')
    return assessmentRunController.publish(req,res)
  })
)
router.get('/organizations/:organizationId/activities/:courseId/runs/:runId/progress',
  authenticateSchool,wrap(async(req,res)=>{
    await assertCampusActivityRunEditor({actor:req.user!,...runPath.parse(req.params)})
    return assessmentRunController.progress(req,res)
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/close',
  authenticateSchool,requireRecentSchoolMfa,wrap(async(req,res)=>{
    await assertCampusActivityRunPublisher({actor:req.user!,...runPath.parse(req.params)})
    return assessmentRunController.close(req,res)
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/cancel',
  authenticateSchool,requireRecentSchoolMfa,wrap(async(req,res)=>{
    await assertCampusActivityRunPublisher({actor:req.user!,...runPath.parse(req.params)})
    return assessmentRunController.cancel(req,res)
  })
)

async function currentSchoolExecution(req:import('express').Request,res:import('express').Response,
  next:import('express').NextFunction){
  try{
    if(req.user?.accountDomain!=='SCHOOL')return forbidden(res,'校园账号权限不匹配')
    const p=execPath.safeParse(req.params)
    if(!p.success)return notFound(res,'测评任务不存在')
    // Parent and student respondents must both authenticate as SCHOOL; the
    // canonical Run start path then checks exact frozen respondent + consent
    // and live Activity, class and relationship population within its txn.
    const rows=await prisma.$queryRaw<Array<{
      runtimeBindingKind:string|null
      runtimeBindingRef:string|null
      respondentUserId:string
      preloadCompositeId:string|null
      compositionStartCompositeId:string|null
      compositionStartTrack:FrozenCompositionTrack|null
      organizationId:string
      runId:string
    }>>`
      SELECT e."runtime_binding_kind" AS "runtimeBindingKind",
        e."runtime_binding_ref" AS "runtimeBindingRef",
        respondent."user_id" AS "respondentUserId",
        e."organization_id" AS "organizationId",
        e."run_id" AS "runId",
        CASE WHEN t."resource_key" LIKE 'education-composition:SCHOOL:%:STUDENT:SELF:1.0.0'
          AND t."frozen_resource_policy" #>> '{runtimeLaunchTarget,kind}' = 'COMPOSITE'
          THEN t."frozen_resource_policy" #>> '{runtimeLaunchTarget,ref}' ELSE NULL END AS "compositionStartCompositeId",
        CASE WHEN t."resource_key" LIKE 'education-composition:SCHOOL:%:STUDENT:SELF:1.0.0'
          AND t."frozen_resource_policy" #>> '{runtimeLaunchTarget,kind}' = 'COMPOSITE'
          THEN jsonb_build_object('policy',t."frozen_resource_policy",'policyHash',t."resource_policy_hash",
            'organizationId',t."organization_id",'key',t."resource_key",'version',t."resource_version")
          ELSE NULL END AS "compositionStartTrack",
        CASE WHEN t."frozen_resource_policy" #>> '{runtimeLaunchTarget,kind}' = 'COMPOSITE'
          AND t."resource_key" NOT LIKE 'education-composition:%'
          AND EXISTS (SELECT 1 FROM "composite_assessments" candidate
            WHERE candidate."id" = t."frozen_resource_policy" #>> '{runtimeLaunchTarget,ref}'
              AND candidate."training_content_snapshot_hash" IS NOT NULL)
          THEN t."frozen_resource_policy" #>> '{runtimeLaunchTarget,ref}' ELSE NULL END AS "preloadCompositeId"
      FROM "campus_activity_runs" ar
      JOIN "campus_activities" a ON a."course_id"=ar."course_id"
        AND a."organization_id"=ar."organization_id" AND a."status"='OPEN'
      JOIN "assessment_run_executions" e ON e."run_id"=ar."run_id"
        AND e."organization_id"=ar."organization_id"
      JOIN "assessment_run_actor_snapshots" respondent
        ON respondent."id"=e."respondent_actor_snapshot_id"
        AND respondent."run_id"=e."run_id"
      JOIN "assessment_run_tracks" t ON t."organization_id"=e."organization_id"
        AND t."run_id"=e."run_id" AND t."id"=e."track_id"
      WHERE ar."organization_id"=${p.data.organizationId}
        AND ar."course_id"=${p.data.courseId}
        AND ar."run_id"=${p.data.runId}
        AND e."id"=${p.data.executionId}
        AND respondent."user_id"=${req.user.userId}
      LIMIT 1
    `
    if(!rows[0])return notFound(res,'测评任务不可访问')
    if(res.locals&&typeof res.locals==='object'){
      (res.locals as Record<string,unknown>).startPreflight=rows[0]
    }
    next()
  }catch(err){next(err)}
}
router.get('/cognitive-ability/participation',authenticateSchool,wrap(async(req,res)=>{
  const {after}=z.object({after:uuid.optional()}).strict().parse(req.query)
  res.setHeader('Cache-Control','private, no-store')
  return success(res,await prisma.$transaction(tx=>readCognitiveAbilitySchoolParticipation(tx,req.user!,after)))
}))
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/executions/:executionId/cognitive-ability/participation',
  authenticateSchool,wrap(async(req,res)=>{
    const scope=execPath.parse(req.params)
    const choice=z.object({action:z.enum(['ACCEPT','DECLINE','WITHDRAW']),consentVersion:z.literal(cognitiveAbilitySchoolConsentVersion)}).strict().parse(req.body)
    return success(res,await prisma.$transaction(tx=>recordCognitiveAbilitySchoolParticipation(tx,{...scope,...choice,actor:req.user!})))
  })
)
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/executions/:executionId/consent/accept',
  authenticateSchool,currentSchoolExecution,wrap(async(req,res)=>
    assessmentRunController.acceptConsent(req,res)))
async function schoolWholeStart(req:import('express').Request,res:import('express').Response,next:import('express').NextFunction){
  try {
    const path=execPath.safeParse(req.params)
    if(req.user?.accountDomain==='SCHOOL'&&req.user.role==='STUDENT'&&path.success){
      const proof=await readOrdinarySelfWholeAccess(prisma,'SCHOOL',req.user.userId,{
        executionId:path.data.executionId,schoolPath:path.data,
      })
      if(proof){
        if(proof.kind==='bound')res.locals.ordinarySelfWhole=proof
        else res.locals.startPreflight=proof.preflight
        return next()
      }
    }
    return currentSchoolExecution(req,res,next)
  } catch(error) {
    if(isInstrumentFinalSubmitError(error))return instrumentError(res,error.code,error.message,error.statusCode)
    return next(error)
  }
}
router.post('/organizations/:organizationId/activities/:courseId/runs/:runId/executions/:executionId/start',
  authenticateSchool,schoolWholeStart,wrap(async(req,res)=>
    assessmentRunController.startExecution(req,res)))

export default router
