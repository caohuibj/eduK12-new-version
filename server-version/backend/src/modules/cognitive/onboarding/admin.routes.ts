import { cognitiveReportReleaseRouter } from './report-release.routes'
import { Router, type Request, type Response, type NextFunction } from 'express'
import { z } from 'zod'
import { prisma } from '../../../config/database'
import { requireRecentAdminKey } from '../../admin-permissions/guards'
import { success, error } from '../../../utils/response'
import { BAD_REQUEST, CognitiveServiceError } from '../cognitive.errors'
import { cognitiveSeeds } from '../generated/seeds'
import { resolveNativeTaxonomy } from '../library/native-taxonomy'
import { getCognitiveConstruct, getCognitiveDomain } from '../library/taxonomy'
import { reportMetaSchema } from '../schemas/report-meta'
import { getCognitiveRegistryEntry } from '../cognitive.registry'
import { isCognitiveNewAdmissionEnabled } from '../product-eligibility'
import { cognitiveInstallSelectionSchema, readCognitiveInstallCatalog, planCognitiveConfigInstall, installCognitiveConfigs, type CognitiveInstallRow } from './install'
import {
  listCognitiveDraftInstallCandidates, pendingCognitiveInstallCandidates, sameCognitiveInstallIdentity,
} from './admin-catalog'

/** Mounted under the existing authenticated SYSTEM_ADMIN permissions router.
 * Inputs select registered code-owned seeds; they never name files or commands. */
export const cognitiveIntakeAdminRouter: Router = Router()
cognitiveIntakeAdminRouter.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next() })
cognitiveIntakeAdminRouter.use('/reports',cognitiveReportReleaseRouter)

function registeredSelection(raw: unknown) {
  const selection = cognitiveInstallSelectionSchema.parse(raw)
  const candidates = listCognitiveDraftInstallCandidates()
  if (selection.items.some(item => !candidates.some(candidate => sameCognitiveInstallIdentity(candidate, item)))) {
    throw BAD_REQUEST('只能选择当前代码登记的推荐草稿精确版本；未登记或其他版本不能入库')
  }
  return selection
}

const handle = (work: (req: Request) => Promise<unknown>) => async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (!req.user) return error(res, '需要当前系统管理员身份', -1, 401)
    return success(res, await work(req))
  } catch (caught) {
    if (caught instanceof z.ZodError) return error(res, '请选择清单中的精确版本，不接受配置、路径、命令或代码字段', -1, 400)
    if (caught instanceof CognitiveServiceError) return error(res, caught.message, -1, caught.statusCode)
    if (caught instanceof Error && caught.message === 'ACTIVE_SYSTEM_ADMIN_REQUIRED') return error(res, '需要当前有效的系统管理员身份', -1, 403)
    return next(caught)
  }
}

function intakeRow(plan: CognitiveInstallRow, report: unknown, configName?: string) {
  const entry = getCognitiveRegistryEntry(plan.testType, plan.engineVersion, plan.scoringVersion)
  const mapping = resolveNativeTaxonomy(plan.testType, plan.engineVersion, plan.scoringVersion)
  const construct = mapping && getCognitiveConstruct(mapping.primary)
  const domain = mapping && getCognitiveDomain(mapping.primary.split('.')[0])
  const taxonomy = mapping && construct && domain ? {
    label: mapping.label,
    primaryPath: domain.label + ' → ' + construct.label,
    aliases: [...new Set([...mapping.aliases, ...construct.aliases])],
  } : undefined
  const selectedReport = reportMetaSchema.safeParse(report)
  return {
    testType: plan.testType, configVersion: plan.configVersion,
    engineVersion: plan.engineVersion, scoringVersion: plan.scoringVersion,
    taxonomy,
    name: configName ?? entry?.name ?? plan.testType,
    reportVersion: selectedReport.success ? selectedReport.data.reportVersion : entry?.reportDefinitionVersion ?? null,
    profiles: Object.values(entry?.profiles ?? {}).map(profile => {
      const exact = resolveNativeTaxonomy(plan.testType, plan.engineVersion, plan.scoringVersion, plan.configVersion, profile.profile)
      const classification = exact && exact !== mapping
        ? [exact.primary, ...exact.secondary].map(key => getCognitiveConstruct(key)!.label).join('、')
        : undefined
      return { key: profile.profile, estimatedMinutes: profile.estimatedMinutes, classification }
    }),
    reportMetrics: Object.values(entry?.metricDefinitions ?? {}).filter(metric => metric.role !== 'research_only').map(metric => metric.label),
    plan,
  }
}

cognitiveIntakeAdminRouter.get('/', handle(async req => {
  const enabled = isCognitiveNewAdmissionEnabled()
  // A paused module remains readable; do not invent a database lifecycle state.
  const rows: CognitiveInstallRow[] = enabled
    ? await readCognitiveInstallCatalog(prisma, req.user!.userId)
    : listCognitiveDraftInstallCandidates().map(item => ({ ...item, action: 'BLOCKED', reasons: ['认知模块当前暂停新入库；本次未读取已有配置状态'] }))
  const registered = rows.map(row => {
    const seed = cognitiveSeeds.find(item => sameCognitiveInstallIdentity(item, row))
    return intakeRow(row, seed?.config.report, seed?.name)
  })

  // Published seeds have no intake operation, but their installed versions need
  // the same Profile approval UI as configs published from draft seeds.
  const publishedSelectors = cognitiveSeeds.filter(seed => seed.status === 'PUBLISHED' && seed.testType !== 'fake'
    && getCognitiveRegistryEntry(seed.testType, seed.engineVersion, seed.scoringVersion)?.recommendedForCreate === true)
    .map(({ testType, configVersion, engineVersion, scoringVersion }) => ({ testType, configVersion, engineVersion, scoringVersion }))
  if (enabled && publishedSelectors.length) {
    const published = await prisma.cognitiveTestConfig.findMany({
      where: {
        status: 'PUBLISHED',
        OR: publishedSelectors,
        measurementRelease: { is: { status: 'PUBLISHED', family: 'COGNITIVE', layer: 'MEASUREMENT',
          scope: { path: ['kind'], equals: 'PLATFORM' } } },
      },
      select: { id: true, testType: true, configVersion: true, engineVersion: true, scoringVersion: true, config: true, name: true },
      orderBy: [{ testType: 'asc' }, { configVersion: 'asc' }],
    })
    for (const { id, config, name, ...candidate } of published) {
      const report = typeof config === 'object' && config && !Array.isArray(config) ? config.report : undefined
      registered.push(intakeRow({ ...candidate, configId: id, status: 'PUBLISHED', action: 'ALREADY_PRESENT', reasons: [] }, report, name))
    }
  }
  return {
    schemaVersion: 1,
    registered,
    pending: pendingCognitiveInstallCandidates.filter(candidate => !cognitiveSeeds.some(seed => seed.testType === candidate.testType)),
  }
}))

cognitiveIntakeAdminRouter.post('/preview', requireRecentAdminKey, handle(req =>
  planCognitiveConfigInstall(prisma, registeredSelection(req.body), req.user!.userId)))

cognitiveIntakeAdminRouter.post('/install', requireRecentAdminKey, handle(req =>
  installCognitiveConfigs(prisma, registeredSelection(req.body), req.user!.userId)))
