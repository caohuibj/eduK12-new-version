import { Router } from 'express'
import { z } from 'zod'
import { error, instrumentError, success } from '../../utils/response'
import { bandSchema, getMathSupportExposure, kitVersion, listMathSupportProfiles, mathSupportManifestHash } from './catalog'
import { MathSupportPlanError, planMathSupportSlots } from './compile'
import { compileRequestSchema } from './contracts'

export const mathSupportAdminRouter = Router()
mathSupportAdminRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
mathSupportAdminRouter.get('/', (_req, res) => success(res, {
  kitVersion, mathSupportManifestHash, state: 'DRAFT_PILOT',
  profiles: listMathSupportProfiles().map(({ band, form, protocolKey, version, maxSegmentMinutes }) =>
    ({ band, form, protocolKey, version, maxSegmentMinutes })),
}))
mathSupportAdminRouter.post('/preview', (req, res, next) => {
  const body = z.object({ actualBand: bandSchema, selection: compileRequestSchema }).strict().safeParse(req.body)
  if (!body.success) return error(res, '请选择有效的年段、卷型和课程先备', -1, 422)
  try {
    const plan = planMathSupportSlots(body.data.actualBand, body.data.selection)
    const roles = Object.fromEntries(Object.entries(plan.roles).map(([role, slots]) => [
      role, slots.map(({ tool, ...slot }) => ({
        ...slot, id: tool.id, kind: tool.kind, respondentPurpose: tool.respondentPurpose,
        ...(tool.itemCount !== undefined ? { itemCount: tool.itemCount } : {}),
        prerequisites: getMathSupportExposure(tool.id)?.requiredExposure ?? [],
      })),
    ]))
    return success(res, { ...plan, roles, state: 'DRAFT_PILOT', kitVersion, mathSupportManifestHash })
  } catch (cause) {
    if (cause instanceof MathSupportPlanError) return instrumentError(res, cause.code, '此方案或选测组合不可用', 422)
    next(cause)
  }
})
