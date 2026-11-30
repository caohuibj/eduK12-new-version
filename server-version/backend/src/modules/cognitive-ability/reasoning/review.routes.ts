import { Router } from 'express'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { error, instrumentError, success } from '../../../utils/response'
import {
  assignReasoningReview, assignReasoningReviewSchema, listReasoningReviewCandidates, listReasoningReviewQueue, listReasoningReviewRaters,
  readReasoningReview, readReasoningReviewCandidate, readReasoningReviewOutcome, submitReasoningRating, submitReasoningRatingSchema,
} from './review.service'
import { ReasoningReviewError, reasoningReviewScopeSchema } from './review-source'

const router = Router()
const organizationIdSchema = z.string().min(1).max(160)
const reviewIdSchema = z.string().uuid()
const pageSchema = z.coerce.number().int().min(1).max(100).default(1)
router.use((req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  if (req.user?.accountDomain !== 'SCHOOL' || (req.user.role !== 'TEACHER' && req.user.role !== 'ADMIN')) {
    return instrumentError(res, 'REASONING_REVIEW_DENIED', '当前账号没有言语测验复核权限。', 403)
  }
  return next()
})

function failure(res: import('express').Response, cause: unknown) {
  if (cause instanceof ReasoningReviewError) return instrumentError(res, cause.code, cause.message, cause.statusCode)
  if (cause instanceof z.ZodError) return error(res, '请核对言语测验复核输入。', -1, 400)
  return error(res, '言语测验复核暂不可用。', -1, 500)
}

router.get('/', async (req, res) => {
  try {
    const { organizationId, page } = z.object({ organizationId: organizationIdSchema, page: pageSchema }).strict().parse(req.query)
    return success(res, await prisma.$transaction(tx => listReasoningReviewQueue(tx, req.user!.userId, organizationId, page)))
  } catch (cause) { return failure(res, cause) }
})

router.get('/raters', async (req, res) => {
  try {
    const input = z.object({
      organizationId: organizationIdSchema, page: pageSchema, q: z.string().trim().max(120).default(''),
    }).strict().parse(req.query)
    return success(res, await prisma.$transaction(tx => listReasoningReviewRaters(tx, req.user!.userId, input)))
  } catch (cause) { return failure(res, cause) }
})

router.get('/candidates/:attemptId', async (req, res) => {
  try {
    const scope = reasoningReviewScopeSchema.parse({ ...req.query, attemptId: req.params.attemptId })
    return success(res, await prisma.$transaction(tx => listReasoningReviewCandidates(tx, req.user!.userId, scope)))
  } catch (cause) { return failure(res, cause) }
})

router.get('/candidates/:attemptId/:itemId', async (req, res) => {
  try {
    const scope = reasoningReviewScopeSchema.parse({ ...req.query, attemptId: req.params.attemptId })
    const itemId = z.string().min(1).max(160).parse(req.params.itemId)
    return success(res, await prisma.$transaction(tx => readReasoningReviewCandidate(tx, req.user!.userId, scope, itemId)))
  } catch (cause) { return failure(res, cause) }
})

router.get('/outcome/:attemptId', async (req, res) => {
  try {
    const scope = reasoningReviewScopeSchema.parse({ ...req.query, attemptId: req.params.attemptId })
    return success(res, await prisma.$transaction(tx => readReasoningReviewOutcome(tx, req.user!.userId, scope)))
  } catch (cause) { return failure(res, cause) }
})

router.post('/', async (req, res) => {
  try {
    const input = assignReasoningReviewSchema.parse(req.body)
    return success(res, await prisma.$transaction(tx => assignReasoningReview(tx, req.user!.userId, input)))
  } catch (cause) { return failure(res, cause) }
})

router.get('/:reviewId', async (req, res) => {
  try {
    const reviewId = reviewIdSchema.parse(req.params.reviewId)
    return success(res, await prisma.$transaction(tx => readReasoningReview(tx, req.user!.userId, reviewId)))
  } catch (cause) { return failure(res, cause) }
})

router.put('/:reviewId', async (req, res) => {
  try {
    const reviewId = reviewIdSchema.parse(req.params.reviewId)
    const rating = submitReasoningRatingSchema.parse(req.body)
    return success(res, await prisma.$transaction(tx => submitReasoningRating(tx, req.user!.userId, reviewId, rating)))
  } catch (cause) { return failure(res, cause) }
})

export default router
