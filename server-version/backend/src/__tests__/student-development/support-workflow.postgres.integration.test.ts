import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { buildCompositePublicationPlan, saveCompositePublicationPlan, type CompositePublicationSlotV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import { startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { selectStudentDevelopmentPlan, studentDevelopmentManifestHash } from '../../modules/student-development/plans'
import { prepareSupportCase, saveRehearsalPolicy } from '../../modules/student-development/support/admission.service'
import {
  contactRequestSchema, openProfessionalFollowup, readStudentContactReceipt, refreshReviewQueue, requestContactWithdrawal,
  sendStudentContact, transitionSupportCase,
} from '../../modules/student-development/support/delivery.service'
import { supportPolicySchema } from '../../modules/student-development/support/policy'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('S5 School support delivery on isolated PostgreSQL', () => {
  const organizationId = randomUUID(), otherSchool = randomUUID(), course = randomUUID()
  const subjectId = randomUUID(), parent = randomUUID(), admin = randomUUID(), primary = randomUUID(), backup = randomUUID()
  const episodeA = randomUUID(), episodeB = randomUUID(), episodeC = randomUUID(), episodeD = randomUUID()
  const hash = canonicalHash({})
  const now = new Date('2026-11-30T02:00:00.000Z')
  const policy = supportPolicySchema.parse({
    ownerId: primary, backupId: backup, contactChannel: '合成校内师生支持渠道', emergencyChannel: '合成学校紧急渠道',
    schoolYearId: '2026-synthetic', yearBeginsAt: '2026-09-01T00:00:00.000Z', yearEndsAt: '2027-08-31T00:00:00.000Z',
    approvalRef: 'synthetic-school-consent', consentVersion: 'test-1.0.0', disclosureHash: hash,
    windows: [
      { day: '2026-11-30', opensAt: '2026-11-30T01:00:00.000Z', closesAt: '2026-11-30T07:00:00.000Z' },
      { day: '2026-12-01', opensAt: '2026-12-01T01:00:00.000Z', closesAt: '2026-12-01T07:00:00.000Z' },
      { day: '2026-12-02', opensAt: '2026-12-02T01:00:00.000Z', closesAt: '2026-12-02T07:00:00.000Z' },
    ],
  })

  function publication(planKey: 'H_A' | 'H_C_REVIEW') {
    const scope = { planKey, version: '1.0.0', band: 'G46', subject: 'general',
      role: planKey === 'H_A' ? 'student' : 'psychologist_or_authorized_reviewer' } as const
    const { plan, slots } = selectStudentDevelopmentPlan(scope)
    const compositeId = randomUUID()
    // Compact fixtures exercise admission independently from ordinary Scale/Form result persistence.
    const projected = slots.map(slot => ({
      slotKey: slot.slotKey, unitType: slot.family, position: slot.position, required: slot.requiredForReport,
      definitionHash: canonicalHash(slot), instrumentKey: slot.logicalTool,
    })) as CompositePublicationSlotV1[]
    return buildCompositePublicationPlan({ compositeId, title: plan.title, slots: projected,
      studentDevelopment: { ...scope, declarationHash: studentDevelopmentManifestHash } })
  }
  const universal = publication('H_A')
  const individual = publication('H_C_REVIEW')
  const permission = new Map<string, { studentConsentId: string; guardianConsentId: string }>()
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    await prisma.$transaction(async tx => {
      await tx.user.createMany({ data: [subjectId, parent, admin, primary, backup].map(id => ({
        id, username: 's5-' + id, passwordHash: 'unused-synthetic', accountDomain: 'SCHOOL',
        role: id === subjectId ? 'STUDENT' : id === parent ? 'PARENT' : 'TEACHER', teacherApproved: ![subjectId, parent].includes(id),
      })) })
      await tx.organization.createMany({ data: [organizationId, otherSchool].map(id => ({
        id, name: 'S5 synthetic School', productDomain: 'SCHOOL', createdByUserId: admin,
      })) })
      await tx.course.create({ data: { id: course, title: 'Synthetic support course', creatorId: admin,
        organizationId, courseType: 'CAMPUS_ACTIVITY', isRecruiting: false, courseCode: 's5-' + course } })
      await tx.educationProductEntitlement.create({ data: { organizationId, product: 'HUISCHOOL', status: 'ACTIVE', grantedByUserId: admin } })
      for (const userId of [subjectId, admin, primary, backup]) {
        const memberId = randomUUID()
        await tx.organizationMembership.create({ data: { id: memberId, organizationId, userId } })
        if (userId === admin) {
          await tx.$executeRaw`INSERT INTO education_product_role_grants
            (id, organization_id, membership_id, product, role, granted_by_user_id)
            VALUES (${randomUUID()}, ${organizationId}, ${memberId}, 'HUISCHOOL', 'PRODUCT_ADMIN', ${admin})`
        }
        if ([primary, backup].includes(userId)) {
          await tx.organizationPersonaGrant.create({ data: { id: randomUUID(), organizationId, membershipId: memberId,
            persona: 'COUNSELOR', grantedByUserId: admin } })
          await tx.organizationCapabilityGrant.create({ data: { id: randomUUID(), organizationId, membershipId: memberId,
            capability: 'PSYCHOLOGY_STAFF', grantedByUserId: admin } })
        }
      }
      await tx.parentStudentRelationship.create({ data: { id: randomUUID(), studentUserId: subjectId, parentUserId: parent,
        approvedAt: new Date(now.getTime() - 60_000), status: 'ACTIVE' } })
      for (const episodeId of [episodeA, episodeB, episodeC, episodeD]) {
        await tx.assessmentEpisode.create({ data: { id: episodeId, courseId: course, subjectUserId: subjectId,
          initiationMode: 'TEACHER_CAMPAIGN' } })
        const studentConsentId = randomUUID(), guardianConsentId = randomUUID()
        const intent = [episodeC, episodeD].includes(episodeId) ? 'INDIVIDUAL_SUPPORT' : 'UNIVERSAL_MENTAL_HEALTH'
        const consent = { subjectUserId: subjectId, acceptedAt: new Date(now.getTime() - 60_000), consentVersion: policy.consentVersion,
          consentHash: hash, purpose: 'student-development:' + intent + ':' + episodeId,
          visibilityScope: 'student-development:' + organizationId + ':' + policy.disclosureHash }
        await tx.assessmentAttemptConsent.createMany({ data: [
          { ...consent, id: studentConsentId, respondentType: 'SELF', respondentUserId: subjectId },
          { ...consent, id: guardianConsentId, respondentType: 'PARENT', respondentUserId: parent },
        ] })
        permission.set(episodeId, { studentConsentId, guardianConsentId })
      }
      for (const plan of [universal, individual]) {
        await tx.compositeAssessment.create({ data: { id: plan.compositeId, name: plan.title, createdBy: admin, code: 's5-' + plan.compositeId } })
      }
    })
    await saveCompositePublicationPlan(universal)
    await saveCompositePublicationPlan(individual)
  }, 25_000)
  afterAll(() => vi.unstubAllEnvs())

  it('keeps annual admission, voluntary delivery, SLA handoff and targeted follow-up exact', async () => {
    const tx = prisma.$transaction.bind(prisma)
    const policyInput = { organizationId, policy }
    await expect(tx(db => saveRehearsalPolicy(db, admin, { organizationId, policy: { ...policy, ownerId: subjectId } }, now)))
      .rejects.toThrow('NO_SUPPORT_OWNER')
    expect(await tx(db => saveRehearsalPolicy(db, admin, policyInput, now))).toMatchObject({ schoolYearId: policy.schoolYearId })
    await expect(tx(db => saveRehearsalPolicy(db, admin, { organizationId, policy: { ...policy, schoolYearId: 'different-name' } }, now)))
      .rejects.toThrow('REFERENCE_MISMATCH')
    const prepared = (episodeId: string, plan = universal) => ({ ...permission.get(episodeId)!, episodeId, subjectId, organizationId,
      schoolYearId: policy.schoolYearId, publicationHash: plan.publicationHash })
    expect(await tx(db => prepareSupportCase(db, admin, prepared(episodeA), now))).toMatchObject({ status: 'DRAFT_PILOT', planKey: 'H_A' })
    await tx(db => prepareSupportCase(db, admin, prepared(episodeB), now))
    await expect(tx(db => prepareSupportCase(db, primary, prepared(episodeC, individual), now))).rejects.toThrow('REPORT_RESTRICTED')
    await tx(db => prepareSupportCase(db, primary, { ...prepared(episodeC, individual), professionalReason: '合成个别跟进演练。' }, now))
    const caseId = randomUUID()
    // School START must claim the frozen year. The same subject cannot start a new H-A episode.
    vi.setSystemTime(now)
    const admission = (episodeId: string, id: string) => tx(db => startCompositeWholeV2Attempt(db, {
      id, compositeAssessmentId: universal.compositeId, plan: universal, episodeId,
      userId: subjectId, subjectUserId: subjectId, respondentUserId: subjectId, consentId: permission.get(episodeId)!.studentConsentId,
      assignmentRef: 'synthetic-assignment:' + episodeId, attemptNo: 1, participantKey: 'synthetic:' + subjectId,
    }))
    try {
      await admission(episodeA, caseId)
      await expect(admission(episodeB, randomUUID())).rejects.toThrow('ANNUAL_LIMIT')
    } finally { vi.useRealTimers() }
    const request = { attemptId: caseId, requestId: 'synthetic-contact', contactPreference: '希望学校心理老师联系我' as const }
    const withdrawal = { attemptId: caseId, requestId: 'synthetic-withdrawal' }
    expect(contactRequestSchema.safeParse({ ...request, contactPreference: '暂不需要' }).success).toBe(false)
    await expect(tx(db => sendStudentContact(db, parent, request, now))).rejects.toThrow('REPORT_RESTRICTED')
    await expect(tx(async db => { await sendStudentContact(db, subjectId, request, now); throw new Error('synthetic delivery failure') }))
      .rejects.toThrow('synthetic delivery failure')
    expect(await tx(db => readStudentContactReceipt(db, subjectId, caseId, now))).toMatchObject({ delivered: false })
    await expect(tx(db => requestContactWithdrawal(db, subjectId, withdrawal, now))).rejects.toMatchObject({ code: 'SUPPORT_CONFLICT' })
    expect(await tx(db => sendStudentContact(db, subjectId, request, now))).toMatchObject({ delivered: true, canWithdraw: true, replayed: false })
    expect(await tx(db => sendStudentContact(db, subjectId, request, now))).toMatchObject({ delivered: true, replayed: true })
    await expect(tx(db => refreshReviewQueue(db, primary, otherSchool, now))).rejects.toThrow('NO_SUPPORT_OWNER')
    expect(await tx(db => refreshReviewQueue(db, backup, organizationId, now))).toHaveLength(0)
    const delayed = new Date('2026-11-30T06:00:00.001Z')
    expect(await tx(db => refreshReviewQueue(db, backup, organizationId, delayed))).toMatchObject([{ episodeId: episodeA, backupNotified: true }])
    await tx(db => refreshReviewQueue(db, primary, organizationId, delayed))
    const scope = { organizationId, episodeId: episodeA }
    const ack = { requestId: 'ack', expectedRevision: 1, status: 'ACKNOWLEDGED' } as const
    expect(await tx(db => transitionSupportCase(db, backup, scope, ack, delayed))).toMatchObject({ status: 'ACKNOWLEDGED', revision: 2 })
    expect(await tx(db => transitionSupportCase(db, backup, scope, ack, delayed))).toMatchObject({ replayed: true })
    await tx(db => transitionSupportCase(db, primary, scope, { requestId: 'begin', expectedRevision: 2, status: 'IN_PROGRESS' }, delayed))
    await expect(tx(db => requestContactWithdrawal(db, parent, withdrawal, delayed))).rejects.toThrow('REPORT_RESTRICTED')
    const cancellationReceipts = await Promise.all([withdrawal, { ...withdrawal, requestId: 'second-device-withdrawal' }]
      .map(command => tx(db => requestContactWithdrawal(db, subjectId, command, delayed))))
    expect(cancellationReceipts).toMatchObject([
      { delivered: true, withdrawalRequested: true, canWithdraw: false }, { delivered: true, withdrawalRequested: true, canWithdraw: false },
    ])
    expect(await tx(db => requestContactWithdrawal(db, subjectId, withdrawal, delayed))).toMatchObject({ withdrawalRequested: true })
    expect(await tx(db => refreshReviewQueue(db, primary, organizationId, delayed))).toMatchObject([
      { episodeId: episodeA, status: 'IN_PROGRESS', revision: 4, withdrawalRequested: true },
    ])
    await expect(tx(db => transitionSupportCase(db, primary, scope, { requestId: 'stale-handoff', expectedRevision: 3,
      status: 'TRANSFERRED', confirmation: 'HANDOFF_CONFIRMED', handoffRef: 'stale-handoff' }, delayed))).rejects.toMatchObject({ code: 'SUPPORT_CONFLICT' })
    expect(await tx(db => transitionSupportCase(db, primary, scope, { requestId: 'withdraw-confirm', expectedRevision: 4,
      status: 'CLOSED', confirmation: 'STUDENT_WITHDREW' }, delayed))).toMatchObject({ status: 'CLOSED', revision: 5 })
    expect(await prisma.$queryRaw`
      SELECT COUNT(*)::int AS count FROM student_development_support_events WHERE episode_id = ${episodeA} AND event_kind = 'BACKUP_DUE'
    `).toEqual([{ count: 1 }])
    expect(await prisma.$queryRaw`
      SELECT COUNT(*)::int AS count FROM student_development_support_events WHERE episode_id = ${episodeA} AND event_kind = 'WITHDRAWAL_REQUESTED'
    `).toEqual([{ count: 1 }])
    const followup = { organizationId, episodeId: episodeC, requestId: 'professional-review' }
    await expect(tx(db => openProfessionalFollowup(db, admin, followup, now))).rejects.toThrow('REPORT_RESTRICTED')
    expect(await tx(db => openProfessionalFollowup(db, primary, followup, now))).toMatchObject({ status: 'OPEN' })
    expect(await tx(db => refreshReviewQueue(db, primary, organizationId, now))).toMatchObject([{ episodeId: episodeC, professionalFollowup: true }])
    await tx(db => transitionSupportCase(db, primary, { organizationId, episodeId: episodeC }, { ...ack, requestId: 'professional-ack' }, now))
    expect(await tx(db => refreshReviewQueue(db, backup, organizationId, delayed))).toHaveLength(0)
    const contactOverdue = new Date('2026-12-01T07:00:00.001Z')
    expect(await tx(db => refreshReviewQueue(db, backup, organizationId, contactOverdue))).toMatchObject([
      { episodeId: episodeC, status: 'ACKNOWLEDGED', backupNotified: true },
    ])
    await prisma.assessmentAttemptConsent.update({ where: { id: permission.get(episodeC)!.guardianConsentId }, data: { revokedAt: now } })
    expect(await tx(db => refreshReviewQueue(db, primary, organizationId, now))).toEqual([])

    // A full page of older cases must remain in the audit trail without
    // hiding newer requests that still have both exact consents.
    const older = new Date(now.getTime() - 1_000)
    const stale = Array.from({ length: 50 }, () => ({
      episodeId: randomUUID(), studentConsentId: randomUUID(), guardianConsentId: randomUUID(),
    }))
    await tx(async db => {
      await db.assessmentEpisode.createMany({ data: stale.map(({ episodeId }) => ({
        id: episodeId, courseId: course, subjectUserId: subjectId, initiationMode: 'TEACHER_CAMPAIGN',
      })) })
      await db.assessmentAttemptConsent.createMany({ data: stale.flatMap(entry => {
        const consent = {
          subjectUserId: subjectId, acceptedAt: new Date(now.getTime() - 60_000),
          consentVersion: policy.consentVersion, consentHash: hash,
          purpose: 'student-development:INDIVIDUAL_SUPPORT:' + entry.episodeId,
          visibilityScope: 'student-development:' + organizationId + ':' + policy.disclosureHash,
        }
        return [
          { ...consent, id: entry.studentConsentId, respondentType: 'SELF' as const, respondentUserId: subjectId },
          { ...consent, id: entry.guardianConsentId, respondentType: 'PARENT' as const, respondentUserId: parent },
        ]
      }) })
      for (const entry of stale) {
        await prepareSupportCase(db, primary, {
          ...entry, organizationId, subjectId, schoolYearId: policy.schoolYearId,
          publicationHash: individual.publicationHash, professionalReason: '合成撤回同意演练。',
        }, older)
        await openProfessionalFollowup(db, primary, {
          organizationId, episodeId: entry.episodeId, requestId: 'synthetic-backlog',
        }, older)
      }
      await db.assessmentAttemptConsent.updateMany({
        where: { id: { in: stale.map(entry => entry.guardianConsentId) } }, data: { revokedAt: now },
      })
    }, { timeout: 15_000 })
    const secondFollowup = { organizationId, episodeId: episodeD }
    await tx(db => prepareSupportCase(db, primary, { ...prepared(episodeD, individual), professionalReason: '合成交接演练。' }, now))
    await tx(db => openProfessionalFollowup(db, primary, { ...secondFollowup, requestId: 'professional-handoff' }, now))
    expect(await tx(db => refreshReviewQueue(db, primary, organizationId, now))).toMatchObject([
      { episodeId: episodeD, status: 'OPEN', professionalFollowup: true },
    ])
    await tx(db => transitionSupportCase(db, primary, secondFollowup, ack, now))
    await tx(db => transitionSupportCase(db, primary, secondFollowup, { requestId: 'begin', expectedRevision: 2, status: 'IN_PROGRESS' }, now))
    expect(await tx(db => transitionSupportCase(db, primary, secondFollowup, { requestId: 'handoff', expectedRevision: 3,
      status: 'TRANSFERRED', confirmation: 'HANDOFF_CONFIRMED', handoffRef: 'synthetic-handoff' }, now))).toMatchObject({ status: 'TRANSFERRED' })
  }, 45_000)
})
