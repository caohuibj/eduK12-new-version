import { associationFinalTranscriptSchema } from '../../modules/cognitive-ability/memory-speed/native-transcript'
import associationFixture from '../../modules/cognitive/tasks/ecab_symbolmeaninglink/fixtures/1.0.0-1.0.0.json'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { buildControlledMemorySpeedExecution } from '../../modules/cognitive-ability/memory-speed/native-definition'
import { executeNativeMemorySpeedHttpAction, nativeMemorySpeedHttpActionSchema } from '../../modules/cognitive-ability/memory-speed/native-http'
import {
  assertNativeMemorySpeedBinding, controlledMemorySpeedIdentities, loadControlledMemorySpeedMaterial, memorySpeedReviewSigningBytes,
  resolveControlledMemorySpeedTask, verifyNativeMemorySpeedEvidence,
} from '../../modules/cognitive-ability/memory-speed/native-material'
import { advanceChildAuditoryDigitState, compileChildAuditoryDigitForm } from '../../modules/cognitive-ability/memory-speed/compound'
import { compileMemorySpeedForm, generateAuditoryMemoryCandidates, memorySpeedEvidenceSubjects } from '../../modules/cognitive-ability/memory-speed'
import type { ControlledMemorySpeedCommand } from '../../modules/cognitive-ability/memory-speed/checkpoint'
import type { CompositeCheckpointDb } from '../../modules/assessment-runtime/composite-checkpoint.service'

const fixtures: string[] = []
const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex')
const syntheticHash = 'e'.repeat(64)
afterEach(() => {
  for (const directory of fixtures.splice(0)) rmSync(directory, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

function signedAuditoryArchive(task: 'T12-T13' | 'T15', tamperSignature = false, letterLiteracyEvidenceSha256?: string) {
  const directory = mkdtempSync(join(tmpdir(), 'eduk12-ecab-memory-native-'))
  fixtures.push(directory)
  vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_MEMORY_DIR', directory)
  vi.stubEnv('COGNITIVE_ABILITY_MEMORY_REVIEWER_REGISTRY', join(directory, 'trust.json'))
  vi.stubEnv('DATA_ENCRYPTION_KEY', 'd'.repeat(64))
  const tokens = [...Array.from({ length: 10 }, (_, index) => index), ...(task === 'T15' ? [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] : [])]
  const assets = tokens.map(token => {
    // Synthetic sample bytes appear only in tests. They never act as approved audio content.
    const clip = Buffer.from('fixture-not-shipped-' + token)
    return { id: 'fixture-clip-' + token, kind: 'audio', mimeType: 'audio/wav', contents: clip.toString('base64'), sha256: digest(clip) }
  })
  const audio = {
    locale: 'cmn-Hans-CN', version: 'fixture-audio', sampleRateHz: 24_000, normalizedLoudnessLufs: -18,
    assets: assets.map((asset, index) => ({ token: tokens[index], assetId: asset.id, sha256: asset.sha256, durationMs: 550 })),
    blindReviewEvidenceHashes: ['b'.repeat(64), 'c'.repeat(64)],
  }
  const ageBand = task === 'T15' ? 'A2' as const : 'A1' as const
  const maker = (taskId: 'T12' | 'T13' | 'T15', seed: string) => {
    const protocol = { taskId, ageBand, mode: 'auditory-keyboard',
      protocolVersion: '1.0.0' as const, scoringVersion: '1.0.0' as const, deviceProfile: 'fixture-lab' }
    return {
      protocol, bankVersion: 'fixture-child-bank', formVersion: 'fixture-child-form',
      audioManifest: audio, deviceTiming: { deviceProfile: protocol.deviceProfile, evidenceSha256: syntheticHash },
      ...generateAuditoryMemoryCandidates({ protocol, candidatePrefix: taskId, seed }),
    }
  }
  const primary = maker(task === 'T15' ? 'T15' : 'T12', 'native-fixture-first')
  const rawForms = [primary]
  if (task === 'T12-T13') {
    const first = compileMemorySpeedForm(primary)
    const firstStimuli = new Set([...first.practice, ...first.items].map(item => item.stimulusHash))
    const backward = Array.from({ length: 20 }, (_, index) => maker('T13', 'native-fixture-backward-' + index))
      .find(input => [...input.practice, ...input.items].every(item => !firstStimuli.has(item.stimulusHash)))
    if (!backward) throw new Error('Fixture has no independent backward form')
    rawForms.push(backward)
  }
  const provisional = rawForms.map(compileMemorySpeedForm)
  const registry: { keyId: string; reviewerId: string; kinds: string[]; spkiPem: string }[] = []
  function review(reviewerId: string, kind: 'AUDIO' | 'DEVICE_TIMING', subjectSha256: string) {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    const reviewerKeyId = reviewerId + '-key'
    registry.push({ keyId: reviewerKeyId, reviewerId, kinds: [kind], spkiPem: publicKey.export({ type: 'spki', format: 'pem' }).toString() })
    const payload = { schemaVersion: 1, verdict: 'APPROVED', kind, reviewerId, subjectSha256, reportSha256: canonicalHash([reviewerId, subjectSha256]) }
    return { payload, reviewerKeyId, signature: sign(null, memorySpeedReviewSigningBytes(payload), privateKey).toString('base64url') }
  }
  const audioSubject = memorySpeedEvidenceSubjects(provisional[0]).audio!
  const signedReviews = [
    review('fixture-listener-one', 'AUDIO', audioSubject),
    review('fixture-listener-two', 'AUDIO', audioSubject),
    ...provisional.map((form, index) => review('fixture-device-' + index, 'DEVICE_TIMING', memorySpeedEvidenceSubjects(form).timing)),
  ]
  const audioManifest = { ...audio, blindReviewEvidenceHashes: signedReviews.slice(0, 2).map(canonicalHash) }
  const inputs = rawForms.map((input, index) => ({ ...input,
    audioManifest, deviceTiming: { ...input.deviceTiming, evidenceSha256: canonicalHash(signedReviews[index + 2]) },
  }))
  const compiled = inputs.map(compileMemorySpeedForm)
  const compound = task === 'T12-T13' ? compileChildAuditoryDigitForm(compiled[0], compiled[1]) : null
  if (tamperSignature) signedReviews[0].signature = 'a'.repeat(86)
  const bytes = JSON.stringify({ schemaVersion: 1, deviceMode: 'DESKTOP', forms: inputs, assets, signedReviews })
  const materialSha256 = digest(bytes)
  writeFileSync(join(directory, materialSha256 + '.json'), bytes)
  writeFileSync(join(directory, 'trust.json'), JSON.stringify(registry))
  const bankSha256 = canonicalHash({ formHashes: compiled.map(form => form.formHash),
    assets: assets.map(({ id, sha256 }) => ({ id, sha256 })) })
  const versionRef = (key: string, sha256 = syntheticHash) => ({ key, version: '1.0.0', sha256 })
  const formValues = { bankVersion: versionRef(primary.bankVersion, bankSha256), optionsPermutation: [],
    itemIds: compiled.flatMap(form => form.items.map(item => item.itemId)),
    practiceItemIds: compiled.flatMap(form => form.practice.map(item => item.itemId)),
    permutation: compiled.flatMap(form => form.items).map((_item, index) => index),
  }
  const { testType } = controlledMemorySpeedIdentities[task]
  const assigned = freezeCognitiveAbilityBinding({
    ...formValues, productId: 'ECAB', batteryVersion: '1.0.0', taskId: primary.protocol.taskId, ageBand,
    ageMonths: task === 'T15' ? 120 : 84,
    entryType: 'SCHOOL', assignedConfigIdentity: { testType, configId: 'fixture-config',
      configVersion: '1.0.0', engineVersion: '1.0.0', scoringVersion: '1.0.0', reportVersion: '1.0.0', profile: 'research' },
    formVersion: versionRef(primary.formVersion, cognitiveAbilityFormDigest(formValues)),
    protocolVersion: versionRef(testType + '/1.0.0/1.0.0'), rightsVersion: versionRef('fixture-rights'),
    rubricVersion: null, calibrationVersion: null, compositeVersion: null, normVersion: null, reportVersion: versionRef('fixture-report'),
    locale: 'zh-CN', consentVersion: 'fixture-consent', assessorMode: 'SELF', deviceMode: 'DESKTOP',
    permissionHash: syntheticHash,
    ...(letterLiteracyEvidenceSha256 ? { letterLiteracyEvidenceSha256 } : {}),
  })
  const config = { materialSha256, formSha256: assigned.formVersion.sha256, originalFormHash: compound?.formHash ?? compiled[0].formHash,
    plannedCount: formValues.itemIds.length, report: { reportVersion: '1.0.0' as const, referenceMode: 'none' as const } }
  const material = loadControlledMemorySpeedMaterial(task, config)
  return { assigned, config, compound, material }
}

function courseworkArchive(tamperSignature = false) {
  const { compound, ...fixture } = signedAuditoryArchive('T12-T13', tamperSignature)
  return { ...fixture, forms: compound! }
}

describe('native controlled memory-speed packages', () => {
  it('resolves the exact compound identity and all C scorers consume one envelope', () => {
    for (const [taskId, identity] of Object.entries(controlledMemorySpeedIdentities)) {
      expect(resolveControlledMemorySpeedTask(identity.testType, '1.0.0', '1.0.0')).toBe(taskId)
      expect(resolveControlledMemorySpeedTask(identity.testType, '0.0.0', '1.0.0')).toBeUndefined()
      expect(buildControlledMemorySpeedExecution(taskId as keyof typeof controlledMemorySpeedIdentities).referenceEligibleMetricKeys).toEqual([])
    }
  })

  it('binds a reviewed private archive to both sections and verifies independent signed reviews', () => {
    const { assigned, material } = courseworkArchive()
    expect(material.compound?.forward.protocol.taskId).toBe('T12')
    expect(material.compound?.backward.protocol.taskId).toBe('T13')
    expect(() => assertNativeMemorySpeedBinding('T12-T13', material, assigned)).not.toThrow()
    expect(verifyNativeMemorySpeedEvidence(material)).toHaveLength(4)
    expect(() => assertNativeMemorySpeedBinding('T12-T13', material, { ...assigned, deviceMode: 'PHONE' })).toThrow()
    expect(() => assertNativeMemorySpeedBinding('T12-T13', material, { ...assigned, itemIds: [...assigned.itemIds].reverse() })).toThrow()
  })

  it('does not trust a longer archive or reassigned bank to replace a review signature', () => {
    const { material } = courseworkArchive(true)
    expect(() => verifyNativeMemorySpeedEvidence(material)).toThrow()
  })

  it('projects a scoped audio challenge and keeps client-provided permissions out of the request', async () => {
    const { assigned, material } = courseworkArchive()
    const binding = { attemptId: 'fixture-attempt', attemptEpoch: 1, publicationHash: syntheticHash,
      allowedSlotKeys: new Set(['fixture-slot']), slotKey: 'fixture-slot', itemId: 'fixture-slot-item', expiresAt: new Date('2026-12-01T00:00:00Z') }
    const now = new Date('2026-11-30T00:00:00Z')
    const db = { $queryRaw: vi.fn(), $executeRaw: vi.fn() } as unknown as CompositeCheckpointDb
    const common = { task: 'T12-T13' as const, material, frozenBinding: assigned, binding,
      seed: 'fixture-seed', expectedRevision: 0, now, verifiedExaminer: false }
    const response = await executeNativeMemorySpeedHttpAction(db, { ...common, action: { type: 'prepare' } })
    expect(response.status).toBe('PRECHECK')
    if (response.status !== 'PRECHECK') throw new Error('fixture mismatch')
    expect(response.view.audio).toHaveLength(10)
    expect(response.view).not.toHaveProperty('expectedDigit')
    expect(nativeMemorySpeedHttpActionSchema.safeParse({ type: 'prepare', examinerVerified: true }).success).toBe(false)
    expect(nativeMemorySpeedHttpActionSchema.safeParse({ type: 'start', checkToken: response.view.checkToken,
      selfCheck: { assetsReady: true, visualReady: true, deviceProfile: 'fake-device' } }).success).toBe(false)
    expect(() => executeNativeMemorySpeedHttpAction(db, { ...common, binding: { ...binding, attemptId: 'other-attempt' },
      action: { type: 'start', checkToken: response.view.checkToken, selfCheck: { assetsReady: true, visualReady: true, audioAnswer: 0 } } })).toThrow()
    expect(db.$queryRaw).not.toHaveBeenCalled()
  })

  it('uses the frozen subject literacy evidence for T15 and rejects request-side eligibility claims', async () => {
    const { assigned, material } = signedAuditoryArchive('T15', false, '7'.repeat(64))
    const binding = { attemptId: 'fixture-letter-attempt', attemptEpoch: 1, publicationHash: syntheticHash,
      allowedSlotKeys: new Set(['fixture-letter-slot']), slotKey: 'fixture-letter-slot', itemId: 'fixture-letter-item',
      expiresAt: new Date('2026-12-01T00:00:00Z') }
    const now = new Date('2026-11-30T00:00:00Z')
    const db = { $queryRaw: vi.fn(), $executeRaw: vi.fn() } as unknown as CompositeCheckpointDb
    const input = { task: 'T15' as const, material, frozenBinding: assigned, binding, expectedRevision: 0, now,
      seed: 'fixture-letter-seed', verifiedExaminer: false, action: { type: 'prepare' } }
    const { schemaVersion: _schemaVersion, bindingHash: _bindingHash, letterLiteracyEvidenceSha256: _evidence, ...base } = assigned
    const withoutEvidence = freezeCognitiveAbilityBinding(base)
    expect(() => executeNativeMemorySpeedHttpAction(db, { ...input, frozenBinding: withoutEvidence }))
      .toThrow('REFERENCE_MISMATCH')
    expect(() => executeNativeMemorySpeedHttpAction(db, {
      ...input, action: { type: 'prepare', letterLiteracyEvidenceSha256: '7'.repeat(64) },
    })).toThrow()
    await expect(executeNativeMemorySpeedHttpAction(db, input)).resolves
      .toMatchObject({ status: 'PRECHECK', view: { checkClipAssetId: expect.any(String) } })
    expect(db.$queryRaw).not.toHaveBeenCalled()
  })

  it('runs both child sections on one checkpoint and preserves separate valid raw counts', () => {
    const { config, forms, assigned } = courseworkArchive()
    let now = 10
    let next = advanceChildAuditoryDigitState(forms, undefined, { type: 'start' }, now)
    let sectionChanges = 0
    let wrongInBackward = false
    function send(action: ControlledMemorySpeedCommand, time: number) {
      next = advanceChildAuditoryDigitState(forms, next.state, action, time)
      now = time
      sectionChanges += Number(next.view.sectionChanged)
    }
    for (let cycle = 0; next.state.phase !== 'finished' && cycle < 250; cycle++) {
      const step = next.view.step
      if (!step) throw new Error('fixture mismatch')
      if (step.stage === 'wait') send({ type: 'present' }, now + (next.view.readyInMs ?? 0))
      else if (step.stage === 'present' && 'durationMs' in step) send({
        type: 'commit', command: { type: 'exposed', itemId: step.itemId, observedMs: step.durationMs },
      }, now + step.durationMs)
      else if (step.stage === 'respond') {
        const part = next.state.sessionPart
        const form = forms[part]
        const item = [...form.practice, ...form.items].find(item => item.itemId === step.itemId)
        if (!item || item.kind !== 'digit-sequence') throw new Error('fixture mismatch')
        const values = part === 'forward' ? item.sequence : [...item.sequence].reverse()
        const intentionallyWrong = part === 'backward' && step.lane === 'formal' && !wrongInBackward
        wrongInBackward ||= intentionallyWrong
        send({ type: 'commit', command: { type: 'response', itemId: step.itemId,
          response: { kind: 'digit-sequence', values: intentionallyWrong ? [] : values } } }, now + 3)
      }
    }
    expect(next.state.phase).toBe('finished')
    expect(sectionChanges).toBe(1)
    const native = buildControlledMemorySpeedExecution('T12-T13')
    expect(native.finalSubmission.maxTrials(config)).toBe(1)
    const result = native.score({ config, randomSeed: 'fixture', trials: [{ trialIndex: 0, payload: {
      kind: 'COGNITIVE_ABILITY_CHILD_DIGITS_V1', bindingHash: assigned.bindingHash, formHash: forms.formHash, state: next.state,
    } }] })
    expect(result.metrics).toMatchObject({ forwardNumerator: 8, forwardDenominator: 8, forwardPlanned: 8,
      backwardNumerator: 5, backwardDenominator: 6, backwardPlanned: 6, validItems: 14 })
    expect(result.metrics).not.toHaveProperty('numerator')
    expect(result.showProductIndex).toBe(false)
  })
})

it('accepts the locked native T24 record and the existing association record for FINAL', () => {
  const native = associationFixture.cases[0].input.trials[0].payload
  expect(associationFinalTranscriptSchema.parse(native)).toMatchObject({
    kind: 'COGNITIVE_ABILITY_ASSOCIATION_DELIVERY_V1', bindingHash: native.bindingHash,
  })
  expect(associationFinalTranscriptSchema.parse({
    kind: 'COGNITIVE_ABILITY_ASSOCIATION_V1', bindingHash: native.bindingHash, state: native.state.association,
  })).toMatchObject({ kind: 'COGNITIVE_ABILITY_ASSOCIATION_V1', bindingHash: native.bindingHash })
  expect(associationFinalTranscriptSchema.safeParse({ ...native, bindingHash: 'invalid' }).success).toBe(false)
})
