import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { error, instrumentError, success } from '../../../utils/response'
import { StudentDevelopmentProtocolError } from '../private-bank'
import {
  assignWorkReview, assignWorkReviewSchema, listWorkReviews, readWorkReview, readWorkReviewOutcome, submitWorkRating, submitWorkRatingSchema,
} from './work-review.service'

const router = Router()
const reviewLocator = z.string().uuid()
router.use((_req, res, next) => { res.setHeader('Cache-Control', 'private, no-store'); next() })

function failure(res: import('express').Response, cause: unknown) {
  if (cause instanceof z.ZodError) return error(res, '请核对作品复核输入。', -1, 400)
  if (cause instanceof StudentDevelopmentProtocolError) return instrumentError(res, cause.code, '作品、规则或当前步骤不可用。', 409)
  if (cause instanceof Error && 'statusCode' in cause && 'code' in cause
    && (cause.statusCode === 403 || cause.statusCode === 409) && typeof cause.code === 'string') {
    return instrumentError(res, cause.code, cause.message, cause.statusCode)
  }
  return error(res, '作品复核暂不可用。', -1, 500)
}

router.get('/', async (req, res) => {
  if (req.user?.accountDomain !== 'SCHOOL') return instrumentError(res, 'WORK_REVIEW_DENIED', '当前账号没有作品复核权限。', 403)
  try {
    const { organizationId } = z.object({ organizationId: z.string().min(1).max(160) }).strict().parse(req.query)
    return success(res, await prisma.$transaction(tx => listWorkReviews(tx, req.user!.userId, organizationId)))
  } catch (cause) { return failure(res, cause) }
})
router.post('/', async (req, res) => {
  if (req.user?.accountDomain !== 'SCHOOL') return instrumentError(res, 'WORK_REVIEW_DENIED', '当前账号没有此作品的复核权限。', 403)
  try {
    const input = assignWorkReviewSchema.parse(req.body)
    return success(res, await prisma.$transaction(tx => assignWorkReview(tx, req.user!.userId, input)))
  } catch (cause) { return failure(res, cause) }
})
router.get('/outcome/:attemptId', async (req, res) => {
  if (req.user?.accountDomain !== 'SCHOOL') return instrumentError(res, 'WORK_REVIEW_DENIED', '当前账号没有作品复核权限。', 403)
  try {
    const scope = z.object({ organizationId: z.string().min(1).max(160), slotKey: z.string().min(1).max(240),
      attemptId: z.string().min(1).max(160) }).strict().parse({ ...req.query, attemptId: req.params.attemptId })
    return success(res, await prisma.$transaction(tx => readWorkReviewOutcome(tx, req.user!.userId, scope)))
  } catch (cause) { return failure(res, cause) }
})
router.get('/:reviewId', async (req, res) => {
  if (req.user?.accountDomain !== 'SCHOOL') return instrumentError(res, 'WORK_REVIEW_DENIED', '当前账号没有此作品的复核权限。', 403)
  try {
    const reviewId = reviewLocator.parse(req.params.reviewId)
    return success(res, await prisma.$transaction(tx => readWorkReview(tx, req.user!.userId, reviewId)))
  } catch (cause) { return failure(res, cause) }
})
router.put('/:reviewId', async (req, res) => {
  if (req.user?.accountDomain !== 'SCHOOL') return instrumentError(res, 'WORK_REVIEW_DENIED', '当前账号没有此作品的复核权限。', 403)
  try {
    const reviewId = reviewLocator.parse(req.params.reviewId)
    const input = submitWorkRatingSchema.parse(req.body)
    return success(res, await prisma.$transaction(tx => submitWorkRating(tx, req.user!.userId, reviewId, input)))
  } catch (cause) { return failure(res, cause) }
})

export default router
