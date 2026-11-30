import { Router, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { authenticateSchool } from '../../middleware/auth'
import { createMathSupportAction, readMathSupportActions, recordMathSupportFollowup, updateMathSupportAction } from './actions.service'
import { createMathSupportActionSchema, mathSupportFollowupSchema, updateMathSupportActionSchema } from './action-materials'
import { readOwnMathSupportClassReport } from './class-report.service'
import { acceptMathSupportClassroomConsent, readMathSupportClassroom, startMathSupportClassroom } from './class-context.service'
import { readOwnMathSupportRetest } from './retest-report.service'
import { readMathSupportReport } from './case-report-revisions'
import { listMathSupportCaseSharing, mathSupportReportSharingSchema, updateMathSupportCaseSharing } from './report-sharing'
import { success } from '../../utils/response'
import { readMathSupportExportJob, requestMathSupportExport, resolveMathSupportExportDownload } from './export-delivery.service'
import { mathSupportExportRequestSchema } from './export-contract'
import { listMathSupportResearchConsent, updateMathSupportResearchConsent } from './research-export-consent'
import { mathSupportResearchConsentSchema } from './research-export-contract'
import { listMathSupportResearchExportOptions } from './research-export'
import { ReportingError } from '../reporting/types'
import { readMathSupportClassSharing, updateMathSupportClassSharing, mathSupportClassSharingSchema } from './class-sharing.service'
import { listMathSupportClassReportOptions, readMathSupportClassAggregate } from './class-aggregate.service'
import { bandSchema } from './catalog'
import { readMathSupportAdminStatus } from './admin-status.service'
import { requireRecentSchoolMfa } from '../campus/mfa.middleware'
import { OrganizationDomainError } from '../organization/types'
import { mountCompositeWholeV2Routes } from '../composite/whole-v2.routes'
import { StudentDevelopmentProtocolError } from '../student-development/private-bank'
import { authorizeMathSupportWholeV2 } from './role-runtime'
import {
  acceptMathSupportConsent, assignMathSupportEpisode, assignmentRequestSchema, consentRequestSchema,
  listOwnMathSupportWork, readMathSupportGuardianNotice, readMathSupportRole, startMathSupportRole,
} from './role-assignment.service'
import { cancelMathSupportSchema, finishMathSupportEpisode } from './episode-lifecycle.service'
import { listMathSupportPlanningClasses, readMathSupportPlanningClass, readMathSupportPlanningDraft, readMathSupportPlanningStudent } from './planning.service'
import { MathSupportPlanError } from './compile'
import { classReportQuerySchema, compileRequestSchema, episodeReportQuerySchema } from './contracts'
import {
  commandKeySchema, compileMathSupportEpisode, createEpisodeSchema, createMathSupportEpisode,
  episodeRevisionSchema, MathSupportEpisodeError, readMathSupportEpisode,
} from './episode.service'

export const mathSupportSchoolRouter = Router()
mathSupportSchoolRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  next()
})
const taskMessages: Record<string, string> = {
  MATH_SUPPORT_GUARDIAN_CONSENT_REQUIRED: '请先由监护人阅读并确认参与说明。',
  MATH_SUPPORT_CONSENT_REQUIRED: '请先阅读并确认本人的参与说明。',
  MATH_SUPPORT_EXPORT_RESEARCH_AUTHORIZATION_REQUIRED: '分数及逐题答卷需要独立的研究和来源授权。',
  MATH_SUPPORT_EXPORT_NOT_AUTHORIZED: '当前账号没有这个档案的导出权限。',
  MATH_SUPPORT_EXPORT_REQUEST_CONFLICT: '这个导出请求标识已用于其他参数。',
  MATH_SUPPORT_CLASS_REPORT_CHANGED: '本班可用于汇总的记录已更新，请重新读取。',
  MATH_SUPPORT_CLASS_REPORT_TOOL_UNAVAILABLE: '请选择与本班年段和施测条件相符的材料。',
  MATH_SUPPORT_ACTION_LIMIT: '当前档案已有两项待确认或进行中的行动，请先处理其中一项。',
  MATH_SUPPORT_ACTION_REVISION_CONFLICT: '行动已更新，请刷新后继续。',
  MATH_SUPPORT_ACTION_REVIEW_DATE_INVALID: '请选择保留期限内的回看日期。',
  MATH_SUPPORT_ACTION_EVIDENCE_UNAVAILABLE: '这项行动需要使用你可查阅的本档案记录。',
  MATH_SUPPORT_CLASS_CONTEXT_CHANGED: '本周期的课堂材料已经固定，请查看现有课堂任务。',
  MATH_SUPPORT_EXACT_SCHOOL_SOURCE_REQUIRED: '现有工具的精确学校授权未就绪。请确认授权，或按提示调整本次材料。',
  MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHOICE_INVALID: '所选来源已不可用于这份档案，请重新读取可用配置。',
  MATH_SUPPORT_EXACT_SCHOOL_SOURCE_CHANGED: '冻结的现有工具或授权发生变化，请重新核对方案。',
  MATH_SUPPORT_RETEST_INTERVAL_INSUFFICIENT: '正式复测至少间隔 14 天。较早使用可选择教学复看。',
  MATH_SUPPORT_RETEST_UNAVAILABLE: '此前的作答记录不可用于本次复测。',
  MATH_SUPPORT_EPISODE_TRANSITION_UNAVAILABLE: '档案当前状态无法执行这项操作。',
  MATH_SUPPORT_PERIOD_CLOSED: '本次活动的作答时间已经结束。',
  MATH_SUPPORT_PILOT_ADMISSION_REQUIRED: '该学校暂未获准使用这个试测版本。',
  MATH_SUPPORT_PRESCHOOL_AGE_NOT_ELIGIBLE: '开卷前请核实学前学生的月龄，满 48 个月方可参加。',
}
const path = z.object({ episodeId: z.string().guid() }).strict()
const handle = (operation: (req: Request) => Promise<unknown>, status = 200) =>
  (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    void Promise.resolve().then(() => operation(req)).then(data => {
      res.status(status === 200 && data && typeof data === 'object' && 'status' in data && data.status === 'PENDING' ? 202 : status)
      return success(res, data)
    }).catch(cause => {
      if (cause instanceof MathSupportEpisodeError) return res.status(cause.statusCode).json({ code: cause.code, message: taskMessages[cause.code] ?? '当前档案不可操作' })
      if (cause instanceof ReportingError) return res.status(cause.statusCode).json({ code: cause.code, message: '暂时无法生成班级汇总，请稍后重试。' })
      if (cause instanceof OrganizationDomainError) return res.status(cause.statusCode).json({ code: cause.code, message: cause.message })
      if (cause instanceof MathSupportPlanError) return res.status(422).json({ code: cause.code, message: '数学学习支持配置不适用' })
      if (cause instanceof StudentDevelopmentProtocolError) return res.status(409).json({ code: cause.code, message: '试测材料暂不可用' })
      if (cause instanceof z.ZodError) return res.status(422).json({ code: 'MATH_SUPPORT_INPUT_INVALID', message: '档案参数不正确' })
      return next(cause)
    })
  }
const planningSchoolPath = z.object({ schoolId: z.string().guid() }).strict()
const planningClassPath = z.object({ classId: z.string().guid() }).strict()
const planningStudentPath = planningClassPath.extend({ studentId: z.string().guid() })
mathSupportSchoolRouter.get('/planning/schools/:schoolId/classes', authenticateSchool, handle(req =>
  listMathSupportPlanningClasses(req.user!, planningSchoolPath.parse(req.params).schoolId)))
mathSupportSchoolRouter.get('/planning/classes/:classId', authenticateSchool, handle(req =>
  readMathSupportPlanningClass(req.user!, planningClassPath.parse(req.params).classId)))
mathSupportSchoolRouter.get('/planning/classes/:classId/students/:studentId', authenticateSchool, handle(req => {
  const { classId, studentId } = planningStudentPath.parse(req.params)
  return readMathSupportPlanningStudent(req.user!, classId, studentId)
}))
mathSupportSchoolRouter.get('/episodes/:episodeId/planning-view', authenticateSchool, handle(req =>
  readMathSupportPlanningDraft(req.user!, path.parse(req.params).episodeId)))

mathSupportSchoolRouter.post('/episodes', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  createMathSupportEpisode(req.user!, createEpisodeSchema.parse(req.body), commandKeySchema.parse(req.get('Idempotency-Key'))), 201))
mathSupportSchoolRouter.get('/episodes/:episodeId', authenticateSchool, handle(req =>
  readMathSupportEpisode(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/compile', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  compileMathSupportEpisode({
    actor: req.user!, ...path.parse(req.params), revision: episodeRevisionSchema.parse(req.get('If-Match')),
    commandKey: commandKeySchema.parse(req.get('Idempotency-Key')), selection: compileRequestSchema.parse(req.body),
  })))

mathSupportSchoolRouter.post('/episodes/:episodeId/assign', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  assignMathSupportEpisode({ actor: req.user!, ...path.parse(req.params), request: assignmentRequestSchema.parse(req.body),
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))

mathSupportSchoolRouter.post('/episodes/:episodeId/cancel', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  finishMathSupportEpisode({ actor: req.user!, ...path.parse(req.params),
    transition: { status: 'CANCELLED', ...cancelMathSupportSchema.parse(req.body) },
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))
mathSupportSchoolRouter.post('/episodes/:episodeId/close', authenticateSchool, requireRecentSchoolMfa, handle(req => {
  z.object({}).strict().parse(req.body)
  return finishMathSupportEpisode({ actor: req.user!, ...path.parse(req.params), transition: { status: 'CLOSED' },
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })
}))

mathSupportSchoolRouter.get('/my-work', authenticateSchool, handle(req => listOwnMathSupportWork(req.user!)))

const rolePath = z.object({ roleId: z.string().guid() }).strict()
mathSupportSchoolRouter.get('/roles/:roleId', authenticateSchool, handle(req =>
  readMathSupportRole(req.user!, rolePath.parse(req.params).roleId)))
mathSupportSchoolRouter.post('/roles/:roleId/consent', authenticateSchool, handle(req =>
  acceptMathSupportConsent({ actor: req.user!, kind: 'ROLE', id: rolePath.parse(req.params).roleId,
    request: consentRequestSchema.parse(req.body), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))
mathSupportSchoolRouter.post('/roles/:roleId/start', authenticateSchool, handle(req =>
  startMathSupportRole(req.user!, rolePath.parse(req.params).roleId, commandKeySchema.parse(req.get('Idempotency-Key')))))

const classContextPath = z.object({ classContextId: z.string().guid() }).strict()
const classReportQuery = z.object({ revision: episodeRevisionSchema.optional() }).strict()
mathSupportSchoolRouter.get('/class-contexts/:classContextId', authenticateSchool, handle(req =>
  readMathSupportClassroom(req.user!, classContextPath.parse(req.params).classContextId)))
mathSupportSchoolRouter.post('/class-contexts/:classContextId/consent', authenticateSchool, handle(req =>
  acceptMathSupportClassroomConsent({
    actor: req.user!, id: classContextPath.parse(req.params).classContextId,
    request: consentRequestSchema.parse(req.body), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')),
  })))
mathSupportSchoolRouter.post('/class-contexts/:classContextId/start', authenticateSchool, handle(req =>
  startMathSupportClassroom(req.user!, classContextPath.parse(req.params).classContextId,
    commandKeySchema.parse(req.get('Idempotency-Key')))))
mathSupportSchoolRouter.get('/class-contexts/:classContextId/report', authenticateSchool, handle(req =>
  readOwnMathSupportClassReport(req.user!, classContextPath.parse(req.params).classContextId, classReportQuery.parse(req.query).revision)))

mathSupportSchoolRouter.get('/episodes/:episodeId/guardian-notice', authenticateSchool, handle(req =>
  readMathSupportGuardianNotice(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/guardian-consent', authenticateSchool, handle(req =>
  acceptMathSupportConsent({ actor: req.user!, kind: 'GUARDIAN', id: path.parse(req.params).episodeId,
    request: consentRequestSchema.parse(req.body), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))

mountCompositeWholeV2Routes(mathSupportSchoolRouter, { prefix: '/composite-attempts', middleware: [authenticateSchool],
  authorizeAttempt: authorizeMathSupportWholeV2, schoolLearningSteps: true })

mathSupportSchoolRouter.get('/episodes/:episodeId/report', authenticateSchool, handle(req => {
  const { audience, revision } = episodeReportQuerySchema.parse(req.query)
  if (audience === 'ADMIN_STATUS') return readMathSupportAdminStatus(req.user!, path.parse(req.params).episodeId, revision)
  return readMathSupportReport({ actor: req.user!, ...path.parse(req.params), audience, revision })
}))

mathSupportSchoolRouter.get('/episodes/:episodeId/retest', authenticateSchool, handle(req =>
  readOwnMathSupportRetest(req.user!, path.parse(req.params).episodeId)))

mathSupportSchoolRouter.get('/episodes/:episodeId/actions', authenticateSchool, handle(req =>
  readMathSupportActions(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/actions', authenticateSchool, handle(req =>
  createMathSupportAction({ actor: req.user!, ...path.parse(req.params), request: createMathSupportActionSchema.parse(req.body),
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) }), 201))

const actionPath = z.object({ id: z.string().guid() }).strict()
mathSupportSchoolRouter.patch('/actions/:id', authenticateSchool, handle(req => {
  const request = updateMathSupportActionSchema.parse(req.body)
  const revision = episodeRevisionSchema.parse(req.get('If-Match'))
  if (request.revision !== revision) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_ACTION_REVISION_CONFLICT')
  return updateMathSupportAction({ actor: req.user!, ...actionPath.parse(req.params), request,
    commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })
}))
mathSupportSchoolRouter.post('/actions/:id/followups', authenticateSchool, handle(req =>
  recordMathSupportFollowup({ actor: req.user!, ...actionPath.parse(req.params), request: mathSupportFollowupSchema.parse(req.body),
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) }), 201))

mathSupportSchoolRouter.get('/episodes/:episodeId/research-export-options', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  listMathSupportResearchExportOptions(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.get('/episodes/:episodeId/research-consent', authenticateSchool, handle(req =>
  listMathSupportResearchConsent(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/research-consent', authenticateSchool, handle(req =>
  updateMathSupportResearchConsent({ actor: req.user!, ...path.parse(req.params), request: mathSupportResearchConsentSchema.parse(req.body),
    commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))

mathSupportSchoolRouter.get('/episodes/:episodeId/report-sharing', authenticateSchool, handle(req =>
  listMathSupportCaseSharing(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/report-sharing', authenticateSchool, handle(req =>
  updateMathSupportCaseSharing({ actor: req.user!, ...path.parse(req.params), request: mathSupportReportSharingSchema.parse(req.body),
    commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))

mathSupportSchoolRouter.get('/episodes/:episodeId/class-sharing', authenticateSchool, handle(req =>
  readMathSupportClassSharing(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/class-sharing', authenticateSchool, handle(req =>
  updateMathSupportClassSharing({ actor: req.user!, id: path.parse(req.params).episodeId,
    request: mathSupportClassSharingSchema.parse(req.body), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) })))

const classPath = z.object({ classId: z.string().guid() }).strict()
const classOptionsQuery = z.object({ band: bandSchema }).strict()
mathSupportSchoolRouter.get('/classes/:classId/report-options', authenticateSchool, handle(req =>
  listMathSupportClassReportOptions(req.user!, classPath.parse(req.params).classId, classOptionsQuery.parse(req.query).band)))
mathSupportSchoolRouter.get('/classes/:classId/report', authenticateSchool, handle(req =>
  readMathSupportClassAggregate(req.user!, classPath.parse(req.params).classId, classReportQuerySchema.parse(req.query))))

mathSupportSchoolRouter.post('/episodes/:episodeId/export', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  requestMathSupportExport({ actor: req.user!, ...path.parse(req.params), request: mathSupportExportRequestSchema.parse(req.body),
    revision: episodeRevisionSchema.parse(req.get('If-Match')), commandKey: commandKeySchema.parse(req.get('Idempotency-Key')) }), 202))
const exportJobPath = path.extend({ jobId: z.string().guid() })
mathSupportSchoolRouter.get('/episodes/:episodeId/export/jobs/:jobId', authenticateSchool, handle(req => {
  const { episodeId, jobId } = exportJobPath.parse(req.params)
  return readMathSupportExportJob(req.user!, episodeId, jobId)
}))
const exportArtifactPath = z.object({ artifactId: z.string().guid() }).strict()
mathSupportSchoolRouter.get('/exports/:artifactId/download', authenticateSchool, (req, res, next) => {
  void Promise.resolve().then(() => resolveMathSupportExportDownload(req.user!, exportArtifactPath.parse(req.params).artifactId,
    req.get('X-Export-Download-Token') ?? '')).then(result => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.download(result.filePath, result.filename, cause => { if (cause) next(cause) })
  }).catch(cause => {
    if (cause instanceof MathSupportEpisodeError || cause instanceof z.ZodError)
      return res.status(404).json({ code: 'MATH_SUPPORT_EXPORT_UNAVAILABLE', message: '导出文件不可用或链接已过期。' })
    return next(cause)
  })
})
