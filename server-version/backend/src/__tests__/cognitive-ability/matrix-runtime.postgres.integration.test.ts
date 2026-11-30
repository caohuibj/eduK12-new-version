import { PrismaClient } from '@prisma/client'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import {
  deleteUnlockedCompositeCheckpoint, readLockedUnitsForSubmit,
} from '../../modules/assessment-runtime/composite-checkpoint.service'
import { decodeCompositeFinalFacts } from '../../modules/assessment-runtime/composite-final.codec'
import { commitCompositeWholeFinal, type WholeV2SubmitInput } from '../../modules/assessment-runtime/composite-final.writer'
import {
  buildCompositePublicationPlan, loadCompositePublicationPlan, saveCompositePublicationPlan, type CompositePublicationCognitiveSlot,
} from '../../modules/assessment-runtime/composite-publication-plan'
import { compileCognitiveRuntime } from '../../modules/assessment-runtime/compiler'
import { publicTemplatesForDatabase } from '../../modules/assessment-runtime/public-templates'
import { compositeItemSlotKey } from '../../modules/assessment-runtime/slot-set'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { freezeAssignmentProfile, readFrozenReport } from '../../modules/cognitive/profile-freeze'
import { computeProtocolSignature } from '../../modules/cognitive/v2/canonical'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import type { MatrixStepCommand } from '../../modules/cognitive-ability/runtime/matrix-checkpoint'
import { advanceMatrixCheckpoint } from '../../modules/cognitive-ability/runtime/matrix-transport'
import { loadControlledMatrixMaterial, matrixControlledIdentities } from '../../modules/cognitive-ability/runtime/matrix-material'
import { startCompositeWholeV2Attempt } from '../../modules/composite/whole-v2.routes'
import { integrationDatabaseUrl, requireIsolatedReleaseDatabase } from '../integration/integration-env'

const url = integrationDatabaseUrl('COGNITIVE_INTEGRATION_DB_URL')
const suite = url ? describe : describe.skip
const ref = (key: string) => ({ key, version: '1.0.0', sha256: canonicalHash(key) })

async function makePrivateFixture(directory: string) {
  const source = generateMatrixCandidateBanks('eduK12-enmr-v1.0.0').choice
  // This conversion is limited to synthetic files in the test directory.
  const items = source.items.map(item => ({ ...item, reviewStatus: 'APPROVED', rightsStatus: 'ALLOWED' } as const))
  const [form] = compileMatrixFixedForms({
    bankVersion: source.bankVersion, items, protocol: { kind: 'ENMR_FIXED', band: 'A1' },
    use: 'REVIEWED_PILOT', generatedAt: '2026-11-30T00:00:00.000Z', seed: 'checkpoint-trip',
  })
  const selectedIds = new Set([...form.practiceItemIds, ...form.orderedItemIds])
  const bankVersion = { ...ref(source.bankVersion), sha256: source.bankHash }
  const archive = JSON.stringify({ schemaVersion: 1, bankVersion, form, items: items.filter(item => selectedIds.has(item.itemId)) })
  const materialSha256 = createHash('sha256').update(archive).digest('hex')
  await writeFile(join(directory, materialSha256 + '.json'), archive)
  const config = { materialSha256, originalFormHash: form.formHash, plannedCount: form.orderedItemIds.length,
    report: { reportVersion: '1.0.0', referenceMode: 'none' } }
  const material = loadControlledMatrixMaterial('R01', config)
  return { bankVersion, form, config, material }
}

suite('controlled matrix checkpoint and WHOLE_V2 FINAL in PostgreSQL', () => {
  const ids = { owner: randomUUID(), composite: randomUUID(), attempt: randomUUID(), item: randomUUID(), config: randomUUID() }
  let db: PrismaClient | undefined
  let directory: string | undefined
  let fixturesCreated = false

  beforeAll(async () => {
    requireIsolatedReleaseDatabase(url!)
    db = new PrismaClient({ datasources: { db: { url } } })
    directory = await mkdtemp(join(tmpdir(), 'eduk12-enmr-test-'))
    vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_MATRIX_DIR', directory)
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64))
    vi.stubEnv('DATA_PSEUDONYM_KEY', 'b'.repeat(64))
    await db.$transaction(async tx => {
      await tx.user.create({ data: {
        id: ids.owner, username: 'enmr-test-' + ids.owner, passwordHash: 'synthetic', role: 'STUDENT', accountDomain: 'SCHOOL',
      } })
      await tx.compositeAssessment.create({ data: {
        id: ids.composite, code: 'enmr-test-' + ids.composite, name: 'ENMR 隔离合成验证', createdBy: ids.owner,
      } })
    })
    fixturesCreated = true
  }, 15_000)

  afterAll(async () => {
    try {
      if (db && fixturesCreated && !await db.compositeAttemptFinal.count({ where: { attemptId: ids.attempt } })) {
        await db.compositeAssessment.deleteMany({ where: { id: ids.composite } })
        await db.user.deleteMany({ where: { id: ids.owner } })
      }
      // The local test database is disposable. Keep a committed immutable FINAL
      // and its parents intact until that database is removed by the harness.
    } finally {
      await db?.$disconnect()
      if (directory) await rm(directory, { recursive: true, force: true })
      vi.unstubAllEnvs()
    }
  })

  it('persists a single protected checkpoint transcript and exactly one idempotent FINAL', async () => {
    const database = db!
    const { bankVersion, form, config, material } = await makePrivateFixture(directory!)
    const { testType } = matrixControlledIdentities.R01
    const definition = getCognitiveV2TaskDefinition(testType, '1.0.0', '1.0.0')!
    const registryEntry = requireCognitiveRegistryEntry(testType, '1.0.0', '1.0.0')
    const compiledRuntime = compileCognitiveRuntime({ definition, instrumentVersion: '1.0.0' })
    const profile = freezeAssignmentProfile({ entry: registryEntry, baseConfig: config, profile: 'research' })
    const frozenReport = readFrozenReport(profile.resolvedReportSnapshotEncrypted)!
    const formBody = {
      bankVersion,
      practiceItemIds: [...form.practiceItemIds],
      itemIds: [...form.orderedItemIds],
      permutation: form.orderedItemIds.map((_, index) => index),
      optionsPermutation: Object.entries(form.optionsPermutation).map(([itemId, options]) => ({
        itemId, optionIds: [...options], permutation: options.map((_, index) => index),
      })),
    }
    const matrixBinding = freezeCognitiveAbilityBinding({
      ...formBody, productId: 'ENMR', batteryVersion: '1.0.0', taskId: 'R01', ageBand: 'A1', ageMonths: 91, entryType: 'SCHOOL',
      assignedConfigIdentity: {
        configId: ids.config, testType, configVersion: '1.0.0', engineVersion: '1.0.0', scoringVersion: '1.0.0',
        reportVersion: '1.0.0', profile: 'research',
      },
      formVersion: { ...ref(form.formId), sha256: cognitiveAbilityFormDigest(formBody) },
      protocolVersion: { key: definition.protocol.key, version: definition.protocol.version, sha256: computeProtocolSignature(definition.protocol) },
      rightsVersion: ref('synthetic-rights'), rubricVersion: null, calibrationVersion: null, normVersion: null, compositeVersion: null,
      reportVersion: { ...ref('test-report'), sha256: canonicalHash(frozenReport) },
      deviceMode: 'DESKTOP', assessorMode: 'SELF', locale: 'zh-CN', consentVersion: 'synthetic-consent',
      permissionHash: canonicalHash('isolated test only'),
    })
    const snapshot = createSessionConfigSnapshot({
      definition, configVersion: '1.0.0', config, cognitiveAbilityBinding: matrixBinding,
      runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime },
    })
    const slotKey = compositeItemSlotKey(ids.item, 'COGNITIVE')
    const slot: CompositePublicationCognitiveSlot = {
      slotKey, unitType: 'COGNITIVE', itemId: ids.item, testType, title: '试测', position: 0, required: true,
      profile: 'research', definitionHash: snapshot.configHash, resolvedConfigHash: profile.resolvedConfigHash,
      sessionSnapshot: snapshot, compiledRuntime, frozenReport,
    }
    const templates = publicTemplatesForDatabase(database)
    const draft = buildCompositePublicationPlan({ compositeId: ids.composite, title: '合成矩阵', slots: [slot] })
    await saveCompositePublicationPlan(draft, templates)
    const plan = await loadCompositePublicationPlan(draft.publicationHash, templates)
    const started = await database.$transaction(tx => startCompositeWholeV2Attempt(tx, {
      id: ids.attempt, compositeAssessmentId: ids.composite, plan, userId: ids.owner, subjectUserId: ids.owner,
      participantKey: 'enmr-test-' + ids.attempt, attemptNo: 1, receiptOnly: true,
    }))
    const seed = started.unitSeeds![slotKey]
    const row = await database.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: ids.attempt } })
    const now = new Date()
    const binding = {
      slotKey, itemId: ids.item, attemptId: ids.attempt, attemptEpoch: 1, publicationHash: plan.publicationHash,
      expiresAt: new Date(now.getTime() + 120_000), allowedSlotKeys: new Set([slotKey]),
    }
    let elapsed = 0
    const update = (expectedRevision: number, action: MatrixStepCommand, frozenBinding = matrixBinding) => database.$transaction(tx =>
      advanceMatrixCheckpoint(tx, { task: 'R01', matrixBinding: frozenBinding, material, binding, action, expectedRevision, seed,
        now: new Date(now.getTime() + elapsed++) }))
    const submit: WholeV2SubmitInput = {
      submissionId: 'enmr-test-' + randomUUID(), attemptEpoch: 1, publicationHash: plan.publicationHash,
      slotSetHash: plan.slotSetHash, units: {},
    }
    const final = (value: WholeV2SubmitInput) => database.$transaction(tx => commitCompositeWholeFinal(tx, {
      attempt: { ...row, publicationHash: plan.publicationHash }, plan, submit: value, templates,
    }))
    await expect(final({ ...submit, units: { [slotKey]: {
      unitType: 'COGNITIVE', definitionHash: slot.definitionHash, randomSeed: seed, trials: [],
    } } })).rejects.toMatchObject({ code: 'DEFINITION_MISMATCH' })

    const concurrent = await Promise.allSettled([update(0, { type: 'start' }), update(0, { type: 'start' })])
    const opened = concurrent.find(result => result.status === 'fulfilled')?.value
    expect(opened).toMatchObject({ status: 'ACTIVE', revision: 1, view: { phase: 'practice' } })
    expect(concurrent.find(result => result.status === 'rejected')?.reason).toMatchObject({ code: 'CHECKPOINT_CONFLICT' })
    expect(JSON.stringify(opened?.view)).not.toMatch(/"key"|sourceHashes|bindingHash/)

    const { schemaVersion: _schemaVersion, bindingHash: _bindingHash, ...bindingBody } = matrixBinding
    const differentBinding = freezeCognitiveAbilityBinding({ ...bindingBody, permissionHash: canonicalHash('other') })
    await expect(update(1, { type: 'refresh' }, differentBinding)).rejects.toMatchObject({ code: 'REFERENCE_MISMATCH' })
    await expect(update(1, { type: 'commit', command: { type: 'answer', answer: {
      itemId: form.practiceItemIds[0], optionId: 'forged-option',
    }, elapsedMs: 0 } })).rejects.toMatchObject({ code: 'PROTOCOL_DEVIATION' })

    let revision = 1
    const send = async (action: MatrixStepCommand) => {
      const reply = await update(revision, action)
      revision = reply.revision
      return reply
    }
    for (const itemId of form.practiceItemIds) {
      const optionId = material.items.get(itemId)!.key!
      await send({ type: 'commit', command: { type: 'answer', answer: { itemId, optionId }, elapsedMs: 0 } })
    }
    const formalIds = form.orderedItemIds
    for (const itemId of formalIds.slice(0, -1)) {
      const optionId = material.items.get(itemId)!.key!
      const reply = await send({ type: 'commit', command: { type: 'answer', answer: { itemId, optionId }, elapsedMs: 0 } })
      expect(reply.view?.practiceFeedback).toBeNull()
      expect(reply.view).not.toHaveProperty('correct')
    }
    const last = formalIds[formalIds.length - 1]
    const sealed = await send({ type: 'commit', command: { type: 'skip', itemId: last } })
    expect(sealed).toMatchObject({ status: 'LOCKED', view: { phase: 'finished', item: null } })
    expect(await update(revision - 1, { type: 'refresh' })).toEqual({ revision, status: 'LOCKED', view: null })
    await expect(database.$transaction(tx => deleteUnlockedCompositeCheckpoint(tx, { ...binding, expectedRevision: revision })))
      .rejects.toMatchObject({ code: 'CHECKPOINT_LOCKED_UNIT_IMMUTABLE' })
    const locked = await readLockedUnitsForSubmit(database, binding, false)
    expect(locked[slotKey]).toMatchObject({
      unitType: 'COGNITIVE', randomSeed: seed, trials: [{
        trialIndex: 0, payload: { kind: 'COGNITIVE_ABILITY_MATRIX_V1', bindingHash: matrixBinding.bindingHash,
          state: { endReason: 'COMPLETED', observations: expect.arrayContaining([{ itemId: last, status: 'SKIPPED' }]) } },
      }],
    })
    await expect(final(submit)).resolves.toMatchObject({ status: 'COMPLETED', replayed: false })
    await expect(final(submit)).resolves.toMatchObject({ status: 'COMPLETED', replayed: true })
    await expect(final({ ...submit, submissionId: submit.submissionId + '-different' })).rejects.toMatchObject({ code: 'SUBMISSION_PAYLOAD_CONFLICT' })
    const finals = await database.$queryRaw<Array<{ cipher: string; hash: string }>>`
      SELECT facts_cipher AS cipher, facts_hash AS hash FROM composite_attempt_finals WHERE attempt_id=${ids.attempt}
    `
    expect(finals).toHaveLength(1)
    const facts = decodeCompositeFinalFacts(finals[0].cipher, finals[0].hash)
    expect(facts.units[slotKey]).toMatchObject({ unitType: 'COGNITIVE',
      metrics: { correct: formalIds.length - 1, valid: formalIds.length - 1, presented: formalIds.length, total: formalIds.length, accuracy: 1 } })
    expect(JSON.stringify(facts)).not.toMatch(/sourceHashes|observations|bindingHash/)
    expect(await database.cognitiveSession.count({ where: { compositeAttemptId: ids.attempt } })).toBe(0)
    expect(await database.compositeAssessmentAttempt.findUniqueOrThrow({ where: { id: ids.attempt }, select: { status: true } }))
      .toEqual({ status: 'COMPLETED' })
  }, 45_000)
})
