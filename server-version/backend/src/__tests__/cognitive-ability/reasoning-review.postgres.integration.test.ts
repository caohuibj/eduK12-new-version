import { PrismaClient, type Prisma } from '@prisma/client'
import express from 'express'
import type { Server } from 'node:http'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { getOrCreateOrganizationEpisodeAllocationInTransaction } from '../../modules/assessment-run/episodeAllocation'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { commitCompositeWholeFinal } from '../../modules/assessment-runtime/composite-final.writer'
import { buildCompositePublicationPlan, generateCompositeUnitSeeds, saveCompositePublicationPlan, type CompositePublicationCognitiveSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { publicTemplatesForDatabase } from '../../modules/assessment-runtime/public-templates'
import { compositeItemSlotKey } from '../../modules/assessment-runtime/slot-set'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { computeProtocolSignature } from '../../modules/cognitive/v2/canonical'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import {
  cognitiveAbilitySchoolConsentAcceptedAction, cognitiveAbilitySchoolConsentPurpose, cognitiveAbilitySchoolConsentScope,
  cognitiveAbilitySchoolConsentVersion,
} from '../../modules/cognitive-ability/contract/school-consent'
import type { ReasoningStepCommand } from '../../modules/cognitive-ability/reasoning/checkpoint'
import { compileReasoningBank } from '../../modules/cognitive-ability/reasoning/form'
import { controlledReasoningIdentities } from '../../modules/cognitive-ability/reasoning/material'
import {
  assignReasoningReview, listReasoningReviewCandidates, listReasoningReviewQueue, readReasoningReview, readReasoningReviewCandidate,
  readReasoningReviewOutcome, submitReasoningRating,
} from '../../modules/cognitive-ability/reasoning/review.service'
import { assertCognitiveAbilityEducationGuardianCurrent } from '../../modules/cognitive-ability/runtime/entry-admission-guardian'
import { listCampusCognitiveAbilityProfessionalReports, readCampusCognitiveAbilityProfessionalReport } from '../../modules/cognitive-ability/report/school-report'
import { createOrganizationUnitInTransaction } from '../../modules/organization/structure'
import type { AuthenticatedPrincipal } from '../../types'
import { RelationalAssessmentError } from '../../modules/assessment-relational/errors'
import { mountCompositeWholeV2Routes } from '../../modules/composite/whole-v2.routes'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

// This School integration does not initialize Survey's administrative package catalog.
vi.mock('../../modules/survey/governed-tool.service', () => ({}))

const isolated = vi.hoisted(() => ({ db: undefined as PrismaClient | undefined }))
vi.mock('../../config/database', () => ({
  prisma: new Proxy({}, {
    get(_target, field: keyof PrismaClient) {
      const value = isolated.db?.[field]
      return typeof value === 'function' ? value.bind(isolated.db) : value
    },
  }),
}))

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const ref = (key: string) => ({ key, version: '1.0.0', sha256: canonicalHash(key) })
const version = '1.0.0'

suite('School language review from immutable at-rest PostgreSQL FINAL', () => {
  let db: PrismaClient
  let directory: string
  let server: Server | undefined
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    isolated.db = db
    directory = await mkdtemp(join(tmpdir(), 'ecab-review-test-'))
    vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_REASONING_DIR', directory)
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64))
    vi.stubEnv('DATA_PSEUDONYM_KEY', 'b'.repeat(64))
    vi.stubEnv('CAMPUS_ELIGIBILITY_HMAC_KEY', 'c'.repeat(64))
  })
  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server!.close(error => error ? reject(error) : resolve()))
    await db?.$disconnect()
    if (directory) await rm(directory, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })

  it('authorizes current school counselors, serializes locked rating writes and derives scores without editing FINAL', async () => {
    const [admin, examiner, student, first, second, third, outsider, org, otherOrg, run, track, attemptId, itemId, compositeId,
      executionId, assignmentId, consentRoot, consentId, studentSnap, examinerSnap, related, parent, relationshipId,
      assentId, guardianId, membershipId, personaId, capabilityId] = Array.from({ length: 28 }, () => randomUUID())
    const schoolScope = { organizationId: org, assignmentId, executionId, respondentId: examiner }
    const examinerGrantHash = canonicalHash({ organizationId: org, assignmentId, subjectId: student, examinerId: examiner,
      membershipId, personaId, capabilityId })
    const assentHash = canonicalHash(assentId)
    const guardianHash = canonicalHash(guardianId)
    const slotKey = compositeItemSlotKey(itemId, 'COGNITIVE')
    const none = {mode:'NONE',metricKeys:[],longitudinalMetricKeys:[]}
    const reportPolicy = { educationComposition: { origin: { variantKey: 'STUDENT:TEACHER_REPORT' } },
      resultDisclosure: { schemaVersion: 1, policyKey: 'SYNTHETIC_AUTHORIZED_REPORT', minimumRespondents: null,
        audiences: { RESPONDENT: none, SUBJECT: none, TEACHER: none, PARENT: none, ORGANIZATION: none, RESEARCH: none,
          PROFESSIONAL: {mode:'INDIVIDUAL_SUMMARY',metricKeys:[slotKey+':numerator', slotKey+':denominator'], longitudinalMetricKeys:[]} } } }
    const counselor = (id: string) => ({ userId: id, role: 'TEACHER', accountDomain: 'SCHOOL',
      platformRole: 'STANDARD', tokenVersion: 0, username: 'synthetic', mustChangePassword: false } satisfies AuthenticatedPrincipal)
    const reportScope = { organizationId: org, executionId }
    const { testType } = controlledReasoningIdentities.T01
    const definition = getCognitiveV2TaskDefinition(testType, version, version)!
    const entry = requireCognitiveRegistryEntry(testType, version, version)
    const hash = canonicalHash('synthetic')
    const entries = Array.from({ length: 20 }, (_, index) => ({
      item: { itemId: 'test-item-' + index, taskId: 'T01', category: 'function', prompt: '合成言语测验试题 ' + index,
        rubric: { rubricVersion: version, anchors: ['无共同点', '具体共同点', '抽象共同点'] } },
      templateId: 'synthetic-template-' + index, approvedAges: ['A1'], use: index < 2 ? 'PRACTICE' : 'FORMAL',
    }))
    const bank = compileReasoningBank(entries)
    const practiceItemIds = entries.slice(0, 2).map(row => row.item.itemId)
    const formalItemIds = entries.slice(2).map(row => row.item.itemId)
    const formBody = { bankVersion: { ...ref('synthetic-bank'), sha256: bank.bankHash }, practiceItemIds,
      itemIds: formalItemIds, permutation: formalItemIds.map((_, index) => index), optionsPermutation: [] }
    const formVersion = { ...ref('synthetic-form'), sha256: cognitiveAbilityFormDigest(formBody) }
    const archive = JSON.stringify({ schemaVersion: 1, formalItemIds, practiceItemIds, entries, assets: [] })
    const materialSha256 = createHash('sha256').update(archive).digest('hex')
    await writeFile(join(directory, materialSha256 + '.json'), archive)
    const config = { materialSha256, formSha256: formVersion.sha256, plannedCount: formalItemIds.length,
      report: { reportVersion: '1.0.0', referenceMode: 'none' } }
    const compiledRuntime = compileCognitiveRuntime({ definition, instrumentVersion: version })
    const profile = freezeAssignmentProfile({ entry, baseConfig: config, profile: 'research' })
    const frozenReport = readFrozenReport(profile.resolvedReportSnapshotEncrypted)!
    const frozen = freezeCognitiveAbilityBinding({
      ...formBody, formVersion, productId: 'ECAB', batteryVersion: version, taskId: 'T01', ageBand: 'A1', ageMonths: 90,
      entryType: 'SCHOOL', assessorMode: 'EXAMINER', deviceMode: 'DESKTOP', locale: 'zh-CN',
      assignedConfigIdentity: { configId: randomUUID(), testType, configVersion: version, engineVersion: version, scoringVersion: version,
        reportVersion: version, profile: 'research' },
      protocolVersion: { key: definition.protocol.key, version: definition.protocol.version, sha256: computeProtocolSignature(definition.protocol) },
      rightsVersion: ref('synthetic-rights'), rubricVersion: ref('synthetic-rubric'), calibrationVersion: null,
      normVersion: null, compositeVersion: null, reportVersion: { ...ref('synthetic-report'), sha256: canonicalHash(frozenReport) },
      consentVersion: cognitiveAbilitySchoolConsentVersion, permissionHash: hash,
      schoolParticipation: { consentId: assentId, consentHash: assentHash, examinerGrantHash },
      guardianConsent: { consentId: guardianId, consentHash: guardianHash, relationshipId },
    })
    const snapshot = createSessionConfigSnapshot({ definition, configVersion: version, config, cognitiveAbilityBinding: frozen,
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime } })
    const slot: CompositePublicationCognitiveSlot = {
      slotKey, unitType: 'COGNITIVE', itemId, testType, title: '合成言语复核', position: 0, required: true, profile: 'research',
      definitionHash: snapshot.configHash, resolvedConfigHash: profile.resolvedConfigHash, sessionSnapshot: snapshot, compiledRuntime, frozenReport,
    }
    const plan = buildCompositePublicationPlan({ compositeId, title: '合成言语复核', slots: [slot] })
    const templates = publicTemplatesForDatabase(db)
    await saveCompositePublicationPlan(plan, templates)
    const scope = { organizationId: org, attemptId, slotKey }
    const unitSeeds = generateCompositeUnitSeeds(plan, attemptId, 1)!
    await db.$transaction(async tx => {
      for (const id of [admin, examiner, student, first, second, third, outsider]) await tx.user.create({ data: {
        id, username: 'ecab-review-' + id, passwordHash: 'synthetic', role: id === student ? 'STUDENT' : 'TEACHER',
        accountDomain: 'SCHOOL', teacherApproved: id !== student,
      } })
      await tx.user.create({ data: { id: parent, username: 'ecab-review-' + parent, passwordHash: 'synthetic',
        role: 'PARENT', accountDomain: 'SCHOOL' } })
      await tx.parentStudentRelationship.create({ data: { id: relationshipId, parentUserId: parent, studentUserId: student,
        status: 'ACTIVE', approvedByUserId: admin, approvedAt: new Date() } })
      await tx.compositeAssessment.create({ data: { id: compositeId, code: 'review-' + compositeId, name: '合成言语复核', createdBy: admin } })
      await tx.organization.create({ data: { id: org, name: '合成学校 A', productDomain: 'SCHOOL', createdByUserId: admin } })
      await tx.organization.create({ data: { id: otherOrg, name: '合成学校 B', productDomain: 'SCHOOL', createdByUserId: outsider } })
      const members = new Map()
      for (const id of [admin, examiner, student, first, second, third, outsider]) {
        const tenant = id === outsider ? otherOrg : org
        const membership = await tx.organizationMembership.create({ data: { id: id === examiner ? membershipId : randomUUID(), organizationId: tenant, userId: id, orgRole: 'MEMBER' } })
        members.set(id, membership.id)
        if ([examiner, first, second, third, outsider].includes(id)) {
          await tx.$executeRaw`INSERT INTO organization_persona_grants (id,organization_id,membership_id,persona,granted_by_user_id)
            VALUES (${id === examiner ? personaId : randomUUID()},${tenant},${membership.id},'COUNSELOR',${id === outsider ? outsider : admin})`
          await tx.$executeRaw`INSERT INTO organization_capability_grants (id,organization_id,membership_id,capability,granted_by_user_id)
            VALUES (${id === examiner ? capabilityId : randomUUID()},${tenant},${membership.id},'PSYCHOLOGY_STAFF',${id === outsider ? outsider : admin})`
        }
      }
      for (const [tenant, owner] of [[org, admin], [otherOrg, outsider]]) {
        await tx.$executeRaw`INSERT INTO education_product_entitlements (organization_id,product,granted_by_user_id)
          VALUES (${tenant},'HUISCHOOL',${owner})`
        await tx.$executeRaw`INSERT INTO education_product_role_grants (id,organization_id,membership_id,product,role,granted_by_user_id)
          VALUES (${randomUUID()},${tenant},${members.get(owner)},'HUISCHOOL','PRODUCT_ADMIN',${owner})`
      }
      await tx.$executeRaw`INSERT INTO assessment_runs (id,organization_id,name,status,version,created_by_user_id,published_at)
        VALUES (${run},${org},'合成复核活动','PUBLISHED',1,${admin},now())`
      const course = await tx.course.create({ data: {
        title: '合成言语复核活动', courseCode: 'review-course-' + org, creatorId: admin,
        courseType: 'CAMPUS_ACTIVITY', organizationId: org, isRecruiting: false,
      } })
      await tx.$executeRaw`INSERT INTO campus_activities (course_id,organization_id,owner_membership_id,purpose,status,closed_at)
        VALUES (${course.id},${org},${members.get(admin)},'SCHOOL_CLIMATE','CLOSED',now())`
      await tx.$executeRaw`INSERT INTO campus_activity_runs (course_id,organization_id,run_id,bound_by_user_id)
        VALUES (${course.id},${org},${run},${admin})`
      const grade = await createOrganizationUnitInTransaction(tx, { organizationId: org, unitKind: 'GRADE', name: '合成年级' })
      const classroom = await createOrganizationUnitInTransaction(tx, {
        organizationId: org, unitKind: 'CLASS', parentUnitId: grade.id, name: '合成班级',
      })
      const studentPersona = randomUUID(), examinerPersona = randomUUID()
      for (const [id, userId, role] of [[studentPersona,student,'STUDENT'], [examinerPersona,examiner,'TEACHER'], [randomUUID(),student,'CLIENT']]) {
        await tx.$executeRaw`INSERT INTO organization_persona_grants (id,organization_id,membership_id,persona,granted_by_user_id)
          VALUES (${id},${org},${members.get(userId)},${role},${admin})`
      }
      const studentClassAssignmentId = randomUUID(), staffClassAssignmentId = randomUUID(), eligibilityId = randomUUID()
      await tx.$executeRaw`INSERT INTO organization_student_class_assignments (id,organization_id,membership_id,class_unit_id)
        VALUES (${studentClassAssignmentId},${org},${members.get(student)},${classroom.id})`
      await tx.$executeRaw`INSERT INTO organization_staff_class_assignments (id,organization_id,membership_id,class_unit_id,staff_role)
        VALUES (${staffClassAssignmentId},${org},${members.get(examiner)},${classroom.id},'HOMEROOM')`
      await tx.campusClassAdmission.create({ data: { organizationId: org, classUnitId: classroom.id, status: 'APPROVED',
        rosterVersion: 1, rosterExpectedCount: 1, approvedAt: new Date(), approvedByUserId: admin } })
      await tx.campusStudentEligibility.create({ data: { id: eligibilityId, organizationId: org, classUnitId: classroom.id,
        studentNoDigest: hash, rosterVersion: 1, claimedUserId: student, status: 'VALID' } })
      await tx.campusStudentEnrollment.create({ data: { userId: student, organizationId: org, classUnitId: classroom.id,
        eligibilityId, rosterVersion: 1, status: 'APPROVED', approvedAt: new Date() } })
      await tx.$executeRaw`INSERT INTO campus_activity_participants (course_id,organization_id,membership_id,selected_by_user_id)
        VALUES (${course.id},${org},${members.get(student)},${admin})`
      await tx.$executeRaw`INSERT INTO organization_counselor_client_relationships
        (id,organization_id,counselor_membership_id,client_membership_id) VALUES (${randomUUID()},${org},${members.get(first)},${members.get(student)})`
      for (const [id, userId, role, personaGrantId] of [[studentSnap, student, 'STUDENT', studentPersona], [examinerSnap, examiner, 'TEACHER', examinerPersona]]) {
        await tx.$executeRaw`INSERT INTO assessment_run_actor_snapshots
          (id,organization_id,run_id,provenance_kind,user_id,membership_id,actor_role,snapshot_payload,snapshot_hash)
          VALUES (${id},${org},${run},'ORG_MEMBER',${userId},${members.get(userId)},${role},${JSON.stringify({personaGrantId})}::jsonb,${hash})`
      }
      await tx.$executeRaw`INSERT INTO assessment_run_relationship_snapshots
        (id,organization_id,run_id,relationship_kind,subject_actor_snapshot_id,respondent_actor_snapshot_id,snapshot_payload,snapshot_hash)
        VALUES (${related},${org},${run},'CLASS_TEACHER_STUDENT',${studentSnap},${examinerSnap},
          ${JSON.stringify({facts:{studentClassAssignmentId,staffClassAssignmentId}})}::jsonb,${hash})`
      await tx.$executeRaw`INSERT INTO assessment_run_tracks
        (id,organization_id,run_id,resource_family,resource_key,resource_version,subject_selector,respondent_selector,requested_policy,frozen_resource_policy,resource_policy_hash)
        VALUES (${track},${org},${run},'BUNDLE',${compositeId},${version},'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,
          ${JSON.stringify(reportPolicy)}::jsonb,${canonicalHash(reportPolicy)})`
      const { assessmentEpisodeId: episodeId } = await getOrCreateOrganizationEpisodeAllocationInTransaction(tx, {
        organizationId: org, runId: run, trackId: track, subjectActorSnapshotId: studentSnap, initiatedByUserId: admin,
      })
      const consent = { subjectUserId: student, respondentUserId: examiner, respondentType: 'TEACHER',
        consentVersion: 'synthetic-consent', purpose: 'organization_run:BUNDLE:' + compositeId + ':' + version,
        visibilityScope: 'PRIVATE_RESPONDENT', shareTargetsJson: [],
      }
      await tx.assessmentAttemptConsent.create({ data: {
        ...consent, id: consentRoot, consentHash: canonicalHash('accepted'), acceptedAt: null,
      } })
      await tx.assessmentAttemptConsent.create({ data: {
        ...consent, id: consentId, priorConsentId: consentRoot, consentHash: canonicalHash('accepted'),
        acceptedAt: new Date(Date.now() - 3600000),
      } })
      await tx.relationalAssessmentAssignment.create({ data: {
        id: assignmentId, episodeId, subjectUserId: student, respondentUserId: examiner, createdByUserId: admin,
        subjectRole: 'STUDENT', respondentRole: 'TEACHER', relationshipKind: 'CLASS_TEACHER_STUDENT',
        relationshipSnapshotJson: {}, relationshipSnapshotHash: hash, perspective: 'OBSERVER_REPORT', resourceKind: 'BUNDLE',
        resourceKey: compositeId, resourceVersion: version, visibilityPolicyKey: 'observer_private_respondent_v1',
        status: 'STARTED', startedAt: new Date(), consentId: consentRoot,
      } })
      await tx.$executeRaw`UPDATE relational_assessment_assignments SET policy_domain = 'ORGANIZATION_RUN' WHERE id = ${assignmentId}`
      await tx.compositeAssessmentAttempt.create({ data: {
        id: attemptId, compositeAssessmentId: compositeId, userId: examiner, subjectUserId: student, respondentUserId: examiner,
        participantKey: 'review-' + examiner, attemptNo: 1, attemptEpoch: 1, status: 'IN_PROGRESS',
        deliveryMode: 'FINAL_ONLY', runtimeGeneration: 'UNIFIED_V1', episodeId, assignmentRef: assignmentId, consentId,
        receiptOnly: false, publicationHash: plan.publicationHash, frozenActiveSlotSetHash: plan.slotSetHash, unitSeedsEncrypted: unitSeeds.encrypted,
      } })
      await tx.$executeRaw`INSERT INTO assessment_run_executions
        (id,organization_id,run_id,track_id,subject_actor_snapshot_id,respondent_actor_snapshot_id,relationship_snapshot_id,status,
         relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${executionId},${org},${run},${track},${studentSnap},${examinerSnap},${related},'STARTED',
          ${assignmentId},'COMPOSITE',${attemptId},now())`
      for (const [id, respondentUserId, respondentType, consentHash] of [
        [assentId, student, 'SELF', assentHash], [guardianId, parent, 'PARENT', guardianHash],
      ]) {
        await tx.assessmentAttemptConsent.create({ data: { id, subjectUserId: student, respondentUserId, respondentType,
          consentHash, consentVersion: cognitiveAbilitySchoolConsentVersion, purpose: cognitiveAbilitySchoolConsentPurpose(assignmentId),
          visibilityScope: cognitiveAbilitySchoolConsentScope, shareTargetsJson: [], acceptedAt: new Date() } })
        await tx.organizationGovernanceAudit.create({ data: { id, domainEventId: id, organizationId: org,
          actorUserId: respondentUserId, action: cognitiveAbilitySchoolConsentAcceptedAction, targetType: 'AssessmentRunExecution',
          targetId: executionId, payload: { assignmentId, consentId: id, relationshipId: respondentType === 'PARENT' ? relationshipId : null } } })
      }
    })
    const app = express()
    app.use(express.json())
    const router = express.Router()
    mountCompositeWholeV2Routes(router, {
      cognitiveAbilityEntry: 'SCHOOL',
      middleware: [async (req, _res, next) => {
        // Supply fixture identity only; the real route rechecks examiner authority against PostgreSQL.
        try {
          const actor = await db.user.findUniqueOrThrow({ where: { id: req.get('fixture-actor') } })
          req.user = { userId: actor.id, role: actor.role, accountDomain: actor.accountDomain } as NonNullable<typeof req.user>
          next()
        } catch (cause) { next(cause) }
      }],
      authorizeAttempt: async req => {
        const attempt = await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: req.params.attemptId } })
        return {
          attempt: { ...attempt, organizationId: org, publicationHash: plan.publicationHash }, plan, audience: 'authenticated',
          verifiedCognitiveAbilityEntry: 'SCHOOL', educationRun: { executionId, assignmentId },
          verifyAuthorityInTx: async tx => {
            const [active] = await tx.$queryRaw<{ id: string }[]>`
              SELECT id FROM relational_assessment_assignments WHERE id=${assignmentId} AND respondent_user_id=${examiner}
                AND subject_user_id=${student} AND status='STARTED' FOR SHARE
            `
            if (!active) throw new RelationalAssessmentError('STALE_ATTEMPT', '当前分配不可用')
            await assertCognitiveAbilityEducationGuardianCurrent(tx as Prisma.TransactionClient, { plan, subjectId: student, consentId, schoolScope })
          },
        }
      },
    })
    app.use(router)
    const port = await new Promise<number>((resolve, reject) => {
      server = app.listen(0, '127.0.0.1', () => {
        const address = server!.address()
        if (!address || typeof address === 'string') return reject(new Error('Expected local test HTTP server'))
        resolve(address.port)
      })
      server.once('error', reject)
    })
    let revision = 0
    const request = (action: ReasoningStepCommand, actorId = examiner, attemptEpoch = 1) =>
      fetch(`http://127.0.0.1:${port}/${attemptId}/v2/cognitive-ability/${encodeURIComponent(slotKey)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', 'fixture-actor': actorId },
        body: JSON.stringify({ action, attemptEpoch, expectedRevision: revision }),
      })
    expect((await request({ type: 'start' }, student)).status).toBe(404)
    expect((await request({ type: 'start' }, outsider)).status).toBe(404)
    expect((await request({ type: 'start' }, examiner, 2)).status).toBe(409)
    const send = async (action: ReasoningStepCommand) => {
      const response = await request(action)
      const { data, ...body } = await response.json()
      expect(response.status, JSON.stringify(body)).toBe(200)
      expect(response.headers.get('Cache-Control')).toBe('private, no-store')
      revision = data.revision
      return data
    }
    const observe = (itemId: string, answer: string, practice = false) => send({
      type: 'commit', command: { type: 'observe', observation: { status: 'ANSWER', itemId, answer },
        ...(practice ? { demonstratedUnderstanding: true } : {}) },
    })
    expect((await send({ type: 'start' })).view).toMatchObject({ phase: 'practice' })
    for (const id of practiceItemIds) await observe(id, '合成练习表达。', true)
    await observe(formalItemIds[0], '署名都能帮助整理信息。')
    expect((await send({ type: 'commit', command: { type: 'withdraw' } })).status).toBe('LOCKED')
    const attempt = await db.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    const final = await db.$transaction(tx => commitCompositeWholeFinal(tx, {
      attempt: { ...attempt, publicationHash: plan.publicationHash, organizationId: org }, plan, templates,
      submit: { submissionId: 'review-' + randomUUID(), attemptEpoch: 1, publicationHash: plan.publicationHash, slotSetHash: plan.slotSetHash, units: {} },
      educationRun: { executionId, assignmentId },
    }))
    const saved = await db.compositeAttemptFinal.findFirstOrThrow({ where: { attemptId } })
    expect(saved.rawHash).toBe(final.rawHash)

    await expect(db.$transaction(tx => listReasoningReviewCandidates(tx, outsider, { ...scope, organizationId: otherOrg })))
      .rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
    const [summary] = await db.$transaction(tx => listReasoningReviewCandidates(tx, admin, scope))
    expect(summary).toEqual({ assigned: false, taskId: 'T01', itemId: formalItemIds[0] })
    const candidate = await db.$transaction(tx => readReasoningReviewCandidate(tx, admin, scope, summary.itemId))
    expect(candidate).toMatchObject({ ratersRequired: 3 })
    const assign = () => db.$transaction(tx => assignReasoningReview(tx, admin, {
      ...scope, itemId: candidate.itemId, sourceArtifactHash: candidate.sourceArtifactHash, raters: [first, second, third],
      deidentified: true, redactions: [{ start: 0, end: 2 }],
    }))
    const assigned = await assign()
    await expect(assign()).resolves.toMatchObject({ reviewId: assigned.reviewId, replayed: true })
    const read = (actor: string) => db.$transaction(tx => readReasoningReview(tx, actor, assigned.reviewId))
    await expect(read(third)).rejects.toMatchObject({ code: 'REASONING_REVIEW_INACTIVE' })
    const view = await read(first)
    expect(view.response).toBe('〔已去标识〕都能帮助整理信息。')
    expect(JSON.stringify(view)).not.toMatch(new RegExp([student, examiner, second, third].join('|')))
    const rate = (actor: string, points: 0 | 1 | 2) => db.$transaction(tx => submitReasoningRating(tx, actor, assigned.reviewId, {
      artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion, points,
    }))
    const rollback = new Error('Roll back independent withdrawal fixture')
    for (const withdrawn of [assentId, guardianId]) {
      await expect(db.$transaction(async tx => {
        await tx.assessmentAttemptConsent.update({ where: { id: withdrawn }, data: { revokedAt: new Date() } })
        await expect(listReasoningReviewQueue(tx, first, org, 1)).resolves.toMatchObject({ reviews: [] })
        await expect(readReasoningReview(tx, first, assigned.reviewId)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
        await expect(submitReasoningRating(tx, first, assigned.reviewId, {
          artifactDigest: view.artifactDigest, rubricVersion: view.rubricVersion, points: 2,
        })).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
        await expect(listReasoningReviewCandidates(tx, admin, scope)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
        throw rollback
      })).rejects.toBe(rollback)
    }
    const concurrent = await Promise.all([rate(first, 2), rate(first, 2)])
    expect(concurrent.filter(reply => reply.replayed)).toHaveLength(1)
    await expect(rate(first, 0)).rejects.toMatchObject({ code: 'REASONING_REVIEW_CONFLICT' })
    await rate(second, 1)
    await expect(db.$transaction(tx => listReasoningReviewQueue(tx, third, org, 1))).resolves.toMatchObject({
      reviews: [{ id: assigned.reviewId, kind: 'ADJUDICATION' }],
    })
    expect(await read(third)).toMatchObject({ kind: 'ADJUDICATION' })
    await rate(third, 2)
    const result = await db.$transaction(tx => readReasoningReviewOutcome(tx, admin, scope))
    expect(result).toMatchObject({ numerator: 2, denominator: 2, missingItems: 17, status: 'VALID', sourceRawHash: saved.rawHash })
    expect((await db.compositeAttemptFinal.findFirstOrThrow({ where: { attemptId } })).rawHash).toBe(saved.rawHash)
    const list = () => listCampusCognitiveAbilityProfessionalReports(counselor(first), org)
    const readReport = () => readCampusCognitiveAbilityProfessionalReport(counselor(first), reportScope)
    await expect(list()).resolves.toMatchObject({ list: [{ executionId, productId: 'ECAB', subjectAlias: expect.stringMatching(/^林-/) }] })
    const professional = await readReport()
    expect(professional).toMatchObject({ audience: 'professional', productId: 'ECAB', tasks: [{
      taskId: 'T01', numerator: 2, denominator: 2, responseTimeMedianMs: null,
    }] })
    expect(JSON.stringify(professional)).not.toContain('署名都能帮助整理信息。')
    await expect(listCampusCognitiveAbilityProfessionalReports(counselor(second), org)).resolves.toEqual({ list: [], hasMore: false })
    await expect(readCampusCognitiveAbilityProfessionalReport(counselor(second), reportScope)).rejects.toMatchObject({statusCode: 404})
    await db.assessmentAttemptConsent.update({ where: { id: guardianId }, data: { revokedAt: new Date() } })
    await expect(list()).resolves.toEqual({ list: [], hasMore: false })
    await expect(readReport()).rejects.toMatchObject({statusCode: 404})
    await db.assessmentAttemptConsent.update({ where: { id: consentRoot }, data: { revokedAt: new Date() } })
    await expect(read(first)).rejects.toMatchObject({ code: 'REASONING_REVIEW_DENIED' })
  }, 45_000)
})
