import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import reportRules from './materials/report_rules.json'
import { mathSupportLifecycleCapabilities } from './episode-lifecycle.service'
import { assertEditor, MathSupportEpisodeError } from './episode.service'
import { readMathSupportFrozenEpisode } from './role-publication'

const denied = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_REPORT_UNAVAILABLE')
export async function readMathSupportAdminStatus(actor: AuthenticatedPrincipal, episodeId: string, revision?: number) {
  if (actor.accountDomain !== 'SCHOOL' || (actor.role !== 'ADMIN' && actor.role !== 'TEACHER')) throw denied()
  const episode = await prisma.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode || (revision !== undefined && revision !== episode.revision)) throw denied()
  const access = await assertEditor(prisma, actor, episode)
  if ((access.orgRole !== 'ORG_ADMIN' && episode.responsibleActorId !== actor.userId)
    || access.explicitDenies.some(flag => ['EDUCATION_ACCESS', 'HUISCHOOL_ACCESS', 'REPORT_READ'].includes(flag))) throw denied()

  const frozen = episode.snapshotHash ? readMathSupportFrozenEpisode(episode) : null
  const [roles, classroom] = await Promise.all([
    prisma.mathSupportRoleLink.findMany({
      where: { episodeId }, select: { role: true, status: true, coverage: true },
      orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
    }),
    episode.classContextId ? prisma.mathSupportClassContext.findUnique({
      where: { id: episode.classContextId }, select: { status: true, coverage: true },
    }) : null,
  ])
  const assignments = [...roles, ...(classroom ? [{ role: 'TEACHER_CLASS', ...classroom }] : [])]
  return {
    status: 'READY' as const, generatedAt: episode.updatedAt.toISOString(),
    report: {
      reportKey: reportRules.reportIdentity.key, reportVersion: reportRules.reportIdentity.version,
      revision: episode.revision, audience: 'ADMIN_STATUS', title: '数学学习支持实施进度',
      cards: [{ type: 'scope', text: frozen?.definition.coverageIncomplete ? '本次计划有部分材料未施测。' : '按实际分配查看各角色进度。', sourceRefIndices: [] }],
      primaryActionIds: [], sourceRefs: [],
      delivery: {
        episodeStatus: episode.status, band: episode.band, materialForm: episode.form, kitVersion: episode.kitVersion,
        periodLabel: frozen?.period.label ?? null, coverageIncomplete: frozen?.definition.coverageIncomplete ?? null,
        assignments, ...mathSupportLifecycleCapabilities(episode.status), statusExportAllowed: access.capabilities.includes('REPORT_EXPORT')
          && !access.explicitDenies.includes('REPORT_EXPORT') && episode.status !== 'CANCELLED',
        materialPlan: frozen ? Object.fromEntries(Object.entries(frozen.materialBindings).map(([role, bindings]) =>
          [role, bindings.map(binding => ({ slotKey: binding.slotKey, materialBand: binding.materialBand, state: binding.admission }))])) : null,
      },
    },
  }
}
