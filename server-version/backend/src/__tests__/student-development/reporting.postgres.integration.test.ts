import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { decodeCompositeUnitSeeds } from '../../modules/assessment-runtime/composite-final.codec'
import { commitCompositeWholeFinal, type WholeV2UnitSubmitPayload } from '../../modules/assessment-runtime/composite-final.writer'
import { saveCompositePublicationPlan, type CompositePublicationSlotV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { compositeFormSectionDefinitionHash, mapCompositeSection } from '../../modules/assessment-runtime/form-section-definition'
import { getCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, hashResolvedConfig, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { createCampusActivity } from '../../modules/campus/activity.service'
import { createCampusActivityRunDraft } from '../../modules/campus/activity.runs'
import { allocateCampusActivityParticipants } from '../../modules/campus/activity.allocation'
import { startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { compileStudentDevelopmentDraft, type StudentDevelopmentBindingCatalog } from '../../modules/student-development/compile'
import { studentDevelopmentFormDraft } from '../../modules/student-development/form-materials'
import { selectStudentDevelopmentPlan, type StudentDevelopmentSelection } from '../../modules/student-development/plans'
import { developmentReportIdentity } from '../../modules/student-development/reports/report-content'
import { developmentResearchDisclosureHash } from '../../modules/student-development/reports/authority'
import { downloadDevelopmentExport, prepareDevelopmentExport } from '../../modules/student-development/reports/research-export'
import { readSchoolDevelopmentReport, recordDevelopmentReportShare } from '../../modules/student-development/reports/service'
import { studentDevelopmentScaleDraft } from '../../modules/student-development/scale-materials'
import { specialtyConfig, specialtyConfigVersion, specialtyIdentities, specialtyReportVersion, specialtyVersion } from '../../modules/student-development/specialty/identity'
import { boundSpecialtyBank } from '../../modules/student-development/specialty/materials'
import { advanceScienceCheckpoint } from '../../modules/student-development/specialty/science-checkpoint'
import { prepareSupportCase, saveRehearsalPolicy } from '../../modules/student-development/support/admission.service'
import { sendStudentContact } from '../../modules/student-development/support/delivery.service'
import type { AuthenticatedPrincipal } from '../../types'
import { setupEducationRuntimeActors } from '../integration/educationLibraryRuntimeFixture'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { syntheticSpecialtyBank } from './fixtures/specialty-synthetic'

vi.mock('../../modules/student-development/specialty/materials', async importOriginal => {
  const original = await importOriginal<typeof import('../../modules/student-development/specialty/materials')>()
  return { ...original, boundSpecialtyBank: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
    ? original.boundSpecialtyBank() : syntheticSpecialtyBank }
})

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const uid = randomUUID
const hash = canonicalHash({})
const feature = 'student-development:'
const day = 24 * 60 * 60_000
const actor = (userId: string, role: AuthenticatedPrincipal['role']): AuthenticatedPrincipal =>
  ({ userId, role, username: 'synthetic', tokenVersion: 0, platformRole: 'STANDARD', accountDomain: 'SCHOOL', mustChangePassword: false })

function materialize(scope: StudentDevelopmentSelection, row: ReturnType<typeof selectStudentDevelopmentPlan>['slots'][number]) {
  const id = uid()
  const base = { slotKey: row.slotKey, required: row.requiredForReport, position: row.position }
  if (row.family === 'FORM_SECTION') {
    const form = studentDevelopmentFormDraft(row.logicalTool, scope)
    const section = mapCompositeSection({ id, title: form.definition.pages[0].title, position: base.position,
      items: form.definition.pages[0].questions.map((question, position) => ({
        id: uid(), formType: question.type, formLabel: question.prompt, formDefinition: question,
        formOptions: null, position, required: question.required,
      })),
    })
    const slot: CompositePublicationSlotV1 = { ...base, unitType: 'FORM_SECTION', section, sectionId: id,
      title: section.title, contextSection: false, definitionHash: compositeFormSectionDefinitionHash(section) }
    return { identity: form.identity, slot }
  }
  if (row.family === 'SCALE') {
    const scale = studentDevelopmentScaleDraft(row.logicalTool, scope)
    const slot: CompositePublicationSlotV1 = { ...base, unitType: 'SCALE', itemId: id, title: scale.title, name: scale.title,
      scaleId: id, instrumentVersion: scale.identity.contentVersion, instrumentKey: row.logicalTool, instrumentClass: 'STANDARD',
      definitionHash: scale.runtime.sourceDefinitionHash, definition: scale.content, compiledRuntime: scale.runtime,
      referenceSets: [] }
    return { identity: scale.identity, slot }
  }
  const { testType, name } = specialtyIdentities.G06
  const config = specialtyConfig({ task: 'G06', band: scope.band, form: 'A', mode: 'standard' })
  const configVersion = specialtyConfigVersion(config)
  const definition = getCognitiveV2TaskDefinition(testType, specialtyVersion, specialtyVersion)!
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: specialtyVersion })
  const sessionSnapshot = createSessionConfigSnapshot({ definition, config, configVersion,
    runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
  const report = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, specialtyVersion, specialtyVersion)!,
    profile: 'standard', baseConfig: config })
  const digest = canonicalHash(sessionSnapshot)
  const identity = { family: 'COGNITIVE' as const, testType, configVersion, engineVersion: specialtyVersion, scoringVersion: specialtyVersion,
    reportVersion: specialtyReportVersion, profile: 'standard' as const, digest }
  const slot: CompositePublicationSlotV1 = { ...base, unitType: 'COGNITIVE', itemId: id, testType, title: name,
    sessionSnapshot, profile: 'standard', resolvedConfigHash: hashResolvedConfig(config), compiledRuntime: runtime, definitionHash: digest,
    frozenReport: readFrozenReport(report.resolvedReportSnapshotEncrypted) }
  return { identity, slot, config }
}

suite('S6 three complete synthetic School assessment and reporting chains', () => {
  let seed: Awaited<ReturnType<typeof setupEducationRuntimeActors>>
  let organizationId: string, student: AuthenticatedPrincipal, counselor: AuthenticatedPrincipal, guardian: AuthenticatedPrincipal
  let policy: Parameters<typeof saveRehearsalPolicy>[2]['policy']
  const start = new Date()
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    process.env.CAMPUS_ELIGIBILITY_HMAC_KEY ||= '71'.repeat(32)
    process.env.ASSET_SIGNING_SECRET ||= 'synthetic-report-signature-key-test-only'
    seed = await setupEducationRuntimeActors(prisma, 'SCHOOL')
    organizationId = seed.organizationId
    student = actor(seed.participantUserId, 'STUDENT')
    counselor = seed.manager
    const counselorMembership = await prisma.organizationMembership.findFirstOrThrow({ where: { organizationId, userId: counselor.userId } })
    await prisma.organizationPersonaGrant.create({ data: { id: uid(), organizationId, membershipId: seed.participantMembershipId!,
      persona: 'CLIENT', grantedByUserId: seed.schoolAdmin!.userId } })
    await prisma.$executeRaw`INSERT INTO organization_counselor_client_relationships
      (id, organization_id, counselor_membership_id, client_membership_id)
      VALUES (${uid()}, ${organizationId}, ${counselorMembership.id}, ${seed.participantMembershipId})`
    guardian = actor((await prisma.user.create({ data: { username: 's6-' + uid(), accountDomain: 'SCHOOL', passwordHash: 'synthetic', role: 'PARENT' } })).id, 'PARENT')
    await prisma.parentStudentRelationship.create({ data: { id: uid(), studentUserId: student.userId, parentUserId: guardian.userId,
      approvedAt: new Date(start.getTime() - 1000), status: 'ACTIVE' } })
    const backup = await prisma.user.create({ data: { username: 's6-' + uid(), accountDomain: 'SCHOOL', passwordHash: 'synthetic', role: 'TEACHER', teacherApproved: true } })
    const membership = await prisma.organizationMembership.create({ data: { id: uid(), organizationId, userId: backup.id } })
    await prisma.organizationPersonaGrant.create({ data: { id: uid(), organizationId, membershipId: membership.id,
      persona: 'COUNSELOR', grantedByUserId: seed.schoolAdmin!.userId } })
    await prisma.organizationCapabilityGrant.create({ data: { id: uid(), organizationId, membershipId: membership.id,
      capability: 'PSYCHOLOGY_STAFF', grantedByUserId: seed.schoolAdmin!.userId } })
    policy = {
      schoolYearId: 's6-' + uid(), ownerId: counselor.userId, backupId: backup.id, contactChannel: '合成校内联系',
      emergencyChannel: '合成紧急联系', approvalRef: 'synthetic approval', consentVersion: 'synthetic-1.0.0',
      disclosureHash: canonicalHash('synthetic-H-A-approved-disclosure'),
      yearBeginsAt: new Date(start.getTime() - day).toISOString(), yearEndsAt: new Date(start.getTime() + 4 * day).toISOString(),
      windows: [0, 1, 2].map(i => ({
        day: new Date(start.getTime() + day * i).toISOString().slice(0, 10),
        opensAt: new Date(start.getTime() + day * i - 1000).toISOString(),
        closesAt: new Date(start.getTime() + day * i + 8 * 60 * 60_000).toISOString(),
      })),
    }
    await prisma.$transaction(tx => saveRehearsalPolicy(tx, seed.schoolAdmin!.userId, { organizationId, policy }, start))
  }, 35_000)
  afterAll(() => vi.unstubAllEnvs())

  async function complete(planKey: 'G_D_SCI' | 'M_A' | 'H_A') {
    const scope = { planKey, version: '1.0.0', band: 'G46', subject: planKey === 'M_A' ? 'mathematics' : 'general', role: 'student' } as const
    const selected = selectStudentDevelopmentPlan(scope)
    const compositeId = uid(), trackId = uid(), episodeId = uid(), assignmentId = uid(), executionId = uid(), attemptId = uid()
    const actorId = uid(), relationshipId = uid(), studentConsentId = uid(), guardianConsentId = uid()
    const materials = new Map(selected.slots.map(slot => [slot.logicalTool, materialize(scope, slot)]))
    const slots: StudentDevelopmentBindingCatalog['slots'] = Object.fromEntries(selected.slots.map(slot => [slot.slotKey,
      { logicalTool: slot.logicalTool, identity: materials.get(slot.logicalTool)!.identity }]))
    const compiled = await compileStudentDevelopmentDraft({ selection: scope, compositeId, form: 'A',
      catalog: { report: developmentReportIdentity, slots }, sources: {
        resolveSlot: async binding => ({ ...materials.get(binding.logicalTool)!, entry: 'SCHOOL' }),
        resolveReport: async () => developmentReportIdentity,
      } })
    if (!('publication' in compiled) || !compiled.publication) throw new Error('The exact draft could not be frozen')
    const plan = compiled.publication
    const activity = await createCampusActivity({ actor: counselor, organizationId, title: plan.title, purpose: 'STUDENT_WELLBEING' })
    const activityId = activity.id
    await allocateCampusActivityParticipants({ actor: counselor, organizationId, courseId: activityId,
      classUnitIds: [seed.classUnitId!], requestKey: uid(), expectedVersion: 1 })
    const runId = (await createCampusActivityRunDraft({ actor: counselor, organizationId, courseId: activityId, name: selected.plan.title })).id
    const persona = await prisma.organizationPersonaGrant.findFirstOrThrow({ where: {
      organizationId, membershipId: seed.participantMembershipId!, persona: 'STUDENT', revokedAt: null,
    } })
    await prisma.compositeAssessment.create({ data: { id: compositeId, code: 's6-' + compositeId, name: plan.title, createdBy: counselor.userId } })
    await saveCompositePublicationPlan(plan)
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`UPDATE campus_activities SET status='OPEN' WHERE course_id=${activityId}`
      await tx.$executeRaw`UPDATE assessment_runs SET status='PUBLISHED', published_at=now() WHERE id=${runId}`
      await tx.$executeRaw`INSERT INTO assessment_run_tracks (id,organization_id,run_id,resource_family,resource_key,resource_version,
        subject_selector,respondent_selector,requested_policy,frozen_resource_policy,resource_policy_hash)
        VALUES (${trackId},${organizationId},${runId},'BUNDLE',${compositeId},${scope.version},'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,${hash})`
      const snapshot = { personaGrantId: persona.id }
      await tx.$executeRaw`INSERT INTO assessment_run_actor_snapshots (id,organization_id,run_id,provenance_kind,user_id,membership_id,
        actor_role,snapshot_payload,snapshot_hash) VALUES (${actorId},${organizationId},${runId},'ORG_MEMBER',
          ${student.userId},${seed.participantMembershipId},'STUDENT',${JSON.stringify(snapshot)}::jsonb,${canonicalHash(snapshot)})`
      await tx.$executeRaw`INSERT INTO assessment_run_relationship_snapshots (id,organization_id,run_id,relationship_kind,
        subject_actor_snapshot_id,respondent_actor_snapshot_id,snapshot_payload,snapshot_hash)
        VALUES (${relationshipId},${organizationId},${runId},'SELF',${actorId},${actorId},'{}'::jsonb,${hash})`
      await tx.assessmentEpisode.create({ data: { id: episodeId, courseId: activityId, subjectUserId: student.userId, initiationMode: 'TEACHER_CAMPAIGN' } })
      const consentVersion = planKey === 'H_A' ? policy.consentVersion : developmentReportIdentity.version
      const disclosureHash = planKey === 'H_A' ? policy.disclosureHash : developmentReportIdentity.digest
      const consent = { subjectUserId: student.userId, purpose: feature + selected.plan.purpose + ':' + episodeId,
        visibilityScope: feature + organizationId + ':' + disclosureHash, consentVersion, consentHash: disclosureHash,
        acceptedAt: new Date(start.getTime() - 500) }
      await tx.assessmentAttemptConsent.createMany({ data: [
        { ...consent, id: studentConsentId, respondentType: 'SELF', respondentUserId: student.userId },
        { ...consent, id: guardianConsentId, respondentType: 'PARENT', respondentUserId: guardian.userId },
      ] })
      await tx.relationalAssessmentAssignment.create({ data: {
        id: assignmentId, episodeId, subjectUserId: student.userId, respondentUserId: student.userId,
        createdByUserId: counselor.userId, subjectRole: 'STUDENT', respondentRole: 'STUDENT', relationshipKind: 'SELF',
        relationshipSnapshotJson: {}, relationshipSnapshotHash: hash, perspective: 'SELF_REPORT',
        resourceKind: 'BUNDLE', resourceKey: compositeId, resourceVersion: scope.version, visibilityPolicyKey: 'PRIVATE_RESPONDENT',
        status: 'STARTED', startedAt: new Date(), consentId: studentConsentId,
      } })
      await tx.$executeRaw`UPDATE relational_assessment_assignments SET policy_domain='ORGANIZATION_RUN' WHERE id=${assignmentId}`
      if (planKey === 'H_A') await prepareSupportCase(tx, seed.schoolAdmin!.userId, { organizationId, episodeId,
        subjectId: student.userId, schoolYearId: policy.schoolYearId, publicationHash: plan.publicationHash, studentConsentId, guardianConsentId })
      await startCompositeWholeV2Attempt(tx, { id: attemptId, compositeAssessmentId: compositeId, plan, userId: student.userId,
        subjectUserId: student.userId, respondentUserId: student.userId, participantKey: student.userId, attemptNo: 1,
        episodeId, assignmentRef: assignmentId, consentId: studentConsentId, receiptOnly: false })
      await tx.$executeRaw`INSERT INTO assessment_run_executions (id,organization_id,run_id,track_id,subject_actor_snapshot_id,
        respondent_actor_snapshot_id,relationship_snapshot_id,status,relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${executionId},${organizationId},${runId},${trackId},${actorId},${actorId},${relationshipId},'STARTED',${assignmentId},'COMPOSITE',${attemptId},now())`
    })
    const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    const slotsForSubmit: Record<string, WholeV2UnitSubmitPayload> = {}
    for (const slot of plan.slots) {
      if (slot.unitType === 'FORM_SECTION') {
        slotsForSubmit[slot.slotKey] = { unitType: 'FORM_SECTION', definitionHash: slot.definitionHash, answers: [] }
      } else if (slot.unitType === 'SCALE') {
        const answerers = new Map<string, number>()
        for (const score of slot.definition.scoring.scores) {
          if (score.source.type !== 'items') throw new Error('Synthetic fixture expects individual dimensions')
          const count = score.key === 'safety' || score.key === 'emotion_cost' ? 2 : score.key === 'expectancy' ? 3 : 4
          const value = score.key === 'expectancy' ? 2 : 4
          for (const item of score.source.items.slice(0, count)) answerers.set(item.itemCode, value)
        }
        slotsForSubmit[slot.slotKey] = { unitType: 'SCALE', definitionHash: slot.definitionHash, answers:
          [...answerers].map(([itemCode, responseValue]) => ({ itemCode, responseValue })) }
      } else if (slot.unitType === 'COGNITIVE') {
        const bank = boundSpecialtyBank()
        const config = materials.get('G06')!.config!
        const binding = { attemptId, attemptEpoch: 1, publicationHash: plan.publicationHash,
          allowedSlotKeys: new Set(plan.slots.map(slot => slot.slotKey)),
          slotKey: slot.slotKey, itemId: slot.itemId, expiresAt: new Date(Date.now() + day) }
        const seed = decodeCompositeUnitSeeds(attempt.unitSeedsEncrypted!).seeds[slot.slotKey]
        let revision = 0
        const advance = async (command?: object) => {
          const result = await prisma.$transaction(tx => advanceScienceCheckpoint(tx, { binding, config, seed, bank,
            action: command ? { type: 'commit', command } : { type: 'start' }, expectedRevision: revision, now: new Date() }))
          revision = result.revision
          return result
        }
        await advance()
        for (const option of ['A', 'B']) {
          await advance({ kind: 'practice', option })
          await advance({ kind: 'next' })
        }
        let result = await advance({ kind: 'next' })
        const key = new Map(bank.G06.map(item => [item.id, item.key]))
        for (let i = 0; i < 24; i++) {
          if (result.view?.kind !== 'scienceItem') throw new Error('Formal item missing from School checkpoint')
          const itemId = result.view.item.id
          result = await advance({ kind: 'answer', itemId, choice: key.get(itemId) })
          if (i < 23) result = await advance({ kind: 'next' })
        }
        expect(result.status).toBe('LOCKED')
      }
    }
    if (planKey === 'H_A') {
      await prisma.$transaction(tx => sendStudentContact(tx, student.userId, {
        attemptId, requestId: 's6-synthetic-contact', contactPreference: '希望学校心理老师联系我',
      }))
    }
    await prisma.$transaction(tx => commitCompositeWholeFinal(tx, {
      attempt: { ...attempt, publicationHash: plan.publicationHash, organizationId }, plan,
      educationRun: { executionId, assignmentId }, submit: { submissionId: uid(), attemptEpoch: 1, publicationHash: plan.publicationHash,
        slotSetHash: plan.slotSetHash, units: slotsForSubmit },
    }))
    return { organizationId, executionId, episodeId, guardianConsentId, publicationHash: plan.publicationHash }
  }

  async function grantFixture(actorId: string, product: 'SCHOOL' | 'SURVEY', scopeId: string, publicationHash: string) {
    const grantId = uid()
    const capability = product === 'SCHOOL' ? 'report.publish' : 'data.reinterpret'
    const kind = product === 'SCHOOL' ? 'report' : 'data'
    const scopeKind = product === 'SCHOOL' ? 'ORGANIZATION' : 'PROJECT'
    // Issue only the exact synthetic grant in the disposable DB. The grant chain
    // and ownership/scope validator in the report service run without mocks.
    await prisma.$executeRaw`
      INSERT INTO content_capability_grants (id, subject_id, issuer_id, product, scope_kind, scope_id, resource_kind,
        resource_keys, capabilities, delegable_capabilities, remaining_delegation_depth, valid_from, expires_at, ancestry)
      VALUES (${grantId}, ${actorId}, ${seed.schoolAdmin!.userId}, ${product}, ${scopeKind}, ${scopeId}, ${kind},
        ARRAY[${publicationHash}]::text[], ARRAY[${capability}]::text[], '{}'::text[], 0,
        (clock_timestamp() AT TIME ZONE 'UTC') - interval '1 minute',
        (clock_timestamp() AT TIME ZONE 'UTC') + interval '15 minutes', ARRAY[${grantId}]::text[])
    `
    return grantId
  }

  it('renders G science, M motivational and H support projections from canonical FINALs, then denies revoked print', async () => {
    const gifted = await complete('G_D_SCI')
    const motivation = await complete('M_A')
    const health = await complete('H_A')
    const read = (source: { organizationId: string; executionId: string }, principal = student, print = false) =>
      prisma.$transaction(tx => readSchoolDevelopmentReport(tx, principal, { ...source, format: print ? 'print' : 'screen' }))
    const g = await read(gifted)
    expect(g.header).toMatchObject({ plan: 'G_D_SCI', audience: 'STUDENT', reference: null })
    expect(g.units.flatMap(unit => unit.metrics)).toEqual(expect.arrayContaining([
      expect.objectContaining({ metricId: 'designAccuracy', value: 1, denominator: 12, numerator: 12 }),
      expect.objectContaining({ metricId: 'evidenceAccuracy', value: 1, denominator: 12, numerator: 12 }),
    ]))
    const m = await read(motivation)
    expect(m.units.flatMap(unit => unit.metrics)).toEqual(expect.arrayContaining([
      expect.objectContaining({ metricId: 'expectancy', value: 2, denominator: 3, numerator: 6 }),
      expect.objectContaining({ metricId: 'emotion_cost', value: null, denominator: 2 }),
    ]))
    const h = await read(health)
    expect(h.contact).toMatchObject({ delivered: true, contactChannel: '合成校内联系' })
    expect(h.professionalDetail).toBeUndefined()
    expect(h.units.flatMap(unit => unit.metrics)).toEqual(expect.arrayContaining([
      expect.objectContaining({ metricId: 'safety', value: null, validN: 2 }),
    ]))
    await expect(read(health, guardian)).rejects.toThrow('REPORT_RESTRICTED')
    await expect(read(health, seed.schoolAdmin!)).rejects.toThrow('REPORT_RESTRICTED')
    await expect(read({ ...health, organizationId: uid() })).rejects.toThrow('REPORT_RESTRICTED')
    await expect(prisma.$transaction(tx => readSchoolDevelopmentReport(tx, counselor, { ...health, professional: true })))
      .rejects.toThrow('REPORT_RESTRICTED')
    const pro = await prisma.$transaction(tx => readSchoolDevelopmentReport(tx, counselor, { ...health, professional: true }, true))
    expect(pro.professionalDetail).toMatchObject({ delivery: 'OPEN', answers: expect.any(Array) })
    const teacher = actor((await prisma.user.create({ data: { username: 's6-teacher-' + uid(), accountDomain: 'SCHOOL',
      passwordHash: 'synthetic', role: 'TEACHER', teacherApproved: true } })).id, 'TEACHER')
    const teacherMember = await prisma.organizationMembership.create({ data: { id: uid(), organizationId, userId: teacher.userId } })
    await prisma.organizationPersonaGrant.create({ data: { id: uid(), organizationId, membershipId: teacherMember.id,
      persona: 'TEACHER', grantedByUserId: seed.schoolAdmin!.userId } })
    await prisma.$executeRaw`INSERT INTO organization_staff_class_assignments (id, organization_id, membership_id, class_unit_id, staff_role)
      VALUES (${uid()}, ${organizationId}, ${teacherMember.id}, ${seed.classUnitId}, 'TEACHING')`
    const contentGrantId = await grantFixture(counselor.userId, 'SCHOOL', organizationId, health.publicationHash)
    const share = { ...health, viewerId: teacher.userId, audience: 'TEACHER' as const, approvalRef: 'synthetic reviewed action', contentGrantId }
    await expect(read(health, teacher)).rejects.toThrow('REPORT_RESTRICTED')
    await prisma.$transaction(tx => recordDevelopmentReportShare(tx, counselor, { ...share, decision: 'APPROVE' }, true))
    const teacherReport = await read(health, teacher)
    expect(teacherReport).toMatchObject({ units: [], status: 'SHARED_ACTION' })
    expect(teacherReport).not.toHaveProperty('professionalDetail')
    await prisma.$transaction(tx => recordDevelopmentReportShare(tx, counselor, { ...share, decision: 'REVOKE' }, true))
    await expect(read(health, teacher, true)).rejects.toThrow('REPORT_RESTRICTED')

    const researcherId = (await prisma.user.create({ data: { username: 's6-research-' + uid(), accountDomain: 'SURVEY',
      passwordHash: 'synthetic', role: 'TEACHER' } })).id
    const projectId = uid(), researchGuardianId = uid()
    await prisma.$transaction(async tx => {
      const login = 's6-' + researcherId.slice(0, 24)
      await tx.surveyAccount.create({ data: { userId: researcherId, loginName: login, normalizedLogin: login } })
      await tx.surveyResearcherGrant.create({ data: { userId: researcherId, grantedBy: seed.schoolAdmin!.userId, status: 'ACTIVE' } })
      await tx.surveyMfaCredential.create({ data: { userId: researcherId, enabled: true, secretCipher: 'synthetic fixture' } })
      await tx.surveyProject.create({ data: { id: projectId, ownerUserId: researcherId, title: '合成研究', collectionMode: 'SINGLE_UNLINKED' } })
      const digest = developmentResearchDisclosureHash(projectId, motivation.publicationHash)
      const consent = { subjectUserId: student.userId, purpose: feature + 'research:' + projectId + ':' + motivation.episodeId,
        visibilityScope: feature + organizationId + ':' + digest, consentHash: digest,
        consentVersion: developmentReportIdentity.version, acceptedAt: new Date() }
      await tx.assessmentAttemptConsent.createMany({ data: [
        { ...consent, id: uid(), respondentType: 'SELF', respondentUserId: student.userId },
        { ...consent, id: researchGuardianId, respondentType: 'PARENT', respondentUserId: guardian.userId },
      ] })
    })
    const researchShare = { ...motivation, viewerId: researcherId, projectId, audience: 'RESEARCHER' as const,
      approvalRef: 'synthetic research approval', contentGrantId: await grantFixture(counselor.userId, 'SCHOOL', organizationId, motivation.publicationHash) }
    const request = { organizationId, executionId: motivation.executionId, projectId,
      grantId: await grantFixture(researcherId, 'SURVEY', projectId, motivation.publicationHash) }
    await expect(prisma.$transaction(tx => prepareDevelopmentExport(tx, researcherId, request))).rejects.toThrow('REPORT_RESTRICTED')
    await prisma.$transaction(tx => recordDevelopmentReportShare(tx, counselor, { ...researchShare, decision: 'APPROVE' }, true))
    const exportRequest = await prisma.$transaction(tx => prepareDevelopmentExport(tx, researcherId, request))
    const exported = await prisma.$transaction(tx => downloadDevelopmentExport(tx, researcherId, projectId, exportRequest.ticket))
    expect(exported.csv).toContain('"participant_project_id"')
    expect(exported.csv).not.toContain(student.userId)
    expect(exported.csv).not.toContain(organizationId)
    expect(exported.manifest.rowCount).toBeGreaterThan(0)
    await prisma.assessmentAttemptConsent.update({ where: { id: researchGuardianId }, data: { revokedAt: new Date() } })
    await expect(prisma.$transaction(tx => downloadDevelopmentExport(tx, researcherId, projectId, exportRequest.ticket)))
      .rejects.toThrow('REPORT_RESTRICTED')

    expect(await read(health, student, true)).toEqual(h)
    await prisma.assessmentAttemptConsent.update({ where: { id: health.guardianConsentId }, data: { revokedAt: new Date() } })
    await expect(read(health, student, true)).rejects.toThrow('CONSENT_MISSING')
  }, 90_000)
})
