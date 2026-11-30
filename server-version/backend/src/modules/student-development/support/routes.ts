import { Router, type NextFunction, type Request, type Response } from 'express'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { instrumentError, success } from '../../../utils/response'
import { requireRecentSchoolMfa } from '../../campus/mfa.middleware'
import { StudentDevelopmentError } from '../plans'
import { prepareSupportCase, saveRehearsalPolicy, supportCaseInput, supportPolicyInput } from './admission.service'
import { contactRequestSchema, contactWithdrawalSchema, openProfessionalFollowup, professionalFollowupSchema, readStudentContactReceipt,
  refreshReviewQueue, requestContactWithdrawal, sendStudentContact, supportScopeSchema, transitionSupportCase } from './delivery.service'
import { supportTransitionSchema } from './policy'

const router = Router()
const id = z.string().min(1).max(160)
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next() })

function ensureStudent(req: Request, res: Response, next: NextFunction) {
  if (req.user?.accountDomain !== 'SCHOOL' || req.user.role !== 'STUDENT')
    return instrumentError(res, 'REPORT_RESTRICTED', '当前账号无法读取此联系请求。', 403)
  return next()
}

function handle(handler: (req: Request) => Promise<unknown>) {
  return async (req: Request, res: Response) => {
    try {
      return success(res, await handler(req))
    } catch (cause) {
      if (cause instanceof z.ZodError) return instrumentError(res, 'REFERENCE_MISMATCH', '请核对当前学校方案和请求。', 400)
      if (cause instanceof StudentDevelopmentError) {
        const message = cause.code === 'NO_SUPPORT_OWNER' ? '学校支持渠道暂不可用。'
          : cause.code === 'ANNUAL_LIMIT' ? '本学年的同类普遍性测评已有记录。' : '当前学校方案或权限不可用。'
        return instrumentError(res, cause.code, message, cause.code === 'REPORT_RESTRICTED' || cause.code === 'PILOT_ONLY' ? 403 : 409)
      }
      if (cause instanceof Error && 'code' in cause && (cause.code === 'SUPPORT_NOT_DELIVERED' || cause.code === 'SUPPORT_CONFLICT'))
        return instrumentError(res, cause.code, cause.message, 409)
      return instrumentError(res, 'SUPPORT_NOT_DELIVERED', '请求尚未送达，请核对学校已提供的联系渠道。', 503)
    }
  }
}

router.get('/contact/:attemptId', ensureStudent, handle(req => {
  const attemptId = id.parse(req.params.attemptId)
  return prisma.$transaction(tx => readStudentContactReceipt(tx, req.user!.userId, attemptId))
}))
router.post('/contact', ensureStudent, handle(req => {
  const input = contactRequestSchema.parse(req.body)
  return prisma.$transaction(tx => sendStudentContact(tx, req.user!.userId, input))
}))
router.post('/contact/withdrawal', ensureStudent, handle(req => {
  const input = contactWithdrawalSchema.parse(req.body)
  return prisma.$transaction(tx => requestContactWithdrawal(tx, req.user!.userId, input))
}))
router.post('/policies', requireRecentSchoolMfa, handle(req => {
  const input = supportPolicyInput.parse(req.body)
  return prisma.$transaction(tx => saveRehearsalPolicy(tx, req.user!.userId, input))
}))
router.post('/cases', requireRecentSchoolMfa, handle(req => {
  const input = supportCaseInput.parse(req.body)
  return prisma.$transaction(tx => prepareSupportCase(tx, req.user!.userId, input))
}))
router.post('/follow-up', requireRecentSchoolMfa, handle(req => {
  const input = professionalFollowupSchema.parse(req.body)
  return prisma.$transaction(tx => openProfessionalFollowup(tx, req.user!.userId, input))
}))
router.post('/queue', requireRecentSchoolMfa, handle(req => {
  const { organizationId } = supportScopeSchema.parse(req.body)
  return prisma.$transaction(tx => refreshReviewQueue(tx, req.user!.userId, organizationId))
}))
router.post('/cases/:episodeId/transition', requireRecentSchoolMfa, handle(req => {
  const { organizationId, ...input } = supportTransitionSchema.extend({ organizationId: id }).parse(req.body)
  const episodeId = id.parse(req.params.episodeId)
  return prisma.$transaction(tx => transitionSupportCase(tx, req.user!.userId, { organizationId, episodeId }, input))
}))

export default router
