import { randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import { config } from '../../config'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { validateStorageKey } from '../../services/exportArtifactService'
import { canonicalHash } from '../assessment-runtime/canonical'
import { appendAudit, executeCommand } from '../organization/service'
import { MathSupportEpisodeError } from './episode.service'
import {
  mathSupportExportProvenanceSchema, mathSupportExportOptionsSchema, type mathSupportExportRequestSchema,
} from './export-contract'
import { materializeMathSupportStatusExport } from './status-export'
import { materializeMathSupportResearchExport, revalidateMathSupportExport } from './research-export'
import { researchExportDenied } from './research-export-authority'

const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_EXPORT_UNAVAILABLE')
const conflict = () => new MathSupportEpisodeError(409, 'MATH_SUPPORT_EXPORT_REQUEST_CONFLICT')
const tokenType = 'math-support-export-download'
const signedForSeconds = 300

type Request = z.output<typeof mathSupportExportRequestSchema>
const actorRole = z.enum(['ADMIN', 'TEACHER'])

export async function requestMathSupportExport(input: {
  actor: AuthenticatedPrincipal; episodeId: string; commandKey: string; revision: number; request: Request
}) {
  const { actor, episodeId, commandKey, revision, request } = input
  if (request.profile !== 'STATUS_ONLY' && !request.projectId) throw researchExportDenied()
  const role = actorRole.safeParse(actor.role)
  if (!role.success) throw unavailable()
  const previous = await prisma.exportBatch.findUnique({ where: { createdBy_requestKey: { createdBy: actor.userId, requestKey: commandKey } } })
  const options = previous ? mathSupportExportOptionsSchema.safeParse((previous.options as Record<string, unknown>).mathSupport)
    : { success: true as const, data: request.profile === 'STATUS_ONLY'
      ? await materializeMathSupportStatusExport(actor, episodeId, revision, request.sourceScope)
      : await materializeMathSupportResearchExport({ actor, episodeId, revision, profile: request.profile,
        projectId: request.projectId!, grantId: request.grantId, sourceScope: request.sourceScope }) }
  if (!options.success || options.data.profile !== request.profile || options.data.episodeId !== episodeId || options.data.revision !== revision
    || (options.data.profile !== 'STATUS_ONLY' && (options.data.projectId !== request.projectId || (request.grantId && options.data.grantId !== request.grantId)))
    || canonicalHash(options.data.sourceScope) !== canonicalHash([...request.sourceScope].sort())
    || (previous && previous.resourceType !== 'MATH_SUPPORT')) throw conflict()
  await revalidateMathSupportExport(options.data, actor.tokenVersion, role.data)
  const { enqueueExportJob } = await import('../../services/exportJobService')
  const job = await enqueueExportJob({ resourceType: 'MATH_SUPPORT', resourceId: episodeId, createdBy: actor.userId,
    anonymized: true, format: 'zip', options: { anonymize: true, creatorRole: role.data, mathSupport: options.data },
    recordCount: 1, authorityTokenVersion: actor.tokenVersion, requestKey: commandKey,
  })
  await executeCommand({ organizationId: options.data.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_EXPORT_REQUESTED', jobId: job.batchId, profile: request.profile, sourceScope: options.data.sourceScope, revision, projectId: request.projectId ?? null },
    work: async (tx, domainEventId) => {
      await appendAudit(tx, { organizationId: options.data.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_EXPORT_REQUESTED', targetType: 'MATH_SUPPORT_EPISODE', targetId: episodeId,
        payload: { jobId: job.batchId, profile: request.profile, revision, sourceScope: options.data.sourceScope, projectId: request.projectId ?? null },
      })
      return { jobId: job.batchId }
    },
  })
  return { jobId: job.batchId, status: job.status }
}

const tokenClaims = z.object({
  tokenType: z.literal(tokenType), userId: z.string().guid(), artifactId: z.string().guid(), tokenVersion: z.number().int().nonnegative(),
  exp: z.number().int().positive(),
})
const issueDownloadToken = (actor: AuthenticatedPrincipal, artifactId: string) => jwt.sign({
  tokenType, userId: actor.userId, artifactId, tokenVersion: actor.tokenVersion,
}, config.jwtSecret, { algorithm: 'HS256', expiresIn: signedForSeconds })

function verifyDownloadToken(token: string, actor: AuthenticatedPrincipal, artifactId: string) {
  if (token.length > 2048) throw unavailable()
  try {
    const claims = tokenClaims.parse(jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] }))
    if (claims.userId === actor.userId && claims.artifactId === artifactId && claims.tokenVersion === actor.tokenVersion) return
  } catch {
    throw unavailable()
  }
  throw unavailable()
}

async function ownExportJob(actor: AuthenticatedPrincipal, jobId: string) {
  const job = await prisma.exportBatch.findUnique({ where: { id: jobId } })
  if (!job || job.resourceType !== 'MATH_SUPPORT' || job.createdBy !== actor.userId || !job.anonymized || job.expiresAt <= new Date())
    throw unavailable()
  const raw = job.options as Record<string, unknown>
  const options = mathSupportExportOptionsSchema.parse(raw.mathSupport)
  if (options.actorId !== actor.userId || options.episodeId !== job.resourceId || raw.authorityTokenVersion !== actor.tokenVersion
    || raw.creatorRole !== actor.role) throw unavailable()
  await revalidateMathSupportExport(options, actor.tokenVersion, actor.role)
  return { job, options }
}

export async function readMathSupportExportJob(actor: AuthenticatedPrincipal, episodeId: string, jobId: string) {
  const { job, options } = await ownExportJob(actor, jobId)
  if (options.episodeId !== episodeId) throw unavailable()
  const { ensureExportBatchEnqueued, exportArtifactUrl } = await import('../../services/exportJobService')
  if (job.status === 'PROCESSING') {
    // The durable worker reconciliation retries when the queue is temporarily unreachable.
    void ensureExportBatchEnqueued(jobId).catch(() => undefined)
  }
  const artifact = job.status === 'READY' ? await prisma.exportArtifact.findFirst({
    where: { batchId: jobId, resourceType: 'MATH_SUPPORT', resourceId: episodeId, createdBy: actor.userId,
      format: 'zip', anonymized: true, status: 'READY', expiresAt: { gt: new Date() } },
  }) : null
  return {
    jobId, status: job.status, profile: options.profile, capturedAt: options.createdAt,
    ...(artifact ? { download: { token: issueDownloadToken(actor, artifact.id),
      path: exportArtifactUrl('MATH_SUPPORT', episodeId, artifact.id), validForSeconds: signedForSeconds } } : {}),
  }
}

export async function resolveMathSupportExportDownload(actor: AuthenticatedPrincipal, artifactId: string, token: string) {
  verifyDownloadToken(token, actor, artifactId)
  const artifact = await prisma.exportArtifact.findUnique({ where: { id: artifactId } })
  if (!artifact?.batchId || artifact.resourceType !== 'MATH_SUPPORT' || artifact.format !== 'zip'
    || artifact.status !== 'READY' || !artifact.anonymized || artifact.createdBy !== actor.userId || artifact.expiresAt <= new Date()) throw unavailable()
  const { job, options } = await ownExportJob(actor, artifact.batchId)
  const provenance = mathSupportExportProvenanceSchema.parse(artifact.provenance)
  if (job.status !== 'READY' || artifact.resourceId !== options.episodeId || provenance.creatorRole !== actor.role
    || canonicalHash(provenance.mathSupport) !== canonicalHash(options)) throw unavailable()
  const filePath = validateStorageKey(artifact.storageKey)
  const exists = await fs.stat(filePath).then(stat => stat.isFile()).catch(() => false)
  if (!exists) throw unavailable()
  await appendAudit(prisma, { organizationId: options.schoolId, actorUserId: actor.userId, domainEventId: randomUUID(),
    action: 'MATH_SUPPORT_EXPORT_DOWNLOADED', targetType: 'MATH_SUPPORT_EPISODE', targetId: options.episodeId,
    payload: { jobId: job.id, artifactId, profile: options.profile },
  })
  return { filePath, filename: 'math-support-' + options.episodeId.slice(0, 8) + '.zip' }
}
