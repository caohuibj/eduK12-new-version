import express from 'express'
import { randomUUID } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '../../config/database'
import { getOrCreateOrganizationEpisodeAllocationInTransaction } from '../../modules/assessment-run/episodeAllocation'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import {
  buildCompositePublicationPlan, saveCompositePublicationPlan, type CompositePublicationCognitiveSlot,
} from '../../modules/assessment-runtime/composite-publication-plan'
import { decodeCompositeFinalFacts } from '../../modules/assessment-runtime/composite-final.codec'
import { getCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, hashResolvedConfig, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { mountCompositeWholeV2Routes, startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { loadMathCoreBank } from '../../modules/math-learning-support/core-materials'
import { mathCoreConfigVersion, mathCoreMaterialSha256, mathCoreVersion, type MathCoreConfig } from '../../modules/math-learning-support/core-identity'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url && process.env.MATH_SUPPORT_PRIVATE_BANK_DIRECTORY ? describe : describe.skip

suite('math support core WHOLE_V2 in isolated PostgreSQL with the frozen source', () => {
  const actor = randomUUID()
  const org = randomUUID()
  const run = randomUUID()
  const member = randomUUID()
  const actorSnapshot = randomUUID()
  const relationship = randomUUID()
  const hash = canonicalHash({})
  const testType = 'ml_number_relations'
  const name = '数和关系'
  const definition = getCognitiveV2TaskDefinition(testType, mathCoreVersion, mathCoreVersion)!
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: mathCoreVersion })
  const authority = vi.fn(async () => {})
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string

  async function visit() {
    const id = randomUUID()
    const compositeId = randomUUID()
    const itemId = randomUUID()
    const track = randomUUID()
    const assignmentId = randomUUID()
    const executionId = randomUUID()
    const startedAt = new Date()
    const config: MathCoreConfig = {
      band: 'K', form: 'A', materialDigest: mathCoreMaterialSha256, neutralReadAloud: true,
      report: { reportVersion: mathCoreVersion, referenceMode: 'none' },
    }
    const snapshot = createSessionConfigSnapshot({ definition, config, configVersion: mathCoreConfigVersion(config),
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
    const frozen = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, mathCoreVersion, mathCoreVersion)!,
      profile: 'standard', baseConfig: config })
    const slot: CompositePublicationCognitiveSlot = {
      slotKey: 'cognitive:' + itemId, itemId, testType, unitType: 'COGNITIVE', title: name, required: true, position: 0,
      profile: 'standard', definitionHash: canonicalHash(snapshot), resolvedConfigHash: hashResolvedConfig(config),
      sessionSnapshot: snapshot, compiledRuntime: runtime, frozenReport: readFrozenReport(frozen.resolvedReportSnapshotEncrypted),
    }
    const plan = buildCompositePublicationPlan({ compositeId, title: name, slots: [slot] })
    await saveCompositePublicationPlan(plan)
    await prisma.$transaction(async tx => {
      await tx.compositeAssessment.create({ data: { id: compositeId, code: 's3-' + compositeId, name, createdBy: actor } })
      await tx.$executeRaw`INSERT INTO assessment_run_tracks (id,organization_id,run_id,resource_family,resource_key,resource_version,
        subject_selector,respondent_selector,requested_policy,frozen_resource_policy,resource_policy_hash)
        VALUES (${track},${org},${run},'BUNDLE',${'math-core'},${mathCoreVersion},
          '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,${hash})`
      const { assessmentEpisodeId: episodeId } = await getOrCreateOrganizationEpisodeAllocationInTransaction(tx, {
        organizationId: org, runId: run, trackId: track, subjectActorSnapshotId: actorSnapshot, initiatedByUserId: actor,
      })
      await tx.relationalAssessmentAssignment.create({ data: {
        id: assignmentId, episodeId, subjectUserId: actor, respondentUserId: actor, createdByUserId: actor,
        subjectRole: 'STUDENT', respondentRole: 'STUDENT', relationshipKind: 'SELF',
        relationshipSnapshotJson: {}, relationshipSnapshotHash: hash, perspective: 'SELF_REPORT',
        resourceKind: 'BUNDLE', resourceKey: 'math-core', resourceVersion: mathCoreVersion,
        visibilityPolicyKey: 'PRIVATE_RESPONDENT', status: 'STARTED', startedAt,
      } })
      await startCompositeWholeV2Attempt(tx, { id, compositeAssessmentId: compositeId, plan,
        userId: actor, subjectUserId: actor, respondentUserId: actor, participantKey: 'math-core-' + actor,
        attemptNo: 1, episodeId, assignmentRef: assignmentId, receiptOnly: false })
      await tx.$executeRaw`INSERT INTO assessment_run_executions (id,organization_id,run_id,track_id,subject_actor_snapshot_id,
        respondent_actor_snapshot_id,relationship_snapshot_id,status,relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${executionId},${org},${run},${track},${actorSnapshot},${actorSnapshot},${relationship},
          'STARTED',${assignmentId},'COMPOSITE',${id},${startedAt})`
    })
    return { id, plan, slot, executionId, assignmentId }
  }
  const visits = new Map<string, Awaited<ReturnType<typeof visit>>>()
  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    await prisma.$transaction(async tx => {
      await tx.user.create({ data: { id: actor, username: 'math-core-' + actor, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL' } })
      await tx.organization.create({ data: { id: org, name: 'Math support synthetic School', productDomain: 'SCHOOL', createdByUserId: actor } })
      await tx.organizationMembership.create({ data: { id: member, organizationId: org, userId: actor, orgRole: 'MEMBER' } })
      await tx.$executeRaw`INSERT INTO assessment_runs (id,organization_id,name,status,version,created_by_user_id,published_at)
        VALUES (${run},${org},'Math support synthetic core','PUBLISHED',1,${actor},now())`
      await tx.$executeRaw`INSERT INTO assessment_run_actor_snapshots (id,organization_id,run_id,provenance_kind,user_id,membership_id,
        actor_role,snapshot_payload,snapshot_hash) VALUES (${actorSnapshot},${org},${run},'ORG_MEMBER',
          ${actor},${member},'STUDENT','{}'::jsonb,${hash})`
      await tx.$executeRaw`INSERT INTO assessment_run_relationship_snapshots (id,organization_id,run_id,relationship_kind,
        subject_actor_snapshot_id,respondent_actor_snapshot_id,snapshot_payload,snapshot_hash)
        VALUES (${relationship},${org},${run},'SELF',${actorSnapshot},${actorSnapshot},'{}'::jsonb,${hash})`
    })
    const router = express.Router()
    mountCompositeWholeV2Routes(router, {
      schoolLearningSteps: true,
      middleware: [(req, _res, next) => {
        req.user = { userId: req.get('x-test-actor') ?? actor, role: UserRole.STUDENT, accountDomain: 'SCHOOL' } as NonNullable<typeof req.user>
        next()
      }],
      authorizeAttempt: async req => {
        const visit = visits.get(req.params.attemptId)!
        const attempt = await prisma.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: visit.id } })
        return { plan: visit.plan, audience: 'authenticated',
          attempt: { ...attempt, publicationHash: visit.plan.publicationHash, organizationId: org },
          educationRun: { executionId: visit.executionId, assignmentId: visit.assignmentId }, verifyAuthorityInTx: authority }
      },
    })
    const app = express()
    app.use(express.json(), router)
    server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)) })
    base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  }, 15_000)
  afterAll(async () => {
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  })

  function client(current: Awaited<ReturnType<typeof visit>>) {
    const { id, slot, plan } = current
    const stepPath = '/learning/' + encodeURIComponent(slot.slotKey)
    let revision = 0
    const send = async (path: string, body?: object, method = 'POST', headers: Record<string, string> = {}) => {
      const result = await fetch(base + '/' + id + '/v2' + path, { method, headers: { 'content-type': 'application/json', 'Idempotency-Key': randomUUID(), ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: result.status, cache: result.headers.get('cache-control'), body: await result.json() }
    }
    const initial = () => ({ attemptEpoch: 1, expectedRevision: revision, action: { type: 'start' } })
    const next = async (command?: object) => {
      const result = await send(stepPath, command ? { ...initial(), action: { type: 'commit', command } } : initial())
      expect(result.status, JSON.stringify(result.body)).toBe(200)
      expect(result.cache).toBe('private, no-store')
      revision = result.body.data.revision
      expect(JSON.stringify(result.body)).not.toMatch(/answer_key|bindingHash|rationale|trials/)
      return result.body.data
    }
    const submit = { submissionId: 'math-core-final-' + randomUUID(), publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, attemptEpoch: 1, units: {} }
    return { send, initial, next, stepPath, submit }
  }


  it('commits fixed practice and formal steps with retries through the existing one-row FINAL', async () => {
    const current = await visit()
    visits.set(current.id, current)
    const session = client(current)
    const bank = loadMathCoreBank().get('ml_number_relations_k_a')!
    const answers = new Map([...bank.practice, ...bank.items].map(row => [row.item_id, row.answer_key]))
    const stranger = await session.send(session.stepPath, session.initial(), 'POST', { 'x-test-actor': randomUUID() })
    expect(stranger.status).toBe(403)
    expect((await session.send('/checkpoint', { attemptEpoch: 1, expectedRevision: 0,
      drafts: { [current.slot.slotKey]: { forged: true } } }, 'PUT')).status).toBe(409)
    expect((await session.send('/whole/submit', { ...session.submit, units: {
      [current.slot.slotKey]: { unitType: 'COGNITIVE', definitionHash: current.slot.definitionHash, randomSeed: 'forged', trials: [] },
    } })).status).toBe(409)
    expect((await session.next()).view.step).toBe('instructions')
    let view = (await session.next({ kind: 'practice' })).view
    for (const item of bank.practice) {
      expect(view).toMatchObject({ practice: true, item: { itemId: item.item_id } })
      expect((await session.next({ kind: 'answer', itemId: item.item_id, choice: answers.get(item.item_id) })).view.feedback)
        .toMatchObject({ itemId: item.item_id, answer: item.answer_key })
      view = (await session.next({ kind: 'next' })).view
    }
    expect(view.step).toBe('practiceReview')
    let reply = await session.next({ kind: 'beginFormal' })
    for (const [index, item] of bank.items.entries()) {
      expect(reply.view).toMatchObject({ phase: 'mathCoreItem', practice: false, item: { itemId: item.item_id } })
      expect(reply.view).not.toHaveProperty('feedback')
      reply = await session.next(index === 7 ? { kind: 'skip', itemId: item.item_id }
        : { kind: 'answer', itemId: item.item_id, choice: answers.get(item.item_id) })
    }
    expect(reply).toMatchObject({ status: 'LOCKED', view: null })
    const stored = await session.send('/checkpoint', undefined, 'GET')
    expect(stored.body.data.envelope.lockedUnits[current.slot.slotKey].trials).toEqual([])
    const saved = await session.send('/whole/submit', session.submit)
    expect(saved.status, JSON.stringify(saved.body)).toBe(200)
    expect((await session.send('/whole/submit', session.submit)).body.data.replayed).toBe(true)
    const final = await prisma.compositeAttemptFinal.findMany({ where: { attemptId: current.id } })
    expect(final).toHaveLength(1)
    const facts = decodeCompositeFinalFacts(final[0].factsCipher, final[0].factsHash)
    expect(facts.units[current.slot.slotKey]).toMatchObject({ unitType: 'COGNITIVE', metrics: {
      planned: 8, presented: 8, valid: 7, correct: 7, accuracy: 1,
    } })
    expect(await prisma.cognitiveSession.count({ where: { compositeAttemptId: current.id } })).toBe(0)
    expect(authority).toHaveBeenCalled()
  }, 30_000)
})
