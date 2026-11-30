import { Router } from 'express'
import { error, instrumentError, success } from '../../../utils/response'
import { cognitiveAbilityProducts } from '../contract/manifest'
import { cognitiveAbilityPlanSelection, selectCognitiveAbilityBattery } from './battery-plan'

/** Only mounted in the existing authenticated System Admin permissions router. */
export const cognitiveAbilityAdminRouter = Router()
cognitiveAbilityAdminRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store')
  next()
})
cognitiveAbilityAdminRouter.get('/', (_req, res) => success(res, { products: Object.values(cognitiveAbilityProducts) }))
cognitiveAbilityAdminRouter.get('/preview', (req, res, next) => {
  const selection = cognitiveAbilityPlanSelection.safeParse(req.query)
  if (!selection.success) return error(res, '请选择完整的测评产品、年龄组、方案及表单', -1, 400)
  try {
    return success(res, selectCognitiveAbilityBattery(selection.data))
  } catch (cause) {
    if (cause instanceof Error && cause.message === 'BATTERY_VARIANT_UNAVAILABLE') {
      return instrumentError(res, cause.message, '该年龄组不适用此测评方案', 422)
    }
    return next(cause)
  }
})
