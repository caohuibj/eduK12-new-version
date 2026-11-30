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
import { seedStandaloneTaskAttempt } from './fixtures/standalone-task-attempt'
import { mountCompositeWholeV2Routes } from '../../modules/composite/whole-v2.routes'
import { reasoningConfig, boundReasoningMaterials } from '../../modules/student-development/reasoning/binding'
import { reasoningConfigVersion, reasoningIdentities, reasoningVersion, type ReasoningPhase } from '../../modules/student-development/reasoning/identity'
import { UserRole } from '../../types'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { syntheticReasoningBank } from './fixtures/reasoning-synthetic'

vi.mock('../../modules/student-development/reasoning/binding', async importOriginal => {
  const actual = await importOriginal<typeof import('../../modules/student-development/reasoning/binding')>()
  return { ...actual, boundReasoningMaterials: () => process.env.STUDENT_DEVELOPMENT_PRIVATE_BANK_PATH
    ? actual.boundReasoningMaterials() : syntheticReasoningBank }
})

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('S3 School reasoning WHOLE_V2 in isolated PostgreSQL', () => {
  const actor = randomUUID()
  const org = randomUUID()
  const run = randomUUID()
  const member = randomUUID()
  const actorSnapshot = randomUUID()
  const relationship = randomUUID()
  const hash = canonicalHash({})
  const { testType, name } = reasoningIdentities.G01
  const definition = getCognitiveV2TaskDefinition(testType, reasoningVersion, reasoningVersion)!
  const runtime = compileCognitiveRuntime({ definition, instrumentVersion: reasoningVersion })
  const authority = vi.fn(async () => {})
  let server: ReturnType<ReturnType<typeof express>['listen']>
  let base: string

  async function visit(phase: ReasoningPhase, form: 'A' | 'B' = 'A') {
    const id = randomUUID()
    const compositeId = randomUUID()
    const itemId = randomUUID()
    const track = randomUUID()
    const assignmentId = randomUUID()
    const executionId = randomUUID()
    const startedAt = new Date()
    const config = reasoningConfig('G46', form, phase)
    const snapshot = createSessionConfigSnapshot({ definition, config, configVersion: reasoningConfigVersion(config),
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime: runtime } })
    const frozen = freezeAssignmentProfile({ entry: getCognitiveRegistryEntry(testType, reasoningVersion, reasoningVersion)!,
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
        VALUES (${track},${org},${run},'BUNDLE',${'s3-' + phase},${reasoningVersion},
          '{}'::jsonb,'{}'::jsonb,'{}'::jsonb,'{}'::jsonb,${hash})`
      const { assessmentEpisodeId: episodeId } = await getOrCreateOrganizationEpisodeAllocationInTransaction(tx, {
        organizationId: org, runId: run, trackId: track, subjectActorSnapshotId: actorSnapshot, initiatedByUserId: actor,
      })
      await tx.relationalAssessmentAssignment.create({ data: {
        id: assignmentId, episodeId, subjectUserId: actor, respondentUserId: actor, createdByUserId: actor,
        subjectRole: 'STUDENT', respondentRole: 'STUDENT', relationshipKind: 'SELF',
        relationshipSnapshotJson: {}, relationshipSnapshotHash: hash, perspective: 'SELF_REPORT',
        resourceKind: 'BUNDLE', resourceKey: 's3-' + phase, resourceVersion: reasoningVersion,
        visibilityPolicyKey: 'PRIVATE_RESPONDENT', status: 'STARTED', startedAt,
      } })
      await seedStandaloneTaskAttempt(tx, { id, compositeAssessmentId: compositeId, plan,
        userId: actor, subjectUserId: actor, respondentUserId: actor, participantKey: 's3-' + actor,
        attemptNo: 1, episodeId, assignmentRef: assignmentId, receiptOnly: false })
      await tx.$executeRaw`INSERT INTO assessment_run_executions (id,organization_id,run_id,track_id,subject_actor_snapshot_id,
        respondent_actor_snapshot_id,relationship_snapshot_id,status,relational_assignment_id,runtime_binding_kind,runtime_binding_ref,started_at)
        VALUES (${executionId},${org},${run},${track},${actorSnapshot},${actorSnapshot},${relationship},
          'STARTED',${assignmentId},'COMPOSITE',${id},${startedAt})`
    })
    return { id, plan, slot, executionId, assignmentId }
  }
  const visits = new Map<string, Awaited<ReturnType<typeof visit>>>()
  async function add(phase: ReasoningPhase, form?: 'B') {
    const current = await visit(phase, form)
    visits.set(current.id, current)
    return current
  }

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    vi.stubEnv('STUDENT_DEVELOPMENT_SUPPORT_REHEARSAL', 'true')
    await prisma.$transaction(async tx => {
      await tx.user.create({ data: { id: actor, username: 's3-' + actor, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL' } })
      await tx.organization.create({ data: { id: org, name: 'S3 synthetic School', productDomain: 'SCHOOL', createdByUserId: actor } })
      await tx.organizationMembership.create({ data: { id: member, organizationId: org, userId: actor, orgRole: 'MEMBER' } })
      await tx.$executeRaw`INSERT INTO assessment_runs (id,organization_id,name,status,version,created_by_user_id,published_at)
        VALUES (${run},${org},'S3 synthetic reasoning','PUBLISHED',1,${actor},now())`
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
    vi.unstubAllEnvs()
    if (server) await new Promise<void>(resolve => server.close(() => resolve()))
  })

  function client(current: Awaited<ReturnType<typeof visit>>) {
    const { id, slot, plan } = current
    const stepPath = '/learning/' + encodeURIComponent(slot.slotKey)
    let revision = 0
    const send = async (path: string, body?: object, method = 'POST', headers: Record<string, string> = {}) => {
      const result = await fetch(base + '/' + id + '/v2' + path, { method, headers: { 'content-type': 'application/json', ...headers },
        ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: result.status, cache: result.headers.get('cache-control'), body: await result.json() }
    }
    const initial = () => ({ attemptEpoch: 1, expectedRevision: revision, action: { type: 'start' } })
    const next = async (command?: object) => {
      const result = await send(stepPath, command ? { ...initial(), action: { type: 'commit', command } } : initial())
      expect(result.status, JSON.stringify(result.body)).toBe(200)
      expect(result.cache).toBe('private, no-store')
      revision = result.body.data.revision
      expect(JSON.stringify(result.body)).not.toMatch(/"key"|ruleCoefficients|priorPlanHash|caseBinding/)
      return result.body.data
    }
    const submit = { submissionId: 's3-final-' + randomUUID(), publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, attemptEpoch: 1, units: {} }
    return { send, initial, next, stepPath, submit }
  }

  it('links two exact visits without repeating any formal item and commits through existing FINAL', async () => {
    const screen = await add('G_A')
    const deep = await add('G_B')
    const wrongForm = client(await add('G_B', 'B'))
    const unboundFull = client(await add('FULL_FIRST'))
    expect((await wrongForm.send(wrongForm.stepPath, wrongForm.initial())).body.code).toBe('REFERENCE_MISMATCH')
    expect((await unboundFull.send(unboundFull.stepPath, unboundFull.initial())).body.code).toBe('REFERENCE_MISMATCH')
    const materials = boundReasoningMaterials()
    const answers = new Map(materials.G01.map(row => [row.id, row.key]))
    const exposed = new Set()
    for (const [current, count] of [[screen, 12], [deep, 24]] as const) {
      const session = client(current)
      const stranger = await session.send(session.stepPath, session.initial(), 'POST', { 'x-test-actor': randomUUID() })
      expect(stranger.status).toBe(403)
      const forgedDraft = await session.send('/checkpoint', { attemptEpoch: 1, expectedRevision: 0,
        drafts: { [current.slot.slotKey]: { forged: true } } }, 'PUT')
      expect(forgedDraft.status).toBe(409)
      const forgedFinal = await session.send('/whole/submit', { ...session.submit, units: {
        [current.slot.slotKey]: { unitType: 'COGNITIVE', definitionHash: current.slot.definitionHash, randomSeed: 'forged', trials: [] },
      } })
      expect(forgedFinal.status).toBe(409)
      let reply = await session.next()
      for (let i = 0; i < 4; i++) {
        const { id } = reply.view.item
        expect(reply.view.practice).toBe(true)
        await session.next({ kind: 'answer', itemId: id, choice: answers.get(id) })
        reply = await session.next({ kind: 'continue' })
      }
      expect(reply.view).toMatchObject({ step: 'ready', total: count })
      reply = await session.next({ kind: 'beginFormal' })
      for (let i = 0; i < count; i++) {
        const { id } = reply.view.item
        expect(reply.view.practice).toBe(false)
        expect(exposed.has(id)).toBe(false)
        exposed.add(id)
        reply = await session.next(i === count - 1 && count === 24 ? { kind: 'skip' }
          : { kind: 'answer', itemId: id, choice: answers.get(id) })
        if (i + 1 < count) {
          expect(reply.view).toMatchObject({ step: 'between', practiceFeedback: null })
          reply = await session.next({ kind: 'continue' })
        }
      }
      expect(reply).toMatchObject({ status: 'LOCKED', view: null })
      const checkpoint = (await session.send('/checkpoint', undefined, 'GET')).body.data.envelope
      expect(checkpoint.drafts).toEqual({})
      expect(checkpoint.lockedUnits[current.slot.slotKey].trials).toEqual([])
      const saved = await session.send('/whole/submit', session.submit)
      expect(saved.status, JSON.stringify(saved.body)).toBe(200)
      expect((await session.send('/whole/submit', session.submit)).body.data.replayed).toBe(true)
      const finals = await prisma.$queryRaw<{ factsCipher: string; factsHash: string }[]>`
        SELECT facts_cipher AS "factsCipher", facts_hash AS "factsHash" FROM composite_attempt_finals WHERE attempt_id = ${current.id}
      `
      expect(finals).toHaveLength(1)
      const facts = decodeCompositeFinalFacts(finals[0].factsCipher, finals[0].factsHash)
      expect(facts.units[current.slot.slotKey]).toMatchObject({ unitType: 'COGNITIVE', metrics: {
        totalPlanned: count, totalPresented: count, totalValid: count === 12 ? 12 : 23, totalCorrect: count === 12 ? 12 : 23, totalAccuracy: 1,
      } })
      expect(JSON.stringify(facts)).not.toMatch(/caseBinding|keyedOptions|"observations"/)
      expect(await prisma.cognitiveSession.count({ where: { compositeAttemptId: current.id } })).toBe(0)
    }
    expect(exposed.size).toBe(36)
    expect(authority).toHaveBeenCalled()
  }, 45_000)
})
