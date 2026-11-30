import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createMathSupportEpisode, compileMathSupportEpisode, gradeBandFromRosterLabel, readMathSupportEpisode } from '../../modules/math-learning-support/episode.service'
import { listMathSupportProfiles, getMathSupportExposure } from '../../modules/math-learning-support/catalog'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const key = () => randomUUID()

suite('math support school drafts in PostgreSQL', () => {
  const actor = { userId: key(), platformRole: 'STANDARD' as const }
  const schoolAdmin = { userId: key(), platformRole: 'STANDARD' as const }
  const outsider = { userId: key(), platformRole: 'STANDARD' as const }
  const studentId = key()
  const schoolId = key()
  const otherSchool = key()
  const gradeId = key()
  const classId = key()
  const periodId = key()
  const policyId = key()
  const otherPolicyId = key()
  const membership = key()
  const adminMembership = key()
  const staffAssignment = key()
  let db: PrismaClient

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    await db.user.createMany({ data: [
      { id: actor.userId, username: 'math-teacher-' + actor.userId, role: 'TEACHER' as const },
      { id: schoolAdmin.userId, username: 'math-admin-' + schoolAdmin.userId, role: 'ADMIN' as const },
      { id: outsider.userId, username: 'math-outsider-' + outsider.userId, role: 'TEACHER' as const },
      { id: studentId, username: 'math-student-' + studentId, role: 'STUDENT' as const },
    ].map(user => ({ ...user, passwordHash: 'synthetic', accountDomain: 'SCHOOL' as const })) })
    await db.organization.createMany({ data: [schoolId, otherSchool].map(id => ({
      id, name: 'synthetic math support school', productDomain: 'SCHOOL', createdByUserId: actor.userId,
    })) })
    await db.educationProductEntitlement.createMany({ data: [schoolId, otherSchool].map(organizationId => ({
      organizationId, product: 'HUISCHOOL', status: 'ACTIVE', grantedByUserId: actor.userId,
    })) })
    await db.organizationMembership.create({ data: { id: membership, organizationId: schoolId, userId: actor.userId } })
    await db.organizationMembership.create({ data: { id: adminMembership, organizationId: schoolId, userId: schoolAdmin.userId, orgRole: 'ORG_ADMIN' } })
    await db.educationProductRoleGrant.create({ data: { id: key(), organizationId: schoolId, membershipId: adminMembership,
      product: 'HUISCHOOL', role: 'PRODUCT_ADMIN', grantedByUserId: actor.userId } })
    await db.organizationPersonaGrant.create({ data: {
      id: key(), membershipId: membership, organizationId: schoolId, persona: 'TEACHER', grantedByUserId: actor.userId,
    } })
    await db.$executeRaw`
      INSERT INTO "organization_units" ("id", "organization_id", "unit_kind", "name", "parent_unit_id")
      VALUES (${gradeId}, ${schoolId}, 'GRADE', '高中一年级', NULL),
             (${classId}, ${schoolId}, 'CLASS', '合成班级', ${gradeId})
    `
    await db.$executeRaw`
      INSERT INTO "organization_staff_class_assignments" ("id", "organization_id", "membership_id", "class_unit_id", "staff_role")
      VALUES (${staffAssignment}, ${schoolId}, ${membership}, ${classId}, 'HOMEROOM')
    `
    await db.campusClassAdmission.create({ data: { organizationId: schoolId, classUnitId: classId, status: 'APPROVED' } })
    const eligibility = await db.campusStudentEligibility.create({ data: {
      id: key(), organizationId: schoolId, classUnitId: classId, studentNoDigest: key(), rosterVersion: 1,
      claimedUserId: studentId,
    } })
    await db.campusStudentEnrollment.create({ data: {
      userId: studentId, organizationId: schoolId, classUnitId: classId, status: 'APPROVED', rosterVersion: 1, eligibilityId: eligibility.id,
    } })
    await db.mathSupportPeriod.create({ data: { id: periodId, schoolId, label: '合成周期',
      startsOn: new Date('2026-09-01'), endsOn: new Date('2027-01-31') } })
    await db.mathSupportRetentionPolicy.createMany({ data: [
      { id: policyId, schoolId }, { id: otherPolicyId, schoolId: otherSchool },
    ].map(row => ({ ...row, version: 1, label: '合成策略', retentionDays: 30,
      notice: '此数据用于隔离测试。' })) })
  }, 30000)

  afterAll(async () => { await db?.$disconnect() })

  it('validates the school configuration and roster grade, reuses a draft receipt and permits one concurrent freeze', async () => {
    expect(gradeBandFromRosterLabel('初三')).toBe('J')
    expect(gradeBandFromRosterLabel('高中一年级')).toBe('H')
    expect(gradeBandFromRosterLabel('春季特殊编组')).toBeNull()
    const request = { subjectStudentId: studentId, classId, periodId, band: 'H' as const, purpose: 'COMPREHENSIVE' as const,
      responsibleActorId: actor.userId, retentionPolicyId: policyId }
    await expect(createMathSupportEpisode(actor, { ...request, band: 'P1' }, key())).rejects.toThrow('MATH_SUPPORT_ROSTER_BAND_MISMATCH')
    await expect(createMathSupportEpisode(actor, { ...request, retentionPolicyId: otherPolicyId }, key())).rejects.toThrow('SCHOOL_CONFIGURATION_MISMATCH')
    await expect(createMathSupportEpisode(outsider, request, key())).rejects.toThrow('MATH_SUPPORT_EPISODE_UNAVAILABLE')
    const command = key()
    const episode = await createMathSupportEpisode(actor, request, command)
    expect(await createMathSupportEpisode(actor, request, command)).toEqual(episode)
    await expect(createMathSupportEpisode(actor, { ...request, purpose: 'TARGETED' }, command)).rejects.toThrow('commandKey')
    const form = episode.form as 'A' | 'B'
    const profile = listMathSupportProfiles().find(row => row.band === 'H' && row.form === form)!
    const selection = { protocolKey: profile.protocolKey, form, accommodations: { neutralReadAloud: false, inputMode: 'SELF' as const },
      knowledgeStates: Object.fromEntries(profile.studentSegments.flat().flatMap(id => {
        const exposure = getMathSupportExposure(id)
        return exposure ? [[exposure.confirmationKey, 'TAUGHT' as const]] : []
      })) }
    const draft = { actor, episodeId: episode.id, revision: 1, selection }
    await expect(compileMathSupportEpisode({ ...draft, actor: schoolAdmin, commandKey: key() }))
      .rejects.toThrow('MATH_SUPPORT_RESPONSIBLE_TEACHER_CONFIRMATION_REQUIRED')
    const commands = [key(), key()]
    const results = await Promise.allSettled(commands.map(commandKey => compileMathSupportEpisode({ ...draft, commandKey })))
    const success = results.findIndex(result => result.status === 'fulfilled')
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    const frozen = await compileMathSupportEpisode({ ...draft, commandKey: commands[success] })
    expect(frozen).toMatchObject({ id: episode.id, status: 'DRAFT', revision: 2, coverageIncomplete: false })
    expect(frozen.snapshotHash).toMatch(/^[0-9a-f]{64}$/)
    expect(frozen.roleSlots.STUDENT.map(slot => slot.id)).toContain('ml_reasoning_evidence_h_' + form.toLowerCase())
    expect(await db.mathSupportEpisode.count({ where: { schoolId } })).toBe(1)
    const persisted = await db.mathSupportEpisode.findUniqueOrThrow({ where: { id: episode.id } })
    expect(persisted.snapshot).toMatchObject({ retentionPolicy: { id: policyId, retentionDays: 30 }, period: { id: periodId } })
    expect(persisted.snapshot).toMatchObject({ curriculumConfirmation: { teacherId: actor.userId, knowledgeStates: selection.knowledgeStates } })
    const adminUpdate = await compileMathSupportEpisode({ ...draft, actor: schoolAdmin, revision: 2, commandKey: key() })
    expect(adminUpdate).toMatchObject({ revision: 3, coverageIncomplete: false })
    await expect(readMathSupportEpisode(outsider, episode.id)).rejects.toThrow('MATH_SUPPORT_EPISODE_UNAVAILABLE')
    await db.$executeRaw`UPDATE "organization_staff_class_assignments" SET "valid_until" = clock_timestamp()
      WHERE "id" = ${staffAssignment}`
    await expect(readMathSupportEpisode(actor, episode.id)).rejects.toThrow('MATH_SUPPORT_EPISODE_UNAVAILABLE')
  }, 30000)
})
