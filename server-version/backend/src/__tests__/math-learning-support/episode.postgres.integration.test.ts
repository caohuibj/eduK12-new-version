import { randomUUID } from 'node:crypto'
import { PrismaClient } from '@prisma/client'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createMathSupportEpisode, compileMathSupportEpisode, gradeBandFromRosterLabel, readMathSupportEpisode } from '../../modules/math-learning-support/episode.service'
import { listMathSupportProfiles, getMathSupportExposure, mathSupportManifestHash } from '../../modules/math-learning-support/catalog'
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

  afterAll(async () => { vi.unstubAllEnvs(); await db?.$disconnect() })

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
    expect(frozen).toMatchObject({ id: episode.id, status: 'DRAFT', revision: 2, coverageIncomplete: true })
    expect(frozen.roleSlots.STUDENT).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'academic_self_efficacy_mathematics_zh_cn@1.0.0', state: 'SOURCE_ADMISSION_PENDING' }),
      expect.objectContaining({ id: 'value_cost_mathematics_zh_cn@1.0.0', state: 'SOURCE_ADMISSION_PENDING' }),
    ]))
    expect(frozen.snapshotHash).toMatch(/^[0-9a-f]{64}$/)
    expect(frozen.roleSlots.STUDENT.map(slot => slot.id)).toContain('ml_reasoning_evidence_h_' + form.toLowerCase())
    expect(await db.mathSupportEpisode.count({ where: { schoolId } })).toBe(1)
    const persisted = await db.mathSupportEpisode.findUniqueOrThrow({ where: { id: episode.id } })
    expect(persisted.snapshot).toMatchObject({ retentionPolicy: { id: policyId, retentionDays: 30 }, period: { id: periodId } })
    expect(persisted.snapshot).toMatchObject({ curriculumConfirmation: { teacherId: actor.userId, knowledgeStates: selection.knowledgeStates } })
    const adminUpdate = await compileMathSupportEpisode({ ...draft, actor: schoolAdmin, revision: 2, commandKey: key(),
      selection: { ...selection, explicitAlternative: 'FULL_ORIGINAL_EXPERIENCE' } })
    expect(adminUpdate).toMatchObject({ revision: 3, coverageIncomplete: false })
    expect(adminUpdate.roleSlots.STUDENT.some(slot => slot.state === 'SOURCE_ADMISSION_PENDING')).toBe(false)
    await expect(readMathSupportEpisode(outsider, episode.id)).rejects.toThrow('MATH_SUPPORT_EPISODE_UNAVAILABLE')
    // This fixture uses the actual standardized publication and School use ledgers.
    const admin = await db.user.create({ data: { id: key(), username: 'math-source-publisher-' + key(),
      role: 'STUDENT', accountDomain: 'TRAINING', passwordHash: '!synthetic-no-login', platformRole: 'SYSTEM_ADMIN' } })
    const issuer = await db.user.create({ data: { id: key(), username: 'math-source-issuer-' + key(),
      role: 'STUDENT', accountDomain: 'TRAINING', passwordHash: '!synthetic-no-login' } })
    await db.adminEntryGrant.create({ data: { id: key(), userId: issuer.id, entry: 'HUISCHOOL', grantedBy: admin.id } })
    await db.organizationPersonaGrant.create({ data: { id: key(), organizationId: schoolId, membershipId: membership,
      persona: 'COUNSELOR', grantedByUserId: admin.id } })
    await db.organizationCapabilityGrant.create({ data: { id: key(), organizationId: schoolId, membershipId: membership,
      capability: 'PSYCHOLOGY_STAFF', grantedByUserId: admin.id } })
    const { getScaleInstrumentSource, getScaleInstrumentRuntimePolicy } = await import('../../modules/scale/onboarding/instrument-registry')
    const { installScaleInstrument } = await import('../../modules/scale/onboarding/install')
    const { planStandardScalePublication, publishStandardScale } = await import('../../modules/scale/onboarding/publish')
    const { registeredParts } = await import('../../modules/survey/standard-triplet.model')
    const { previewStandardTriplet, approveStandardTriplet, standardReleaseRow } = await import('../../modules/survey/standard-triplet.service')
    const { issueAdminContentRoot, revokeAdminContentGrant } = await import('../../modules/measurement-content/admin-authority.service')
    const { grantEducationStandardConfigurationUse } = await import('../../modules/assessment-authorization/education-standard-use')
    const adminSession = { adminVerifiedAt: Math.floor(Date.now() / 1000), adminSessionId: key(),
      tokenVersion: admin.tokenVersion, accountDomain: 'TRAINING' as const }
    const validFrom = '2020-01-01T00:00:00Z'
    const roots: string[] = []
    for (const name of ['academic_self_efficacy_mathematics_zh_cn', 'value_cost_mathematics_zh_cn']) {
      const version = '1.0.0'
      const source = getScaleInstrumentSource(name, version)!
      const runtime = getScaleInstrumentRuntimePolicy(name, version)!
      await installScaleInstrument(db, { instrumentKey: name, instrumentVersion: version, actorUserId: admin.id,
        deploymentPolicy: { schemaVersion: 2, revision: 1, locale: 'zh-CN', territory: source.scientificReview?.territory ?? 'ZZ',
          deploymentModes: ['STANDALONE', 'COMPOSITE', 'QUESTIONNAIRE'], runtimePolicyHash: runtime.runtimePolicyHash,
          localizationVersion: version, inFlightCompletion: 'FROZEN_DEADLINE' } })
      const publication = { instrumentKey: name, instrumentVersion: version, actorUserId: admin.id,
        visibility: 'HIDDEN' as const, allowedProducts: ['TRAINING' as const] }
      const plan = await planStandardScalePublication(db, publication)
      expect(plan.blockers).toEqual([])
      await publishStandardScale(db, { ...publication, expectedProofHash: plan.proofHash })
      const parts = registeredParts(name).filter(part => part.sourceVersion === version)
      const report = parts.find(part => part.axis === 'REPORT' && part.version === '1.1.0')!
      const reportParameter = (report.payload as { parameterVersion?: string }).parameterVersion
      const axes = { toolKey: name, CONTENT: parts.find(part => part.axis === 'CONTENT')!.hash,
        PARAMETERS: parts.find(part => part.axis === 'PARAMETERS' && (!reportParameter || part.version === reportParameter))!.hash,
        REPORT: report.hash }
      const preview = await previewStandardTriplet(db, admin.id, axes)
      const approved = await approveStandardTriplet(admin.id, { ...axes, requestId: key(), expectedCombinationHash: preview.combinationHash,
        reason: 'Synthetic exact math support acceptance', allowedProducts: ['SCHOOL'] })
      expect(approved.state, approved.blockers.join(' ')).toBe('ONLINE')
      const sourceRelease = await standardReleaseRow(db, approved.id)
      const root = await issueAdminContentRoot(admin.id, adminSession, {
        requestId: key(), expectedVersion: 0, reason: 'Synthetic exact distribution',
        grant: { subjectId: issuer.id, scope: { product: 'SCHOOL', scopeKind: 'ORGANIZATION', scopeId: schoolId,
          resourceKind: 'material', resourceKeys: [sourceRelease.measurement_release!.releaseId] },
          capabilities: ['material.distribute'], delegableCapabilities: [], remainingDelegationDepth: 0,
          validFrom, expiresAt: '2099-01-01T00:00:00Z' },
      })
      roots.push(root.grantId)
      await grantEducationStandardConfigurationUse(issuer.id, { product: 'SCHOOL', organizationId: schoolId }, approved.id, {
        requestId: key(), userId: actor.userId, combinationHash: approved.combinationHash, authorityGrantId: root.grantId,
        expectedAuthorityVersion: 1, validFrom, expiresAt: '2090-01-01T00:00:00Z',
      })
    }
    const admitted = await compileMathSupportEpisode({ ...draft, revision: 3, commandKey: key(),
      selection: { ...selection, knowledgeStates: {} } })
    expect(admitted.roleSlots.STUDENT.filter(slot => slot.state === 'SOURCE_ADMISSION_PENDING'),
      JSON.stringify(admitted.sourceChoices)).toEqual([])
    const saved = await db.mathSupportEpisode.findUniqueOrThrow({ where: { id: episode.id } })
    expect(saved.snapshot).toMatchObject({ reuseScalePins: {
      'academic_self_efficacy_mathematics_zh_cn@1.0.0': { holderId: actor.userId, grantVersion: 1 },
      'value_cost_mathematics_zh_cn@1.0.0': { holderId: actor.userId, grantVersion: 1 },
    } })
    const { readMathSupportScalePins } = await import('../../modules/math-learning-support/reuse-measurements')
    const { readMathSupportFrozenEpisode, prepareMathSupportRolePublication } = await import('../../modules/math-learning-support/role-publication')
    const snapshot = readMathSupportFrozenEpisode(saved)
    const resolve = () => db.$transaction(tx => readMathSupportScalePins(tx, { schoolId, holderId: actor.userId,
      slots: snapshot.definition.roles.STUDENT, pins: snapshot.reuseScalePins! }, { lock: true, withMaterials: true }))
    const sources = await resolve()
    expect(sources.valid).toBe(true)
    const { plan: rolePlan } = prepareMathSupportRolePublication(saved, 'STUDENT', sources.materials)
    const scaleSlots = rolePlan.slots.filter(slot => slot.unitType === 'SCALE' && slot.mathSupportReuse)
    expect(scaleSlots.map(slot => slot.unitType === 'SCALE' ? slot.definition.items.length : 0)).toEqual([5, 7])
    expect(scaleSlots[0]).toMatchObject({ instrumentVersion: '1.0.0',
      mathSupportReuse: { reportVersion: '1.1.0', research: { rawAnswers: false } }, referenceSets: [] })
    vi.stubEnv('MATH_SUPPORT_SCHOOL_PILOT_GRANTS', JSON.stringify([{
      schoolId, manifestHash: mathSupportManifestHash, bands: ['H'], expiresAt: '2090-01-01T00:00:00Z',
    }]))
    const { assignMathSupportEpisode, acceptMathSupportConsent, readMathSupportGuardianNotice, readMathSupportRole, startMathSupportRole }
      = await import('../../modules/math-learning-support/role-assignment.service')
    const student = { userId: studentId, accountDomain: 'SCHOOL' as const, role: 'STUDENT' as const, platformRole: 'STANDARD' as const }
    const guardianId = key()
    await db.user.create({ data: { id: guardianId, username: 'math-source-parent-' + key(), accountDomain: 'SCHOOL',
      role: 'PARENT', passwordHash: '!synthetic-no-login' } })
    const guardian = { ...student, userId: guardianId, role: 'PARENT' as const }
    await db.parentStudentRelationship.create({ data: { id: key(), studentUserId: studentId, parentUserId: guardianId,
      status: 'ACTIVE', approvedByUserId: actor.userId, approvedAt: new Date() } })
    const assignment = await assignMathSupportEpisode({ actor, episodeId: episode.id, revision: admitted.revision, commandKey: key(),
      request: { snapshotHash: admitted.snapshotHash! } })
    const [roleId] = assignment.assignmentIds
    const guardianNotice = await readMathSupportGuardianNotice(guardian, episode.id)
    await acceptMathSupportConsent({ actor: guardian, id: episode.id, kind: 'GUARDIAN', commandKey: key(),
      request: { disclosureHash: guardianNotice.disclosureHash, accepted: true } })
    const role = await readMathSupportRole(student, roleId)
    await acceptMathSupportConsent({ actor: student, id: roleId, kind: 'ROLE', commandKey: key(),
      request: { disclosureHash: role.notice.disclosureHash, accepted: true } })
    const running = await startMathSupportRole(student, roleId, key())
    const { authorizeMathSupportWholeV2 } = await import('../../modules/math-learning-support/role-runtime')
    const { commitCompositeWholeFinal } = await import('../../modules/assessment-runtime/composite-final.writer')
    const pupil = { ...student, username: 'synthetic-h', tokenVersion: 0 }
    const window = await authorizeMathSupportWholeV2({ user: pupil, params: { attemptId: running.attemptId } } as import('express').Request)
    const nativeScales = window.plan.slots.filter(slot => slot.unitType === 'SCALE' && slot.mathSupportReuse)
    const units = Object.fromEntries(nativeScales.flatMap(slot => slot.unitType === 'SCALE' ? [[slot.slotKey, {
      unitType: 'SCALE' as const, definitionHash: slot.definitionHash,
      answers: slot.definition.items.map(item => ({ itemCode: item.itemCode, responseValue: '4' })),
    }]] : []))
    await db.$transaction(tx => commitCompositeWholeFinal(tx, { ...window, submit: {
      attemptEpoch: running.attemptEpoch, submissionId: key(), units,
      publicationHash: window.plan.publicationHash, slotSetHash: window.plan.slotSetHash,
    } }))
    const { readOwnMathSupportEpisodeReport } = await import('../../modules/math-learning-support/student-report.service')
    const report = await readOwnMathSupportEpisodeReport({ actor: pupil as import('../../types').AuthenticatedPrincipal,
      episodeId: episode.id, audience: 'STUDENT' })
    expect(report).toMatchObject({ status: 'READY', report: { cards: expect.arrayContaining([
      expect.objectContaining({ text: expect.stringContaining('学科学习自我效能。原量尺 1–5，本次均值'),
        metric: { value: 4, unit: '1–5', plannedN: 5, validN: 5, quality: 'complete' } }),
      expect.objectContaining({ text: expect.stringContaining('时间与取舍代价。原量尺 1–6，本次均值'),
        metric: { value: 4, unit: '1–6', plannedN: 4, validN: 4, quality: 'complete' } }),
    ]) } })
    await revokeAdminContentGrant(admin.id, adminSession, roots[0], { expectedVersion: 1, reason: 'Synthetic authority withdrawn' })
    expect((await resolve()).valid).toBe(false)
    await db.$executeRaw`UPDATE "organization_staff_class_assignments" SET "valid_until" = clock_timestamp()
      WHERE "id" = ${staffAssignment}`
    await expect(readMathSupportEpisode(actor, episode.id)).rejects.toThrow('MATH_SUPPORT_EPISODE_UNAVAILABLE')
  }, 90_000)
})
