import { Router, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { config } from '../../../config'
import { prisma } from '../../../config/database'
import { createRedisRateLimiter } from '../../../middleware/redisRateLimit'
import { success, instrumentError } from '../../../utils/response'
import { requireRecentSchoolMfa } from '../../campus/mfa.middleware'
import { ContentAuthorityError } from '../../measurement-content/content-authority'
import { ParentPortalError } from '../../parent-portal/contracts'
import { ReportingError } from '../../reporting/types'
import { assertRecentSurveyMfa } from '../../survey/analytics.export.service'
import { SurveyAnalyticsError } from '../../survey/analytics.read'
import { StudentDevelopmentError } from '../plans'
import { listDevelopmentGroups, readDevelopmentGroup } from './group'
import { developmentExportSelection, downloadDevelopmentExport, prepareDevelopmentExport } from './research-export'
import { readSchoolDevelopmentReport, recordDevelopmentReportShare } from './service'
import { identifyDevelopmentExecution, reportUnavailable } from './authority'
import { requestContactWithdrawal } from '../support/delivery.service'

export const schoolDevelopmentReports = Router()
const id = z.string().min(1).max(160)
const execution = z.object({ organizationId: id, executionId: id }).strict()
const actionBody = z.object({
  audience: z.enum(['TEACHER', 'RESEARCHER', 'STUDENT']), decision: z.enum(['APPROVE', 'REVOKE']),
  viewerId: id, projectId: id.optional(), contentGrantId: id, approvalRef: id,
}).strict().refine(body => (body.audience === 'RESEARCHER') === Boolean(body.projectId))
const querySchema = z.object({ parentArtifactId: id.optional() }).strict()
const group = z.object({ organizationId: id, runId: id, trackId: id }).strict()
const writeBudget = createRedisRateLimiter({
  name: 'campus-student-development-report', limit: 30, windowSeconds: 900,
  key: req => req.user?.userId ?? 'anonymous',
})
export function developmentReportHandler(handler: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'private, no-store')
    try { return success(res, await handler(req)) }
    catch (cause) {
      if (cause instanceof SurveyAnalyticsError) return instrumentError(res, 'REPORT_RESTRICTED', cause.message, cause.statusCode)
      if (cause instanceof z.ZodError) return instrumentError(res, 'REPORT_RESTRICTED', '报告操作参数不正确。', 400)
      if (cause instanceof StudentDevelopmentError || cause instanceof ParentPortalError
        || cause instanceof ContentAuthorityError || cause instanceof ReportingError) {
        return instrumentError(res, 'REPORT_RESTRICTED', '这份报告暂不可访问，或授权已变化。', 404)
      }
      return next(cause)
    }
  }
}

const read = (professional: boolean, format: 'screen' | 'print') => developmentReportHandler(req => {
  if (req.user?.role === 'PARENT' && !config.campusParentReportEnabled) return reportUnavailable()
  return prisma.$transaction(tx => readSchoolDevelopmentReport(tx, req.user!, {
    ...execution.parse(req.params), ...querySchema.parse(req.query), professional, format,
  }, professional), { timeout: 20_000 })
})

// The School router authenticates the product/account before mounting these.
schoolDevelopmentReports.get('/:organizationId/executions/:executionId', read(false, 'screen'))
schoolDevelopmentReports.post('/:organizationId/executions/:executionId/print', writeBudget, read(false, 'print'))
schoolDevelopmentReports.get('/:organizationId/executions/:executionId/professional', requireRecentSchoolMfa, read(true, 'screen'))
schoolDevelopmentReports.get('/:organizationId/cases/:episodeId/professional', requireRecentSchoolMfa,
  developmentReportHandler(req => prisma.$transaction(async tx => {
    const organizationId = id.parse(req.params.organizationId)
    const episodeId = id.parse(req.params.episodeId)
    const bindings = await tx.$queryRaw<Array<{ executionId: string }>>`
      SELECT e.id AS "executionId" FROM assessment_run_executions e
      JOIN composite_assessment_attempts p ON e.runtime_binding_kind = 'COMPOSITE' AND e.runtime_binding_ref = p.id
      WHERE e.organization_id = ${organizationId} AND e.status = 'COMPLETED' AND p.episode_id = ${episodeId}
      LIMIT 2
    `
    if (bindings.length !== 1) return reportUnavailable()
    const { executionId } = bindings[0]
    const report = await readSchoolDevelopmentReport(tx, req.user!, { organizationId, executionId, professional: true }, true)
    return { executionId, report }
  }, { timeout: 20_000 })))
schoolDevelopmentReports.post('/:organizationId/executions/:executionId/professional/print',
  requireRecentSchoolMfa, writeBudget, read(true, 'print'))
schoolDevelopmentReports.post('/:organizationId/executions/:executionId/withdraw-contact', writeBudget,
  developmentReportHandler(req => prisma.$transaction(async tx => {
    if (req.user?.role !== 'STUDENT') return reportUnavailable()
    const source = await identifyDevelopmentExecution(tx, { ...execution.parse(req.params), subjectUserId: req.user.userId })
    if (source.scope.planKey !== 'H_A' || source.respondentUserId !== req.user.userId) return reportUnavailable()
    return requestContactWithdrawal(tx, req.user.userId, { attemptId: source.attemptId,
      requestId: 'student-contact-withdrawal:' + source.attemptId })
  })))
schoolDevelopmentReports.post('/:organizationId/executions/:executionId/share', requireRecentSchoolMfa, writeBudget,
  developmentReportHandler(req => prisma.$transaction(tx => recordDevelopmentReportShare(tx, req.user!, {
    ...execution.parse(req.params), ...actionBody.parse(req.body),
  }, true))))
schoolDevelopmentReports.post('/:organizationId/groups/:runId/:trackId', requireRecentSchoolMfa, writeBudget,
  developmentReportHandler(req => readDevelopmentGroup(req.user!, group.parse(req.params))))
schoolDevelopmentReports.get('/:organizationId/groups',
  developmentReportHandler(req => listDevelopmentGroups(req.user!, id.parse(req.params.organizationId))))

// Mounted under Survey's existing consumer authentication and analysis gate.
export const prepareDevelopmentResearch = developmentReportHandler(req => {
  assertRecentSurveyMfa(req)
  return prisma.$transaction(tx => prepareDevelopmentExport(
    tx, req.user!.userId, { ...developmentExportSelection.parse(req.body), projectId: id.parse(req.params.projectId) },
  ), { timeout: 20_000 })
})
export const downloadDevelopmentResearch = developmentReportHandler(req => {
  assertRecentSurveyMfa(req)
  return prisma.$transaction(tx => downloadDevelopmentExport(
    tx, req.user!.userId, id.parse(req.params.projectId),
    z.object({ ticket: z.string().min(1).max(22_000) }).strict().parse(req.body).ticket,
  ), { timeout: 20_000 })
})
