import { z } from 'zod'
import type { MathSupportEpisode, Prisma } from '@prisma/client'
import { prisma } from '../../config/database'
import { canonicalHash } from '../assessment-runtime/canonical'
import { loadCompositePublicationPlan, type CompositePublicationSlotV1 } from '../assessment-runtime/composite-publication-plan'
import { publicTemplatesForDatabase } from '../assessment-runtime/public-templates'
import { isActiveResearcher } from '../survey/authority'
import { getMathCoreType } from './core-identity'
import { getMathLearningType } from './learning-identity'
import { loadMathSupportClassContext, verifyMathSupportClassroomConsent } from './class-context.service'
import { MathSupportEpisodeError } from './episode.service'
import { readMathSupportScalePins } from './reuse-measurements'
import { readMathSupportFrozenEpisode } from './role-publication'
import { loadMathSupportRole, verifyMathSupportRoleConsent } from './role-assignment.service'
import {
  mathSupportResearchGrantSchema, mathSupportResearchSourceKey, type MathSupportResearchGrant,
  type MathSupportResearchProfile, type MathSupportResearchSource,
} from './research-export-contract'

export const researchExportDenied = () => new MathSupportEpisodeError(403, 'MATH_SUPPORT_EXPORT_RESEARCH_AUTHORIZATION_REQUIRED')
type Db = Prisma.TransactionClient

function configuredGrants() {
  try {
    const grants = z.array(mathSupportResearchGrantSchema).max(1000).parse(JSON.parse(process.env.MATH_SUPPORT_RESEARCH_EXPORT_GRANTS ?? '[]'))
    if (new Set(grants.map(grant => grant.grantId)).size !== grants.length) throw researchExportDenied()
    return grants
  } catch {
    throw researchExportDenied()
  }
}

export async function readCurrentResearchGrant(db: Db, grant: MathSupportResearchGrant) {
  if (Date.parse(grant.expiresAt) <= Date.now()) throw researchExportDenied()
  const project = await db.surveyProject.findFirst({ where: { id: grant.surveyProjectId, ownerUserId: grant.projectOwnerId,
    status: { in: ['ACTIVE', 'CLOSED'] }, firstPublishedAt: { not: null } },
  select: { id: true, ownerUserId: true, title: true } })
  if (!project || !await isActiveResearcher(project.ownerUserId, db)) throw researchExportDenied()
  return project
}

export async function authorizedMathSupportResearchExport(input: { episode: MathSupportEpisode; holderId: string;
  projectId: string; profile: MathSupportResearchProfile; sourceScope: readonly string[]; grantHash?: string; grantId?: string }) {
  if (!input.sourceScope.length) throw researchExportDenied()
  const { episode, holderId, projectId, profile } = input
  const now = Date.now()
  const grants = configuredGrants().filter(grant => grant.schoolId === episode.schoolId && grant.episodeId === episode.id
    && grant.holderId === holderId && grant.surveyProjectId === projectId && Date.parse(grant.expiresAt) > now
    && (grant.profile === profile || (profile === 'AUTHORIZED_SCORES' && grant.profile === 'AUTHORIZED_RAW'))
    && (!input.grantId || input.grantId === grant.grantId) && (!input.grantHash || input.grantHash === canonicalHash(grant)))
  for (const grant of grants) {
    const byKey = new Map(grant.sources.map(source => [mathSupportResearchSourceKey(source), source]))
    const requested = input.sourceScope.map(key => byKey.get(key))
    if (!requested.every(source => source !== undefined)) continue
    await readCurrentResearchGrant(prisma, grant)
    return { grant, grantHash: canonicalHash(grant), sources: requested }
  }
  throw researchExportDenied()
}

export function listEpisodeResearchGrants(episode: MathSupportEpisode) {
  return configuredGrants().filter(grant => grant.episodeId === episode.id && grant.schoolId === episode.schoolId
    && Date.parse(grant.expiresAt) > Date.now())
}

function matchesCeiling(slot: CompositePublicationSlotV1, profile: MathSupportResearchProfile) {
  if (slot.unitType === 'SCALE') {
    if (slot.mathSupportScale) return true
    const caps = slot.mathSupportReuse?.research
    return profile === 'AUTHORIZED_RAW' ? caps?.rawAnswers === true : Boolean(caps?.numericScores && caps.resultQualityDetails)
  }
  if (slot.unitType === 'SITUATIONAL') return Boolean(slot.mathSupportSituation)
  if (slot.unitType === 'FORM_SECTION') return profile === 'AUTHORIZED_RAW'
  // Exact existing cognitive sources must have an independent raw/score release for research.
  if (slot.mathSupportReusedCognitive) return false
  return Boolean(getMathCoreType(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion)
    || getMathLearningType(slot.testType, slot.sessionSnapshot.engineVersion, slot.sessionSnapshot.scoringVersion))
}

export async function loadMathSupportResearchSource(db: Db, episode: MathSupportEpisode,
  source: MathSupportResearchSource, profile: MathSupportResearchProfile) {
  const [link, classroom, attempt, final] = await Promise.all([
    db.mathSupportRoleLink.findUnique({ where: { attemptId: source.attemptId } }),
    episode.classContextId ? db.mathSupportClassContext.findUnique({ where: { id: episode.classContextId } }) : null,
    db.compositeAssessmentAttempt.findUnique({ where: { id: source.attemptId }, select: {
      id: true, userId: true, subjectUserId: true, consentId: true, compositeAssessmentId: true,
      status: true, publicationHash: true, attemptEpoch: true,
    } }),
    db.compositeAttemptFinal.findUnique({ where: { attemptId_attemptEpoch: {
      attemptId: source.attemptId, attemptEpoch: source.epoch,
    } }, select: {
      attemptId: true, attemptEpoch: true, organizationId: true, publicationHash: true, factsHash: true, completedAt: true, payloadHash: true,
    } }),
  ])
  if (!attempt?.consentId || !attempt.userId || attempt.status !== 'COMPLETED' || attempt.attemptEpoch !== source.epoch
    || final?.organizationId !== episode.schoolId || final.factsHash !== source.factsHash
    || final.publicationHash !== attempt.publicationHash) throw researchExportDenied()

  const user = await db.user.findUnique({ where: { id: attempt.userId }, select: {
    accountDomain: true, role: true, platformRole: true,
  } })
  if (user?.accountDomain !== 'SCHOOL') throw researchExportDenied()
  const actor = { userId: attempt.userId, accountDomain: 'SCHOOL' as const, role: user.role, platformRole: user.platformRole }
  let binding
  let role: string
  let subjectId: string
  let retentionDays: number

  try {
    if (link?.episodeId === episode.id && link.status === 'FINAL' && link.respondentId === attempt.userId
      && link.sourceHash === final.factsHash && link.sourceFinalEpoch === source.epoch
      && link.publicationHash === attempt.publicationHash && link.compositeId === attempt.compositeAssessmentId
      && attempt.subjectUserId === episode.subjectStudentId) {
      const loaded = await loadMathSupportRole(db, { id: link.id, actor })
      await verifyMathSupportRoleConsent(db, episode, loaded.link, attempt.consentId)
      role = loaded.link.role
      subjectId = episode.subjectStudentId
      retentionDays = loaded.snapshot.retentionPolicy.retentionDays
      const purpose = z.enum(['STUDENT', 'PARENT', 'TEACHER_OBSERVER']).parse(role)
      binding = loaded.snapshot.materialBindings[purpose].find(item => item.slotKey === source.slotKey)
    } else if (classroom?.attemptId === attempt.id && classroom.schoolId === episode.schoolId && classroom.classId === episode.classId
      && classroom.periodId === episode.periodId && classroom.status === 'FINAL' && classroom.teacherId === attempt.userId
      && attempt.subjectUserId === classroom.teacherId && classroom.sourceFinalEpoch === source.epoch && classroom.sourceHash === final.factsHash
      && classroom.publicationHash === attempt.publicationHash && classroom.compositeId === attempt.compositeAssessmentId) {
      const loaded = await loadMathSupportClassContext(db, { id: classroom.id, actor })
      await verifyMathSupportClassroomConsent(db, classroom, loaded.snapshot, attempt.consentId)
      role = 'TEACHER_CLASS'
      subjectId = classroom.teacherId
      retentionDays = loaded.snapshot.retentionPolicy.retentionDays
      binding = loaded.snapshot.bindings.find(item => item.slotKey === source.slotKey)
    } else {
      throw researchExportDenied()
    }
  } catch (error) {
    if (error instanceof MathSupportEpisodeError) throw researchExportDenied()
    throw error
  }

  const expiresAt = new Date(final.completedAt.getTime() + retentionDays * 86_400_000)
  if (expiresAt <= new Date() || !binding) throw researchExportDenied()
  const plan = await loadCompositePublicationPlan(final.publicationHash, publicTemplatesForDatabase(db))
  const slot = plan.slots.find(row => row.slotKey === source.slotKey)
  if (!slot || plan.compositeId !== attempt.compositeAssessmentId || slot.definitionHash !== source.definitionHash
    || !matchesCeiling(slot, profile)) throw researchExportDenied()
  if (slot.unitType === 'SCALE' && slot.mathSupportReuse) {
    const frozen = readMathSupportFrozenEpisode(episode)
    const pin = frozen.reuseScalePins?.[source.slotKey]
    if (!pin) throw researchExportDenied()
    const live = await readMathSupportScalePins(db, { schoolId: episode.schoolId, holderId: episode.responsibleActorId,
      pins: { [source.slotKey]: pin }, slots: frozen.definition.roles.STUDENT }, { lock: false, withMaterials: false })
    if (!live.valid) throw researchExportDenied()
  }
  return { final, role, subjectId, respondentId: attempt.userId, respondentRole: actor.role, binding, slot, plan, expiresAt }
}
