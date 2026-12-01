import express from 'express'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { getOrCreateOrganizationEpisodeAllocationInTransaction } from '../../modules/assessment-run/episodeAllocation'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { decodeCompositeFinalFacts } from '../../modules/assessment-runtime/composite-final.codec'
import { buildCompositePublicationPlan, saveCompositePublicationPlan, type CompositePublicationCognitiveSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { getCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, hashResolvedConfig, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { seedStandaloneTaskAttempt } from './fixtures/standalone-task-attempt'
import { mountCompositeWholeV2Routes, startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { emotionConfig, emotionConfigVersion, emotionTestType, emotionVersion, type EmotionConfig } from '../../modules/student-development/emotion/identity'
import { boundEmotionBank } from '../../modules/student-development/emotion/materials'
import { specialtyConfig, specialtyConfigVersion, specialtyIdentities, specialtyVersion, type SpecialtyConfig } from '../../modules/student-development/specialty/identity'
import * as specialtyMaterials from '../../modules/student-development/specialty/materials'
import {
  assignWorkReview, listWorkReviews, readFinalWorkReviewOutcome, readWorkReview, readWorkReviewOutcome, submitWorkRating,
} from '../../modules/student-development/specialty/work-review.service'
import { createSqlRelationalAssignmentRepository } from '../../modules/assessment-relational/repository'
import { readCompositeFinalFacts } from '../../modules/assessment-runtime/composite-final.reader'
import { reviewedDevelopmentReport } from '../../modules/student-development/reports/reviewed-work'
import { studentDevelopmentManifestHash } from '../../modules/student-development/plans'
import { developmentReportIdentity } from '../../modules/student-development/reports/report-content'
import { readDevelopmentFinal } from '../../modules/student-development/reports/source'
import type { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { syntheticSpecialtyBank } from './fixtures/specialty-synthetic'

vi.mock('../../modules/student-development/emotion/materials', async importOriginal => {
  const actual = await importOriginal<typeof import('../../modules/student-development/emotion/materials')>()
  return { ...actual, boundEmotionBank: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH ? actual.boundEmotionBank()
    : Array.from({ length: 14 }, (_, i) => ({
      id: 'synthetic-h01-' + i, task: 'H01', band: 'G46', form: 'A', stage: i < 2 ? 'PRACTICE' : 'FORMAL', domain: 'cause',
      stem: '合成情境问题', stimulus: { scene: '此场景用于自动化验收。' },
      options: ['A', 'B', 'C', 'D'].map(id => ({ id, value: '合成选项 ' + id })), key: 'A',
    })) }
})
vi.mock('../../modules/student-development/specialty/materials', async importOriginal => {
  const actual = await importOriginal<typeof import('../../modules/student-development/specialty/materials')>()
  return { ...actual, boundSpecialtyBank: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
    ? actual.boundSpecialtyBank() : syntheticSpecialtyBank }
})
const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const bandForm = { band: 'G46', form: 'A' } as const
const hour = 3_600_000

suite('S4 linked School visitors and blind work reviews on isolated PostgreSQL', () => {
  const studentId = randomUUID()
  const proctorId = randomUUID()
  const guardianId = randomUUID()
  const adminId = randomUUID()
  const raters = [randomUUID(), randomUUID(), randomUUID()] as [string, string, string]
  const org = randomUUID()
  const run = randomUUID()
  const studentSnapshot = randomUUID()
  const proctorSnapshot = randomUUID()
  const self = randomUUID()
  const teacher = randomUUID()
  const hash = canonicalHash({})
  const wall = Date.now()
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string

  async function visit(config: SpecialtyConfig | EmotionConfig) {
    const id = randomUUID()
    const compositeId = randomUUID()
    const itemId = randomUUID()
    const track = randomUUID()
    const assignmentId = randomUUID()
    const executionId = randomUUID()
    const consentId = randomUUID()
    const issuanceId = randomUUID()
    const projectGuardianConsentId = randomUUID()
    const { testType, name } = 'task' in config ? specialtyIdentities[config.task]
      : { testType: emotionTestType, name: '校园情绪理解与情境证据' }
    const version = 'task' in config ? specialtyVersion : emotionVersion
    const configVersion = 'task' in config ? specialtyConfigVersion(config) : emotionConfigVersion(config)
    const proctored = 'task' in config && (config.task === 'G05' || config.task === 'G07')
    const actor = proctored ? proctorId : studentId
    const actorRole = proctored ? 'TEACHER' : 'STUDENT'
    const relation = proctored ? 'CLASS_TEACHER_STUDENT' : 'SELF'
    const roleSnapshot = proctored ? proctorSnapshot : studentSnapshot
    const definition = getCognitiveV2TaskDefinition(testType, version, version)!
    const runtime = compileCognitiveRuntime({ definition, instrumentVersion: version })
    const snapshot = createSessionConfigSnapshot({ definition, config, configVersion,
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
    const frozen = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, version, version)!,
      profile: 'standard', baseConfig: config })
    const slot: CompositePublicationCognitiveSlot = { slotKey: proctored ? 'slot_2' : 'cognitive:' + itemId, itemId, testType, unitType: 'COGNITIVE', title: name,
      required: true, position: 0, profile: 'standard', definitionHash: canonicalHash(snapshot), resolvedConfigHash: hashResolvedConfig(config),
      sessionSnapshot: snapshot, compiledRuntime: runtime, frozenReport: readFrozenReport(frozen.resolvedReportSnapshotEncrypted) }
    const plan = buildCompositePublicationPlan({ compositeId, title: name, slots: [slot],
      ...(proctored ? { studentDevelopment: { planKey: config.task === 'G05' ? 'G_D_MATH' : 'G_D_CREATIVE',
        version, role: 'school_proctor', band: bandForm.band, subject: 'general', declarationHash: studentDevelopmentManifestHash },
        studentDevelopmentReport: developmentReportIdentity } : {}) })
    await saveCompositePublicationPlan(plan)
    await prisma.$transaction(async tx => {
      await tx.compositeAssessment.create({ data: { id: compositeId, code: 's4-' + compositeId, name, createdBy: adminId } })
      await tx.$executeRaw`INSERT INTO assessment_run_tracks (id,organization_id,run_id,resource_family,resource_key,resource_version,
        subject_selector,respondent_selector,requested_policy,frozen_resource_policy,resource_policy_hash)
        VALUES (${track},${org},${run},'BUNDLE',${compositeId},${version},
          '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,${hash})`
      const { assessmentEpisodeId: episodeId } = await getOrCreateOrganizationEpisodeAllocationInTransaction(tx, {
        organizationId: org, runId: run, trackId: track, subjectActorSnapshotId: studentSnapshot, initiatedByUserId: adminId,
      })
      const consent = { subjectUserId: studentId, respondentUserId: actor, respondentType: actorRole === 'TEACHER' ? 'TEACHER' : 'SELF',
        consentVersion: 'synthetic', consentHash: hash, purpose: 'organization_run:BUNDLE:' + compositeId + ':' + version,
        visibilityScope: 'PRIVATE_RESPONDENT', shareTargetsJson: [] }
      if (proctored) await tx.assessmentAttemptConsent.create({ data: { id: issuanceId, ...consent, acceptedAt: null } })
      await tx.assessmentAttemptConsent.create({ data: {
        id: consentId, priorConsentId: proctored ? issuanceId : null, ...consent, acceptedAt: new Date(wall - hour),
      } })
      const recordedAt = new Date().toISOString()
      const relationship = { schemaVersion: 1, relationshipKind: relation, relationshipRef: null, subjectUserId: studentId, subjectRole: 'STUDENT',
        respondentUserId: actor, respondentRole: actorRole, courseId: null, verifiedAt: recordedAt, facts: {} } as const
      await createSqlRelationalAssignmentRepository(tx).create({
        assignmentId, episodeId, subjectUserId: studentId, respondentUserId: actor, createdByUserId: adminId,
        subjectRole: 'STUDENT', respondentRole: actorRole, relationshipKind: relation,
        relationshipSnapshot: relationship, relationshipSnapshotHash: canonicalHash(relationship), relationshipRef: null,
        applicabilityHash: hash, analysisMode: 'INDIVIDUAL_ONLY', minimumRespondents: null, perspective: proctored ? 'OBSERVER_REPORT' : 'SELF_REPORT',
        resourceKind: 'BUNDLE', resourceKey: compositeId, resourceVersion: version,
        visibilityPolicyKey: 'observer_private_respondent_v1', policyDomain: 'ORGANIZATION_RUN', status: 'STARTED', startedAt: recordedAt,
        createdAt: recordedAt, completedAt: null, revokedAt: null, consentId: proctored ? issuanceId : consentId,
      })
      if (proctored) await tx.assessmentAttemptConsent.createMany({ data: [
        { id: randomUUID(), respondentUserId: studentId, respondentType: 'SELF' },
        { id: projectGuardianConsentId, respondentUserId: guardianId, respondentType: 'PARENT' },
      ].map(row => ({ ...row, subjectUserId: studentId, consentVersion: developmentReportIdentity.version, consentHash: hash,
        purpose: 'student-development:DEVELOPMENT:' + episodeId, visibilityScope: 'student-development:' + org + ':' + developmentReportIdentity.digest,
        acceptedAt: new Date(wall - hour) })) })
      const startAttempt = proctored ? startCompositeWholeV2Attempt : seedStandaloneTaskAttempt
      await startAttempt(tx, { id, compositeAssessmentId: compositeId, plan, userId: actor,
        subjectUserId: studentId, respondentUserId: actor, participantKey: 's4-' + actor, attemptNo: 1,
        episodeId, assignmentRef: assignmentId, consentId, receiptOnly: false })
      await tx.$executeRaw`INSERT INTO assessment_run_executions (id,organization_id,run_id,track_id,subject_actor_snapshot_id,
        respondent_actor_snapshot_id,relationship_snapshot_id,status,relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${executionId},${org},${run},${track},${studentSnapshot},${roleSnapshot},${proctored ? teacher : self},
          'STARTED',${assignmentId},'COMPOSITE',${id},now())`
    })
    return { id, plan, slot, executionId, assignmentId, consentId, issuanceId, projectGuardianConsentId, actor, actorRole }
  }
  const visits = new Map<string, Awaited<ReturnType<typeof visit>>>()
  async function add(config: SpecialtyConfig | EmotionConfig) {
    const current = await visit(config)
    visits.set(current.id, current)
    return current
  }

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    await prisma.$transaction(async tx => {
      for (const id of [studentId, proctorId, adminId, ...raters]) {
        await tx.user.create({ data: { id, username: 's4-' + id, passwordHash: 'synthetic',
          role: id === studentId ? 'STUDENT' : 'TEACHER', teacherApproved: id !== studentId, accountDomain: 'SCHOOL' } })
      }
      await tx.user.create({ data: { id: guardianId, username: 's4-' + guardianId, passwordHash: 'synthetic', role: 'PARENT', accountDomain: 'SCHOOL' } })
      await tx.parentStudentRelationship.create({ data: { id: randomUUID(), parentUserId: guardianId, studentUserId: studentId,
        status: 'ACTIVE', approvedAt: new Date(wall - hour) } })
      await tx.organization.create({ data: { id: org, name: 'S4 synthetic School', productDomain: 'SCHOOL', createdByUserId: adminId } })
      const members = new Map()
      for (const id of [studentId, proctorId, adminId, ...raters]) {
        const account = await tx.organizationMembership.create({ data: { id: randomUUID(), organizationId: org, userId: id, orgRole: 'MEMBER' } })
        members.set(id, account.id)
      }
      await tx.$executeRaw`INSERT INTO education_product_entitlements (organization_id,product,granted_by_user_id)
        VALUES (${org},'HUISCHOOL',${adminId})`
      await tx.$executeRaw`INSERT INTO education_product_role_grants (id,organization_id,membership_id,product,role,granted_by_user_id)
        VALUES (${randomUUID()},${org},${members.get(adminId)},'HUISCHOOL','PRODUCT_ADMIN',${adminId})`
      await tx.$executeRaw`INSERT INTO assessment_runs (id,organization_id,name,status,version,created_by_user_id,published_at)
        VALUES (${run},${org},'S4 synthetic case','PUBLISHED',1,${adminId},now())`
      const course = await tx.course.create({ data: { title: '合成作品演练', courseCode: 's4-' + run, creatorId: adminId,
        courseType: 'CAMPUS_ACTIVITY', organizationId: org, isRecruiting: false } })
      await tx.$executeRaw`INSERT INTO campus_activities (course_id,organization_id,owner_membership_id,purpose,status)
        VALUES (${course.id},${org},${members.get(adminId)},'STUDENT_WELLBEING','OPEN')`
      await tx.$executeRaw`INSERT INTO campus_activity_runs (course_id,organization_id,run_id,bound_by_user_id)
        VALUES (${course.id},${org},${run},${adminId})`
      for (const [id, userId, role] of [[studentSnapshot, studentId, 'STUDENT'], [proctorSnapshot, proctorId, 'TEACHER']]) {
        await tx.$executeRaw`INSERT INTO assessment_run_actor_snapshots (id,organization_id,run_id,provenance_kind,user_id,membership_id,
          actor_role,snapshot_payload,snapshot_hash) VALUES (${id},${org},${run},'ORG_MEMBER',
            ${userId},${members.get(userId)},${role},'{}'::jsonb,${hash})`
      }
      for (const [id, kind, respondent] of [[self, 'SELF', studentSnapshot], [teacher, 'CLASS_TEACHER_STUDENT', proctorSnapshot]]) {
        await tx.$executeRaw`INSERT INTO assessment_run_relationship_snapshots (id,organization_id,run_id,relationship_kind,
          subject_actor_snapshot_id,respondent_actor_snapshot_id,snapshot_payload,snapshot_hash)
          VALUES (${id},${org},${run},${kind},${studentSnapshot},${respondent},'{}'::jsonb,${hash})`
      }
    })
    const router = express.Router()
    mountCompositeWholeV2Routes(router, {
      schoolLearningSteps: true,
      middleware: [(req, _res, next) => {
        const visit = visits.get(req.params.attemptId)!
        req.user = { userId: req.get('x-test-actor') ?? visit.actor,
          role: (req.get('x-test-role') ?? visit.actorRole) as UserRole, accountDomain: 'SCHOOL' } as NonNullable<typeof req.user>
        next()
      }],
      authorizeAttempt: async req => {
        const current = visits.get(req.params.attemptId)!
        const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: current.id } })
        return { plan: current.plan, audience: 'authenticated',
          attempt: { ...attempt, publicationHash: current.plan.publicationHash, organizationId: org },
          educationRun: { executionId: current.executionId, assignmentId: current.assignmentId },
          verifyAuthorityInTx: async () => {}, checkpointExpiresAt: now => new Date(now.getTime() + 24 * hour) }
      },
    })
    const app = express()
    app.use(express.json(), router)
    server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)) })
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  }, 15_000)
  afterAll(async () => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  })

  function client(current: Awaited<ReturnType<typeof visit>>) {
    const { id, slot, plan } = current
    const path = '/learning/' + encodeURIComponent(slot.slotKey)
    let revision = 0
    const send = async (route: string, body: object, headers: Record<string, string> = {}) => {
      const response = await fetch(base + '/' + id + '/v2' + route, { method: 'POST',
        headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
      return { status: response.status, body: await response.json() }
    }
    const request = (command?: object) => ({ attemptEpoch: 1, expectedRevision: revision,
      action: command ? { type: 'commit', command } : { type: 'start' } })
    const step = async (command?: object) => {
      const result = await send(path, request(command))
      expect(result.status, JSON.stringify(result.body)).toBe(200)
      revision = result.body.data.revision
      expect(JSON.stringify(result.body)).not.toMatch(/"key"|initialFinalHash|caseBinding/)
      return result.body.data
    }
    const submit = () => send('/whole/submit', { submissionId: 's4-final-' + randomUUID(), publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, attemptEpoch: 1, units: {} })
    return { path, send, request, step, submit }
  }

  it('rejects an early or expired delayed visit, then binds the exact completed first visit at 20 hours', async () => {
    vi.setSystemTime(wall)
    const initial = await add(specialtyConfig({ ...bandForm, task: 'G04', domain: 'N', visit: 'INITIAL' }))
    const delayed = await add(specialtyConfig({ ...bandForm, task: 'G04', domain: 'N', visit: 'DELAY' }))
    const expired = client(await add(specialtyConfig({ ...bandForm, task: 'G04', domain: 'N', visit: 'DELAY' })))
    const wrong = client(await add(specialtyConfig({ ...bandForm, form: 'B', task: 'G04', domain: 'N', visit: 'DELAY' })))
    const early = client(delayed)
    expect((await early.send(early.path, early.request())).status).toBe(409)
    const bank = specialtyMaterials.boundSpecialtyBank()
    const answer = new Map(bank.G04.map(row => [row.id, row.key]))
    const visit = client(initial)
    await visit.step()
    await visit.step({ kind: 'practiceDone' })
    let reply = await visit.step({ kind: 'next' })
    for (let i = 0; i < 6; i++) reply = await visit.step({ kind: 'answer', itemId: reply.view.item.id, choice: answer.get(reply.view.item.id) })
    expect(reply.view).toMatchObject({ stage: 'DEMO' })
    let now = wall
    await visit.step({ kind: 'next' })
    vi.setSystemTime(now += 10_000)
    await visit.step({ kind: 'next' })
    vi.setSystemTime(now += 10_000)
    await visit.step({ kind: 'next' })
    reply = await visit.step({ kind: 'next' })
    for (let i = 0; i < 4; i++) {
      expect(reply.view).toMatchObject({ kind: 'dynamicGuided', reviewing: false, solution: null })
      await visit.step({ kind: 'answer', itemId: reply.view.item.id, choice: answer.get(reply.view.item.id) })
      reply = await visit.step({ kind: 'next' })
    }
    expect(reply.view.stage).toBe('NEAR')
    for (const stage of ['NEAR', 'FAR']) {
      reply = await visit.step({ kind: 'next' })
      for (let i = 0; i < 6; i++) {
        expect(reply.view).toMatchObject({ stage })
        reply = await visit.step({ kind: 'answer', itemId: reply.view.item.id, choice: answer.get(reply.view.item.id) })
      }
    }
    expect(reply.status).toBe('LOCKED')
    expect((await visit.submit()).status).toBe(200)
    vi.setSystemTime(now + 20 * hour - 1)
    expect((await early.send(early.path, early.request())).status).toBe(409)
    vi.setSystemTime(now + 36 * hour + 1)
    expect((await expired.send(expired.path, expired.request())).status).toBe(409)
    vi.setSystemTime(now + 20 * hour)
    expect((await wrong.send(wrong.path, wrong.request())).status).toBe(409)
    expect((await early.send(early.path, early.request(), { 'x-test-actor': proctorId })).status).toBe(403)
    reply = await early.step()
    for (let i = 0; i < 6; i++) {
      expect(reply.view).toMatchObject({ kind: 'dynamicObjective', stage: 'DELAY' })
      expect(JSON.stringify(reply.view)).not.toMatch(/"hints"|"examples"|"solution"|"instruction"/)
      reply = await early.step({ kind: 'answer', itemId: reply.view.item.id, choice: answer.get(reply.view.item.id) })
    }
    expect(reply.status).toBe('LOCKED')
    expect((await early.submit()).status).toBe(200)
    const [final] = await prisma.$queryRaw<{ cipher: string; hash: string }[]>`
      SELECT facts_cipher AS cipher, facts_hash AS hash FROM composite_attempt_finals WHERE attempt_id = ${delayed.id}
    `
    expect(decodeCompositeFinalFacts(final.cipher, final.hash).units[delayed.slot.slotKey]).toMatchObject({
      metrics: { delayAccuracy: 1, delayMinusNearPP: 0, preAccuracy: null, nearAccuracy: null },
    })
    vi.useRealTimers()
  }, 45_000)

  it('locks a proctored work submission and enforces independent masked, idempotent review records', async () => {
    const current = await add(specialtyConfig({ ...bandForm, task: 'G05', mode: 'standard' }))
    const entry = client(current)
    expect((await entry.send(entry.path, entry.request(), { 'x-test-role': 'STUDENT' })).status).toBe(403)
    expect((await entry.step()).view).toMatchObject({ kind: 'workControl', phase: 'guide' })
    const { view } = await entry.step({ kind: 'confirmUnderstanding' })
    expect(view.kind).toBe('workItem')
    const work = '合成署名：这是用于测试盲评的合成作品。'
    await entry.step({ kind: 'submitWork', itemId: view.item.id, response: { text: work } })
    expect((await entry.step({ kind: 'stop' })).status).toBe('LOCKED')
    expect((await entry.submit()).status).toBe(200)
    const input = { organizationId: org, attemptId: current.id, slotKey: current.slot.slotKey, itemId: view.item.id, raters,
      deidentified: true as const, redactions: [{ responseIndex: 0, start: 0, end: 5 }] }
    await expect(prisma.$transaction(tx => assignWorkReview(tx, raters[0], input))).rejects.toMatchObject({ statusCode: 403 })
    const assigned = await prisma.$transaction(tx => assignWorkReview(tx, adminId, input))
    expect(await prisma.$transaction(tx => assignWorkReview(tx, adminId, input))).toEqual(assigned)
    expect(await prisma.$transaction(tx => listWorkReviews(tx, raters[0], org)))
      .toContainEqual({ id: assigned.reviewId, task: 'G05', submitted: false })
    const inspect = (actor: string) => prisma.$transaction(tx => readWorkReview(tx, actor, assigned.reviewId))
    const first = await inspect(raters[0])
    expect(first.response).toMatchObject({ text: '〔已去标识〕这是用于测试盲评的合成作品。' })
    expect(JSON.stringify(first)).not.toMatch(new RegExp([studentId, proctorId, raters[1], raters[2], 'rating', 'disputed'].join('|')))
    await expect(inspect(studentId)).rejects.toMatchObject({ statusCode: 403 })
    await expect(inspect(raters[2])).rejects.toMatchObject({ code: 'WORK_REVIEW_INACTIVE' })
    const rate = (actor: string, point1: number, artifactDigest = assigned.artifactDigest) =>
      prisma.$transaction(tx => submitWorkRating(tx, actor, assigned.reviewId, { artifactDigest, rubricVersion: '1.0.0',
        rating: { point1, point2: 1, point3: 0, point4: 1 } }))
    expect(await rate(raters[0], 1)).toEqual({ accepted: true, replayed: false })
    expect(await rate(raters[0], 1)).toEqual({ accepted: true, replayed: true })
    await expect(rate(raters[0], 0)).rejects.toMatchObject({ code: 'WORK_REVIEW_CONFLICT' })
    await expect(rate(raters[1], 0, 'a'.repeat(64))).rejects.toMatchObject({ code: 'WORK_REVIEW_CONFLICT' })
    expect(await rate(raters[1], 0)).toEqual({ accepted: true, replayed: false })
    expect(await inspect(raters[2])).toMatchObject({ disputed: ['point1'] })
    await expect(prisma.$transaction(tx => readWorkReviewOutcome(tx, { userId: adminId, platformRole: 'STANDARD' },
      { organizationId: org, attemptId: current.id, slotKey: current.slot.slotKey }))).rejects.toMatchObject({ statusCode: 403 })
    const final = await readCompositeFinalFacts(prisma, { attemptId: current.id, attemptEpoch: 1 })
    const binding = { ...final!.meta, organizationId: org, slotKey: current.slot.slotKey, scoringVersion: current.slot.sessionSnapshot.scoringVersion }
    const outcome = () => prisma.$transaction(tx => readFinalWorkReviewOutcome(tx, binding))
    expect(await outcome()).toMatchObject({ items: [{ status: 'PENDING_REVIEW', resolved: null }] })
    const reportUnit = () => prisma.$transaction(async tx =>
      (await reviewedDevelopmentReport(tx, await readDevelopmentFinal(tx, binding), 'PROFESSIONAL')).units[0])
    expect(await reportUnit()).toMatchObject({ quality: 'PENDING_REVIEW', metrics: [] })
    await expect(prisma.$transaction(tx => readFinalWorkReviewOutcome(tx, { ...binding, factsHash: 'b'.repeat(64) })))
      .rejects.toMatchObject({ code: 'WORK_REVIEW_CONFLICT' })
    await expect(prisma.$transaction(tx => readFinalWorkReviewOutcome(tx, { ...binding, scoringVersion: '2.0.0' })))
      .rejects.toMatchObject({ code: 'WORK_REVIEW_CONFLICT' })
    expect(await rate(raters[2], 1)).toEqual({ accepted: true, replayed: false })
    const currentBank = vi.spyOn(specialtyMaterials, 'boundSpecialtyBank').mockImplementation(() => { throw new Error('v1 retired from authoring') })
    try {
      expect(await reportUnit()).toMatchObject({ quality: 'PARTIAL', metrics: expect.arrayContaining([
        expect.objectContaining({ metricId: 'mathItem1', value: 3 }), expect.objectContaining({ metricId: 'reviewedMathRatio', value: null }),
      ]) })
    } finally { currentBank.mockRestore() }
    expect(JSON.stringify(await reportUnit())).not.toContain(work)
    expect(await outcome()).toMatchObject({
      items: [{ status: 'REVIEWED', resolved: { point1: 1 } }],
      summary: { math: { reviewed: 1, points: 3, maximum: 4, ratio: null } },
    })
    expect(await prisma.$queryRaw`
      SELECT position FROM student_development_work_ratings WHERE review_id = ${assigned.reviewId} ORDER BY position
    `).toEqual([{ position: 1 }, { position: 2 }, { position: 3 }])
    const rollback = new Error('roll back synthetic observer consent withdrawal')
    await expect(prisma.$transaction(async tx => {
      await tx.assessmentAttemptConsent.update({ where: { id: current.issuanceId }, data: { revokedAt: new Date() } })
      await expect(readFinalWorkReviewOutcome(tx, binding)).rejects.toMatchObject({ statusCode: 403 })
      throw rollback
    })).rejects.toBe(rollback)
    await prisma.assessmentAttemptConsent.update({ where: { id: current.projectGuardianConsentId }, data: { revokedAt: new Date() } })
    expect(await prisma.$transaction(tx => listWorkReviews(tx, raters[0], org))).toEqual([])
    await expect(prisma.$transaction(tx => submitWorkRating(tx, raters[0], assigned.reviewId, { rubricVersion: '1.0.0',
      artifactDigest: assigned.artifactDigest, rating: { point1: 1, point2: 1, point3: 0, point4: 1 } }))).rejects.toMatchObject({ statusCode: 403 })
    await expect(inspect(raters[0])).rejects.toMatchObject({ statusCode: 403 })
    await expect(reportUnit()).rejects.toThrow('REPORT_RESTRICTED')
  }, 45_000)

  it('locks all-wrong H01 as independent education evidence without any support case or event', async () => {
    const current = await add(emotionConfig('G46', 'A'))
    const entry = client(current)
    const bank = new Map(boundEmotionBank().map(item => [item.id, item]))
    expect((await entry.send(entry.path, entry.request(), { 'x-test-actor': proctorId, 'x-test-role': 'TEACHER' })).status).toBe(403)
    let reply = await entry.step()
    for (let i = 0; i < 2; i++) {
      expect(reply.view).toMatchObject({ kind: 'emotionItem', practice: true })
      const item = bank.get(reply.view.item.id)!
      expect((await entry.step({ kind: 'answer', itemId: item.id, choice: item.key })).view).toMatchObject({ phase: 'feedback', correct: true })
      reply = await entry.step({ kind: 'next' })
    }
    expect(reply.view).toMatchObject({ phase: 'ready' })
    reply = await entry.step({ kind: 'next' })
    for (let i = 0; i < 12; i++) {
      expect(reply.view).toMatchObject({ kind: 'emotionItem', practice: false, index: i + 1, total: 12 })
      expect(reply.view).not.toHaveProperty('correct')
      const item = bank.get(reply.view.item.id)!
      reply = await entry.step({ kind: 'answer', itemId: item.id, choice: item.options.find(option => option.id !== item.key)!.id })
    }
    expect(reply.status).toBe('LOCKED')
    expect((await entry.submit()).status).toBe(200)
    const [final] = await prisma.$queryRaw<{ cipher: string; hash: string }[]>`
      SELECT facts_cipher AS cipher, facts_hash AS hash FROM composite_attempt_finals WHERE attempt_id = ${current.id}
    `
    expect(decodeCompositeFinalFacts(final.cipher, final.hash).units[current.slot.slotKey]).toMatchObject({
      metrics: { totalValid: 12, totalCorrect: 0, totalAccuracy: 0 },
    })
    const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: current.id } })
    expect(await prisma.$queryRaw`
      SELECT (SELECT COUNT(*)::int FROM student_development_support_cases WHERE episode_id = ${attempt.episodeId}) AS cases,
             (SELECT COUNT(*)::int FROM student_development_support_events WHERE episode_id = ${attempt.episodeId}) AS events
    `).toEqual([{ cases: 0, events: 0 }])
  }, 30_000)
})
