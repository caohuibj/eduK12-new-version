import {schoolPlanGroupRouter} from './group-longitudinal-plan.routes'
import {readSchoolPersonalChanges} from '../reporting/teacher-personal-changes.service'
import { Router, type Request, type Response, type NextFunction } from 'express'
import { z, ZodError } from 'zod'
import { config } from '../../config'
import { authenticateSchool } from '../../middleware/auth'
import { createRedisRateLimiter } from '../../middleware/redisRateLimit'
import { success } from '../../utils/response'
import { ParentPortalError } from '../parent-portal/contracts'
import { parentPortalService } from '../parent-portal/service'
import { parentPublisher } from '../parent-portal/publisher'
import {readCampusParentLinks} from './parent.service'
import { ReportingError } from '../reporting/types'
import { readCampusStudentStatus } from './admission.service'
import { requireRecentSchoolMfa } from './mfa.middleware'
import { listCampusProfessionalReports, readCampusProfessionalReport } from './professional-reports'
import { cognitiveAbilityParentProductId, listCampusCognitiveAbilityProfessionalReports,
  readCampusCognitiveAbilityProfessionalReport, readCampusCognitiveAbilityParentReport } from '../cognitive-ability/report/school-report'
import { readCampusStudentFeedback } from './student-feedback'
import { listCampusGroupReportCatalog, listCampusGroupReportSources, listCampusGroupReportTools, listCampusGroupReportHistory, generateCampusGroupReport, readCampusGroupReport, requireCampusGroupManager } from './group-reports'
import {taskArtifactBefore} from '../reporting/task-artifact'
import {educationGroupSelectionSchema,reportingLeafSourceSchema} from '../reporting/education-group-selection'
import {listCampusGeneralGroupV2Catalog,publishCampusGeneralGroupV2,
  readCampusGeneralGroupV2} from './generalGroupV2.service'
import { listCampusProtectedReportCatalog, generateCampusProtectedReport } from './protected-report-studio'
import { listCampusIndividualLongitudinalCatalog, listCampusIndividualLongitudinalSources, generateCampusIndividualLongitudinal } from './individual-longitudinal-studio'
import { listCampusGroupLongitudinalCatalog } from './group-longitudinal-studio'
import { schoolDevelopmentReports } from '../student-development/reports/routes'
import { tryReadStudentDevelopmentFeedback } from '../student-development/reports/student-feedback'
import { StudentDevelopmentError } from '../student-development/plans'
import { studentDevelopmentRehearsalAvailable } from '../student-development/support/admission.service'

/**
 * SCHOOL has its own authenticated reporting surface. The legacy parent/reporting
 * routers use TRAINING credentials and must never be mounted under /api/campus.
 * Only the reviewed parent projections are exposed: not their source artifacts.
 */
const router = Router()
const id = z.string().guid()
const pagination = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  pageSize: z.coerce.number().int().min(1).max(20).default(20),
}).strict()
const commandKey = z.string().min(16).max(128).regex(/^[a-zA-Z0-9_-]+$/)
const mutationBudget = createRedisRateLimiter({
  name: 'campus-report-write', limit: 30, windowSeconds: 900,
  key: req => req.user?.userId ?? 'anonymous',
})
const guarded = (operation: (req: Request) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void Promise.resolve().then(() => operation(req)).then(data => success(res, data)).catch(error => {
      if (error instanceof ReportingError) return res.status(error.statusCode).json({
        code: error.code, message: '当前校园报告不可访问', data: null,
      })
      if (error instanceof ParentPortalError) return res.status(error.status).json({
        code: error.code, message: '当前校园报告不可访问或授权已经变化', data: null,
      })
      if (error instanceof StudentDevelopmentError) return res.status(404).json({
        code: 'REPORT_RESTRICTED', message: '当前校园报告不可访问或授权已经变化', data: null,
      })
      if (error instanceof ZodError) return res.status(400).json({
        code: 'CAMPUS_REPORT_INPUT_INVALID', message: '报告操作参数不正确', data: null,
      })
      if (error?.code === 'P2034' || error?.code === 'P2002'
        || (error?.code === 'P2010' && ['40001', '40P01'].includes(error?.meta?.code))) {
        return res.status(409).json({ code: 'CAMPUS_REPORT_CONFLICT', message: '授权状态已变化，请刷新后重试', data: null })
      }
      return next(error)
    })
  }

router.use(authenticateSchool)
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
router.use('/reports/student-development', schoolDevelopmentReports)
// Public to any authenticated SCHOOL role; no report, identity or student data.
router.get('/reports/availability', guarded(async () => ({
  parentReportsEnabled: config.campusParentReportEnabled,
  ...(studentDevelopmentRehearsalAvailable() ? { studentDevelopmentReportsEnabled: true } : {}),
})))

// PR3 School general education V2 is a SEPARATE, opt-in reporting surface.
// Older GROUP and psychology routes remain unchanged and LEGACY_STRICT.
// Publication is POST+recent School MFA; GET reads only an immutable safe
// projection, never recomputes or generates a new disclosure.
router.get('/reports/groups/general-v2/catalog',guarded(req=>{
  const q=z.object({organizationId:id}).strict().parse(req.query)
  return listCampusGeneralGroupV2Catalog({actor:req.user!,
    organizationId:q.organizationId})
}))
router.post('/reports/groups/general-v2/release',
  requireRecentSchoolMfa,mutationBudget,guarded(req=>{
    const body=z.object({organizationId:id,runId:id,trackId:id,specId:id})
      .strict().parse(req.body)
    return publishCampusGeneralGroupV2({actor:req.user!,...body})
  }))
router.get('/reports/groups/general-v2/:organizationId/:runId/:trackId/:specId',
  guarded(req=>{
    const v=z.object({organizationId:id,runId:id,trackId:id,specId:id})
      .strict().parse(req.params)
    return readCampusGeneralGroupV2({actor:req.user!,...v})
  }))

router.use('/reports/groups/plans',schoolPlanGroupRouter)

// Internal school GROUP workbench: never teacher-rating release, raw rows or
// arbitrary subgroup selectors. School governance or current psychology staff
// only. Generation requires recent SCHOOL TOTP and the existing abuse budget.
router.get('/reports/groups/catalog', guarded(req => {
  const q=z.object({organizationId:id}).strict().parse(req.query)
  return listCampusGroupReportCatalog(req.user!,q.organizationId)
}))
router.get('/reports/groups/sources',guarded(req=>{
  const q=z.object({organizationId:id,page:z.coerce.number().int().min(1).max(10000)}).strict().parse(req.query)
  return listCampusGroupReportSources(req.user!,q.organizationId,q.page)
}))
router.get('/reports/groups/tools',guarded(req=>{
  const input=z.object({organizationId:id,runId:id,trackId:id}).strict().parse(req.query)
  return listCampusGroupReportTools({actor:req.user!,...input})
}))
router.get('/reports/groups/history',guarded(req=>{
  const input=z.object({organizationId:id,runId:id,trackId:id,beforeGeneratedAt:z.string().optional(),beforeArtifactId:id.optional()}).strict().parse(req.query)
  return listCampusGroupReportHistory({actor:req.user!,organizationId:input.organizationId,runId:input.runId,trackId:input.trackId,before:taskArtifactBefore(req.query)})
}))
router.post('/reports/groups', requireRecentSchoolMfa, mutationBudget, guarded(req => {
  const body=z.object({
    organizationId:id,runId:id,trackId:id,specId:id,
    leaf:reportingLeafSourceSchema.optional(),selection:educationGroupSelectionSchema.optional(),
  }).strict().parse(req.body)
  return generateCampusGroupReport({actor:req.user!,...body})
}))
// Whole frozen population at every Wave, never a per-student or per-teacher
// subgroup. Group longitudinal also cannot use a browser-provided selector.
router.get('/reports/groups/longitudinal/catalog',guarded(req=>{
  const values=z.object({organizationId:id}).strict().parse(req.query)
  return listCampusGroupLongitudinalCatalog(req.user!,values.organizationId)
}))
router.post('/reports/groups/longitudinal',requireRecentSchoolMfa,mutationBudget,guarded(async req=>{
  const values=z.object({
    organizationId:id,specId:id,
    analysisKind:z.enum(['REPEATED_COHORT','MATCHED_LONGITUDINAL']),
    sources:z.array(z.object({runId:id,trackId:id}).strict()).min(2).max(4),
  }).strict().parse(req.body)
  await requireCampusGroupManager(req.user!,values.organizationId)
  throw new ReportingError('CAMPUS_LONGITUDINAL_PLAN_REQUIRED','请从已发布的追踪计划生成校园群体纵向报告',409)
}))
router.get('/reports/groups/:organizationId/:artifactId', guarded(req=>
  readCampusGroupReport({actor:req.user!,
    organizationId:id.parse(req.params.organizationId),
    artifactId:id.parse(req.params.artifactId)})))

// A counselor can discover only current CLIENT-scoped, approved SCHOOL
// students by a pseudonymous reference. Protected generation delegates to
// the existing immutable result engine; no raw score goes into this request.
router.get('/reports/protected/catalog',guarded(req=>{
  const q=z.object({organizationId:id}).strict().parse(req.query)
  return listCampusProtectedReportCatalog(req.user!,q.organizationId)
}))
router.post('/reports/protected',requireRecentSchoolMfa,mutationBudget,guarded(req=>{
  const data=z.object({
    organizationId:id,runId:id,trackId:id,
    subjectReference:z.string().regex(/^林-[A-F0-9]{12}$/),
    relationshipKind:z.string().trim().min(1).max(120),
    perspective:z.enum(['SELF_REPORT','OBSERVER_REPORT','RELATIONAL_EXPERIENCE']),
    specId:id,
  }).strict().parse(req.body)
  return generateCampusProtectedReport({actor:req.user!,...data})
}))

// Professional longitudinal observations must be reviewed against exact
// metric/version comparability, current CLIENT and approved SCHOOL membership.
// No username, subjectUserId or raw metric is accepted from the browser.
router.get('/reports/longitudinal/catalog',guarded(req=>{
  const query=z.object({organizationId:id}).strict().parse(req.query)
  return listCampusIndividualLongitudinalCatalog(req.user!,query.organizationId)
}))
router.get('/reports/longitudinal/sources',guarded(req=>{
  const query=z.object({
    organizationId:id,
    subjectReference:z.string().regex(/^林-[A-F0-9]{12}$/),
  }).strict().parse(req.query)
  return listCampusIndividualLongitudinalSources({actor:req.user!,...query})
}))
router.post('/reports/longitudinal',requireRecentSchoolMfa,mutationBudget,guarded(req=>{
  const values=z.object({
    organizationId:id,subjectReference:z.string().regex(/^林-[A-F0-9]{12}$/),
    specId:id,
    sources:z.array(z.object({runId:id,trackId:id}).strict()).min(2).max(8),
  }).strict().parse(req.body)
  return generateCampusIndividualLongitudinal({actor:req.user!,...values})
}))

// The shared participant longitudinal projection returns numeric metric values,
// reference trajectories and deltas. It is valid for independently released
// audiences, but SCHOOL has no reviewed exact-instrument student narratives yet.
// Keep both list and deep-link reads fail-closed until a future explicit
// instrument/version/age/content sign-off is implemented. Do not weaken the
// TRAINING participant engine or expose previously generated artifacts here.
router.get('/reports/student/longitudinal', guarded(async req => {
  if (req.user!.role !== 'STUDENT' || (await readCampusStudentStatus(req.user!)).status !== 'APPROVED') {
    throw new ParentPortalError('CAMPUS_REPORT_NOT_FOUND', 404)
  }
  return {
    list: [], truncated: false,
    releaseState: 'WITHHELD_SCIENTIFIC_REVIEW' as const,
    message: '校园学生纵向数值解释尚未完成逐工具的独立科学与适龄审核，因此暂不开放。',
  }
}))
router.get('/reports/student/longitudinal/:artifactId', guarded(async req => {
  if (req.user!.role !== 'STUDENT' || (await readCampusStudentStatus(req.user!)).status !== 'APPROVED') {
    throw new ParentPortalError('CAMPUS_REPORT_NOT_FOUND', 404)
  }
  id.parse(req.params.artifactId)
  throw new ParentPortalError('CAMPUS_STUDENT_LONGITUDINAL_UNREVIEWED', 404)
}))

// The existing respondent projection is the only authority for each
// completed FINAL. It checks the exact respondent, published resources,
// current campus population and the content-owned disclosure contract.
router.get('/reports/student/executions/:executionId', guarded(async req => {
  if (req.user!.role !== 'STUDENT'
    || (await readCampusStudentStatus(req.user!)).status !== 'APPROVED') {
    throw new ParentPortalError('CAMPUS_REPORT_NOT_FOUND', 404)
  }
  const executionId = id.parse(req.params.executionId)
  return await tryReadStudentDevelopmentFeedback(req.user!, executionId) ?? readCampusStudentFeedback(req.user!.userId, executionId)
}))

router.post('/reports/student/executions/:executionId/changes',mutationBudget,guarded(async req=>{
  if(req.user!.role!=='STUDENT'||(await readCampusStudentStatus(req.user!)).status!=='APPROVED')throw new ParentPortalError('CAMPUS_REPORT_NOT_FOUND',404)
  return readSchoolPersonalChanges({actorUserId:req.user!.userId,executionId:id.parse(req.params.executionId)})
}))

// Counselor's professional reports are separately authorized from parent
// publication and do not become visible when a student report is shared.
router.get('/reports/professional/organizations/:organizationId/artifacts', guarded(async req => {
  const organizationId = id.parse(req.params.organizationId)
  const artifacts = await listCampusProfessionalReports(req.user!, organizationId)
  try {
    const cognitiveAbility = await listCampusCognitiveAbilityProfessionalReports(req.user!, organizationId)
    return { ...artifacts, cognitiveAbility }
  } catch (error) {
    if (error instanceof ReportingError && error.statusCode === 404) return artifacts
    throw error
  }
}))
router.get('/reports/professional/organizations/:organizationId/artifacts/:artifactId', guarded(req =>
  readCampusProfessionalReport(req.user!, id.parse(req.params.organizationId), id.parse(req.params.artifactId))))

router.get('/reports/professional/organizations/:organizationId/executions/:executionId/cognitive-ability', guarded(req =>
  readCampusCognitiveAbilityProfessionalReport(req.user!, {
    organizationId: id.parse(req.params.organizationId), executionId: id.parse(req.params.executionId),
  })))

// Do not imply a parent educational template has been approved simply because
// a parent link exists. The existing explicit publication/consent/grant chain
// and independent CAMPUS_PARENT_REPORT_ENABLED gate remain mandatory.
router.use('/reports/parent', (_req, res, next) => config.campusParentReportEnabled
  ? next()
  : res.status(404).json({ code: 'PARENT_PORTAL_DISABLED', message: '校园家长报告尚未开放', data: null }))
router.use('/reports/relationships', (_req, res, next) => config.campusParentReportEnabled
  ? next()
  : res.status(404).json({ code: 'PARENT_PORTAL_DISABLED', message: '校园家长报告尚未开放', data: null }))
router.use('/reports/officer', (_req, res, next) => config.campusParentReportEnabled
  ? next()
  : res.status(404).json({ code: 'PARENT_PORTAL_DISABLED', message: '校园家长报告尚未开放', data: null }))

router.get('/reports/parent/children', guarded(async req => {
  const q = pagination.parse(req.query)
  const data = await parentPortalService.children(req.user!, q.page, q.pageSize)
  const labels=await readCampusParentLinks(req.user!,data.list.map(row=>row.relationshipId))
  const byRelationship=new Map(labels.list.map(row=>[row.id,row.counterpartLabel]))
  // Legacy parent DTOs may include the student's internal username. It is
  // never a SCHOOL parent reporting field or a legitimate identity mapping.
  return { ...data, list: data.list.map(({ childId, relationshipId }) => ({ childId, relationshipId,childLabel:byRelationship.get(relationshipId)??'孩子 · 关联 '+relationshipId.slice(-8) })) }
}))
router.get('/reports/parent/children/:childId/reports', guarded(async req => {
  const q = pagination.parse(req.query)
  const reports = await parentPortalService.reports(req.user!, id.parse(req.params.childId), q.page, q.pageSize, true)
  return { ...reports, list: reports.list.map(({ publishedTool, ...report }) => {
    const cognitiveAbilityProductId = cognitiveAbilityParentProductId(publishedTool)
    return cognitiveAbilityProductId ? { ...report, cognitiveAbilityProductId } : report
  }) }
}))
router.get('/reports/parent/children/:childId/reports/:artifactId', guarded(req =>
  parentPortalService.readReport(req.user!, id.parse(req.params.childId), id.parse(req.params.artifactId))))

router.get('/reports/parent/children/:childId/reports/:artifactId/cognitive-ability', guarded(req =>
  readCampusCognitiveAbilityParentReport(req.user!, {
    childId: id.parse(req.params.childId), artifactId: id.parse(req.params.artifactId),
  })))

router.get('/reports/relationships/:relationshipId/options', guarded(req =>
  parentPortalService.studentReportOptions(req.user!, id.parse(req.params.relationshipId))))
router.get('/reports/relationships/:relationshipId/artifacts/:artifactId/consent', guarded(req =>
  parentPortalService.reportConsentPreview(req.user!, id.parse(req.params.relationshipId), id.parse(req.params.artifactId))))
router.post('/reports/relationships/:relationshipId/artifacts/:artifactId/consent', mutationBudget, guarded(req => {
  const b = z.object({
    commandKey, consentVersion: z.string().max(128),
    publicationHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  }).strict().parse(req.body)
  return parentPortalService.acceptReportConsent(
    req.user!, id.parse(req.params.relationshipId), id.parse(req.params.artifactId),
    b.commandKey, b.consentVersion, b.publicationHash,
  )
}))
router.post('/reports/relationships/:relationshipId/artifacts/:artifactId/grants', requireRecentSchoolMfa, mutationBudget, guarded(req => {
  const b = z.object({ commandKey, consentId: id }).strict().parse(req.body)
  return parentPortalService.grantReport(
    req.user!, id.parse(req.params.relationshipId), id.parse(req.params.artifactId), b.consentId, b.commandKey,
  )
}))
router.post('/reports/relationships/:relationshipId/artifacts/:artifactId/revoke', mutationBudget, guarded(req => {
  const b = z.object({ reason: z.string().min(1).max(200) }).strict().parse(req.body)
  return parentPortalService.revokeReport(req.user!, id.parse(req.params.relationshipId), id.parse(req.params.artifactId), b.reason)
}))

router.get('/reports/officer/artifacts', guarded(req => {
  const q = pagination.extend({ organizationId: id }).parse(req.query)
  return parentPublisher.list(req.user!, q.organizationId, q.page, q.pageSize)
}))
router.get('/reports/officer/artifacts/:artifactId/templates', guarded(req =>
  parentPublisher.templates(req.user!, id.parse(req.params.artifactId))))
router.get('/reports/officer/artifacts/:artifactId/consents', guarded(req =>
  parentPortalService.disclosureConsents(req.user!, id.parse(req.params.artifactId))))
router.post('/reports/officer/artifacts/:artifactId/preview', mutationBudget, guarded(req => {
  const b = z.object({
    templateKey: z.string().min(1).max(128).default('parent-report-availability'),
    templateVersion: z.string().min(1).max(128).default('1.0.0'),
  }).strict().parse(req.body)
  return parentPublisher.preview(req.user!, id.parse(req.params.artifactId), b.templateKey, b.templateVersion)
}))
router.post('/reports/officer/artifacts/:artifactId/publish', requireRecentSchoolMfa, mutationBudget, guarded(req => {
  const b = z.object({
    templateKey: z.string().min(1).max(128), templateVersion: z.string().min(1).max(128),
    previewHash: z.string().regex(/^[a-f0-9]{64}$/),
    expectedVersion: z.number().int().min(0), commandKey,
  }).strict().parse(req.body)
  return parentPublisher.publish(req.user!, id.parse(req.params.artifactId), b)
}))

export default router
