import { Router, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { prisma } from '../../config/database'
import { authenticateSchool } from '../../middleware/auth'
import { success } from '../../utils/response'
import { requireOrganizationGovernance } from '../organization/access'
import { requireRecentSchoolMfa } from '../campus/mfa.middleware'
import { canonicalHash } from '../assessment-runtime/canonical'
import { periodConfiguration, projectSchoolPeriod, retentionConfiguration } from './school-settings'
import { schoolPeriodSchema } from './contracts'

export const mathSupportSchoolSettingsRouter = Router()
mathSupportSchoolSettingsRouter.use((_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store')
  next()
})
const scope = '/organizations/:organizationId'
const idSchema = z.string().guid()
const governed = [authenticateSchool, requireOrganizationGovernance]
const edit = [...governed, requireRecentSchoolMfa]

class SettingsConflict extends Error {}

const handler = (operation: (req: Request, schoolId: string) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    void Promise.resolve().then(() => operation(req, idSchema.parse(req.params.organizationId)))
      .then(data => success(res, data)).catch(cause => {
        if (cause instanceof z.ZodError)
          return res.status(422).json({ code: 'MATH_SUPPORT_SETTINGS_INVALID', message: '学校周期或保留配置无效' })
        if (cause instanceof SettingsConflict || cause?.code === 'P2002' || cause?.code === 'P2034')
          return res.status(409).json({ code: 'MATH_SUPPORT_SETTINGS_CONFLICT', message: '此标识已有不同配置，请创建新版本' })
        return next(cause)
      })
  }

mathSupportSchoolSettingsRouter.get(scope + '/configuration', ...governed, handler(async (_req, schoolId) => {
  const [periods, retentionPolicies] = await Promise.all([
    prisma.mathSupportPeriod.findMany({ where: { schoolId }, orderBy: [{ startsOn: 'desc' }, { id: 'asc' }], take: 100 }),
    prisma.mathSupportRetentionPolicy.findMany({ where: { schoolId, active: true }, orderBy: [{ version: 'desc' }, { id: 'asc' }], take: 100 }),
  ])
  return { periods: periods.map(projectSchoolPeriod), retentionPolicies }
}))

mathSupportSchoolSettingsRouter.put(scope + '/periods/:id', ...edit, handler(async (req, schoolId) => {
  const id = idSchema.parse(req.params.id)
  const input = schoolPeriodSchema.parse({ ...periodConfiguration.parse(req.body), id, schoolId })
  const row = await prisma.mathSupportPeriod.upsert({
    where: { schoolId_id: { schoolId, id } }, update: {},
    create: { ...input, startsOn: new Date(input.startsOn), endsOn: new Date(input.endsOn) },
  })
  const actual = projectSchoolPeriod(row)
  if (canonicalHash(actual) !== canonicalHash(input)) throw new SettingsConflict()
  return actual
}))

mathSupportSchoolSettingsRouter.put(scope + '/retention-policies/:id', ...edit, handler(async (req, schoolId) => {
  const id = idSchema.parse(req.params.id)
  const input = { ...retentionConfiguration.parse(req.body), id, schoolId, active: true }
  const row = await prisma.mathSupportRetentionPolicy.upsert({
    where: { schoolId_id: { schoolId, id } }, update: {}, create: input,
  })
  if (canonicalHash(row) !== canonicalHash(input)) throw new SettingsConflict()
  return row
}))
