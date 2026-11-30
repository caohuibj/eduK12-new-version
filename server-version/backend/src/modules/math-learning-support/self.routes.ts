import { Router, type Request, type RequestHandler } from 'express'
import { z } from 'zod'
import { authenticate } from '../../middleware/auth'
import { success } from '../../utils/response'
import { mountCompositeWholeV2Routes } from '../composite/whole-v2.routes'
import { commandKeySchema, MathSupportEpisodeError } from './episode.service'
import {
  authorizeMathSupportSelfAttempt, listOwnMathSupportSelf, mathSupportSelfStartSchema, readMathSupportSelfReport,
  startMathSupportSelf, readMathSupportTrainerSharing, updateMathSupportTrainerSharing, mathSupportTrainerDecisionSchema,
  listMathSupportTrainerReports, readMathSupportTrainerReport, type MathSupportSelfRealm,
} from './self.service'

const id = z.string().guid()
const operation = (run: (req: Request) => Promise<unknown>): RequestHandler => (req, res, next) => {
  void run(req).then(body => {
    if (body && typeof body === 'object' && 'status' in body && body.status === 'PENDING') res.status(202)
    return success(res, body)
  }).catch(error => {
    if (error instanceof MathSupportEpisodeError)
      return res.status(error.statusCode).json({ code: error.code, message: '当前自评资料暂不可用。' })
    if (error instanceof z.ZodError)
      return res.status(422).json({ code: 'MATH_SUPPORT_INPUT_INVALID', message: '请核对自评资料和参与说明。' })
    return next(error)
  })
}

export function createMathSupportSelfRouter(realm: MathSupportSelfRealm) {
  const router = Router()
  const scope = (req: Request) => ({ realm, actor: req.user! })
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store')
    next()
  })
  router.get('/', authenticate, operation(req => listOwnMathSupportSelf(scope(req))))
  router.post('/start', authenticate, operation(req => startMathSupportSelf(scope(req),
    mathSupportSelfStartSchema.parse(req.body), commandKeySchema.parse(req.get('Idempotency-Key')))))
  router.get('/runs/:runId/report', authenticate, operation(req => readMathSupportSelfReport(scope(req), id.parse(req.params.runId))))
  if (realm === 'TRAINING') {
    router.get('/runs/:runId/trainer-sharing', authenticate,
      operation(req => readMathSupportTrainerSharing(scope(req), id.parse(req.params.runId))))
    router.post('/runs/:runId/trainer-sharing', authenticate,
      operation(req => updateMathSupportTrainerSharing(scope(req), id.parse(req.params.runId),
        commandKeySchema.parse(req.get('Idempotency-Key')), mathSupportTrainerDecisionSchema.parse(req.body))))
    router.get('/trainer-reports', authenticate, operation(req => listMathSupportTrainerReports(req.user!)))
    router.get('/trainer-reports/:runId', authenticate,
      operation(req => readMathSupportTrainerReport(req.user!, id.parse(req.params.runId))))
  }
  mountCompositeWholeV2Routes(router, {
    prefix: '/composite-attempts', middleware: [authenticate],
    authorizeAttempt: req => authorizeMathSupportSelfAttempt(scope(req), id.parse(req.params.attemptId)),
  })
  return router
}
