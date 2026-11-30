import { PrismaClient } from '@prisma/client'
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { encryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import { advanceSurveyCognitiveAbilityMatrixCheckpoint, clearSurveyCognitiveAbilityMatrixCheckpoint,
  cleanupExpiredSurveyCognitiveAbilityMatrixCheckpoints } from '../../modules/survey/cognitive-ability-matrix-checkpoint'
import type { MatrixStepCommand } from '../../modules/cognitive-ability/runtime/matrix-checkpoint'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('SURVEY_COGNITIVE_TEST_DATABASE_URL',
  'RELEASE_INTEGRATION_DATABASE_URL', 'PR26_INTEGRATION_DATABASE_URL')
const suite = url ? describe : describe.skip
const now = new Date('2026-11-30T09:00:00.000Z')
const reference = (key: string) => ({ key, version: '1.0.0', sha256: canonicalHash(key) })

function syntheticMaterial() {
  const source = generateMatrixCandidateBanks('eduK12-enmr-v1.0.0').choice
  // Approval markers in this synthetic bank are for the isolated test only.
  const items = source.items.map(item => ({ ...item, reviewStatus: 'APPROVED', rightsStatus: 'ALLOWED' } as const))
  const [form] = compileMatrixFixedForms({
    bankVersion: source.bankVersion, items, protocol: { kind: 'ENMR_FIXED', band: 'A5' },
    use: 'REVIEWED_PILOT', generatedAt: now.toISOString(), seed: 'survey-pg-cas',
  })
  return { form, bankVersion: { ...reference(source.bankVersion), sha256: source.bankHash },
    items: new Map(items.map(item => [item.itemId, item])) }
}

suite('isolated PostgreSQL Survey matrix checkpoint', () => {
  let db: PrismaClient
  let owner: string
  let material: ReturnType<typeof syntheticMaterial>
  const measurementDigest = canonicalHash('matrix-survey-test')

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64))
    material = syntheticMaterial()
    owner = (await db.user.create({ data: {
      username: 'survey-matrix-checkpoint-' + randomUUID(), passwordHash: 'test-fixture-only',
      role: 'STUDENT', accountDomain: 'SURVEY',
    } })).id
    const loginName = 'matrix_' + randomUUID().replace(/-/g, '').slice(0, 16)
    await db.surveyAccount.create({ data: { userId: owner, loginName, normalizedLogin: loginName } })
  }, 15_000)

  afterAll(async () => {
    vi.unstubAllEnvs()
    await db?.$disconnect()
  })

  function frozenBinding(overrides: Record<string, unknown> = {}) {
    const { form, bankVersion } = material
    const formContents = {
      bankVersion, practiceItemIds: [...form.practiceItemIds],
      itemIds: [...form.orderedItemIds], permutation: form.orderedItemIds.map((_, position) => position),
      optionsPermutation: Object.entries(form.optionsPermutation).map(([itemId, options]) => ({
        itemId, optionIds: [...options], permutation: options.map((_, position) => position),
      })),
    }
    return freezeCognitiveAbilityBinding({
      productId: 'ENMR', batteryVersion: '1.0.0', taskId: 'R01', ageBand: 'A5', ageMonths: null, entryType: 'SURVEY',
      assignedConfigIdentity: { configId: 'cfg', testType: 'enmr_choice', configVersion: '1.0.0',
        engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'research' },
      ...formContents, formVersion: { ...reference(form.formId), sha256: cognitiveAbilityFormDigest(formContents) },
      protocolVersion: reference('enmr_choice/1.0.0/1.0.0'), rightsVersion: reference('rights'),
      reportVersion: reference('report'), rubricVersion: null, calibrationVersion: null, normVersion: null, compositeVersion: null,
      deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: 'zh-CN', consentVersion: '1', permissionHash: canonicalHash('test-consent'),
      ...overrides,
    })
  }

  async function newSession() {
    const [projectId, waveId, attemptId, publicationId] = Array.from({ length: 4 }, () => randomUUID())
    const slotKey = 'matrix'
    // The fixture exercises the real database child scope and native FINAL trial
    // budget. No user-facing publication or research grant is created.
    const compiledSnapshot = { units: [{ kind: 'COGNITIVE', instrumentKey: slotKey,
      compiledDefinition: { schemaVersion: 2, templateKey: 'native-profile-v1',
        maxTrials: 1, artifactHash: canonicalHash('synthetic artifact'), measurementDigest } }] }
    await db.surveyProject.create({ data: { id: projectId, ownerUserId: owner, title: 'Synthetic matrix test',
      collectionMode: 'SINGLE_UNLINKED', status: 'DRAFT' } })
    await db.surveyPublication.create({ data: { id: publicationId, projectId, consentVersion: 1, version: 1,
      definitionDigest: canonicalHash(compiledSnapshot), compiledSnapshot } })
    await db.surveyWave.create({ data: { id: waveId, projectId, publicationId, ordinal: 1,
      title: 'Synthetic matrix', consentText: 'Synthetic isolated checkpoint fixture.' } })
    await db.surveyWaveAttempt.create({ data: { id: attemptId, projectId, waveId, sessionHash: canonicalHash(attemptId) } })
    return db.surveyCognitiveSession.create({ data: {
      id: randomUUID(), projectId, waveId, attemptId, publicationId, slotKey, epoch: 1, measurementDigest,
      randomSeedCipher: encryptUnifiedRuntimePayload('fixture'), lockedAnswersCipher: encryptUnifiedRuntimePayload({}),
      lockedAnswersHash: canonicalHash({}), admissionCipher: encryptUnifiedRuntimePayload({}), startedAt: now,
      retentionReviewAt: new Date(now.getTime() + 86_400_000),
    } })
  }

  it('recovers without rewriting, rejects wrong scope and CAS races, and clears only after an atomic FINAL', async () => {
    const session = await newSession(), binding = frozenBinding()
    const input = { session, binding, material, now, expiresAt: session.retentionReviewAt }
    const step = (action: MatrixStepCommand, expectedRevision: number, at = now) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM survey_wave_attempts WHERE id = ${session.attemptId} FOR UPDATE`
      return advanceSurveyCognitiveAbilityMatrixCheckpoint(tx, { ...input, action, expectedRevision, now: at })
    })
    const readRow = async () => (await db.$queryRaw<Array<{ revision: number; stateCipher: string }>>`
      SELECT revision, state_cipher AS "stateCipher" FROM survey_cognitive_ability_matrix_checkpoints
      WHERE session_id = ${session.id}
    `)[0]
    expect(await step({ type: 'refresh' }, 0)).toEqual({ revision: 0, view: null, transcript: null })
    expect(await readRow()).toBeUndefined()
    const initial = await step({ type: 'start' }, 0)
    expect(initial).toMatchObject({ revision: 1, view: { phase: 'practice' }, transcript: null })
    const before = await readRow()
    expect(before.stateCipher).not.toContain(material.form.formHash)
    expect(await step({ type: 'refresh' }, 0)).toEqual(initial)
    expect(await readRow()).toEqual(before)
    await expect(step({ type: 'start' }, 0)).rejects.toMatchObject({ code: 'MATRIX_CHECKPOINT_CONFLICT' })
    await expect(advanceSurveyCognitiveAbilityMatrixCheckpoint(db, {
      ...input, session: { ...session, attemptId: randomUUID() }, action: { type: 'refresh' }, expectedRevision: 1,
    })).rejects.toMatchObject({ code: 'MATRIX_SCOPE_MISMATCH' })
    await expect(advanceSurveyCognitiveAbilityMatrixCheckpoint(db, {
      ...input, binding: frozenBinding({ ageBand: 'A4' }), action: { type: 'refresh' }, expectedRevision: 1,
    })).rejects.toMatchObject({ code: 'MATRIX_SCOPE_MISMATCH' })
    const item = initial.view?.item
    if (!item) throw new Error('Expected the first practice item')
    const itemId = item.itemId
    const key = material.items.get(itemId)!.key!
    const action = { type: 'commit', command: { type: 'answer', answer: { itemId, optionId: key }, elapsedMs: 17 } } as const
    const raced = await Promise.allSettled([step(action, 1, new Date(now.getTime() + 1000)),
      step(action, 1, new Date(now.getTime() + 1000))])
    expect(raced.filter(outcome => outcome.status === 'fulfilled')).toHaveLength(1)
    expect(raced.find(outcome => outcome.status === 'rejected')).toMatchObject({ reason: { code: 'MATRIX_CHECKPOINT_CONFLICT' } })
    await expect(clearSurveyCognitiveAbilityMatrixCheckpoint(db, session, 2)).rejects.toMatchObject({ code: 'MATRIX_CHECKPOINT_CONFLICT' })
    const complete = (rollback: boolean) => db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM survey_wave_attempts WHERE id = ${session.attemptId} FOR UPDATE`
      const terminal = await advanceSurveyCognitiveAbilityMatrixCheckpoint(tx, {
        ...input, now: new Date(now.getTime() + 2000), expectedRevision: 2,
        action: { type: 'commit', command: { type: 'withdraw' } },
      })
      expect(terminal.transcript?.state.endReason).toBe('WITHDRAWN')
      expect(terminal.transcript?.bindingHash).toBe(binding.bindingHash)
      const rawHash = canonicalHash(terminal.transcript)
      await tx.surveyCognitiveResult.create({ data: {
        id: randomUUID(), sessionId: session.id, projectId: session.projectId, waveId: session.waveId,
        attemptId: session.attemptId, publicationId: session.publicationId, slotKey: session.slotKey, epoch: 1,
        measurementDigest, submissionId: randomUUID(), payloadHash: rawHash, rawHash,
        rawCipher: encryptUnifiedRuntimePayload(terminal.transcript), resultCipher: encryptUnifiedRuntimePayload({}),
        resultHash: canonicalHash({}), trialCount: 1,
      } })
      await tx.surveyCognitiveSession.update({ where: { id: session.id },
        data: { status: 'COMPLETED', finishedAt: new Date(now.getTime() + 2000) } })
      await clearSurveyCognitiveAbilityMatrixCheckpoint(tx, session, 2)
      if (rollback) throw new Error('test rollback')
    })
    await expect(complete(true)).rejects.toThrow('test rollback')
    expect((await readRow()).revision).toBe(2)
    expect(await db.surveyCognitiveResult.count({ where: { sessionId: session.id } })).toBe(0)
    await complete(false)
    expect(await readRow()).toBeUndefined()
    expect(await db.surveyCognitiveResult.count({ where: { sessionId: session.id } })).toBe(1)
  }, 15_000)

  it('bounds expiry by the native retention date and prevents restarting after cleanup', async () => {
    const session = await newSession()
    const afterRetention = new Date(session.retentionReviewAt.getTime() + 1)
    const input = { session, binding: frozenBinding(), material,
      expiresAt: new Date(session.retentionReviewAt.getTime() + 60_000), action: { type: 'start' } as const, expectedRevision: 0 }
    await advanceSurveyCognitiveAbilityMatrixCheckpoint(db, { ...input, now })
    expect(await cleanupExpiredSurveyCognitiveAbilityMatrixCheckpoints(db, afterRetention)).toBe(1)
    await expect(advanceSurveyCognitiveAbilityMatrixCheckpoint(db, { ...input, now: afterRetention }))
      .rejects.toMatchObject({ code: 'MATRIX_CHECKPOINT_EXPIRED' })
  }, 15_000)
})
