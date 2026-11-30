import { randomUUID } from 'node:crypto'
import express, { Router, type RequestHandler, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { authenticateSurvey } from '../../middleware/auth'
import { publicSurveyFeatureGuard, publicSurveyCollectionEnabled } from '../survey/public-feature-guard'
import { surveyOriginGuard } from '../survey/originGuard'
import { finalizeTeacherAttempt, readTeacherReceipts } from './attempt-finalize'
import { submitTeacherModule } from './module-submit'
import { teacherNativeCommand, readTeacherNativeDraft, readTeacherStoryboardFrame } from './native-module-service'
import { loadPracticeCatalog } from './practice-delivery'
import { readTeacherDelivery, saveTeacherNavigation } from './attempt-delivery'
import { loadPublicationCatalog } from './study-publication'
import { readTeacherAttemptStatus } from './attempt-status'
import { lessonId, readDevelopmentSchedule } from './development-appointment'
import { listRatingSupervision, reopenArtifactRating } from './artifact-rating-reopen'
import { writeArtifactRating } from './artifact-rating-command'
import { listArtifactRatingQueue, readArtifactRatingWork, readRaterEvidence } from './artifact-rating-queue'
import { assignedEvidenceCommand, listEvidenceAssignments } from './assigned-evidence'
import { decideMentorObservation, listMentorRequests } from './mentor-observation-consent'
import { selfObservationCommand } from './self-observation-service'
import { startTeacherAttempt } from './attempt-start'
import { withdrawTeacherParticipant } from './withdrawal'
import { enrollTeacherParticipant } from './enrollment'
import { runStudyCommand, StudyCommandError } from './study-service'

export { teacherApiPath } from './api-path'
const parse = express.json({ limit: '1mb' })
const codes: Record<number,string> = {401:'SESSION_REQUIRED',403:'SCOPE_DENIED',404:'UNAVAILABLE',413:'BODY_TOO_LARGE',422:'INVALID_INPUT'}
// Shared authentication, CSRF and origin middleware use the platform error format.
// Adapt those responses only within the teacher API's versioned namespace.
export const teacherRequest: RequestHandler = (req,res,next) => {
  const requestId = randomUUID()
  res.set('Cache-Control','private, no-store')
  res.locals.teacherRequestId = requestId
  const send = res.json.bind(res)
  res.json = value => {
    if (res.statusCode < 400 || value?.error?.code) return send(value)
    return send({ error:{ code:codes[res.statusCode] ?? 'REQUEST_FAILED',message:res.statusCode >= 500 ? '请求暂时无法完成' : value?.message ?? '请求失败',retryable:res.statusCode >= 500 },requestId })
  }
  if ((req.headers['transfer-encoding'] || Number(req.headers['content-length']) > 0) && !req.is('application/json')) {
    res.status(422).json({message:'请求正文须为 JSON'})
    return
  }
  parse(req,res,error => {
    if (error) { res.status(error.type === 'entity.too.large' ? 413 : 422).json({message:'请求正文超过上限或 JSON 不合法'}); return }
    next()
  })
}

function cachedCatalog<T extends object>(loader:(root:string,scenario:'A'|'B'|'C')=>T) {
  const cached=new Map<string,T>()
  return (scenario:'A'|'B'|'C')=>{
    const root=process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT
    if (!root) throw new StudyCommandError(503,'CONTENT_UNAVAILABLE','尚未安装冻结的私有开发包')
    const key=root+':'+scenario
    const previous=cached.get(key)
    if (previous) return previous
    try {
      const catalog=loader(root,scenario)
      cached.set(key,catalog)
      return catalog
    } catch { throw new StudyCommandError(503,'CONTENT_UNAVAILABLE','冻结内容校验失败') }
  }
}
const catalogFor=cachedCatalog(loadPublicationCatalog)
const practiceFor=cachedCatalog(loadPracticeCatalog)

function commandError(error: unknown, res: Response, next: NextFunction) {
  if (error instanceof z.ZodError) { res.status(422).json({message:'请求字段不合法'}); return }
  if (error instanceof StudyCommandError) {
    res.status(error.status).json({error:{code:error.code,message:error.message,retryable:error.status >= 500,
      ...(error.fieldErrors ? {fieldErrors:error.fieldErrors} : {})},requestId:res.locals.teacherRequestId})
    return
  }
  next(error)
}

function participantIdentity(req:Request) {
  const credential=/^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('Authorization') ?? '')
  return {accessCredential:credential?.[1] ?? '',researchCode:req.get('X-Survey-Research-Code') ?? ''}
}

function participantProof(req:Request) {
  return {...participantIdentity(req),key:z.uuid().parse(req.get('Idempotency-Key'))}
}

function ifMatch(match:string|undefined) {
  return match === undefined ? undefined : z.string().regex(/^(?:[1-9]\d*|"[1-9]\d*")$/).transform(value => Number(value.replace(/"/g,''))).parse(match)
}

export function teacherStudyRoutes(provider: typeof catalogFor = catalogFor,deliveryProvider:typeof practiceFor=practiceFor) {
  const teacherStudyRouter = Router()
  teacherStudyRouter.use(surveyOriginGuard)
  teacherStudyRouter.post('/studies/:studyId/enroll',publicSurveyFeatureGuard,async(req,res,next) => {
    try {
      const result = await enrollTeacherParticipant(prisma,{studyId:z.uuid().parse(req.params.studyId),...participantProof(req)},req.body)
      res.status(201).json({...result,requestId:res.locals.teacherRequestId})
    } catch (error) { commandError(error,res,next) }
  })
  teacherStudyRouter.post('/enrollments/:enrollmentId/attempts',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await startTeacherAttempt(prisma,{enrollmentId:z.uuid().parse(req.params.enrollmentId),...participantProof(req)},req.body)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  const appointments='/enrollments/:enrollmentId/development-lessons'
  teacherStudyRouter.get(appointments,publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await readDevelopmentSchedule(prisma,{enrollmentId:z.uuid().parse(req.params.enrollmentId).toLowerCase(),
        wave:z.enum(['T1','T2']).parse(req.query.wave),...participantIdentity(req)},deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  teacherStudyRouter.post(appointments+'/:caseId/attempts',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await startTeacherAttempt(prisma,{enrollmentId:z.uuid().parse(req.params.enrollmentId),...participantProof(req)},req.body,
        {caseId:lessonId.parse(req.params.caseId),provider:deliveryProvider})
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  teacherStudyRouter.get('/attempts/:attemptId',(req,res,next)=>{
    if (!req.get('Authorization') && !req.get('X-Survey-Research-Code')) {next('route'); return}
    publicSurveyFeatureGuard(req,res,next)
  },async(req,res,next)=>{
    try {
      const result=await readTeacherAttemptStatus(prisma,z.uuid().parse(req.params.attemptId).toLowerCase(),{proof:participantIdentity(req)})
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  teacherStudyRouter.get('/attempts/:attemptId/receipts',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await readTeacherReceipts(prisma,{attemptId:z.uuid().parse(req.params.attemptId).toLowerCase(),...participantIdentity(req)})
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  teacherStudyRouter.post('/attempts/:attemptId/finalize',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await finalizeTeacherAttempt(prisma,{attemptId:z.uuid().parse(req.params.attemptId).toLowerCase(),
        ...participantProof(req),matchRevision:ifMatch(req.get('If-Match'))},req.body)
      res.status(202).json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  teacherStudyRouter.get('/attempts/:attemptId/modules/:moduleId/delivery',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const {feedbackDelivery,lessonDelivery,...result}=await readTeacherDelivery(prisma,{attemptId:z.uuid().parse(req.params.attemptId).toLowerCase(),
        moduleId:z.string().min(1).max(128).parse(req.params.moduleId),...participantIdentity(req)},deliveryProvider)
      if (lessonDelivery) {
        res.set('X-Teacher-Lesson-Delivery',lessonDelivery)
        res.append('Access-Control-Expose-Headers','X-Teacher-Lesson-Delivery')
      }
      if (feedbackDelivery) {
        res.set('X-Teacher-Feedback-Delivery',feedbackDelivery)
        res.append('Access-Control-Expose-Headers','X-Teacher-Feedback-Delivery')
      }
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  const nativePath='/attempts/:attemptId/modules/:moduleId/native'
  function nativeTarget(req:Request) {
    return {attemptId:z.uuid().parse(req.params.attemptId).toLowerCase(),moduleId:z.string().min(1).max(128).parse(req.params.moduleId),
      token:req.get('X-Teacher-Launch-Context')}
  }
  teacherStudyRouter.get('/attempts/:attemptId/modules/:moduleId/items/:itemId/frames/:frameId',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await readTeacherStoryboardFrame(prisma,{...nativeTarget(req),...participantIdentity(req),
        itemId:z.string().max(128).parse(req.params.itemId),frameId:z.string().max(128).parse(req.params.frameId)},deliveryProvider)
      res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"})
        .type(result.contentType).send(result.data)
    } catch(error) {commandError(error,res,next)}
  })
  const nativeWrite=(op:'start'|'save'):RequestHandler=>async(req,res,next)=>{
    try {
      const result=await teacherNativeCommand(prisma,{...nativeTarget(req),...participantProof(req),matchRevision:ifMatch(req.get('If-Match'))},op,req.body,deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  }
  teacherStudyRouter.post('/attempts/:attemptId/modules/:moduleId/submit',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await submitTeacherModule(prisma,{...nativeTarget(req),...participantProof(req),matchRevision:ifMatch(req.get('If-Match'))},req.body,deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  teacherStudyRouter.post(nativePath+'/start',publicSurveyFeatureGuard,nativeWrite('start'))
  teacherStudyRouter.patch(nativePath+'/draft',publicSurveyFeatureGuard,nativeWrite('save'))
  teacherStudyRouter.get(nativePath+'/draft',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await readTeacherNativeDraft(prisma,{...nativeTarget(req),...participantIdentity(req)},deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  function observation(operation:'create'|'read'|'seal'|'form'):RequestHandler {
    return async(req,res,next)=>{
      try {
        const target = operation === 'create' || operation === 'form' ? {attemptId:z.uuid().parse(req.params.attemptId).toLowerCase()} :
          {artifactId:z.uuid().parse(req.params.artifactId).toLowerCase()}
        const result = await selfObservationCommand(prisma,target,participantIdentity(req),operation,operation === 'form' ? req.query.cursor : req.body,req.get('Idempotency-Key'),deliveryProvider,
          operation === 'create' || operation === 'seal' ? ifMatch(req.get('If-Match')) : undefined)
        res.status(operation === 'create' ? 201 : 200).json({...result,requestId:res.locals.teacherRequestId})
      } catch(error) { commandError(error,res,next) }
    }
  }
  teacherStudyRouter.get('/attempts/:attemptId/modules/C-PRACTICE/self-observation',publicSurveyFeatureGuard,observation('form'))
  const mentorRequests = '/attempts/:attemptId/mentor-observation-requests'
  teacherStudyRouter.get(mentorRequests,async(req,res,next)=>{
    try {
      const result = await listMentorRequests(prisma,z.uuid().parse(req.params.attemptId).toLowerCase(),participantIdentity(req),
        deliveryProvider,publicSurveyCollectionEnabled(),req.query.cursor)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  teacherStudyRouter.put(mentorRequests+'/:assignmentId',(req,res,next)=>{
    if (req.body?.allowObservation===true) {publicSurveyFeatureGuard(req,res,next);return}
    next()
  },async(req,res,next)=>{
    try {
      const result = await decideMentorObservation(prisma,z.uuid().parse(req.params.attemptId).toLowerCase(),
        z.uuid().parse(req.params.assignmentId).toLowerCase(),participantIdentity(req),deliveryProvider,req.body,
        req.get('Idempotency-Key'),publicSurveyCollectionEnabled(),ifMatch(req.get('If-Match')))
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  // Requests with a participant credential always use participant authorization.
  const participantEvidence:RequestHandler = (req,_res,next)=>{
    if (req.get('Authorization') !== undefined || req.get('X-Survey-Research-Code') !== undefined) next()
    else next('route')
  }
  const createEvidencePath='/attempts/:attemptId/evidence-artifacts'
  const evidencePath='/evidence-artifacts/:artifactId'
  teacherStudyRouter.post(createEvidencePath,participantEvidence,publicSurveyFeatureGuard,observation('create'))
  teacherStudyRouter.get(evidencePath,participantEvidence,publicSurveyFeatureGuard,observation('read'))
  teacherStudyRouter.post(evidencePath+'/seal',participantEvidence,publicSurveyFeatureGuard,observation('seal'))
  const navigation=(operation:'practice'|'checkpoint'):RequestHandler=>async(req,res,next)=>{
    try {
      const result=await saveTeacherNavigation(prisma,{attemptId:z.uuid().parse(req.params.attemptId).toLowerCase(),
        moduleId:operation==='practice'?z.string().min(1).max(128).parse(req.params.moduleId):undefined,
        matchRevision:ifMatch(req.get('If-Match')),...participantProof(req)},operation,req.body,deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  }
  teacherStudyRouter.patch('/attempts/:attemptId/checkpoint',publicSurveyFeatureGuard,navigation('checkpoint'))
  teacherStudyRouter.post('/attempts/:attemptId/modules/:moduleId/practice',publicSurveyFeatureGuard,navigation('practice'))
  // Withdrawal stays available when collection, the study or the participant's admission is closed.
  teacherStudyRouter.post('/enrollments/:enrollmentId/withdraw',async(req,res,next) => {
    try {
      const result = await withdrawTeacherParticipant(prisma,{enrollmentId:z.uuid().parse(req.params.enrollmentId),
        ...participantProof(req),matchRevision:ifMatch(req.get('If-Match'))},req.body)
      res.status(202).json({...result,requestId:res.locals.teacherRequestId})
    } catch (error) { commandError(error,res,next) }
  })
  teacherStudyRouter.use(authenticateSurvey)
  function staffPrincipal(req:Request) {
    if (req.get('Authorization') !== undefined || req.get('X-Survey-Research-Code') !== undefined) {
      throw new StudyCommandError(403,'SCOPE_DENIED','当前身份不能访问此任务')
    }
    return {userId:req.user!.userId,tokenVersion:req.user!.tokenVersion,projectId:req.get('X-Survey-Project-Id')}
  }
  teacherStudyRouter.get('/rating-queue',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result = await listArtifactRatingQueue(prisma,staffPrincipal(req),req.query.cursor,deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  teacherStudyRouter.get('/ratings/:ratingId/work',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result = await readArtifactRatingWork(prisma,staffPrincipal(req),z.uuid().parse(req.params.ratingId).toLowerCase(),deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  function assignedRating(operation:'draft'|'submit'):RequestHandler {
    return async(req,res,next)=>{
      try {
        const result=await writeArtifactRating(prisma,staffPrincipal(req),z.uuid().parse(req.params.ratingId).toLowerCase(),operation,
          req.body,req.get('Idempotency-Key'),deliveryProvider,ifMatch(req.get('If-Match')))
        res.json({...result,requestId:res.locals.teacherRequestId})
      } catch(error) {commandError(error,res,next)}
    }
  }
  teacherStudyRouter.get('/rating-supervision',publicSurveyFeatureGuard,async(req,res,next)=>{
    try{
      const result=await listRatingSupervision(prisma,staffPrincipal(req),req.query.cursor)
      res.json({...result,requestId:res.locals.teacherRequestId})
    }catch(error){commandError(error,res,next)}
  })
  teacherStudyRouter.post('/ratings/:ratingId/reopen',publicSurveyFeatureGuard,async(req,res,next)=>{
    try{
      const result=await reopenArtifactRating(prisma,staffPrincipal(req),z.uuid().parse(req.params.ratingId).toLowerCase(),
        req.body,req.get('Idempotency-Key'),ifMatch(req.get('If-Match')))
      res.status(201).json({...result,requestId:res.locals.teacherRequestId})
    }catch(error){commandError(error,res,next)}
  })
  teacherStudyRouter.put('/ratings/:ratingId/draft',publicSurveyFeatureGuard,assignedRating('draft'))
  teacherStudyRouter.post('/ratings/:ratingId/submit',publicSurveyFeatureGuard,assignedRating('submit'))
  teacherStudyRouter.get('/evidence-assignments',publicSurveyFeatureGuard,async(req,res,next)=>{
    try {
      const result=await listEvidenceAssignments(prisma,staffPrincipal(req),req.query.cursor,deliveryProvider)
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) {commandError(error,res,next)}
  })
  function assignedEvidence(operation:'form'|'create'|'read'|'seal'):RequestHandler {
    return async(req,res,next)=>{
      try {
        const account=staffPrincipal(req)
        const id=(name:string)=>z.uuid().parse(req.params[name]).toLowerCase()
        const action=operation==='form'?{operation,assignmentId:id('assignmentId')}:
          operation==='create'?{operation,attemptId:id('attemptId')}:{operation,artifactId:id('artifactId')}
        const authorCommand=()=>assignedEvidenceCommand(prisma,account,
          action,req.body,deliveryProvider,req.get('Idempotency-Key'),operation==='create'||operation==='seal'?ifMatch(req.get('If-Match')):undefined)
        let result
        if (action.operation==='read') {
          const view=z.enum(['author','rating']).optional().parse(req.query.view)
          // A reviewer following a queue source never receives administration notes, even when they also hosted it.
          result=view==='author' ? await authorCommand() : await readRaterEvidence(prisma,account,action.artifactId,deliveryProvider).catch(error=>{
            if (view===undefined && error instanceof StudyCommandError && error.status===403) return authorCommand()
            throw error
          })
        } else result=await authorCommand()
        res.status(operation==='create'?201:200).json({...result,requestId:res.locals.teacherRequestId})
      } catch(error) {commandError(error,res,next)}
    }
  }
  teacherStudyRouter.get('/evidence-assignments/:assignmentId',publicSurveyFeatureGuard,assignedEvidence('form'))
  teacherStudyRouter.post(createEvidencePath,publicSurveyFeatureGuard,assignedEvidence('create'))
  teacherStudyRouter.get(evidencePath,publicSurveyFeatureGuard,assignedEvidence('read'))
  teacherStudyRouter.post(evidencePath+'/seal',publicSurveyFeatureGuard,assignedEvidence('seal'))
  teacherStudyRouter.get('/attempts/:attemptId',async(req,res,next)=>{
    try {
      const result=await readTeacherAttemptStatus(prisma,z.uuid().parse(req.params.attemptId).toLowerCase(),{coordinatorId:req.user!.userId})
      res.json({...result,requestId:res.locals.teacherRequestId})
    } catch(error) { commandError(error,res,next) }
  })
  for (const [operation,path] of [['create','/studies'],['validate','/studies/:studyId/validate'],['activate','/studies/:studyId/activate']] as const) {
    teacherStudyRouter.post(path,async(req,res,next) => {
      const requestId = res.locals.teacherRequestId
      try {
        const revision=ifMatch(req.get('If-Match'))
        const result = await runStudyCommand(prisma,{actorId:req.user!.userId,operation,key:z.uuid().parse(req.get('Idempotency-Key')),
          studyId:'studyId' in req.params ? req.params.studyId : undefined,projectId:req.get('X-Survey-Project-Id'),revision},req.body,provider)
        res.status(operation === 'create' ? 201 : 200).json({...result,requestId})
      } catch (error) {
        commandError(error,res,next)
      }
    })
  }
  return teacherStudyRouter
}
export const teacherStudyRouter = teacherStudyRoutes()
