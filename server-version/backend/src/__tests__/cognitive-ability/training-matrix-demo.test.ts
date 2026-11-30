import type { Prisma } from '@prisma/client'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { resolveTrainingCognitiveProfileForNewTask } from '../../modules/assessment-authorization/training-cognitive-profile-use'
import { buildCognitiveProfileArtifact } from '../../modules/assessment-authorization/cognitive-profile-artifact'
import { matrixCellHash } from '../../modules/cognitive-ability/matrix/geometry'
import { generateMatrixCandidateBanks } from '../../modules/cognitive-ability/matrix/generator'
import { buildControlledMatrixExecution } from '../../modules/cognitive-ability/runtime/matrix-definition'
import { controlledMatrixConfigSchema } from '../../modules/cognitive-ability/runtime/matrix-material'
import { executeTrainingMatrixDemoAction } from '../../modules/cognitive-ability/runtime/training-matrix-demo.routes'
import {
  buildTrainingMatrixDemoView, requireReviewedTrainingMatrixDemo, trainingMatrixDemoActionSchema, trainingMatrixDemoSigningBytes,
  type TrainingMatrixDemoConfig,
} from '../../modules/cognitive-ability/runtime/training-matrix-demo'

vi.mock('../../modules/assessment-authorization/training-cognitive-profile-use', () => ({
  resolveTrainingCognitiveProfileForNewTask: vi.fn(),
}))
const resolve = vi.mocked(resolveTrainingCognitiveProfileForNewTask)
const configId = '10000000-0000-4000-8000-000000000001'
const actorId = '10000000-0000-4000-8000-000000000002'
const profileArtifactHash = 'a'.repeat(64)
const now = new Date('2026-11-30T12:00:00Z')
const source = generateMatrixCandidateBanks('eduK12-enmr-v1.0.0').choice.items
  .filter(item => item.stage === 'PRACTICE' && item.mode === 'choice').slice(0, 3)
const directories: string[] = []

afterEach(() => {
  vi.unstubAllEnvs()
  resolve.mockReset()
  for (const directory of directories.splice(0)) rmSync(directory, { force: true, recursive: true })
})

function fixture({ formal = false, relabeled = false, expired = false, incorrectKey = false }: {
  formal?: boolean; relabeled?: boolean; expired?: boolean; incorrectKey?: boolean
} = {}) {
  const items = source.map((item, index) => {
    const alternative = incorrectKey && index === 1 && item.mode === 'choice'
      ? item.options.find(option => option.optionId !== item.key && option.cell.length) : undefined
    return { ...item, reviewStatus: 'APPROVED', rightsStatus: 'ALLOWED',
      stage: formal && index === 1 ? 'FORMAL' : item.stage,
      itemId: relabeled && index === 1 ? item.itemId.replace('-PRACTICE-', '-FORMAL-') : item.itemId,
      ...(alternative ? { key: alternative.optionId,
        validationTrace: { ...item.validationTrace, completionHash: matrixCellHash(alternative.cell) } } : {}),
    }
  })
  const archiveBytes = Buffer.from(JSON.stringify({ schemaVersion: 1, purpose: 'TRAINING_DEMO', items }))
  const practiceArchiveSha256 = createHash('sha256').update(archiveBytes).digest('hex')
  const config: TrainingMatrixDemoConfig = { kind: 'TRAINING_MATRIX_DEMO_V1', practiceArchiveSha256, practiceCount: items.length,
    report: { reportVersion: '1.0.0', referenceMode: 'none' } }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const payload = {
    schemaVersion: 1, decision: 'APPROVED', entry: 'TRAINING', purpose: 'TRAINING_DEMO', taskId: 'R01',
    profile: 'experience', configId, profileArtifactHash, practiceArchiveSha256, practiceCount: items.length,
    expertReviewSha256: 'b'.repeat(64), displayRightsReviewSha256: 'c'.repeat(64),
    validFrom: '2025-01-01T00:00:00Z', expiresAt: expired ? '2026-11-30T11:59:59Z' : '2099-01-01T00:00:00Z',
  }
  const signed = sign(null, trainingMatrixDemoSigningBytes(payload), privateKey).toString('base64url')
  return { config, items, signed, scope: { configId, profileArtifactHash, config },
    envelope: { payload, signature: signed }, archiveBytes, publicKey, now }
}

function mountPrivateFixture() {
  const material = fixture()
  const directory = mkdtempSync(join(tmpdir(), 'eduk12-r01-demo-'))
  directories.push(directory)
  writeFileSync(join(directory, material.config.practiceArchiveSha256 + '.practice.json'), material.archiveBytes)
  writeFileSync(join(directory, profileArtifactHash + '.review.json'), JSON.stringify(material.envelope))
  vi.stubEnv('COGNITIVE_ABILITY_PRIVATE_TRAINING_DEMO_DIR', directory)
  vi.stubEnv('COGNITIVE_ABILITY_TRAINING_DEMO_REVIEW_PUBLIC_KEY', material.publicKey.export({ type: 'spki', format: 'pem' }).toString())
  return material
}

function currentGrant(config: TrainingMatrixDemoConfig, profile: 'experience' | 'standard' = 'experience', recipientId = actorId) {
  return {
    artifact: { schemaVersion: 2, identity: {
      configId, profile, testType: 'enmr_choice', engineVersion: '1.0.0', scoringVersion: '1.0.0',
    }, resolvedConfig: config },
    selectedBinding: { binding: { product: 'TRAINING', authorization: { kind: 'COGNITIVE_PROFILE_USE', recipientId } } },
    pin: { artifactHash: profileArtifactHash },
  } as unknown as NonNullable<Awaited<ReturnType<typeof resolveTrainingCognitiveProfileForNewTask>>>
}

describe('Training R01 approved practice demonstrator', () => {
  it('projects one reviewed practice item, scores a bounded answer and never returns keys or other rows', () => {
    const reviewed = requireReviewedTrainingMatrixDemo(fixture())
    const current = buildTrainingMatrixDemoView(reviewed, { action: 'view', index: 0 })
    expect(current).toMatchObject({ scope: 'TRAINING_DEMO', practiceCount: 3, item: { stage: 'PRACTICE', mode: 'choice' }, feedback: null })
    expect(JSON.stringify(current)).not.toMatch(/"key"|completionHash|sourceRule/)
    expect(JSON.stringify(current)).not.toContain(source[1].itemId)
    const item = reviewed.items[0]
    expect(buildTrainingMatrixDemoView(reviewed, { action: 'answer', index: 0, itemId: item.itemId, optionId: item.key }).feedback).toBe('correct')
    expect(buildTrainingMatrixDemoView(reviewed, { action: 'answer', index: 0, itemId: item.itemId,
      optionId: item.optionIds.find(id => id !== item.key)! }).feedback).toBe('incorrect')
    expect(() => buildTrainingMatrixDemoView(reviewed, { action: 'answer', index: 0, itemId: 'foreign', optionId: item.key })).toThrow()
  })

  it('rejects formal items even when the archive is correctly signed', () => {
    expect(() => requireReviewedTrainingMatrixDemo(fixture({ formal: true }))).toThrow('TRAINING_MATRIX_DEMO_UNAVAILABLE')
    expect(() => requireReviewedTrainingMatrixDemo(fixture({ relabeled: true }))).toThrow('TRAINING_MATRIX_DEMO_UNAVAILABLE')
  })

  it('rejects a wrongly keyed practice figure even when its hash and signed review agree', () => {
    const wrong = fixture({ incorrectKey: true })
    expect(wrong.items[1].key).not.toBe(source[1].key)
    expect(() => requireReviewedTrainingMatrixDemo(wrong)).toThrow('TRAINING_MATRIX_DEMO_UNAVAILABLE')
  })

  it('rejects expired, altered, or cross-artifact approvals and substituted bytes', () => {
    expect(() => requireReviewedTrainingMatrixDemo(fixture({ expired: true }))).toThrow()
    const material = fixture()
    expect(() => requireReviewedTrainingMatrixDemo({ ...material, envelope: {
      ...material.envelope, signature: (material.signed[0] === 'A' ? 'B' : 'A') + material.signed.slice(1),
    } })).toThrow()
    expect(() => requireReviewedTrainingMatrixDemo({ ...material, archiveBytes: Buffer.from('replacement') })).toThrow()
    expect(() => requireReviewedTrainingMatrixDemo({ ...material, scope: { ...material.scope, profileArtifactHash: 'd'.repeat(64) } })).toThrow()
  })

  it('rechecks the exact current grant for every demo read and rejects the next response after withdrawal', async () => {
    const material = mountPrivateFixture()
    resolve.mockResolvedValueOnce(currentGrant(material.config)).mockResolvedValueOnce(null)
    const tx = Object.freeze({}) as Prisma.TransactionClient
    const request = { actorId, configId, action: { action: 'view' as const, index: 0 } }
    await expect(executeTrainingMatrixDemoAction(tx, request)).resolves.toMatchObject({ feedback: null })
    await expect(executeTrainingMatrixDemoAction(tx, request)).rejects.toThrow('TRAINING_MATRIX_DEMO_UNAVAILABLE')
    expect(resolve.mock.calls).toEqual([[tx, actorId, configId], [tx, actorId, configId]])
  })

  it('rejects standard profiles and a grant resolved for another recipient', async () => {
    const material = fixture()
    const tx = Object.freeze({}) as Prisma.TransactionClient
    const request = { actorId, configId, action: { action: 'view' as const, index: 0 } }
    resolve.mockResolvedValueOnce(currentGrant(material.config, 'standard'))
      .mockResolvedValueOnce(currentGrant(material.config, 'experience', '10000000-0000-4000-8000-000000000003'))
    await expect(executeTrainingMatrixDemoAction(tx, request)).rejects.toThrow()
    await expect(executeTrainingMatrixDemoAction(tx, request)).rejects.toThrow()
  })

  it('builds an approved-source-compatible experience artifact with the separate demo binding', () => {
    const { config } = fixture()
    vi.stubEnv('DATA_ENCRYPTION_KEY', 'd'.repeat(64))
    const entry = buildControlledMatrixExecution('R01')
    const artifact = buildCognitiveProfileArtifact({
      config: { id: configId, configVersion: '1.0.0', testType: 'enmr_choice',
        engineVersion: '1.0.0', scoringVersion: '1.0.0', config },
      measurement: { releaseId: '10000000-0000-4000-8000-000000000004', contentHash: 'e'.repeat(64) },
      profile: 'experience', entry,
    })
    expect(artifact.identity).toMatchObject({ profile: 'experience', configId, testType: 'enmr_choice' })
    expect(artifact.resolvedConfig).toMatchObject(config)
    expect(artifact.execution?.referenceDefinitions).toEqual([])
  })

  it('contains the experience definition in R01 and refuses the demo config at formal scoring', () => {
    const { config } = fixture()
    const choice = buildControlledMatrixExecution('R01')
    expect(choice.profiles?.experience?.reportCaveats).toEqual(['练习演示仅提供题目反馈。'])
    expect(choice.configSchema.safeParse(config).success).toBe(true)
    expect(buildControlledMatrixExecution('T07').configSchema.safeParse(config).success).toBe(false)
    expect(buildControlledMatrixExecution('R02').profiles?.experience).toBeUndefined()
    expect(controlledMatrixConfigSchema.safeParse(config).success).toBe(false)
    expect(() => choice.score({ config, randomSeed: 'fixture-seed', trials: [{ trialIndex: 0, payload: {} as never }] }))
      .toThrow('PROTOCOL_DEVIATION')
    expect(trainingMatrixDemoActionSchema.safeParse({ action: 'view', index: 0, actorId }).success).toBe(false)
  })
})
