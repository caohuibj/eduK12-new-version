import { createHash, generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto'
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PrismaClient, type Prisma } from '@prisma/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCognitiveProfileArtifact, cognitiveProfileArtifactHash } from '../../modules/assessment-authorization/cognitive-profile-artifact'
import { sealSelectedConfigurationBinding } from '../../modules/assessment-authorization/selected-configuration'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { decryptUnifiedRuntimePayload } from '../../modules/assessment-runtime/security'
import { compileMatrixFixedForms } from '../../modules/cognitive-ability/matrix/forms'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { cognitiveMeasurementRelease } from '../../modules/measurement-content/cognitive'
import { prepareRelease } from '../../modules/measurement-content/release'
import {
  assertSurveyMatrixAgeRouting, assertSurveyMatrixReviewCurrent, freezeSurveyMatrixCatalogUnit,
  surveyMatrixConsentTemplateHash, surveyMatrixReviewSigningBytes, verifySurveyMatrixReview,
} from '../../modules/survey/cognitive-matrix-release'
import { parseFrozenSurveyCognitiveProfile } from '../../modules/survey/cognitive-profile.definition'
import { compileSurveyFlow, type SurveyFlowDraft } from '../../modules/survey/flow.definition'
import type { ResearchFrozenPublication, ResearchFrozenUnit } from '../../modules/survey/publication.service'
import { advanceSurveyControlledMatrix, readSurveyCognitive, startSurveyCognitive } from '../../modules/survey/cognitive.service'
import type { SurveyCognitiveStoredResult } from '../../modules/survey/cognitive.results'
import { hashResearchCredential } from '../../modules/survey/identity.service'
import { getOwnResearchTask } from '../../modules/survey/task.public'
import { submitResearchFinal } from '../../modules/survey/final.service'
import type { MatrixStepCommand } from '../../modules/cognitive-ability/runtime/matrix-checkpoint'
import { loadControlledMatrixMaterial } from '../../modules/cognitive-ability/runtime/matrix-material'
import { requireIsolatedReleaseDatabase } from '../integration/integration-env'

const mocks = vi.hoisted(() => ({ grant: vi.fn(), measurement: vi.fn() }))
vi.mock('../../modules/cognitive-ability/runtime/entry-admission-grants', () => ({
  readCognitiveAbilitySurveyGrant: mocks.grant,
}))
vi.mock('../../modules/measurement-content/repository', async importActual => ({
  ...await importActual<object>(),
  getContentRelease: mocks.measurement,
}))

const id = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0')
const databaseUrl = process.env.SURVEY_COGNITIVE_TEST_DATABASE_URL
const scope = { projectId: id(1), waveId: id(2), draftId: id(3) }
const waveRevision = 5
const consent = { version: 3, text: '成年研究参与者自愿同意并可以随时退出本项研究。', linkageNoticeConfirmed: false }
const now = new Date('2026-11-30T00:00:00Z')
const keypair = generateKeyPairSync('ed25519')
const ageQuestion = { instrumentKey: 'eligibility', answerKey: 'age_band', optionKey: 'adult_young' }
const ageDefinition = {
  schemaVersion: 1,
  pages: [{ pageKey: 'page', title: '适用年龄', questions: [{
    itemKey: 'age_band', required: true, prompt: '请选择您的年龄范围', type: 'SINGLE', rows: [],
    options: [{ optionKey: 'adult_young', label: '18–29 岁' }, { optionKey: 'other_age', label: '其他年龄' }],
  }] }],
}
const eligibility: ResearchFrozenUnit = {
  draftId: id(4), instrumentKey: 'eligibility', kind: 'FORM', title: '资格筛查', draftRevision: 1,
  sourceDigest: canonicalHash({ kind: 'FORM', definition: ageDefinition }), scoringDigest: null,
  compiledDefinition: ageDefinition, displayDefinition: ageDefinition,
}
const flow: SurveyFlowDraft = {
  schemaVersion: 1, embeddedData: [], blocks: [
    { blockKey: 'eligibility', kind: 'INSTRUMENT', instrumentKey: 'eligibility' },
    { blockKey: 'matrix', kind: 'INSTRUMENT', instrumentKey: 'matrix',
      when: { op: 'EQUALS', field: { source: 'ANSWER', instrumentKey: 'eligibility', itemKey: 'age_band' }, value: 'adult_young' } },
  ],
}

function syntheticSource() {
  const bank = generateMatrixCandidateBanks('synthetic-survey-matrix-release-not-live', {
    choice: 'synthetic-survey-choice-1.0.0', construction: 'synthetic-survey-construction-1.0.0',
  }).choice
  const reviewed = bank.items.map(item => ({ ...item, reviewStatus: 'APPROVED' as const, rightsStatus: 'ALLOWED' as const }))
  const [form] = compileMatrixFixedForms({
    bankVersion: bank.bankVersion, items: reviewed, protocol: { kind: 'ENMR_FIXED', band: 'A5' }, use: 'REVIEWED_PILOT',
    seed: 'synthetic-form', generatedAt: now.toISOString(),
  })
  const selectedIds = new Set([...form.orderedItemIds, ...form.practiceItemIds])
  const bankVersion = { key: bank.bankVersion, version: '1.0.0', sha256: bank.bankHash }
  const material = JSON.stringify({ schemaVersion: 1, form, bankVersion, items: reviewed.filter(item => selectedIds.has(item.itemId)) })
  const materialSha256 = createHash('sha256').update(material).digest('hex')
  const identity = { testType: 'enmr_choice', configVersion: 'fixture', engineVersion: '1.0.0', scoringVersion: '1.0.0',
    config: { materialSha256, originalFormHash: form.formHash, plannedCount: form.orderedItemIds.length,
      report: { reportVersion: '1.0.0', referenceMode: 'none' } } }
  const measurement = { ...prepareRelease(cognitiveMeasurementRelease({ ...identity,
    localId: id(5), version: identity.configVersion, scope: { kind: 'PLATFORM' } })),
    releaseId: id(6), publishedBy: id(7), publishedAt: now, status: 'PUBLISHED' as const,
  }
  const entry = requireCognitiveRegistryEntry(identity.testType, identity.engineVersion, identity.scoringVersion)
  const artifact = buildCognitiveProfileArtifact({
    config: { ...identity, id: id(8) }, profile: 'research', entry,
    measurement: { releaseId: measurement.releaseId, contentHash: measurement.contentHash },
  })
  const selectedBinding = sealSelectedConfigurationBinding({
    product: 'SURVEY', configuration: artifact.identity,
    authorization: { kind: 'COGNITIVE_PROFILE_USE', id: id(9), revision: 1, issuerId: id(7), recipientId: id(10),
      organizationId: null, authority: [{ kind: 'ENTRY_ADMIN', id: id(11), revision: 1 }] },
  })
  const artifactHash = cognitiveProfileArtifactHash(artifact)
  const configurationHash = canonicalHash(artifact.identity)
  const measurementDigest = canonicalHash(['SURVEY_CONTROLLED_MATRIX_PREVIEW_V1', artifactHash, configurationHash])
  const pointer = { schemaVersion: 2, templateKey: 'native-profile-v1', artifactHash, configurationHash, measurementDigest, maxTrials: 1 }
  const unit: ResearchFrozenUnit = {
    draftId: scope.draftId, instrumentKey: 'matrix', kind: 'COGNITIVE', title: '矩阵推理', draftRevision: 2,
    sourceDigest: artifactHash, scoringDigest: measurementDigest, compiledDefinition: pointer, displayDefinition: {
      schemaVersion: 2, templateKey: 'native-profile-v1', artifactHash,
    },
    sourceProvenance: { cognitiveAbilityControlledMatrix: true, sourceGrantId: id(9),
      source: { kind: 'COGNITIVE', sourceId: 'cognitive-profile:' + artifact.identity.configId + ':research', sourceVersion: artifactHash },
      selectedBinding, cognitiveProfile: { artifactHash, configuration: artifact.identity },
    },
  }
  const payload = {
    ...scope, schemaVersion: 1, status: 'PUBLISHED', entryType: 'SURVEY', purpose: 'CONTROLLED_RESEARCH',
    waveRevision, draftRevision: unit.draftRevision, consentVersion: consent.version,
    consentTemplateHash: surveyMatrixConsentTemplateHash(consent), profileArtifactHash: artifactHash,
    grantHash: selectedBinding.bindingHash, expertReviewHash: canonicalHash('synthetic expert review'),
    validFrom: '2026-11-01T00:00:00Z', validUntil: '2027-01-01T00:00:00Z',
    ageBand: 'A5', ageQuestion, ageFormSourceDigest: eligibility.sourceDigest,
    bankVersion, materialSha256, formHash: form.formHash, locale: 'zh-CN',
    rightsApproval: {
      bankVersion, reviewKey: 'fixture-rights-only', reviewVersion: '1.0.0', uses: ['CONTROLLED_RESEARCH'], entryTypes: ['SURVEY'],
      locales: ['zh-CN'], validFrom: '2026-11-01T00:00:00Z', validUntil: '2027-01-01T00:00:00Z',
      reviewedFiles: [{ fileId: materialSha256 + '.json', sha256: materialSha256, evidenceSha256: canonicalHash('synthetic rights') }],
    },
  }
  return { unit, payload, material, materialSha256, artifact, selectedBinding, measurement, form }
}

const fixture = syntheticSource()
const envelope = (payload: unknown) => ({
  payload, signature: sign(null, surveyMatrixReviewSigningBytes(payload), keypair.privateKey).toString('base64url'),
})
let directory: string
let path: string
const input = { ...scope, waveRevision, consent, now, unit: fixture.unit, units: [eligibility, fixture.unit], flow }

function writeReview(payload: unknown = fixture.payload) {
  writeFileSync(path, JSON.stringify(envelope(payload)), { mode: 0o600 })
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'survey-matrix-release-test-'))
  path = join(directory, 'survey-' + scope.waveId + '-' + scope.draftId + '.json')
  writeFileSync(join(directory, fixture.materialSha256 + '.json'), fixture.material, { mode: 0o600 })
  vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_REVIEW_DIR', directory)
  vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_MATRIX_DIR', directory)
  vi.stubEnv('COGNITIVE_ABILITY_REVIEW_PUBLIC_KEY', keypair.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  mocks.grant.mockReset().mockResolvedValue({ artifact: fixture.artifact, selectedBinding: fixture.selectedBinding,
    policy: { decision: 'APPROVED', paused: false, version: 1 } })
  mocks.measurement.mockReset().mockResolvedValue(fixture.measurement)
})
afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(directory, { recursive: true, force: true })
})

describe('Survey R01 reviewed source publishing', () => {
  it('binds currently authorized exact profile and private form inside publication', async () => {
    writeReview()
    const tx = {} as Prisma.TransactionClient
    const frozen = await freezeSurveyMatrixCatalogUnit(tx, input)
    const parsed = parseFrozenSurveyCognitiveProfile(frozen.compiledDefinition)
    expect(parsed.sessionSnapshot.cognitiveAbilityBinding).toMatchObject({
      productId: 'ENMR', taskId: 'R01', ageBand: 'A5', ageMonths: null, entryType: 'SURVEY',
      formVersion: { key: fixture.form.formId }, itemIds: fixture.form.orderedItemIds,
    })
    expect(parsed.controlledMatrixScope).toMatchObject({
      projectId: scope.projectId, waveId: scope.waveId, consentVersion: '3',
      ageQuestion, grantHash: fixture.selectedBinding.bindingHash, reviewedReleaseHash: canonicalHash(fixture.payload),
    })
    expect(parsed.maxTrials).toBe(1)
    expect(frozen.scoringDigest).toBe(parsed.measurementDigest)
    expect(frozen.sourceProvenance).not.toHaveProperty('cognitiveAbilityResearchExport')
    expect(mocks.grant).toHaveBeenCalledExactlyOnceWith(tx, { projectId: scope.projectId, sourceProvenance: fixture.unit.sourceProvenance })
    expect(mocks.measurement).toHaveBeenCalledExactlyOnceWith(tx, fixture.measurement.releaseId, true)
  })

  it('keeps new admission closed for missing, symlinked, expired or replaced reviewer files', async () => {
    const current = { ...scope, reviewedReleaseHash: canonicalHash(fixture.payload), now }
    await expect(assertSurveyMatrixReviewCurrent(current)).rejects.toMatchObject({ statusCode: 409 })
    const other = join(directory, 'unrelated-review.json')
    writeFileSync(other, JSON.stringify(envelope(fixture.payload)))
    symlinkSync(other, path)
    await expect(assertSurveyMatrixReviewCurrent(current)).rejects.toMatchObject({ statusCode: 409 })
    rmSync(path)
    writeReview()
    await expect(assertSurveyMatrixReviewCurrent(current)).resolves.toBeUndefined()
    await expect(assertSurveyMatrixReviewCurrent({ ...current, now: new Date('2027-01-01T00:00:00Z') }))
      .rejects.toMatchObject({ statusCode: 409 })
    writeReview({ ...fixture.payload, expertReviewHash: canonicalHash('a different approval') })
    await expect(assertSurveyMatrixReviewCurrent(current)).rejects.toMatchObject({ statusCode: 409 })
  })

  it('rejects changed scope, malformed signature and rights for a different archive', () => {
    const proof = { envelope: envelope(fixture.payload), scope, now, key: keypair.publicKey }
    expect(verifySurveyMatrixReview(proof)?.reviewHash).toBe(canonicalHash(fixture.payload))
    expect(verifySurveyMatrixReview({ ...proof, scope: { ...scope, waveId: id(23) } })).toBeNull()
    expect(verifySurveyMatrixReview({ ...proof, envelope: { ...proof.envelope, payload: { ...fixture.payload, ageBand: 'A6' } } })).toBeNull()
    expect(verifySurveyMatrixReview({ ...proof, envelope: envelope({ ...fixture.payload, materialSha256: canonicalHash('other bytes') }) })).toBeNull()
  })

  it('fail-closes changed consent, grants and age route before composing a runnable profile', async () => {
    writeReview()
    const tx = {} as Prisma.TransactionClient
    await expect(freezeSurveyMatrixCatalogUnit(tx, { ...input, consent: { ...consent, text: 'modified' } }))
      .rejects.toMatchObject({ statusCode: 409 })
    const unguarded = { ...flow, blocks: [flow.blocks[0], { ...flow.blocks[1], when: undefined }] }
    await expect(freezeSurveyMatrixCatalogUnit(tx, { ...input, flow: unguarded })).rejects.toMatchObject({ statusCode: 409 })
    expect(mocks.grant).not.toHaveBeenCalled()
    mocks.grant.mockResolvedValueOnce({ artifact: fixture.artifact,
      selectedBinding: { ...fixture.selectedBinding, bindingHash: canonicalHash('different grant') },
      policy: { decision: 'APPROVED', paused: false, version: 1 } })
    await expect(freezeSurveyMatrixCatalogUnit(tx, input)).rejects.toMatchObject({ statusCode: 409 })
    expect(mocks.measurement).not.toHaveBeenCalled()
  })

  it('requires an unconditional prior single-choice answer in each relevant variant', () => {
    const args = { units: input.units, matrixInstrumentKey: 'matrix', flow, ageQuestion, ageFormSourceDigest: eligibility.sourceDigest }
    expect(() => assertSurveyMatrixAgeRouting(args)).not.toThrow()
    expect(() => assertSurveyMatrixAgeRouting({ ...args, ageFormSourceDigest: canonicalHash('another form') }))
      .toThrow(/分龄单选/)
    const variants: SurveyFlowDraft = { ...flow, experiment: {
      mode: 'QUESTIONNAIRE_VARIANTS', linkedPolicy: 'RERANDOMIZE', experimentKey: 'variants',
      groups: [{ groupKey: 'test', weight: 1, materialTitle: '', materialBody: '', variantLabel: '测试组', instrumentKeys: ['matrix'] }],
    } }
    expect(() => assertSurveyMatrixAgeRouting({ ...args, flow: variants })).toThrow(/分龄单选/)
  })

  it('freezes an explicit research export allowlist only for exact formal item identities', async () => {
    const [itemId] = fixture.form.orderedItemIds
    writeReview({ ...fixture.payload, researchExport: { allowedItemIds: [itemId], responseItemIds: [] } })
    const tx = {} as Prisma.TransactionClient
    const frozen = await freezeSurveyMatrixCatalogUnit(tx, input)
    const binding = parseFrozenSurveyCognitiveProfile(frozen.compiledDefinition).sessionSnapshot.cognitiveAbilityBinding!
    expect(frozen.sourceProvenance?.cognitiveAbilityResearchExport).toEqual({
      schemaVersion: 1, rightsVersion: binding.rightsVersion, allowedItemIds: [itemId], responseItemIds: [],
    })
    writeReview({ ...fixture.payload, researchExport: { allowedItemIds: [fixture.form.practiceItemIds[0]], responseItemIds: [] } })
    await expect(freezeSurveyMatrixCatalogUnit(tx, input)).rejects.toMatchObject({ statusCode: 409 })
  })
  it.skipIf(!databaseUrl)('persists one native FINAL through the public controlled matrix service', async () => {
    requireIsolatedReleaseDatabase(databaseUrl!)
    const db = new PrismaClient({ datasources: { db: { url: databaseUrl } } })
    vi.stubEnv('SURVEY_WORKSPACE_ENABLED', 'true')
    vi.stubEnv('SURVEY_PUBLICATION_ENABLED', 'true')
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'ab'.repeat(32))
    const clock = Date.now(), opensAt = new Date(clock - 60_000), closesAt = new Date(clock + 3_600_000)
    const validity = { validFrom: opensAt.toISOString(), validUntil: closesAt.toISOString() }
    const [answered, restored, , unreached] = fixture.form.orderedItemIds
    const runtimeScope = { ...scope, projectId: randomUUID(), waveId: randomUUID() }
    path = join(directory, 'survey-' + runtimeScope.waveId + '-' + runtimeScope.draftId + '.json')
    const reviewed = {
      ...fixture.payload, ...runtimeScope, ...validity, rightsApproval: { ...fixture.payload.rightsApproval, ...validity },
      researchExport: { allowedItemIds: [answered, restored, unreached], responseItemIds: [answered] },
    }
    writeReview(reviewed)
    try {
      const frozen = await freezeSurveyMatrixCatalogUnit(db, { ...input, ...runtimeScope, now: new Date(clock) })
      const owner = await db.user.create({ data: {
        username: 'matrix-service-' + randomUUID(), passwordHash: 'test-fixture-only', role: 'STUDENT', accountDomain: 'SURVEY',
      } })
      const administrator = await db.user.create({ data: {
        username: 'matrix-service-admin-' + randomUUID(), passwordHash: 'test-fixture-only', role: 'ADMIN',
        platformRole: 'SYSTEM_ADMIN', accountDomain: 'LEGACY',
      } })
      const loginName = 'matrix_' + randomUUID().replace(/-/g, '').slice(0, 16)
      await db.surveyAccount.create({ data: { userId: owner.id, loginName, normalizedLogin: loginName } })
      await db.surveyResearcherGrant.create({ data: { userId: owner.id, status: 'ACTIVE', grantedBy: administrator.id } })
      await db.surveyMfaCredential.create({ data: { userId: owner.id, enabled: true, secretCipher: 'test-fixture-only' } })
      const [publicId, publicationId, attemptId] = [randomUUID(), randomUUID(), randomUUID()]
      const proof = { publicId, attemptId, accessCredential: randomBytes(32).toString('base64url') }
      const units = [eligibility, frozen]
      const publication: ResearchFrozenPublication = {
        schemaVersion: 1, purpose: 'RESEARCH_ONLY', projectId: runtimeScope.projectId, waveId: runtimeScope.waveId,
        collectionMode: 'SINGLE_UNLINKED', consentVersion: consent.version, linkageNoticeConfirmed: false,
        consentDigest: surveyMatrixConsentTemplateHash(consent), runtimeStatus: 'SURVEY_FINAL_V1', units,
        flow: compileSurveyFlow(flow, units, 'SINGLE_UNLINKED'),
      }
      const definitionDigest = canonicalHash(publication)
      await db.surveyProject.create({ data: { id: runtimeScope.projectId, publicId, ownerUserId: owner.id, title: 'Synthetic Matrix',
        collectionMode: 'SINGLE_UNLINKED', status: 'ACTIVE' } })
      await db.surveyPublication.create({ data: { id: publicationId, projectId: runtimeScope.projectId, definitionDigest,
        consentVersion: consent.version, version: 1, compiledSnapshot: JSON.parse(JSON.stringify(publication)) } })
      await db.surveyWave.create({ data: { id: runtimeScope.waveId, projectId: runtimeScope.projectId, publicationId,
        status: 'OPEN', ordinal: 1, title: 'Synthetic matrix wave', consentVersion: consent.version,
        consentText: consent.text, opensAt, closesAt } })
      await db.surveyWaveAttempt.create({ data: { id: attemptId, projectId: runtimeScope.projectId, waveId: runtimeScope.waveId,
        sessionHash: hashResearchCredential(proof.accessCredential) } })
      await db.surveyConsent.create({ data: { id: randomUUID(), projectId: runtimeScope.projectId, waveId: runtimeScope.waveId, attemptId,
        consentVersion: consent.version, accepted: true } })
      const session = await startSurveyCognitive(proof, 'matrix', {
        priorAnswers: { eligibility: { age_band: ageQuestion.optionKey } },
        administrationProvenance: { schemaVersion: 1, deviceClass: 'DESKTOP_LAPTOP', administrationMode: 'KEYBOARD_MOUSE' },
      })
      expect(session).toMatchObject({ controlledMatrix: true, randomSeed: '', config: {} })
      const publicTask = await getOwnResearchTask(proof)
      const publicUnit = publicTask.units.find(unit => unit.instrumentKey === 'matrix')
      expect(publicUnit).toMatchObject({ controlledMatrix: true, kind: 'COGNITIVE' })
      expect(JSON.stringify(publicUnit)).not.toMatch(/materialSha256|cognitiveAbilityBinding|cognitiveAbilityResearchExport/)
      expect(JSON.stringify(publicUnit)).not.toContain(answered)
      const step = (expectedRevision: number, action: MatrixStepCommand) => advanceSurveyControlledMatrix(
        proof, 'matrix', session.sessionId, { expectedRevision, attemptEpoch: session.attemptEpoch, action },
      )
      let current = await step(0, { type: 'start' })
      const material = loadControlledMatrixMaterial('R01', parseFrozenSurveyCognitiveProfile(frozen.compiledDefinition).sessionSnapshot.config)
      for (const itemId of [...fixture.form.practiceItemIds, answered]) {
        const item = material.items.get(itemId)
        if (item?.mode !== 'choice') throw new Error('Expected a synthetic choice')
        expect(current.view?.item?.itemId).toBe(itemId)
        current = await step(current.revision, { type: 'commit', command: {
          type: 'answer', answer: { itemId, optionId: item.key }, elapsedMs: 7,
        } })
      }
      current = await step(0, { type: 'refresh' })
      expect(current.view?.item?.itemId).toBe(restored)
      const restoredChoice = material.items.get(restored)
      if (restoredChoice?.mode !== 'choice') throw new Error('Expected a restored synthetic choice')
      current = await step(current.revision, { type: 'commit', command: {
        type: 'answer', answer: { itemId: restored, optionId: restoredChoice.key }, elapsedMs: null,
      } })
      const final = await step(current.revision, { type: 'commit', command: { type: 'withdraw' } })
      expect(final).toMatchObject({ status: 'LOCKED', view: null, resultReference: { slotKey: 'matrix', epoch: 1 } })
      const retry = await step(0, { type: 'refresh' })
      expect(retry.resultReference).toEqual(final.resultReference)
      await expect(step(final.revision, { type: 'commit', command: { type: 'withdraw' } })).rejects.toMatchObject({ statusCode: 409 })
      const result = await db.surveyCognitiveResult.findUniqueOrThrow({ where: { sessionId: session.sessionId } })
      expect(result.resultHash).toBe(final.resultReference?.resultHash)
      expect(result.trialCount).toBe(1)
      const stored = decryptUnifiedRuntimePayload<SurveyCognitiveStoredResult>(result.resultCipher)
      expect(canonicalHash(stored)).toBe(result.resultHash)
      expect(stored).toMatchObject({ referenceMode: 'none', metrics: { correct: 2, valid: 2, presented: 3, medianRtMs: 7 },
        cognitiveAbilityResearch: { trials: [
          { itemId: answered, sequenceIndex: 0, itemStatus: 'VALID', rawPoints: 1, responseMs: 7 },
          { itemId: restored, sequenceIndex: 1, itemStatus: 'VALID', rawPoints: 1, responseMs: null },
          { itemId: unreached, sequenceIndex: 3, itemStatus: 'NOT_PRESENTED', rawPoints: null },
        ] } })
      const raw = decryptUnifiedRuntimePayload(result.rawCipher)
      expect(canonicalHash(raw)).toBe(result.rawHash)
      expect(raw).toMatchObject({ trials: [{ trialIndex: 0, phase: 'test',
        payload: { kind: 'COGNITIVE_ABILITY_MATRIX_V1', state: { endReason: 'WITHDRAWN' } } }] })
      const checkpoints = await db.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::integer AS count FROM survey_cognitive_ability_matrix_checkpoints WHERE session_id = ${session.sessionId}
      `
      expect(checkpoints[0].count).toBe(0)
      await db.surveyConsent.create({ data: { id: randomUUID(), projectId: runtimeScope.projectId, waveId: runtimeScope.waveId,
        attemptId, consentVersion: consent.version, accepted: false, createdAt: new Date(Date.now() + 1000) } })
      const consentDenied = { statusCode: 403, message: expect.stringMatching(/知情同意/) }
      await expect(step(0, { type: 'refresh' })).rejects.toMatchObject(consentDenied)
      await expect(readSurveyCognitive(proof, 'matrix', session.sessionId)).rejects.toMatchObject(consentDenied)
      await expect(getOwnResearchTask(proof)).rejects.toMatchObject(consentDenied)
      await expect(submitResearchFinal({ ...proof, submissionId: randomUUID(),
        answers: { eligibility: { age_band: ageQuestion.optionKey }, matrix: {} },
        cognitiveReferences: [final.resultReference!], presentation: { shownBlocks: ['eligibility', 'matrix'] },
      })).rejects.toMatchObject(consentDenied)
      await expect(startSurveyCognitive(proof, 'matrix', {
        priorAnswers: { eligibility: { age_band: ageQuestion.optionKey } },
        administrationProvenance: { schemaVersion: 1, deviceClass: 'DESKTOP_LAPTOP', administrationMode: 'KEYBOARD_MOUSE' },
      })).rejects.toMatchObject(consentDenied)
    } finally {
      await db.$disconnect()
    }
  }, 25_000)

})
