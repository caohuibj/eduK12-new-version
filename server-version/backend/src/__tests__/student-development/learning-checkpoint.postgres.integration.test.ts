import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  deleteUnlockedCompositeCheckpoint, readLockedUnitsForSubmit,
} from '../../modules/assessment-runtime/composite-checkpoint.service'
import { advanceLearningCheckpoint } from '../../modules/student-development/learning/checkpoint'
import { freezeJudgmentPlan } from '../../modules/student-development/learning/protocol'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'
import { bank, scope } from './fixtures/learning-synthetic'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip

suite('student development checkpoints in PostgreSQL', () => {
  const ids = { owner: randomUUID(), composite: randomUUID(), attempt: randomUUID(), item: randomUUID() }
  const now = new Date()
  const slotKey = 'cognitive:' + ids.item
  const binding = {
    attemptId: ids.attempt, attemptEpoch: 1, publicationHash: 'b'.repeat(64),
    itemId: ids.item, slotKey, allowedSlotKeys: new Set([slotKey]),
    expiresAt: new Date(now.getTime() + 60_000),
  }
  const plan = freezeJudgmentPlan(bank, { ...scope, task: 'M03' })
  let db: PrismaClient

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    await db.user.create({ data: { id: ids.owner, username: 's2-synthetic-' + ids.owner, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL' } })
    await db.compositeAssessment.create({
      data: { id: ids.composite, code: 's2-' + ids.composite, name: 'S2 synthetic assessment', createdBy: ids.owner },
    })
    await db.compositeAssessmentAttempt.create({ data: {
      id: ids.attempt, compositeAssessmentId: ids.composite, userId: ids.owner,
      participantKey: 's2-' + ids.attempt, publicationHash: binding.publicationHash,
      status: 'IN_PROGRESS', runtimeGeneration: 'UNIFIED_V1',
    } })
  }, 20000)

  afterAll(async () => {
    if (!db) return
    await db.compositeAssessment.deleteMany({ where: { id: ids.composite } })
    await db.user.deleteMany({ where: { id: ids.owner } })
    await db.$disconnect()
  })

  it('serializes two openings and locks the incomplete transcript on refresh without replaying its stimulus', async () => {
    const update = (expectedRevision: number, action: Parameters<typeof advanceLearningCheckpoint>[1]['action'], elapsed = 0) =>
      db.$transaction(tx => advanceLearningCheckpoint(tx, {
        binding, plan, materials: bank, action, expectedRevision, now: new Date(now.getTime() + elapsed),
      }))
    const results = await Promise.allSettled([update(0, { type: 'present' }), update(0, { type: 'present' })])
    const opened = results.find(result => result.status === 'fulfilled')
    expect(opened?.value).toMatchObject({
      revision: 1, status: 'ACTIVE', view: { phase: 'study', stimulus: { durationMs: 4000 } },
    })
    expect(results.find(result => result.status === 'rejected')?.reason).toMatchObject({ code: 'CHECKPOINT_CONFLICT' })
    expect(await db.cognitiveSession.count({ where: { compositeAttemptId: ids.attempt } })).toBe(0)

    await expect(update(1, { type: 'present' }, 100)).rejects.toThrow('RESTART_REQUIRED')
    await expect(update(1, { type: 'refresh' }, 200)).resolves.toEqual({ revision: 2, status: 'LOCKED', view: null })
    await expect(update(2, { type: 'present' }, 300)).rejects.toMatchObject({ code: 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE' })
    await expect(update(1, { type: 'refresh' }, 400)).resolves.toEqual({ revision: 2, status: 'LOCKED', view: null })

    await expect(db.$transaction(tx => deleteUnlockedCompositeCheckpoint(tx, { ...binding, expectedRevision: 2 })))
      .rejects.toMatchObject({ code: 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE' })
    const locked = await readLockedUnitsForSubmit(db, binding, false)
    expect(Object.keys(locked)).toEqual([slotKey])
    expect(locked[slotKey]).toMatchObject({
      unitType: 'COGNITIVE', itemId: ids.item, randomSeed: plan.seed,
      trials: [{ trialIndex: 0, qualityEvents: ['runner_restart'],
        payload: { task: 'M03', state: { judgments: [], recognition: [], endReason: 'RESTART_REQUIRED' } } }],
    })
    const rows = await db.$queryRaw<{ payload_cipher: string }[]>`
      SELECT payload_cipher FROM composite_attempt_checkpoints WHERE attempt_id = ${ids.attempt}
    `
    expect(rows).toHaveLength(1)
    expect(rows[0].payload_cipher).not.toContain('RESTART_REQUIRED')
    expect(rows[0].payload_cipher).not.toContain('合成词')
  }, 15000)
})
