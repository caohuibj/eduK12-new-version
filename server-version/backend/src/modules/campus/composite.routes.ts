import studentDevelopmentSupportRouter from '../student-development/support/routes'
import {isAssignedOralExaminer} from '../cognitive/tasks/hanziwordreading/administration'
import { checkCampusCompositeAccessDetails } from './campus-composite-authority'
import { readOrdinarySelfWholeAccess, readOrdinarySelfWholeProgress } from '../assessment-run/ordinarySelfWholeAccess'
import { Router, type Request,type Response,type NextFunction } from 'express'
import { Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { authenticateSchool } from '../../middleware/auth'
import { notFound, instrumentError, success, assessmentSubmitBusy, completionBusy } from '../../utils/response'
import { cognitiveImageController } from '../cognitive/cognitive-image.controller'
import { cognitiveVideoController } from '../cognitive/cognitive-video.controller'
import { getSession as getCognitiveSession } from '../cognitive/session.service'
import { finalCognitiveSubmitSchema } from '../cognitive/cognitive.schema'
import { submitCognitiveSessionFinalWithContext } from '../cognitive/final-submit.service'
import { isInstrumentFinalSubmitError } from '../../services/instrumentFinalSubmit'
import { isUnitSubmitAdmissionBusyError } from '../../services/unitSubmitAdmission'
import {
  isQuestionnaireCompletionAdmissionBusyError,
  isTransientCompletionDatabaseError,
} from '../../services/questionnaireCompletionAdmission'
import { currentRunPopulationAuthoritySql } from '../assessment-run/currentPopulationAuthority'
import { compositeController } from '../composite/composite.controller'
import { compositeImageController } from '../composite/composite-image.controller'
import { compositeVideoController } from '../composite/composite-video.controller'
import { situationalVideoController } from '../situational/situational-video.controller'
import { relationalRuntimeConsentAuthority } from '../assessment-relational/runtime-consent'
import { RelationalAssessmentError } from '../assessment-relational/errors'
import {z} from 'zod'
import {readSchoolOrdinaryFeedback} from '../reporting/education-ordinary-feedback.service'
import {serveProjectedReportImage} from '../reporting/report-image-delivery'
import {assessmentAssetIdSchema} from '../assessment-media/assessment-asset-identity'
import {ReportingError} from '../reporting/types'
import { mountCompositeWholeV2Routes } from '../composite/whole-v2.routes'
import schoolWorkReviewRouter from '../student-development/specialty/work-review.routes'
import schoolReasoningReviewRouter from '../cognitive-ability/reasoning/review.routes'
import { authorizeEducationWholeV2 } from '../composite/whole-v2.access'

/** School-only canonical Composite runtime. A browser never switches to the
 * legacy ptool_session to answer a campus Run. Every read and write is bound
 * to the frozen execution/respondent and current PR1+Activity policy.
 * Attempt IDs are never sufficient proof of authority.
 */
const router=Router()
router.use((_req,res,next)=>{res.setHeader('Cache-Control','no-store');next()})
// The same ordinary-questionnaire feedback projection as Teacher, with the
// Actual School respondent/relationship/report authority; no author role needed.
async function ordinaryFeedback(req:Request,res:Response,next:NextFunction){
 try{
  const id=z.string().guid().safeParse(req.params.executionId)
  const asset=req.params.assetId===undefined?undefined:assessmentAssetIdSchema.safeParse(req.params.assetId)
  if(req.user?.accountDomain!=='SCHOOL'||!['STUDENT','PARENT','TEACHER','ADMIN'].includes(req.user.role)||Object.keys(req.query).length||!id.success||asset&&!asset.success)
   return notFound(res,'当前校园反馈不可访问')
  const feedback=await readSchoolOrdinaryFeedback({executionId:id.data,actorUserId:req.user.userId})
  if(asset?.success)return serveProjectedReportImage({unitReports:feedback.units.flatMap(unit=>'nativeScaleUnits' in unit?unit.nativeScaleUnits:[])},asset.data,res)
  return success(res,feedback)
 }catch(error){
  if(error instanceof ReportingError)return res.status(error.statusCode).json({code:error.code,message:'当前校园反馈不可访问',data:null})
  return next(error)
 }
}
router.get('/run-executions/:executionId/feedback',authenticateSchool,ordinaryFeedback)
router.get('/run-executions/:executionId/feedback/images/:assetId',authenticateSchool,ordinaryFeedback)
async function campusCompositeAccess(req:Request,res:Response,next:NextFunction){
  try {
    const attemptId=req.params.attemptId
    if(!req.user||req.user.accountDomain!=='SCHOOL'||!attemptId)
      return notFound(res,'当前校园测评不可访问')
    const access = await checkCampusCompositeAccessDetails({ attemptId, userId: req.user.userId })
    if(!access.allowed)return notFound(res,'当前校园测评不可访问')
    if(access.consentFreeFinalReady&&res.locals&&typeof res.locals==='object'){
      (res.locals as Record<string,unknown>).campusConsentFreeFinalReady=true
    }
    return next()
  }catch(error){return next(error)}
}
async function campusWholeAccess(req:Request,res:Response,next:NextFunction){
  try {
    if(req.user?.accountDomain==='SCHOOL'&&req.user.role==='STUDENT'){
      const proof=await readOrdinarySelfWholeAccess(prisma,'SCHOOL',req.user.userId,{attemptId:req.params.attemptId})
      if(proof){res.locals.ordinarySelfWhole=proof;return next()}
    }
    return campusCompositeAccess(req,res,next)
  } catch(error) {
    if(isInstrumentFinalSubmitError(error))return instrumentError(res,error.code,error.message,error.statusCode)
    return next(error)
  }
}
async function campusWholeProgressAccess(req:Request,res:Response,next:NextFunction){
  try {
    if(req.user?.accountDomain==='SCHOOL'&&req.user.role==='STUDENT'){
      const proof=await readOrdinarySelfWholeProgress(prisma,'SCHOOL',req.user.userId,req.params.attemptId)
      if(proof){res.locals.ordinarySelfWhole=proof;return next()}
    }
    return campusCompositeAccess(req,res,next)
  } catch(error) {
    if(isInstrumentFinalSubmitError(error))return instrumentError(res,error.code,error.message,error.statusCode)
    return next(error)
  }
}
async function campusFinalConsent(req:Request,res:Response,next:NextFunction){
  try{
    if(!req.user)return notFound(res)
    if((res.locals as {campusConsentFreeFinalReady?:boolean}|undefined)?.campusConsentFreeFinalReady===true){
      return next()
    }
    await relationalRuntimeConsentAuthority.assertCompositeFinal(
      req.params.attemptId,req.user.userId)
    next()
  }catch(error){
    if(error instanceof RelationalAssessmentError)
      return instrumentError(res,error.code,error.message,403)
    next(error)
  }
}
/** A Cognitive task is an existing FINAL_ONLY child of the frozen Composite,
 * not a new Cognitive Run family or a standalone legacy assignment.
 * The parent guard above supplies current school/Run/Activity authorization;
 * this guard prevents a different subject, child slot, session or respondent
 * from being substituted, even if the caller learned a valid child ID.
 *
 * Self-report and the one admitted examiner protocol use distinct actor and slot checks.
 */
async function campusCognitiveChildAccess(req:Request,res:Response,next:NextFunction){
  try{
    if(req.user?.accountDomain==='SCHOOL' && req.user.role==='TEACHER'){
      const allowed=await isAssignedOralExaminer(req.params.sessionId,req.user.userId,{attemptId:req.params.attemptId,itemId:req.params.itemId})
      return allowed?next():notFound(res,'当前校园认知测评不可访问')
    }
    if(req.user?.accountDomain!=='SCHOOL'||req.user.role!=='STUDENT')
      return notFound(res,'当前校园认知测评不可访问')
    const rows=await prisma.$queryRaw<Array<{id:string}>>(Prisma.sql`
      SELECT child.id
      FROM cognitive_sessions child
      JOIN composite_assessment_attempts parent
        ON parent.id=child.composite_attempt_id
      JOIN composite_assessment_items slot
        ON slot.id=child.composite_item_id
        AND slot.composite_assessment_id=parent.composite_assessment_id
      JOIN assessment_run_executions execution
        ON execution.runtime_binding_kind='COMPOSITE'
        AND execution.runtime_binding_ref=parent.id
      JOIN assessment_run_actor_snapshots subject
        ON subject.id=execution.subject_actor_snapshot_id
        AND subject.organization_id=execution.organization_id
        AND subject.run_id=execution.run_id
      JOIN assessment_run_actor_snapshots respondent
        ON respondent.id=execution.respondent_actor_snapshot_id
        AND respondent.organization_id=execution.organization_id
        AND respondent.run_id=execution.run_id
      JOIN relational_assessment_assignments assignment
        ON assignment.id=execution.relational_assignment_id
        AND assignment.policy_domain='ORGANIZATION_RUN'
      WHERE child.id=${req.params.sessionId}
        AND child.composite_attempt_id=${req.params.attemptId}
        AND child.composite_item_id=${req.params.itemId}
        AND child.user_id=${req.user.userId}
        AND parent.user_id=${req.user.userId}
        AND child.delivery_mode='FINAL_ONLY'
        AND parent.delivery_mode='FINAL_ONLY'
        AND parent.status IN ('IN_PROGRESS','COMPLETED')
        AND slot.type='COGNITIVE'
        AND subject.user_id=${req.user.userId}
        AND respondent.user_id=${req.user.userId}
        AND subject.actor_role='STUDENT'
        AND respondent.actor_role='STUDENT'
        AND assignment.relationship_kind='SELF'
        AND assignment.perspective='SELF_REPORT'
      LIMIT 1
    `)
    if(rows.length!==1)return notFound(res,'当前校园认知测评不可访问')
    return next()
  }catch(error){return next(error)}
}
async function campusCognitiveFinalConsent(req:Request,res:Response,next:NextFunction){
  try{
    if(!req.user)return notFound(res)
    await relationalRuntimeConsentAuthority.assertCompositeFinal(
      req.params.attemptId,req.user.userId)
    await relationalRuntimeConsentAuthority.assertCognitiveFinal(
      req.params.sessionId,req.user.userId)
    return next()
  }catch(error){
    if(error instanceof RelationalAssessmentError)
      return instrumentError(res,error.code,error.message,403)
    return next(error)
  }
}
async function readCampusCognitiveChild(req:Request,res:Response,next:NextFunction){
  try{
    const payload=await getCognitiveSession(req.user!.userId,req.params.sessionId) as unknown as Record<string,unknown>
    // The shared Cognitive completed result may include scores, metrics, reference
    // bands and professional interpretations. SCHOOL has no approved student
    // metric narratives; keep the child visible only as a completion receipt.
    if(payload.status==='COMPLETED'){
      return success(res,{
        sessionId:payload.sessionId,
        status:'COMPLETED' as const,
        deliveryMode:'FINAL_ONLY' as const,
        testType:payload.testType,
        engineVersion:payload.engineVersion,
        definitionHash:payload.definitionHash,
        finishedAt:payload.finishedAt,
        feedbackDeferred:true,
      })
    }
    return success(res,payload)
  }catch(error){return next(error)}
}
const withCognitiveSessionId=(handler:(req:Request,res:Response)=>Promise<unknown>)=>
  (req:Request,res:Response,next:NextFunction)=>{
    req.params.id=req.params.sessionId
    void Promise.resolve().then(()=>handler(req,res)).catch(next)
  }
async function submitCampusCognitiveChild(req:Request,res:Response,next:NextFunction){
  try{
    const parsed=finalCognitiveSubmitSchema.safeParse(req.body)
    if(!parsed.success)return res.status(400).json({
      code:'CAMPUS_COGNITIVE_FINAL_INVALID',message:'认知提交参数不正确',data:null,
    })
    const {data}=await submitCognitiveSessionFinalWithContext(req.user!.userId,{
      sessionId:req.params.sessionId,...parsed.data,
    })
    // Canonical scoring, immutable FINAL and parent Run reconciliation are
    // performed by the existing service. Do not return any unreviewed numbers.
    return success(res,{completed:true,feedbackDeferred:true,replayed:data.replayed===true})
  }catch(error){
    if(isUnitSubmitAdmissionBusyError(error))
      return assessmentSubmitBusy(res,error.retryAfterSeconds)
    if(isQuestionnaireCompletionAdmissionBusyError(error))
      return completionBusy(res,error.retryAfterSeconds)
    if(isTransientCompletionDatabaseError(error))
      return completionBusy(res,1)
    if(isInstrumentFinalSubmitError(error))
      return instrumentError(res,error.code,error.message,error.statusCode)
    return next(error)
  }
}
const campusCognitivePrefix='/composite-attempts/:attemptId/items/:itemId/cognitive/:sessionId'
// No standalone /sessions, restart, trial-stream, history, report or export
// surfaces are mounted in SCHOOL. Every endpoint goes through BOTH guards.
router.get(campusCognitivePrefix,authenticateSchool,campusCompositeAccess,
  campusCognitiveChildAccess,readCampusCognitiveChild)
router.get(campusCognitivePrefix+'/assets/:assetId/content',
  authenticateSchool,campusCompositeAccess,campusCognitiveChildAccess,
  withCognitiveSessionId(cognitiveImageController.content))
router.post(campusCognitivePrefix+'/video-capabilities',
  authenticateSchool,campusCompositeAccess,campusCognitiveChildAccess,
  withCognitiveSessionId(cognitiveVideoController.issue))
router.post(campusCognitivePrefix+'/submit',
  authenticateSchool,campusCompositeAccess,campusCognitiveChildAccess,
  campusCognitiveFinalConsent,submitCampusCognitiveChild)

router.get('/composite-attempts/:attemptId',authenticateSchool,campusWholeAccess,
  compositeController.getAttempt)
router.get('/composite-attempts/:attemptId/whole',authenticateSchool,campusWholeAccess,
  compositeController.wholeDefinition)
router.get('/composite-attempts/:attemptId/whole/template/:templateHash',authenticateSchool,campusWholeAccess,
  compositeController.wholeTemplate)
router.get('/composite-attempts/:attemptId/whole/receipt',authenticateSchool,campusWholeAccess,
  compositeController.wholeReceipt)
router.get('/composite-attempts/:attemptId/whole/progress',authenticateSchool,campusWholeProgressAccess,
  compositeController.educationWholeProgress)
router.post('/composite-attempts/:attemptId/whole/submit',authenticateSchool,async(req,res,next)=>{
  try{
    if(req.user?.accountDomain==='SCHOOL'&&req.user.role==='STUDENT'
      &&await compositeController.tryOrdinarySelfWholeSubmit(req,res,'SCHOOL'))return
    return campusCompositeAccess(req,res,next)
  }catch(error){return next(error)}
},compositeController.wholeSubmit)
router.use('/student-development/support', authenticateSchool, studentDevelopmentSupportRouter)
router.use('/student-development/work-reviews', authenticateSchool, schoolWorkReviewRouter)
router.use('/cognitive-ability/reasoning-reviews', authenticateSchool, schoolReasoningReviewRouter)
mountCompositeWholeV2Routes(router, {
  prefix: '/composite-attempts',
  middleware: [authenticateSchool, campusWholeAccess],
  authorizeAttempt: authorizeEducationWholeV2,
  schoolLearningSteps: true,
  cognitiveAbilityEntry: 'SCHOOL',
})
router.get('/composite-attempts/:attemptId/form-sections/:sectionId/assets/:assetId/content',
  authenticateSchool,campusCompositeAccess,compositeImageController.educationFormImage)
router.get('/composite-attempts/:attemptId/items/:itemId/scale/assets/:assetId/content',
  authenticateSchool,campusCompositeAccess,compositeImageController.educationScaleImage)
router.post('/composite-attempts/:attemptId/form-sections/:sectionId/items/:itemId/options/:optionIndex/video-capability',
  authenticateSchool,campusCompositeAccess,compositeVideoController.educationFormVideo)
router.post('/composite-attempts/:attemptId/items/:itemId/scale/items/:itemCode/video-capability',
  authenticateSchool,campusCompositeAccess,compositeVideoController.educationScaleVideo)
router.post('/composite-attempts/:attemptId/form-sections/:sectionId/submit',
  authenticateSchool,campusCompositeAccess,campusFinalConsent,
  compositeController.submitFinalFormSection)
router.post('/composite-attempts/:attemptId/items/:itemId/scale/submit',
  authenticateSchool,campusCompositeAccess,campusFinalConsent,
  async(req,res)=>{
    // FINAL returns only its receipt, including completed replay. Every unit's
    // frozen disclosure ceiling is consumed by the dedicated feedback reader.
    req.query.response='receipt'
    await compositeController.submitFinalScale(req,res)
  })
router.get('/composite-attempts/:attemptId/items/:itemId/situational/:situationalAttemptId',
  authenticateSchool,campusCompositeAccess,compositeController.getEmbeddedSituational)
router.get('/composite-attempts/:attemptId/items/:itemId/situational/:situationalAttemptId/assets/:assetId/content',
  authenticateSchool,campusCompositeAccess,compositeController.embeddedSituationalAsset)
router.get('/composite-attempts/:attemptId/items/:itemId/situational/:situationalAttemptId/scenes/:sceneKey/video-sources',
  authenticateSchool,campusCompositeAccess,situationalVideoController.embeddedAuthenticated)
router.post('/composite-attempts/:attemptId/items/:itemId/situational/:situationalAttemptId/submit',
  authenticateSchool,campusCompositeAccess,campusFinalConsent,
  compositeController.submitEmbeddedSituational)

export default router
