import { randomUUID } from 'node:crypto'
import express, { Router, type RequestHandler } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { authenticateSurvey } from '../../middleware/auth'
import { surveyOriginGuard } from '../survey/originGuard'
import { loadPublicationCatalog, type PublicationCatalog } from './study-publication'
import { runStudyCommand, StudyCommandError } from './study-service'

export const teacherApiPath = '/api/teacher-assessments/v1'
const parse = express.json({ limit: '1mb' })
const codes: Record<number,string> = {401:'SESSION_REQUIRED',403:'SCOPE_DENIED',404:'UNAVAILABLE',413:'BODY_TOO_LARGE',422:'INVALID_INPUT'}
// Shared authentication, CSRF and origin middleware use the platform error format.
// Adapt those responses only within the teacher API's versioned namespace.
export const teacherRequest: RequestHandler = (req,res,next) => {
  const requestId = randomUUID()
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

const cached = new Map<string,PublicationCatalog>()
function catalogFor(scenario: 'A'|'B'|'C') {
  const root = process.env.TEACHER_ASSESSMENT_DEVKIT_ROOT
  if (!root) throw new StudyCommandError(503,'CONTENT_UNAVAILABLE','尚未安装冻结的私有开发包')
  const key = root + ':' + scenario
  let catalog = cached.get(key)
  if (!catalog) {
    try { catalog = loadPublicationCatalog(root,scenario) }
    catch { throw new StudyCommandError(503,'CONTENT_UNAVAILABLE','冻结内容校验失败') }
    cached.set(key,catalog)
  }
  return catalog
}

export function teacherStudyRoutes(provider: typeof catalogFor = catalogFor) {
  const teacherStudyRouter = Router()
  teacherStudyRouter.use(surveyOriginGuard,authenticateSurvey)
  for (const [operation,path] of [['create','/studies'],['validate','/studies/:studyId/validate'],['activate','/studies/:studyId/activate']] as const) {
    teacherStudyRouter.post(path,async(req,res,next) => {
      const requestId = res.locals.teacherRequestId
      try {
        const match = req.get('If-Match')
        const revision = match === undefined ? undefined : z.string().regex(/^(?:[1-9]\d*|"[1-9]\d*")$/).transform(value => Number(value.replace(/"/g,''))).parse(match)
        const result = await runStudyCommand(prisma,{actorId:req.user!.userId,operation,key:z.uuid().parse(req.get('Idempotency-Key')),
          studyId:'studyId' in req.params ? req.params.studyId : undefined,projectId:req.get('X-Survey-Project-Id'),revision},req.body,provider)
        res.status(operation === 'create' ? 201 : 200).json({...result,requestId})
      } catch (error) {
        if (error instanceof z.ZodError) { res.status(422).json({message:'请求字段不合法'}); return }
        if (error instanceof StudyCommandError) {
          res.status(error.status).json({error:{code:error.code,message:error.message,retryable:error.status >= 500,...(error.fieldErrors ? {fieldErrors:error.fieldErrors} : {})},requestId})
          return
        }
        next(error)
      }
    })
  }
  return teacherStudyRouter
}
export const teacherStudyRouter = teacherStudyRoutes()
