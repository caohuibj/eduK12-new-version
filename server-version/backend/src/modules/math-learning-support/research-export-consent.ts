import type { MathSupportEpisode, Prisma } from '@prisma/client'
import type { z } from 'zod'
import { prisma } from '../../config/database'
import type { AuthenticatedPrincipal } from '../../types'
import { createAttemptConsent } from '../assessment-identity/identity'
import { canonicalHash } from '../assessment-runtime/canonical'
import { appendAudit, executeCommand } from '../organization/service'
import { MathSupportEpisodeError } from './episode.service'
import { assertStudentEnrollment, authorizeMathSupportGuardianSharing, verifyGuardianConsent } from './role-assignment.service'
import {
  listEpisodeResearchGrants, loadMathSupportResearchSource, readCurrentResearchGrant, researchExportDenied,
} from './research-export-authority'
import {
  mathSupportResearchSourceKey, type MathSupportResearchGrant,
  type MathSupportResearchProfile, type MathSupportResearchSource,
} from './research-export-contract'
import type { mathSupportResearchConsentSchema } from './research-export-contract'

type Db = Prisma.TransactionClient
type Actor = Pick<AuthenticatedPrincipal, 'userId' | 'accountDomain' | 'platformRole' | 'role'>
type Request = z.output<typeof mathSupportResearchConsentSchema>
type Permission = Request['permission']
type CheckedSource = Awaited<ReturnType<typeof loadMathSupportResearchSource>>
const consentVersion = 'math-support-research-export-v1'
const unavailable = () => new MathSupportEpisodeError(404, 'MATH_SUPPORT_RESEARCH_CONSENT_UNAVAILABLE')

function isUnavailable(error: unknown) {
  return error instanceof MathSupportEpisodeError && [403, 404, 409].includes(error.statusCode)
}

function scopedNotice(grant: MathSupportResearchGrant, source: MathSupportResearchSource,
  profile: MathSupportResearchProfile, permission: Permission, toolTitle: string) {
  const disclosure = profile === 'AUTHORIZED_RAW'
    ? '向这个获准项目提供编码的题项作答、适用的任务事件及获准的量化结果。'
    : '向这个获准项目提供编码的量化结果、版本和有效作答范围。'
  const key = canonicalHash({ consentVersion, grantHash: canonicalHash(grant), source, profile, permission })
  return { profile, permission, sourceScope: mathSupportResearchSourceKey(source), grantId: grant.grantId,
    disclosure, disclosureHash: canonicalHash({ key, toolTitle, disclosure }),
    purpose: 'math-support:research-export:' + key, visibilityScope: 'math-support:' + grant.schoolId + ':' + key,
  }
}

type Notice = ReturnType<typeof scopedNotice>
function currentConsent(notice: Notice, subjectId: string): Prisma.AssessmentAttemptConsentWhereInput {
  return {
    consentVersion, subjectUserId: subjectId, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
    acceptedAt: { lte: new Date() }, revokedAt: null, supersedingConsent: null,
    OR: [{ priorConsentId: null }, { priorConsent: { revokedAt: null } }],
  }
}

async function permissionsFor(db: Db, actor: Actor, episode: MathSupportEpisode, source: CheckedSource) {
  const permissions: Permission[] = []
  if (actor.userId === source.respondentId && actor.role === source.respondentRole) permissions.push('RESPONDENT')
  if (source.role === 'TEACHER_CLASS') return permissions
  if (actor.role === 'STUDENT' && actor.userId === episode.subjectStudentId && source.role !== 'STUDENT') {
    await assertStudentEnrollment(db, episode)
    permissions.push('STUDENT')
  }
  if (actor.role === 'PARENT') {
    try {
      await authorizeMathSupportGuardianSharing(db, actor, episode)
      permissions.push('GUARDIAN')
    } catch (error) {
      if (!isUnavailable(error)) throw error
    }
  }
  return permissions
}

async function researchCase(db: Db, actor: Actor, episodeId: string) {
  if (actor.accountDomain !== 'SCHOOL' || !['STUDENT', 'PARENT', 'TEACHER', 'ADMIN'].includes(actor.role)) throw unavailable()
  const episode = await db.mathSupportEpisode.findUnique({ where: { id: episodeId } })
  if (!episode?.snapshotHash || !['REPORT_READY', 'FOLLOW_UP', 'CLOSED'].includes(episode.status)) throw unavailable()
  return episode
}

type Option = {
  notice: Notice; source: CheckedSource; toolTitle: string; projectTitle: string; expiresAt: string
}

async function findOptions(db: Db, actor: Actor, episode: MathSupportEpisode, requested?: Request) {
  const options: Option[] = []
  for (const grant of listEpisodeResearchGrants(episode)) {
    if (requested && grant.grantId !== requested.grantId) continue
    try {
      const project = await readCurrentResearchGrant(db, grant)
      for (const source of grant.sources) {
        if (requested && requested.sourceScope !== mathSupportResearchSourceKey(source)) continue
        const profiles = grant.profile === 'AUTHORIZED_RAW' ? ['AUTHORIZED_SCORES', 'AUTHORIZED_RAW'] as const : ['AUTHORIZED_SCORES'] as const
        for (const profile of profiles) {
          if (requested && requested.profile !== profile) continue
          let checked: CheckedSource
          try {
            checked = await loadMathSupportResearchSource(db, episode, source, profile)
          } catch (error) {
            if (isUnavailable(error)) continue
            throw error
          }
          const toolTitle = checked.slot.title
          for (const permission of await permissionsFor(db, actor, episode, checked)) {
            if (!requested || requested.permission === permission)
              options.push({ notice: scopedNotice(grant, source, profile, permission, toolTitle), source: checked,
                toolTitle, projectTitle: project.title, expiresAt: new Date(Math.min(Date.parse(grant.expiresAt), checked.expiresAt.getTime())).toISOString() })
          }
        }
      }
    } catch (error) {
      if (!isUnavailable(error)) throw error
    }
  }
  return options
}

export async function listMathSupportResearchConsent(actor: Actor, episodeId: string) {
  const episode = await researchCase(prisma, actor, episodeId)
  const options = await findOptions(prisma, actor, episode)
  if (!options.length) throw unavailable()
  return { options: await Promise.all(options.map(async ({ source, notice, toolTitle, projectTitle, expiresAt }) => ({
    grantId: notice.grantId, sourceScope: notice.sourceScope, profile: notice.profile, permission: notice.permission,
    disclosure: notice.disclosure, disclosureHash: notice.disclosureHash, toolTitle, projectTitle, expiresAt,
    allowed: Boolean(await prisma.assessmentAttemptConsent.findFirst({
      where: { ...currentConsent(notice, source.subjectId), respondentUserId: actor.userId }, select: { id: true },
    })),
  }))) }
}

export async function updateMathSupportResearchConsent(input: {
  actor: Actor; episodeId: string; commandKey: string; request: Request
}) {
  const { actor, episodeId, commandKey, request } = input
  const episode = await researchCase(prisma, actor, episodeId)
  const choices = await findOptions(prisma, actor, episode, request)
  if (choices.length !== 1) throw unavailable()
  return executeCommand({ organizationId: episode.schoolId, meta: { actorUserId: actor.userId, commandKey }, serializeReceipt: true,
    payload: { operation: 'MATH_SUPPORT_RESEARCH_CONSENT_CHANGED', episodeId, request },
    work: async (tx, domainEventId) => {
      await tx.$queryRaw`SELECT id FROM math_support_episodes WHERE id = ${episodeId} FOR UPDATE`
      const currentEpisode = await researchCase(tx, actor, episodeId)
      const [choice] = await findOptions(tx, actor, currentEpisode, request)
      if (!choice) throw unavailable()
      const { source, notice } = choice
      if (notice.disclosureHash !== request.disclosureHash)
        throw new MathSupportEpisodeError(409, 'MATH_SUPPORT_REVISION_CONFLICT')
      const where = { ...currentConsent(notice, source.subjectId), respondentUserId: actor.userId }
      const active = await tx.assessmentAttemptConsent.findFirst({ where, select: { id: true } })
      if (Boolean(active) === request.allowed) return { allowed: request.allowed }
      if (request.allowed) {
        const respondentType = request.permission === 'GUARDIAN' ? 'PARENT' : actor.role === 'TEACHER' || actor.role === 'ADMIN'
          ? 'TEACHER' : actor.role === 'PARENT' ? 'PARENT' : 'SELF'
        const consent = createAttemptConsent({ consentVersion, subjectUserId: source.subjectId, respondentUserId: actor.userId,
          respondentType, purpose: notice.purpose, visibilityScope: notice.visibilityScope })
        await tx.assessmentAttemptConsent.create({ data: {
          id: consent.consentId, subjectUserId: source.subjectId, respondentUserId: actor.userId, respondentType,
          consentVersion, consentHash: consent.consentHash, purpose: notice.purpose, visibilityScope: notice.visibilityScope,
          acceptedAt: new Date(consent.acceptedAt!), shareTargetsJson: [request.permission],
        } })
      } else {
        await tx.assessmentAttemptConsent.updateMany({ where, data: { revokedAt: new Date() } })
      }
      await appendAudit(tx, { organizationId: currentEpisode.schoolId, actorUserId: actor.userId, domainEventId,
        action: 'MATH_SUPPORT_RESEARCH_CONSENT_CHANGED', targetType: 'MATH_SUPPORT_EPISODE', targetId: currentEpisode.id,
        payload: { grantId: request.grantId, profile: request.profile, permission: request.permission, allowed: request.allowed },
      })
      return { allowed: request.allowed }
    },
  })
}

export async function verifyMathSupportResearchConsent(db: Db, input: {
  grant: MathSupportResearchGrant; scope: MathSupportResearchSource; episode: MathSupportEpisode;
  profile: MathSupportResearchProfile; source: CheckedSource
}) {
  const { grant, scope, episode, profile, source } = input
  const permits = async (permission: Permission, respondentUserId?: string) => {
    const notice = scopedNotice(grant, scope, profile, permission, source.slot.title)
    const rows = await db.assessmentAttemptConsent.findMany({ where: { ...currentConsent(notice, source.subjectId),
      ...(respondentUserId ? { respondentUserId } : {}),
    }, select: { id: true, respondentUserId: true, shareTargetsJson: true } })
    return rows.filter(row => Array.isArray(row.shareTargetsJson) && row.shareTargetsJson.includes(permission))
  }
  const respondents = await permits('RESPONDENT', source.respondentId)
  if (!respondents.length) throw researchExportDenied()
  if (source.role === 'TEACHER_CLASS') return respondents.map(row => row.id).sort()
  const students = source.role === 'STUDENT' ? [] : await permits('STUDENT', episode.subjectStudentId)
  if (source.role !== 'STUDENT' && !students.length) throw researchExportDenied()
  const guardians = await permits('GUARDIAN')
  const eligible = []
  for (const row of guardians) {
    if (!row.respondentUserId) continue
    try {
      await verifyGuardianConsent(db, episode, false, [row.respondentUserId])
      eligible.push(row)
    } catch (error) {
      if (!isUnavailable(error)) throw error
    }
  }
  if (!eligible.length) throw researchExportDenied()
  return [...respondents, ...students, ...eligible].map(row => row.id).sort()
}
