import { PrismaClient, type Prisma } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createAttemptConsent } from '../../modules/assessment-identity/identity'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { buildCompositePublicationPlan, type CompositePublicationSlotV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import { startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { developmentReportIdentity } from '../../modules/student-development/reports/report-content'
import { selectStudentDevelopmentPlan, studentDevelopmentManifestHash } from '../../modules/student-development/plans'
import { assertDevelopmentConsents, assertDevelopmentProfessionalDetail,
  guardDevelopmentAnnualUse } from '../../modules/student-development/admission'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('student development policy in PostgreSQL', () => {
  const ids = {
    subject: randomUUID(), parent: randomUUID(), professional: randomUUID(), admin: randomUUID(),
    organization: randomUUID(), otherSchool: randomUUID(), course: randomUUID(), membership: randomUUID(), studentMembership: randomUUID(),
    episodeA: randomUUID(), episodeB: randomUUID(), relationship: randomUUID(), persona: randomUUID(), capability: randomUUID(),
  }
  const scope = { organizationId: ids.organization, subjectId: ids.subject, episodeId: ids.episodeA }
  const policy = { ...scope, consentVersion: '1.0.0', disclosureHash: 'd'.repeat(64), purpose: 'UNIVERSAL_MENTAL_HEALTH' } as const
  const consent = (respondentType: 'SELF' | 'PARENT') => createAttemptConsent({
    respondentType, subjectUserId: ids.subject,
    respondentUserId: respondentType === 'SELF' ? ids.subject : ids.parent,
    consentVersion: policy.consentVersion,
    purpose: `student-development:${policy.purpose}:${scope.episodeId}`,
    visibilityScope: `student-development:${scope.organizationId}:${policy.disclosureHash}`,
  })
  const student = consent('SELF')
  const guardian = consent('PARENT')
  const authorization = { ...policy, studentConsentId: student.consentId, guardianConsentId: guardian.consentId }
  let db: PrismaClient

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    const users: Prisma.UserCreateManyInput[] = [
      { id: ids.subject, passwordHash: 'unused-synthetic', username: 's0-student-' + ids.subject, role: 'STUDENT', accountDomain: 'SCHOOL' },
      { id: ids.parent, passwordHash: 'unused-synthetic', username: 's0-parent-' + ids.parent, role: 'PARENT', accountDomain: 'SCHOOL' },
      { id: ids.professional, passwordHash: 'unused-synthetic', username: 's0-professional-' + ids.professional, role: 'TEACHER', accountDomain: 'SCHOOL' },
      { id: ids.admin, passwordHash: 'unused-synthetic', username: 's0-admin-' + ids.admin, role: 'ADMIN', platformRole: 'SYSTEM_ADMIN' },
    ]
    await db.user.createMany({ data: users })
    await db.organization.createMany({ data: [ids.organization, ids.otherSchool].map(id => ({
      id, name: 'S0 synthetic school', productDomain: 'SCHOOL', createdByUserId: ids.admin,
    })) })
    await db.course.create({ data: { id: ids.course, title: 'S0 synthetic course', creatorId: ids.professional,
      organizationId: ids.organization, courseType: 'CAMPUS_ACTIVITY', isRecruiting: false, courseCode: 'S0-' + ids.course } })
    await db.assessmentEpisode.createMany({ data: [ids.episodeA, ids.episodeB].map(id => ({
      id, courseId: ids.course, subjectUserId: ids.subject, initiationMode: 'TEACHER_CAMPAIGN',
    })) })
    await db.parentStudentRelationship.create({ data: {
      id: ids.relationship, parentUserId: ids.parent, studentUserId: ids.subject, status: 'ACTIVE', approvedAt: new Date(),
    } })
    await db.assessmentAttemptConsent.createMany({ data: [student, guardian].map(row => ({
      id: row.consentId, subjectUserId: row.subjectUserId, respondentUserId: row.respondentUserId,
      respondentType: row.respondentType, consentVersion: row.consentVersion, consentHash: row.consentHash,
      purpose: row.purpose, visibilityScope: row.visibilityScope, acceptedAt: new Date(row.acceptedAt!),
    })) })
    await db.educationProductEntitlement.create({ data: {
      organizationId: ids.organization, product: 'HUISCHOOL', status: 'ACTIVE', grantedByUserId: ids.admin,
    } })
    await db.organizationMembership.createMany({ data: [
      { id: ids.membership, organizationId: ids.organization, userId: ids.professional },
      { id: ids.studentMembership, organizationId: ids.organization, userId: ids.subject },
    ] })
    await db.organizationPersonaGrant.create({ data: {
      id: ids.persona, organizationId: ids.organization, membershipId: ids.membership,
      persona: 'COUNSELOR', grantedByUserId: ids.admin,
    } })
    await db.organizationCapabilityGrant.create({ data: {
      id: ids.capability, organizationId: ids.organization, membershipId: ids.membership,
      capability: 'PSYCHOLOGY_STAFF', grantedByUserId: ids.admin,
    } })
  }, 30000)

  afterAll(async () => {
    if (!db) return
    await db.organizationCommandReceipt.deleteMany({ where: { organizationId: ids.organization, actorUserId: ids.subject } })
    await db.organizationCapabilityGrant.deleteMany({ where: { id: ids.capability } })
    await db.organizationPersonaGrant.deleteMany({ where: { id: ids.persona } })
    await db.organizationMembership.deleteMany({ where: { id: { in: [ids.membership, ids.studentMembership] } } })
    await db.educationProductEntitlement.deleteMany({ where: { organizationId: ids.organization } })
    await db.assessmentAttemptConsent.deleteMany({ where: { subjectUserId: ids.subject } })
    await db.parentStudentRelationship.deleteMany({ where: { id: ids.relationship } })
    await db.assessmentEpisode.deleteMany({ where: { id: { in: [ids.episodeA, ids.episodeB] } } })
    await db.course.deleteMany({ where: { id: ids.course } })
    await db.organization.deleteMany({ where: { id: { in: [ids.organization, ids.otherSchool] } } })
    await db.user.deleteMany({ where: { id: { in: [ids.subject, ids.parent, ids.professional, ids.admin] } } })
    await db.$disconnect()
  })

  it.each(['G_D_MATH', 'M_D', 'H_E'])('requires current student and guardian consent before creating a %s attempt', async planKey => {
    const selection = { planKey, version: '1.0.0', band: 'G46', role: 'student',
      subject: planKey === 'M_D' ? 'mathematics' : 'general' } as const
    const { plan, slots } = selectStudentDevelopmentPlan(selection)
    const compositeId = randomUUID()
    const publication = buildCompositePublicationPlan({ compositeId, title: plan.title,
      studentDevelopment: { ...selection, declarationHash: studentDevelopmentManifestHash },
      studentDevelopmentReport: developmentReportIdentity,
      // START needs the frozen slot identities. These tests never hand partial task materials to a runner.
      slots: slots.map(slot => ({ slotKey: slot.slotKey, unitType: slot.family, position: slot.position,
        definitionHash: canonicalHash(slot), required: slot.requiredForReport, instrumentKey: slot.logicalTool })) as CompositePublicationSlotV1[],
    })
    const rollback = new Error('roll back synthetic START records')
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    try {
      await expect(db.$transaction(async tx => {
        await tx.compositeAssessment.create({ data: { id: compositeId, code: compositeId, name: plan.title, createdBy: ids.admin } })
        const seed = async (role: 'SELF' | 'PARENT') => tx.assessmentAttemptConsent.create({ data: {
          subjectUserId: ids.subject, respondentUserId: role === 'SELF' ? ids.subject : ids.parent, respondentType: role,
          purpose: 'student-development:' + plan.purpose + ':' + scope.episodeId, acceptedAt: new Date(),
          visibilityScope: 'student-development:' + ids.organization + ':' + developmentReportIdentity.digest,
          consentVersion: developmentReportIdentity.version, consentHash: developmentReportIdentity.digest,
        } })
        const revoke = (id: string) => tx.assessmentAttemptConsent.update({ where: { id }, data: { revokedAt: new Date() } })
        const attemptId = randomUUID()
        const start = () => startCompositeWholeV2Attempt(tx, { id: attemptId, compositeAssessmentId: compositeId, plan: publication,
          episodeId: scope.episodeId, userId: ids.subject, subjectUserId: ids.subject, respondentUserId: ids.subject,
          participantKey: ids.subject, attemptNo: 1, assignmentRef: 'synthetic:' + attemptId })
        const denied = async () => {
          await expect(start()).rejects.toThrow('CONSENT_MISSING')
          expect(await tx.compositeAssessmentAttempt.count({ where: { episodeId: scope.episodeId, compositeAssessmentId: compositeId } })).toBe(0)
        }
        const guardianOnly = await seed('PARENT')
        await denied()
        await revoke(guardianOnly.id)
        const studentOnly = await seed('SELF')
        await denied()
        await revoke(studentOnly.id)
        await seed('PARENT')
        await denied()
        await seed('SELF')
        await expect(start()).resolves.toMatchObject({ attemptId, publicationHash: publication.publicationHash })
        expect(await tx.compositeAssessmentAttempt.count({ where: { id: attemptId } })).toBe(1)
        throw rollback
      })).rejects.toBe(rollback)
    } finally { vi.unstubAllEnvs() }
  })

  it('binds distinct accepted consent records to one school, purpose, episode and disclosure version', async () => {
    const check = (input = authorization) => db.$transaction(tx => assertDevelopmentConsents(tx, input))
    await expect(check()).resolves.toBeUndefined()
    const rollback = new Error('roll back second synthetic guardian')
    await expect(db.$transaction(async tx => {
      const second = await tx.user.create({ data: {
        username: 's0-second-guardian-' + randomUUID(), passwordHash: 'unused-synthetic', role: 'PARENT', accountDomain: 'SCHOOL',
      } })
      await tx.parentStudentRelationship.create({ data: { id: randomUUID(), parentUserId: second.id,
        studentUserId: ids.subject, status: 'ACTIVE', approvedAt: new Date() } })
      await tx.assessmentAttemptConsent.create({ data: { subjectUserId: ids.subject, respondentUserId: second.id,
        respondentType: 'PARENT', consentVersion: guardian.consentVersion, consentHash: guardian.consentHash,
        purpose: guardian.purpose, visibilityScope: guardian.visibilityScope, acceptedAt: new Date() } })
      await expect(assertDevelopmentConsents(tx, policy)).resolves.toBeUndefined()
      await expect(assertDevelopmentConsents(tx, authorization)).resolves.toBeUndefined()
      throw rollback
    })).rejects.toBe(rollback)
    await expect(check({ ...authorization, disclosureHash: 'c'.repeat(64) })).rejects.toThrow('CONSENT_MISSING')
    await expect(check({ ...authorization, guardianConsentId: student.consentId })).rejects.toThrow('CONSENT_MISSING')
    await expect(check({ ...authorization, episodeId: ids.episodeB })).rejects.toThrow('CONSENT_MISSING')
    await expect(check({ ...authorization, organizationId: ids.otherSchool })).rejects.toThrow('REPORT_RESTRICTED')
    await db.parentStudentRelationship.update({ where: { id: ids.relationship }, data: { revokedAt: new Date(), status: 'REVOKED' } })
    await expect(check()).rejects.toThrow('CONSENT_MISSING')
  })

  it('allows one of two simultaneous episodes, then replays only the winner', async () => {
    const schoolYearId = 'synthetic-2026'
    const check = (episodeId: string) => db.$transaction(tx => guardDevelopmentAnnualUse(tx, {
      ...scope, episodeId, schoolYearId, mode: 'CHECK_ASSIGNMENT',
    }))
    const start = (episodeId: string, year = schoolYearId) => db.$transaction(tx => guardDevelopmentAnnualUse(tx, {
      ...scope, episodeId, schoolYearId: year, mode: 'CLAIM_START',
    }))
    await expect(check(ids.episodeB)).resolves.toBeUndefined()
    const results = await Promise.allSettled([start(ids.episodeA), start(ids.episodeB)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const winner = results[0].status === 'fulfilled' ? ids.episodeA : ids.episodeB
    const loser = winner === ids.episodeA ? ids.episodeB : ids.episodeA
    await expect(start(winner)).resolves.toBeUndefined()
    await expect(check(loser)).rejects.toThrow('ANNUAL_LIMIT')
    await expect(start(loser)).rejects.toThrow('ANNUAL_LIMIT')
    await expect(start(loser, 'synthetic-2027')).resolves.toBeUndefined()
  })

  it('checks current School authorization, case assignment and MFA for sensitive detail', async () => {
    const request = { ...scope, actorId: ids.professional, authorizedCaseOwnerId: ids.professional, mfaVerified: true }
    const check = (input = request) => db.$transaction(tx => assertDevelopmentProfessionalDetail(tx, input))
    await expect(check()).resolves.toBeUndefined()
    await expect(check({ ...request, mfaVerified: false })).rejects.toThrow('REPORT_RESTRICTED')
    await expect(check({ ...request, authorizedCaseOwnerId: ids.admin })).rejects.toThrow('REPORT_RESTRICTED')
    await expect(check({ ...request, organizationId: ids.otherSchool })).rejects.toThrow('REPORT_RESTRICTED')
    await expect(check({ ...request, actorId: ids.admin, authorizedCaseOwnerId: ids.admin })).rejects.toThrow('REPORT_RESTRICTED')
    await db.organizationCapabilityGrant.update({ where: { id: ids.capability }, data: { revokedAt: new Date() } })
    await expect(check()).rejects.toThrow('REPORT_RESTRICTED')
  })
})
