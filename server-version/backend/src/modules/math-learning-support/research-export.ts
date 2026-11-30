import type { MathSupportEpisode } from '@prisma/client'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { canonicalHash } from '../assessment-runtime/canonical'
import { MathSupportEpisodeError } from './episode.service'
import {
  mathSupportResearchExportOptionsSchema, type MathSupportExportOptions, type MathSupportResearchExportOptions,
} from './export-contract'
import {
  authorizedMathSupportResearchExport, listEpisodeResearchGrants, loadMathSupportResearchSource, readCurrentResearchGrant, researchExportDenied,
} from './research-export-authority'
import { verifyMathSupportResearchConsent } from './research-export-consent'
import { mathSupportResearchSourceKey, type MathSupportResearchProfile } from './research-export-contract'
import { requireMathSupportExportAuthority, revalidateMathSupportExportActor } from './status-export'

type Selection = { projectId: string; profile: MathSupportResearchProfile; sourceScope: readonly string[]; grantHash?: string; grantId?: string }

async function researchScopeFor(episode: MathSupportEpisode, holderId: string, input: Selection) {
  if (!episode.snapshotHash || !['REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)
    || !/^[a-f0-9]{64}$/i.test(process.env.DATA_PSEUDONYM_KEY ?? '')) throw researchExportDenied()
  const { grant, grantHash, sources } = await authorizedMathSupportResearchExport({ ...input, episode, holderId })
  const documents = []
  for (const scope of sources) {
    const source = await loadMathSupportResearchSource(prisma, episode, scope, input.profile)
    const approvalIds = await verifyMathSupportResearchConsent(prisma, { grant, scope, episode, profile: input.profile, source })
    documents.push({ scope, source, approvalIds })
  }
  return { grantId: grant.grantId, grantHash, documents, consentScopeHash: canonicalHash(documents.map(({ scope, approvalIds }) => ({ scope, approvalIds }))) }
}

export async function materializeMathSupportResearchExport(input: {
  actor: AuthenticatedPrincipal; episodeId: string; revision: number; profile: MathSupportResearchProfile;
  projectId: string; sourceScope: string[]; grantId?: string;
}) {
  const { actor, episodeId, revision, profile, projectId } = input
  const sourceScope = [...input.sourceScope].sort()
  const episode = await requireMathSupportExportAuthority(actor, episodeId)
  if (episode.revision !== revision) throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
  const scope = await researchScopeFor(episode, actor.userId, { projectId, profile, sourceScope, grantId: input.grantId })
  return mathSupportResearchExportOptionsSchema.parse({
    schemaVersion: 1, profile, projectId, sourceScope, grantId: scope.grantId, grantHash: scope.grantHash, consentScopeHash: scope.consentScopeHash,
    actorId: actor.userId, episodeId, schoolId: episode.schoolId, revision, snapshotHash: episode.snapshotHash,
    status: episode.status, band: episode.band, form: episode.form, kitVersion: episode.kitVersion, createdAt: new Date().toISOString(),
  })
}

export async function revalidateMathSupportExport(options: MathSupportExportOptions, version: number, role: string) {
  const { actor, episode } = await revalidateMathSupportExportActor(options, version, role)
  if (options.profile !== 'STATUS_ONLY') await loadMathSupportExportDocuments(options, episode)
  return { userId: actor.userId, role: actor.role }
}

export async function loadMathSupportExportDocuments(options: MathSupportResearchExportOptions, episode?: MathSupportEpisode) {
  const current = episode ?? await prisma.mathSupportEpisode.findUnique({ where: { id: options.episodeId } })
  if (!current || current.schoolId !== options.schoolId || current.snapshotHash !== options.snapshotHash) throw researchExportDenied()
  const scope = await researchScopeFor(current, options.actorId, options)
  if (scope.grantHash !== options.grantHash || scope.consentScopeHash !== options.consentScopeHash) throw researchExportDenied()
  return scope.documents
}

export async function listMathSupportResearchExportOptions(actor: AuthenticatedPrincipal, episodeId: string) {
  const episode = await requireMathSupportExportAuthority(actor, episodeId)
  const options: Array<{ projectId: string; projectTitle: string; profile: MathSupportResearchProfile;
    grantId: string; sources: Array<{ scope: string; title: string }> }> = []
  if (!episode.snapshotHash || !['REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)
    || !/^[a-f0-9]{64}$/i.test(process.env.DATA_PSEUDONYM_KEY ?? '')) return { options }
  for (const grant of listEpisodeResearchGrants(episode)) {
    if (grant.holderId !== actor.userId) continue
    let project
    try {
      project = await readCurrentResearchGrant(prisma, grant)
    } catch (error) {
      if (error instanceof MathSupportEpisodeError && error.statusCode === 403) continue
      throw error
    }
    const profiles = grant.profile === 'AUTHORIZED_RAW' ? ['AUTHORIZED_SCORES', 'AUTHORIZED_RAW'] as const : ['AUTHORIZED_SCORES'] as const
    for (const profile of profiles) {
      const sources = []
      for (const scope of grant.sources) {
        try {
          const source = await loadMathSupportResearchSource(prisma, episode, scope, profile)
          await verifyMathSupportResearchConsent(prisma, { grant, scope, episode, profile, source })
          sources.push({ scope: mathSupportResearchSourceKey(scope), title: source.slot.title })
        } catch (error) {
          if (!(error instanceof MathSupportEpisodeError) || error.statusCode !== 403) throw error
        }
      }
      if (sources.length) options.push({ projectId: project.id, projectTitle: project.title, grantId: grant.grantId, profile, sources })
    }
  }
  return { options }
}
