import type { Request, Response } from 'express'
import { generateToken } from '../../utils/jwt'
import { SURVEY_AUTH_COOKIE_NAME } from '../../utils/authCookies'
import { prepareDevelopmentResearch, downloadDevelopmentResearch } from '../../modules/student-development/reports/routes'
import { acceptRunExecutionConsent } from '../../modules/assessment-run/consent'
import { prepareRehearsalTrack } from '../../modules/student-development/rehearsal-prepare'
import { specialtyConfigSchema } from '../../modules/student-development/specialty/identity'
import { startAssessmentRunExecution } from '../../modules/assessment-run/startExecution'
import { publishAssessmentRun } from '../../modules/assessment-run/publish'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { decodeCompositeUnitSeeds } from '../../modules/assessment-runtime/composite-final.codec'
import { commitCompositeWholeFinal, type WholeV2UnitSubmitPayload } from '../../modules/assessment-runtime/composite-final.writer'
import { createCampusActivity, readCampusActivity, changeCampusActivityStatus } from '../../modules/campus/activity.service'
import { createCampusActivityRunDraft } from '../../modules/campus/activity.runs'
import { allocateCampusActivityParticipants } from '../../modules/campus/activity.allocation'
import { selectStudentDevelopmentPlan } from '../../modules/student-development/plans'
import { developmentReportIdentity } from '../../modules/student-development/reports/report-content'
import * as history from '../../modules/student-development/reports/history'
import * as reportContent from '../../modules/student-development/reports/report-content'
import * as declarations from '../../modules/student-development/plans'
import * as scaleMaterials from '../../modules/student-development/scale-materials'
import { loadCompositePublicationPlan } from '../../modules/assessment-runtime/composite-publication-plan'
import { assureDevelopmentReportConsents, developmentResearchDisclosureHash, identifyDevelopmentExecution } from '../../modules/student-development/reports/authority'
import { downloadDevelopmentExport, prepareDevelopmentExport } from '../../modules/student-development/reports/research-export'
import { readSchoolDevelopmentReport, recordDevelopmentReportShare } from '../../modules/student-development/reports/service'
import { developmentReportFromFinal, readDevelopmentFinal, readDevelopmentGroupSources } from '../../modules/student-development/reports/source'
import { boundSpecialtyBank } from '../../modules/student-development/specialty/materials'
import { advanceScienceCheckpoint } from '../../modules/student-development/specialty/science-checkpoint'
import { prepareSupportCase, saveRehearsalPolicy } from '../../modules/student-development/support/admission.service'
import { sendStudentContact } from '../../modules/student-development/support/delivery.service'
import type { AuthenticatedPrincipal } from '../../types'
import { setupEducationRuntimeActors } from '../integration/educationLibraryRuntimeFixture'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

vi.mock('../../modules/student-development/specialty/materials', async importOriginal => {
  const original = await importOriginal<typeof import('../../modules/student-development/specialty/materials')>()
  const { syntheticSpecialtyBank } = await import('./fixtures/specialty-synthetic')
  const synthetic = { ...syntheticSpecialtyBank, G06: [
    ...syntheticSpecialtyBank.G06,
    ...syntheticSpecialtyBank.G06.map(item => ({ ...item, form: 'B' as const, id: item.id.replace('G06-A-', 'G06-B-') })),
  ] }
  return { ...original, boundSpecialtyBank: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
    ? original.boundSpecialtyBank() : synthetic }
})

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const uid = randomUUID
const feature = 'student-development:'
const day = 24 * 60 * 60_000
const actor = (userId: string, role: AuthenticatedPrincipal['role']): AuthenticatedPrincipal =>
  ({ userId, role, username: 'synthetic', tokenVersion: 0, platformRole: 'STANDARD', accountDomain: 'SCHOOL', mustChangePassword: false })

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
    const activity = await createCampusActivity({ actor: counselor, organizationId, title: selected.plan.title, purpose: 'STUDENT_WELLBEING' })
    const activityScope = { actor: counselor, organizationId, courseId: activity.id }
    await allocateCampusActivityParticipants({ ...activityScope, classUnitIds: [seed.classUnitId!], requestKey: uid(), expectedVersion: 1 })
    const run = await createCampusActivityRunDraft({ ...activityScope, name: selected.plan.title })
    const workflow = { ...activityScope, runId: run.id }
    const input = { requestId: uid(), selection: scope, subjectMembershipId: seed.participantMembershipId!, expectedVersion: run.version }
    const prepare = (body: typeof input) => prisma.$transaction(tx => prepareRehearsalTrack(tx, workflow, body))
    const prepared = await prepare(input)
    expect(await prepare(input)).toEqual(prepared)
    await expect(prepare({ ...input, subjectMembershipId: uid() })).rejects.toThrow('REFERENCE_MISMATCH')
    const plan = await loadCompositePublicationPlan(prepared.publicationHash)
    const draft = await readCampusActivity(activityScope)
    const submitted = await changeCampusActivityStatus({ ...activityScope, action: 'SUBMIT', expectedVersion: draft.version })
    await changeCampusActivityStatus({ ...activityScope, action: 'OPEN', expectedVersion: submitted.version })
    await publishAssessmentRun({ organizationId, runId: run.id, actorUserId: counselor.userId, expectedVersion: run.version + 1 })
    const [allocation] = await prisma.$queryRaw<{ executionId: string; episodeId: string; assignmentId: string }[]>`
      SELECT e.id AS "executionId",a.episode_id AS "episodeId",a.id AS "assignmentId" FROM assessment_run_executions e
      JOIN relational_assessment_assignments a ON a.id=e.relational_assignment_id
      WHERE e.organization_id=${organizationId} AND e.run_id=${run.id} AND e.track_id=${prepared.trackId}
        AND a.subject_user_id=${student.userId} AND a.respondent_user_id=${student.userId}`
    expect(allocation).toBeDefined()
    const { executionId, episodeId, assignmentId } = allocation
    if (planKey === 'M_A') {
      await expect(startAssessmentRunExecution({ executionId, actorUserId: student.userId })).rejects.toMatchObject({ code: 'CONSENT_MISSING' })
      expect(await prisma.compositeAssessmentAttempt.count({ where: { assignmentRef: assignmentId } })).toBe(0)
    }
    // The two independent project consents are supplied by synthetic signers; the preparer cannot grant either.
    const studentConsentId = uid(), guardianConsentId = uid()
    const consentVersion = planKey === 'H_A' ? policy.consentVersion : developmentReportIdentity.version
    const disclosureHash = planKey === 'H_A' ? policy.disclosureHash : developmentReportIdentity.digest
    const consent = { subjectUserId: student.userId, purpose: feature + selected.plan.purpose + ':' + episodeId,
      visibilityScope: feature + organizationId + ':' + disclosureHash, consentVersion, consentHash: disclosureHash, acceptedAt: new Date() }
    await prisma.assessmentAttemptConsent.createMany({ data: [
      { ...consent, id: studentConsentId, respondentType: 'SELF', respondentUserId: student.userId },
      { ...consent, id: guardianConsentId, respondentType: 'PARENT', respondentUserId: guardian.userId },
    ] })
    if (planKey === 'H_A') await prisma.$transaction(tx => prepareSupportCase(tx, seed.schoolAdmin!.userId, { organizationId, episodeId,
      subjectId: student.userId, schoolYearId: policy.schoolYearId, publicationHash: plan.publicationHash, studentConsentId, guardianConsentId }))
    const started = await startAssessmentRunExecution({ executionId, actorUserId: student.userId })
    if (started.state !== 'STARTED') throw new Error('Native School Run did not start the assigned rehearsal')
    const attemptId = started.runtimeBindingRef
    const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    expect(attempt.publicationHash).toBe(prepared.publicationHash)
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
        const config = specialtyConfigSchema.parse(slot.sessionSnapshot.config)
        if (config.task !== 'G06') throw new Error('Expected the frozen science task')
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

  it('allocates parent and authorized professional variants to the actual School relationship', async () => {
    const counselorMembership = await prisma.organizationMembership.findFirstOrThrow({ where: { organizationId, userId: counselor.userId } })
    for (const role of ['parent', 'psychologist_or_authorized_reviewer'] as const) {
      const activity = await createCampusActivity({ actor: counselor, organizationId, title: '合成多角色排练', purpose: 'STUDENT_WELLBEING' })
      const activityScope = { actor: counselor, organizationId, courseId: activity.id }
      await allocateCampusActivityParticipants({ ...activityScope, classUnitIds: [seed.classUnitId!], requestKey: uid(), expectedVersion: 1 })
      const run = await createCampusActivityRunDraft({ ...activityScope, name: '合成分配' })
      const parent = role === 'parent'
      const input = { requestId: uid(), expectedVersion: run.version, subjectMembershipId: seed.participantMembershipId!,
        ...(!parent ? { respondentMembershipId: counselorMembership.id } : {}), selection: {
          planKey: parent ? 'G_E_P' : 'H_C_REVIEW', version: '1.0.0', band: 'G46' as const, subject: 'general' as const, role } }
      const prepared = await prisma.$transaction(tx => prepareRehearsalTrack(tx, { ...activityScope, runId: run.id }, input))
      const draft = await readCampusActivity(activityScope)
      const submitted = await changeCampusActivityStatus({ ...activityScope, action: 'SUBMIT', expectedVersion: draft.version })
      await changeCampusActivityStatus({ ...activityScope, action: 'OPEN', expectedVersion: submitted.version })
      await publishAssessmentRun({ organizationId, runId: run.id, actorUserId: counselor.userId, expectedVersion: run.version + 1 })
      const pairs = await prisma.$queryRaw<{executionId: string; episodeId: string; subjectId: string; respondentId: string; relationship: string}[]>`
        SELECT e.id AS "executionId",a.episode_id AS "episodeId",a.subject_user_id AS "subjectId",a.respondent_user_id AS "respondentId",a.relationship_kind AS relationship
        FROM assessment_run_executions e JOIN relational_assessment_assignments a ON a.id=e.relational_assignment_id
        WHERE e.run_id=${run.id} AND e.track_id=${prepared.trackId}`
      expect(pairs).toHaveLength(1)
      expect(pairs[0]).toMatchObject({ subjectId: student.userId, respondentId: parent ? guardian.userId : counselor.userId,
        relationship: parent ? 'PARENT_CHILD' : 'COUNSELOR_CLIENT' })
      const { executionId, episodeId, respondentId } = pairs[0]
      if (parent) await acceptRunExecutionConsent({ executionId, actorUserId: respondentId })
      const consentVersion = parent ? developmentReportIdentity.version : policy.consentVersion
      const disclosureHash = parent ? developmentReportIdentity.digest : policy.disclosureHash
      const purpose = selectStudentDevelopmentPlan(input.selection).plan.purpose
      const consent = { subjectUserId: student.userId, purpose: feature + purpose + ':' + episodeId,
        visibilityScope: feature + organizationId + ':' + disclosureHash, consentVersion, consentHash: disclosureHash, acceptedAt: new Date() }
      const studentConsentId = uid(), guardianConsentId = uid()
      await prisma.assessmentAttemptConsent.createMany({ data: [
        { ...consent, id: studentConsentId, respondentType: 'SELF', respondentUserId: student.userId },
        { ...consent, id: guardianConsentId, respondentType: 'PARENT', respondentUserId: guardian.userId },
      ] })
      if (!parent) await prisma.$transaction(tx => prepareSupportCase(tx, counselor.userId, { organizationId, episodeId,
        subjectId: student.userId, schoolYearId: policy.schoolYearId, publicationHash: prepared.publicationHash,
        studentConsentId, guardianConsentId, professionalReason: '合成专业复核' }))
      const started = await startAssessmentRunExecution({ executionId, actorUserId: respondentId })
      expect(started.state).toBe('STARTED')
    }
  }, 60_000)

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

  it('E25 reads the original FINAL after a new report and declaration are registered and rejects revoked consent', async () => {
    const execution = await complete('M_A')
    const read = () => prisma.$transaction(tx => readSchoolDevelopmentReport(tx, student, execution))
    const before = await read()
    const publication = await loadCompositePublicationPlan(execution.publicationHash)
    const original = reportContent.developmentReportV1
    const nextText = { ...original.text, header: 'Synthetic R2' }
    const next = { text: nextText, identity: { ...original.identity, version: '2.0.0', digest: canonicalHash(nextText) } }
    const nextManifest = structuredClone(declarations.developmentManifestV1)
    nextManifest.plans[0].title = 'Unrelated v2 declaration'
    const resolve = history.createDevelopmentReportHistory([declarations.developmentManifestV1, nextManifest], [original, next])
    try {
      vi.spyOn(history, 'developmentReportSelection').mockImplementation(resolve)
      vi.spyOn(reportContent, 'developmentReportIdentity', 'get').mockReturnValue(next.identity)
      vi.spyOn(reportContent, 'developmentReportText', 'get').mockReturnValue(next.text)
      vi.spyOn(declarations, 'studentDevelopmentManifestHash', 'get').mockReturnValue(canonicalHash(nextManifest))
      // The old C/P/R has also been withdrawn from the new-assignment adapter.
      vi.spyOn(scaleMaterials, 'studentDevelopmentScaleDraft').mockImplementation(() => { throw new Error('withdrawn for new use') })
      expect(resolve({ ...publication, studentDevelopmentReport: next.identity,
        studentDevelopment: { ...publication.studentDevelopment!, declarationHash: canonicalHash(nextManifest) },
      }).report.identity.version).toBe('2.0.0')
      expect(await read()).toEqual(before)
      expect(before.header.templateVersion).toBe('1.0.0')
      await prisma.assessmentAttemptConsent.update({ where: { id: execution.guardianConsentId }, data: { revokedAt: new Date() } })
      await expect(read()).rejects.toThrow('REPORT_RESTRICTED')
    } finally { vi.restoreAllMocks() }
  }, 60_000)

  it('renders G science, M motivational and H support projections from canonical FINALs, then denies revoked print', async () => {
    const gifted = await complete('G_D_SCI')
    const motivation = await complete('M_A')
    const health = await complete('H_A')
    await prisma.$transaction(async tx => {
      const bindings = []
      const singles = []
      for (const scope of [motivation, health]) {
        const binding = await identifyDevelopmentExecution(tx, scope)
        await assureDevelopmentReportConsents(tx, binding)
        bindings.push(binding)
        const final = await readDevelopmentFinal(tx, binding)
        singles.push({ view: await developmentReportFromFinal(tx, final), hash: final.meta.factsHash })
      }
      expect(await readDevelopmentGroupSources(tx, bindings)).toEqual(singles)
      await expect(readDevelopmentGroupSources(tx, [{ ...bindings[0], organizationId: uid() }]))
        .rejects.toThrow('REPORT_RESTRICTED')
    })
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
      const digest = developmentResearchDisclosureHash(projectId, motivation.publicationHash, developmentReportIdentity.digest)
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
    const invoke = async (handler: typeof prepareDevelopmentResearch, body: unknown, age: number) => {
      const token = generateToken({ userId: researcherId, username: 'synthetic-researcher', role: 'TEACHER',
        tokenVersion: 0, accountDomain: 'SURVEY', mfaVerifiedAt: Math.floor(Date.now() / 1000) - age })
      const req = { user: { userId: researcherId, tokenVersion: 0 }, params: { projectId }, body,
        headers: { cookie: SURVEY_AUTH_COOKIE_NAME + '=' + token } } as unknown as Request
      const res = { setHeader: vi.fn(), status: vi.fn().mockReturnThis(), json: vi.fn() }
      const next = vi.fn()
      await handler(req, res as unknown as Response, next)
      expect(next).not.toHaveBeenCalled()
      return res
    }
    const { projectId: _projectId, ...selection } = request
    expect((await invoke(prepareDevelopmentResearch, selection, 301)).status).toHaveBeenCalledWith(403)
    const prepared = await invoke(prepareDevelopmentResearch, selection, 0)
    const exportRequest = prepared.json.mock.calls[0][0].data as { ticket: string }
    expect(exportRequest.ticket).toBeTruthy()
    const download = { ticket: exportRequest.ticket }
    expect((await invoke(downloadDevelopmentResearch, download, 301)).status).toHaveBeenCalledWith(403)
    const downloaded = await invoke(downloadDevelopmentResearch, download, 0)
    const exported = downloaded.json.mock.calls[0][0].data as Awaited<ReturnType<typeof downloadDevelopmentExport>>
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
