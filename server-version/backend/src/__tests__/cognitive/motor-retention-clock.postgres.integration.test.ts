import { createHash, randomUUID } from 'node:crypto'
import { afterAll, describe, it, expect, vi } from 'vitest'
import { prisma } from '../../config/database'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { createSession, getSession } from '../../modules/cognitive/session.service'
import { freezeAssignmentProfile } from '../../modules/cognitive/profile-freeze'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { seeds } from '../../modules/cognitive/tasks/motorretention/seeds'
import {
  motorVisitClock,
  validateMotorPair,
} from '../../modules/cognitive/device-performance/motor-visit-clock'
import {
  digestFields,
  sequencePlan,
  type VisitRow,
} from '../../modules/cognitive/tasks/motorretention/protocol'
import { createTrialEnvelope } from '../../modules/cognitive/v2/trial-envelope'
import { submitCognitiveSessionFinal } from '../../modules/cognitive/final-submit.service'
vi.hoisted(() => {
  process.env.COGNITIVE_MODULE_ENABLED = 'true'
})
const url = integrationDatabaseUrl('RELEASE_INTEGRATION_DATABASE_URL')
const hash = (row: VisitRow) =>
  createHash('sha256')
    .update(JSON.stringify(digestFields(row)))
    .digest('hex')
;(url ? describe : describe.skip)('two-visit server clock on an isolated account and database', () => {
  afterAll(async () => {
    await prisma.$disconnect()
  })
  it('locks the training proof, enforces the visit window and recomputes the authenticated pair once', async () => {
    requireIsolatedReleaseDatabase(url!)
    const suffix = randomUUID()
    const [teacher, student] = await Promise.all(
      (['TEACHER', 'STUDENT'] as const).map((role) =>
        prisma.user.create({ data: { username: 'motor-' + role + suffix, passwordHash: '!synthetic', role } }),
      ),
    )
    const course = await prisma.course.create({
      data: { title: 'Synthetic delayed sequence', courseCode: randomUUID(), creatorId: teacher.id },
    })
    await prisma.courseStudent.create({
      data: { courseId: course.id, studentId: student.id, status: 'ACTIVE' },
    })
    const { testType, configVersion, engineVersion, scoringVersion, name, config } = seeds[0]
    const source = await prisma.cognitiveTestConfig.upsert({
      where: { testType_configVersion: { testType, configVersion } },
      create: {
        testType,
        configVersion,
        engineVersion,
        scoringVersion,
        name,
        config: config as any,
        status: 'DRAFT',
      },
      update: {},
    })
    const { resolvedConfig, ...frozen } = freezeAssignmentProfile({
      entry: requireCognitiveRegistryEntry(testType, engineVersion, scoringVersion),
      baseConfig: source.config,
      profile: 'experience',
    })
    expect((resolvedConfig as { boutsPerVisit: number }).boutsPerVisit).toBe(4)
    const a = await prisma.cognitiveAssignment.create({
      data: {
        title: name,
        courseId: course.id,
        configId: source.id,
        createdBy: teacher.id,
        status: 'PUBLISHED',
        publishedAt: new Date(),
        ...frozen,
      },
    })
    const session = await createSession(student.id, a.id),
      id = session.sessionId
    const visit = (n: 1 | 2): VisitRow => ({
      visit: n,
      status: 'complete',
      intervalMs: null,
      bouts: sequencePlan(session.randomSeed, n, 4).map((sequence, i) => ({
        sequence,
        elapsed: 20000,
        keys: [...sequence.repeat(i + 1)].map((v, j) => [j * 350 + 12, v]),
      })),
    })
    const first = visit(1),
      second = visit(2)
    await expect(motorVisitClock(teacher.id, id, { action: 'seal', digest: hash(first) })).rejects.toThrow()
    const sealed = await motorVisitClock(student.id, id, { action: 'seal', digest: hash(first) })
    expect((await motorVisitClock(student.id, id, { action: 'seal', digest: hash(first) })).sealedAt).toBe(
      sealed.sealedAt,
    )
    await expect(motorVisitClock(student.id, id, { action: 'seal', digest: '0'.repeat(64) })).rejects.toThrow()
    await expect(motorVisitClock(student.id, id, { action: 'open' })).rejects.toThrow('20 至 36 小时')
    // This fixture explicitly simulates elapsed time. A separate Chromium acceptance uses actual server elapsed time.
    await prisma.$executeRaw`UPDATE cognitive_sessions SET created_at=clock_timestamp()-interval '26 hours' WHERE id=${id}`
    await prisma.$executeRaw`UPDATE cognitive_motor_visit_clocks SET sealed_at=clock_timestamp()-interval '24 hours' WHERE session_id=${id}`
    await motorVisitClock(student.id, id, { action: 'open' })
    await prisma.$executeRaw`UPDATE cognitive_motor_visit_clocks SET opened_at=opened_at-interval '2 minutes' WHERE session_id=${id}`
    const state = await motorVisitClock(student.id, id, { action: 'open' })
    second.intervalMs = state.openedAt! - state.sealedAt!
    await motorVisitClock(student.id, id, { action: 'close', digest: hash(second) })
    await expect(motorVisitClock(student.id, id, { action: 'omit', digest: '0'.repeat(64) })).rejects.toThrow()
    const trials = [first, second].map((payload, trialIndex) =>
      createTrialEnvelope({ trialIndex, phase: 'test', startedAtPerfMs: 0, endedAtPerfMs: 80000, payload }),
    )
    const body = {
      sessionId: id,
      submissionId: randomUUID(),
      attemptEpoch: session.attemptEpoch,
      definitionHash: session.definitionHash!,
      contextSnapshotHash: session.contextSnapshotHash,
      trials,
    }
    const wrong = structuredClone(body)
    wrong.trials[1].payload.bouts[0].keys = []
    await expect(
      validateMotorPair({ ...wrong, userId: student.id }, { userId: student.id, assignmentId: a.id }),
    ).rejects.toThrow('复测记录')
    expect((await submitCognitiveSessionFinal(student.id, body)).replayed).toBe(false)
    expect((await submitCognitiveSessionFinal(student.id, body)).replayed).toBe(true)
    const finished = await getSession(student.id, id)
    expect(finished).toMatchObject({
      status: 'COMPLETED',
      result: { metrics: { trainingGain: 3, retentionChange: -3, transferDifference: 0, validBlocks: 2 } },
    })
  }, 90000)
})
