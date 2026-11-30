import express from 'express'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { buildCompositePublicationPlan, type CompositePublicationCognitiveSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { decodeCompositeFinalFacts, decodeCompositeFinalRaw } from '../../modules/assessment-runtime/composite-final.codec'
import { getCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, hashResolvedConfig, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { seedStandaloneTaskAttempt } from './fixtures/standalone-task-attempt'
import { mountCompositeWholeV2Routes, startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { learningConfig } from '../../modules/student-development/learning/binding'
import { learningConfigVersion, learningIdentities, learningVersion } from '../../modules/student-development/learning/identity'
import { loadPrivateLearningMaterials } from '../../modules/student-development/learning/materials'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { bank, scope } from './fixtures/learning-synthetic'

vi.mock('../../modules/student-development/learning/binding', async importOriginal => {
  const actual = await importOriginal<typeof import('../../modules/student-development/learning/binding')>()
  // Formal CI uses synthetic content. Controlled local runs use the byte-exact private bank.
  return { ...actual, boundLearningMaterials: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
    ? actual.boundLearningMaterials() : bank }
})

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('School learning WHOLE_V2 in isolated PostgreSQL', () => {
  const actor = randomUUID()
  const compositeId = randomUUID()
  const attemptId = randomUUID()
  const itemId = randomUUID()
  const graph = { organization: randomUUID(), membership: randomUUID(), run: randomUUID(), track: randomUUID(),
    actor: randomUUID(), relationship: randomUUID(), episode: randomUUID(), assignment: randomUUID(), execution: randomUUID() }
  const slotKey = 'cognitive:' + itemId
  const startedAt = new Date()
  const { testType, name } = learningIdentities.M04
  const config = learningConfig('M04', scope.band, scope.form)
  const version = learningConfigVersion(config.band, config.form)
  const definition = getCognitiveV2TaskDefinition(testType, learningVersion, learningVersion)!
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: learningVersion })
  const snapshot = createSessionConfigSnapshot({ definition, config, configVersion: version,
    runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime },
  })
  const frozen = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, learningVersion, learningVersion)!,
    profile: 'standard', baseConfig: config })
  const slot: CompositePublicationCognitiveSlot = {
    slotKey, itemId, testType, unitType: 'COGNITIVE', title: name, required: true, position: 0,
    profile: 'standard', definitionHash: canonicalHash(snapshot), resolvedConfigHash: hashResolvedConfig(config),
    sessionSnapshot: snapshot, compiledRuntime: runtime, frozenReport: readFrozenReport(frozen.resolvedReportSnapshotEncrypted),
  }
  const plan = buildCompositePublicationPlan({ compositeId, title: name, slots: [slot] })
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string
  let now = startedAt.getTime()
  const authority = vi.fn(async () => {})

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    await prisma.user.create({ data: { id: actor, username: 's2-' + actor, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL' } })
    await prisma.compositeAssessment.create({ data: {
      id: compositeId, code: 's2-' + compositeId, name, createdBy: actor,
    } })
    await prisma.$transaction(async tx => {
      await tx.organization.create({ data: { id: graph.organization, name: 'S2 synthetic School', productDomain: 'SCHOOL', createdByUserId: actor } })
      await tx.organizationMembership.create({ data: { id: graph.membership, organizationId: graph.organization, userId: actor, orgRole: 'MEMBER' } })
      await tx.assessmentEpisode.create({ data: { id: graph.episode, subjectUserId: actor, initiationMode: 'TEACHER_CAMPAIGN' } })
      await tx.relationalAssessmentAssignment.create({ data: {
        id: graph.assignment, episodeId: graph.episode, subjectUserId: actor, respondentUserId: actor,
        subjectRole: 'STUDENT', respondentRole: 'STUDENT', createdByUserId: actor, relationshipKind: 'SELF',
        relationshipSnapshotJson: {}, relationshipSnapshotHash: canonicalHash({}), perspective: 'SELF_REPORT',
        resourceKind: 'BUNDLE', resourceKey: 's2-learning', resourceVersion: learningVersion, visibilityPolicyKey: 'PRIVATE_RESPONDENT',
        status: 'STARTED', startedAt,
      } })
      await tx.$executeRaw`INSERT INTO assessment_runs (id,organization_id,name,status,version,created_by_user_id,published_at)
        VALUES (${graph.run},${graph.organization},'Synthetic School learning','PUBLISHED',1,${actor},${startedAt})`
      await tx.$executeRaw`INSERT INTO assessment_run_tracks (id,organization_id,run_id,resource_family,resource_key,resource_version,
        subject_selector,respondent_selector,requested_policy,frozen_resource_policy,resource_policy_hash)
        VALUES (${graph.track},${graph.organization},${graph.run},'BUNDLE','s2-learning',${learningVersion},
          '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,${canonicalHash({})})`
      await tx.$executeRaw`INSERT INTO assessment_run_actor_snapshots (id,organization_id,run_id,provenance_kind,user_id,membership_id,
        actor_role,snapshot_payload,snapshot_hash) VALUES (${graph.actor},${graph.organization},${graph.run},'ORG_MEMBER',
          ${actor},${graph.membership},'STUDENT','{}'::jsonb,${canonicalHash({})})`
      await tx.$executeRaw`INSERT INTO assessment_run_relationship_snapshots (id,organization_id,run_id,relationship_kind,
        subject_actor_snapshot_id,respondent_actor_snapshot_id,snapshot_payload,snapshot_hash)
        VALUES (${graph.relationship},${graph.organization},${graph.run},'SELF',${graph.actor},${graph.actor},'{}'::jsonb,${canonicalHash({})})`
      const standalone = { id: attemptId, compositeAssessmentId: compositeId, plan,
        userId: actor, subjectUserId: actor, respondentUserId: actor, participantKey: 's2-' + actor, attemptNo: 1,
        episodeId: graph.episode, assignmentRef: graph.assignment, receiptOnly: false } as const
      await expect(startCompositeWholeV2Attempt(tx, standalone)).rejects.toThrow('REFERENCE_MISMATCH')
      expect(await tx.compositeAssessmentAttempt.count({ where: { id: attemptId } })).toBe(0)
      await seedStandaloneTaskAttempt(tx, standalone)
      await tx.$executeRaw`INSERT INTO assessment_run_executions (id,organization_id,run_id,track_id,subject_actor_snapshot_id,
        respondent_actor_snapshot_id,relationship_snapshot_id,status,relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${graph.execution},${graph.organization},${graph.run},${graph.track},${graph.actor},${graph.actor},${graph.relationship},
          'STARTED',${graph.assignment},'COMPOSITE',${attemptId},${startedAt})`
    })
    const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: attemptId } })
    const router = express.Router()
    mountCompositeWholeV2Routes(router, {
      schoolLearningSteps: true,
      middleware: [(req, _res, next) => {
        // The School authentication adapter is outside this test fixture.
        req.user = { userId: req.get('x-test-actor') ?? actor, role: UserRole.STUDENT, accountDomain: 'SCHOOL' } as NonNullable<typeof req.user>
        next()
      }],
      authorizeAttempt: async () => ({
        audience: 'authenticated', plan,
        attempt: { id: attemptId, userId: actor, subjectUserId: actor, organizationId: graph.organization,
          compositeAssessmentId: compositeId, attemptEpoch: 1,
          publicationHash: plan.publicationHash, receiptOnly: false, status: 'IN_PROGRESS', startedAt: attempt.startedAt,
          unitSeedsEncrypted: attempt.unitSeedsEncrypted },
        educationRun: { executionId: graph.execution, assignmentId: graph.assignment },
        verifyAuthorityInTx: authority,
      }),
    })
    const app = express()
    app.use(express.json(), router)
    server = await new Promise(resolve => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening))
    })
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port + '/' + attemptId + '/v2'
  }, 15000)

  afterAll(async () => {
    vi.unstubAllEnvs()
    vi.useRealTimers()
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
    // The FINAL and its owning fixture graph stay until the disposable test DB is removed.
  })

  it('persists M04 through the School step HTTP contract and the existing single FINAL writer', async () => {
    const materials = process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
      ? loadPrivateLearningMaterials(process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH) : bank
    const byId = new Map(materials.M04.map(item => [item.id, item]))
    let revision = 0
    const send = async (path: string, body: unknown, method = 'POST', headers: Record<string, string> = {}) => {
      const result = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) })
      return { status: result.status, cache: result.headers.get('Cache-Control'), body: await result.json() }
    }
    const learning = '/learning/' + encodeURIComponent(slotKey)
    const advance = async (action: object) => {
      vi.setSystemTime(new Date(now))
      const result = await send(learning, { attemptEpoch: 1, expectedRevision: revision, action })
      expect(result.status, String(result.body.message)).toBe(200)
      expect(result.cache).toBe('private, no-store')
      revision = result.body.data.revision
      return result.body.data
    }
    const commit = (command: object) => advance({ type: 'commit', command })
    const present = () => advance({ type: 'present' })
    const blocked = await send(learning, { attemptEpoch: 1, expectedRevision: 0, action: { type: 'start' } },
      'POST', { 'x-test-actor': randomUUID() })
    expect(blocked.status).toBe(403)
    const rawDraft = await send('/checkpoint', { attemptEpoch: 1, expectedRevision: 0, drafts: { [slotKey]: { forged: true } } }, 'PUT')
    expect(rawDraft.status).toBe(409)
    const forgedFinal = await send('/whole/submit', { submissionId: 's2-forged-' + randomUUID(), publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, attemptEpoch: 1, units: { [slotKey]: {
        unitType: 'COGNITIVE', definitionHash: slot.definitionHash, randomSeed: 'forged', trials: [],
      } } })
    expect(forgedFinal.status).toBe(409)

    let reply = await advance({ type: 'start' })
    for (const count of [4, 12, 12]) {
      for (let i = 0; i < count; i++) {
        expect(reply.view.phase).toBe('study')
        now += 4000
        await commit({ kind: 'next' })
        reply = await present()
      }
      const ids: string[] = []
      for (let i = 0; i < count; i++) {
        expect(reply.view.phase).toBe('restudyPretest')
        const item = byId.get(reply.view.stimulus.id)!
        ids.push(item.id)
        const option = i < count / 2 ? item.key : item.options.find(value => value.id !== item.key)!.id
        await commit({ kind: 'pretest', option, level: 75 })
        reply = await present()
      }
      expect(reply.view.phase).toBe('restudyFeedback')
      expect(reply.view).not.toHaveProperty('correctText')
      const opened = await commit({ kind: 'reveal', itemId: ids[0] })
      expect(Object.keys(opened.view).sort()).toEqual(['correctText', 'cue', 'itemId', 'phase', 'selectedText'])
      const studyCount = count === 4 ? 2 : 6
      await commit(reply.view.condition === 'selected' ? { kind: 'restudy', items: ids.slice(0, studyCount) } : { kind: 'restudy' })
      const afterClose = await send(learning, { attemptEpoch: 1, expectedRevision: revision,
        action: { type: 'commit', command: { kind: 'reveal', itemId: ids[0] } } })
      expect(afterClose.body.code).toBe('PROTOCOL_DEVIATION')
      for (let i = 0; i < studyCount; i++) {
        const study = await present()
        expect(study.view.phase).toBe('study')
        now += 4000
        await commit({ kind: 'next' })
      }
      for (const id of ids) {
        reply = await present()
        expect(reply.view).toMatchObject({ phase: 'restudyPosttest', stimulus: { id } })
        reply = await commit({ kind: 'posttest', option: byId.get(id)!.key })
      }
      if (reply.status === 'ACTIVE') {
        reply = await present()
        if (count === 4) {
          expect(reply.view.phase).toBe('practiceReview')
          await commit({ kind: 'next' })
          reply = await present()
        }
      }
    }
    expect(reply).toMatchObject({ status: 'LOCKED', view: null })
    const checkpoint = await fetch(base + '/checkpoint').then(value => value.json())
    expect(checkpoint.data.envelope.drafts).toEqual({})
    expect(checkpoint.data.envelope.lockedUnits[slotKey].trials).toEqual([])
    const submit = { submissionId: 's2-final-' + randomUUID(), publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, attemptEpoch: 1, units: {} }
    const saved = await send('/whole/submit', submit)
    expect(saved.status, String(saved.body.message)).toBe(200)
    expect((await send('/whole/submit', submit)).body.data.replayed).toBe(true)
    const finals = await prisma.$queryRaw<{ rawCipher: string; rawHash: string; factsCipher: string; factsHash: string }[]>`
      SELECT raw_cipher AS "rawCipher", raw_hash AS "rawHash", facts_cipher AS "factsCipher", facts_hash AS "factsHash"
      FROM composite_attempt_finals WHERE attempt_id = ${attemptId}
    `
    expect(finals).toHaveLength(1)
    const raw = decodeCompositeFinalRaw(finals[0].rawCipher, finals[0].rawHash)
    expect(raw.units[slotKey]).toMatchObject({ unitType: 'COGNITIVE' })
    expect(JSON.stringify(raw)).not.toMatch(/correctText|studyTarget/)
    const facts = decodeCompositeFinalFacts(finals[0].factsCipher, finals[0].factsHash)
    expect(facts.units[slotKey]).toMatchObject({ unitType: 'COGNITIVE',
      metrics: { gainDifferencePP: 0, selectedGainPP: 50, assignedGainPP: 50, selectedPairs: 12, assignedPairs: 12 } })
    expect(JSON.stringify(facts.units[slotKey])).toContain('前测反馈本身也可能帮助记忆')
    expect(await prisma.relationalAssessmentAssignment.findUnique({ where: { id: graph.assignment }, select: { status: true } }))
      .toEqual({ status: 'COMPLETED' })
    expect(JSON.stringify(facts)).not.toMatch(/correctText|studyTarget/)
    expect(await prisma.cognitiveSession.count({ where: { compositeAttemptId: attemptId } })).toBe(0)
    expect(authority).toHaveBeenCalled()
    vi.setSystemTime(new Date(startedAt.getTime() + 86_401_000))
    const expired = await send(learning, { attemptEpoch: 1, expectedRevision: revision, action: { type: 'start' } })
    expect(expired.status).toBe(409)
    expect(expired.body.data).toBeNull()
  }, 45000)
})
