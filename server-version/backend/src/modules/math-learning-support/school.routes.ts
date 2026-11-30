import { Router, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { authenticateSchool } from '../../middleware/auth'
import { success } from '../../utils/response'
import { requireRecentSchoolMfa } from '../campus/mfa.middleware'
import { OrganizationDomainError } from '../organization/types'
import { MathSupportPlanError } from './compile'
import { compileRequestSchema } from './contracts'
import {
  commandKeySchema, compileMathSupportEpisode, createEpisodeSchema, createMathSupportEpisode,
  episodeRevisionSchema, MathSupportEpisodeError, readMathSupportEpisode,
} from './episode.service'

export const mathSupportSchoolRouter = Router()
const path = z.object({ episodeId: z.string().guid() }).strict()
const handle = (operation: (req: Request) => Promise<unknown>, status = 200) =>
  (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store')
    void Promise.resolve().then(() => operation(req)).then(data => {
      res.status(status)
      return success(res, data)
    }).catch(cause => {
      if (cause instanceof MathSupportEpisodeError) return res.status(cause.statusCode).json({ code: cause.code, message: '当前档案不可操作' })
      if (cause instanceof OrganizationDomainError) return res.status(cause.statusCode).json({ code: cause.code, message: cause.message })
      if (cause instanceof MathSupportPlanError) return res.status(422).json({ code: cause.code, message: '数学学习支持配置不适用' })
      if (cause instanceof z.ZodError) return res.status(422).json({ code: 'MATH_SUPPORT_INPUT_INVALID', message: '档案参数不正确' })
      return next(cause)
    })
  }
mathSupportSchoolRouter.post('/episodes', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  createMathSupportEpisode(req.user!, createEpisodeSchema.parse(req.body), commandKeySchema.parse(req.get('Idempotency-Key'))), 201))
mathSupportSchoolRouter.get('/episodes/:episodeId', authenticateSchool, handle(req =>
  readMathSupportEpisode(req.user!, path.parse(req.params).episodeId)))
mathSupportSchoolRouter.post('/episodes/:episodeId/compile', authenticateSchool, requireRecentSchoolMfa, handle(req =>
  compileMathSupportEpisode({
    actor: req.user!, ...path.parse(req.params), revision: episodeRevisionSchema.parse(req.get('If-Match')),
    commandKey: commandKeySchema.parse(req.get('Idempotency-Key')), selection: compileRequestSchema.parse(req.body),
  })))
