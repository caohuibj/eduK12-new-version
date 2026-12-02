import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import { composeTriplet, sourceParts, type Triplet } from '../../modules/survey/standard-triplet.model'
import { getScaleInstrumentSource } from '../../modules/scale/onboarding/instrument-registry'
import { hashScaleDefinition } from '../../modules/scale/scale-definition'
import { compileScalePolicy } from '../../modules/scale/policy/compile'
import { hashScaleDeploymentPolicy, type ScaleDeploymentPolicy } from '../../modules/scale/policy/deployment'
import { ensureStandardNativeScale } from '../../modules/scale/onboarding/standard-release-native'
import * as deploymentRepo from '../../modules/scale/deployment/repository'

vi.mock('../../modules/scale/deployment/repository', () => ({
  readActiveScaleDeployment: vi.fn(),
  readScaleDeploymentRevision: vi.fn(),
  activateScaleDeploymentRevision: vi.fn(),
}))

function buildTriplet(toolKey: string, version: string): Triplet {
  const parts = Object.fromEntries(sourceParts(toolKey, version).map((part) => [part.axis, part])) as Triplet['parts']
  return composeTriplet(toolKey, parts)
}

function makeStoredScaleRow(toolKey: string, version: string, overrides: Record<string, unknown> = {}) {
  const source = getScaleInstrumentSource(toolKey, version)!
  const definition = source.executable!.definition
  return {
    id: `scale-${toolKey}-${version}`,
    code: toolKey,
    instrumentClass: 'STANDARD',
    standardSourceKind: 'CODE_PACKAGE',
    instrumentVersion: version,
    libraryEntryId: null,
    status: 'DRAFT',
    visibility: 'HIDDEN',
    definition,
    definitionHash: hashScaleDefinition(definition),
    instruction: source.instruction?.text ?? null,
    ...overrides,
  }
}

function createTxMock(prior: Record<string, unknown> | null, referenced = false) {
  const update = vi.fn(async ({ data }: { where: { id: string }; data: Record<string, unknown> }) => ({
    ...prior,
    ...data,
  }))
  const create = vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
    id: 'created-scale-id',
    ...data,
  }))
  const findUnique = vi.fn(async () => prior)
  let queryIndex = 0
  const $queryRaw = vi.fn(async () => {
    queryIndex += 1
    if (queryIndex === 1) return prior ? [{ id: prior.id }] : []
    return [{ referenced }]
  })
  const $executeRaw = vi.fn(async () => 1)
  return {
    tx: {
      $executeRaw,
      $queryRaw,
      scale: { findUnique, update, create },
    } as unknown as Prisma.TransactionClient,
    mocks: { update, create, findUnique, $queryRaw, $executeRaw },
  }
}

describe('ensureStandardNativeScale forward code-package version upgrades', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(deploymentRepo.readActiveScaleDeployment).mockResolvedValue(null)
    vi.mocked(deploymentRepo.readScaleDeploymentRevision).mockResolvedValue(null)
    vi.mocked(deploymentRepo.activateScaleDeploymentRevision).mockResolvedValue({
      created: true,
      deployment: {} as deploymentRepo.StoredScaleDeploymentPolicyV1,
    })
  })

  it('upgrades an unreferenced DRAFT 1.0.0 standard code-package scale to 1.1.0 and activates revision 1', async () => {
    const toolKey = 'academic_self_concept_biology_zh_cn'
    const prior = makeStoredScaleRow(toolKey, '1.0.0', { status: 'DRAFT' })
    const { tx, mocks } = createTxMock(prior, false)
    const triplet = buildTriplet(toolKey, '1.1.0')

    await ensureStandardNativeScale(tx, 'actor-1', triplet, true)

    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({
      instrumentVersion: '1.1.0',
      status: 'PUBLISHED',
      visibility: 'HIDDEN',
    })
    expect(deploymentRepo.activateScaleDeploymentRevision).toHaveBeenCalledTimes(1)
    expect(vi.mocked(deploymentRepo.activateScaleDeploymentRevision).mock.calls[0][0].policy).toMatchObject({
      schemaVersion: 2,
      revision: 1,
      deploymentModes: ['COMPOSITE'],
    })
  })

  it('upgrades an unreferenced PUBLISHED 1.0.0 scale to 1.1.0 and rotates its active deployment policy to revision 2', async () => {
    const toolKey = 'who5'
    const prior = makeStoredScaleRow(toolKey, '1.0.0', { status: 'PUBLISHED' })
    const oldPolicy = compileScalePolicy(getScaleInstrumentSource(toolKey, '1.0.0')!)
    const storedPolicy: ScaleDeploymentPolicy = {
      schemaVersion: 1,
      revision: 1,
      locale: oldPolicy.contentLocale,
      territory: 'CN',
      deploymentModes: ['COMPOSITE', 'STANDALONE'],
      commercialNature: 'NON_COMMERCIAL',
      requiredRightsActions: ['electronicAdministration', 'scoring', 'display'],
      authorizationRefs: ['auth-who5-v1'],
      runtimePolicyHash: oldPolicy.runtimePolicyHash,
      localizationVersion: '1.0.0',
      inFlightCompletion: 'FROZEN_DEADLINE',
    }
    vi.mocked(deploymentRepo.readActiveScaleDeployment).mockResolvedValue({
      id: 'dp-1',
      scaleId: prior.id as string,
      revision: 1,
      status: 'ACTIVE',
      policy: storedPolicy,
      policyHash: hashScaleDeploymentPolicy(storedPolicy),
      authorizationRefs: ['auth-who5-v1'],
      createdByUserId: 'admin-1',
      createdAt: new Date(),
      activatedAt: new Date(),
      retiredAt: null,
    })

    const { tx, mocks } = createTxMock(prior, false)
    const triplet = buildTriplet(toolKey, '1.1.0')

    await ensureStandardNativeScale(tx, 'actor-1', triplet, true)

    expect(mocks.update).toHaveBeenCalledTimes(1)
    expect(mocks.update.mock.calls[0][0].data).toMatchObject({
      instrumentVersion: '1.1.0',
      status: 'PUBLISHED',
      visibility: 'HIDDEN',
    })
    expect(deploymentRepo.activateScaleDeploymentRevision).toHaveBeenCalledTimes(1)
    const activated = vi.mocked(deploymentRepo.activateScaleDeploymentRevision).mock.calls[0][0]
    expect(activated.policy).toMatchObject({
      schemaVersion: 2,
      revision: 2,
      deploymentModes: ['COMPOSITE', 'STANDALONE'],
      runtimePolicyHash: compileScalePolicy(getScaleInstrumentSource(toolKey, '1.1.0')!).runtimePolicyHash,
    })
  })

  it('refuses in-place version upgrade when the prior scale row is referenced by runtime records', async () => {
    const toolKey = 'who5'
    const prior = makeStoredScaleRow(toolKey, '1.0.0', { status: 'PUBLISHED' })
    const { tx, mocks } = createTxMock(prior, true)
    const triplet = buildTriplet(toolKey, '1.1.0')

    await expect(ensureStandardNativeScale(tx, 'actor-1', triplet, true)).rejects.toThrow('STANDARD_NATIVE_CONFLICT:who5')
    expect(mocks.update).not.toHaveBeenCalled()
    expect(deploymentRepo.activateScaleDeploymentRevision).not.toHaveBeenCalled()
  })

  it('refuses version downgrades and unregistered prior versions', async () => {
    const toolKey = 'who5'
    const downgradePrior = makeStoredScaleRow(toolKey, '1.1.0', { status: 'PUBLISHED' })
    const { tx: tx1, mocks: mocks1 } = createTxMock(downgradePrior, false)
    await expect(ensureStandardNativeScale(tx1, 'actor-1', buildTriplet(toolKey, '1.0.0'), true)).rejects.toThrow(
      'STANDARD_NATIVE_CONFLICT:who5',
    )
    expect(mocks1.update).not.toHaveBeenCalled()

    const unknownPrior = makeStoredScaleRow(toolKey, '1.0.0', { instrumentVersion: '0.9.0' })
    const { tx: tx2, mocks: mocks2 } = createTxMock(unknownPrior, false)
    await expect(ensureStandardNativeScale(tx2, 'actor-1', buildTriplet(toolKey, '1.1.0'), true)).rejects.toThrow(
      'STANDARD_NATIVE_CONFLICT:who5',
    )
    expect(mocks2.update).not.toHaveBeenCalled()
  })

  it('refuses upgrade when stored prior definition hash does not match the registered prior source', async () => {
    const toolKey = 'academic_self_concept_biology_zh_cn'
    const prior = makeStoredScaleRow(toolKey, '1.0.0', { definitionHash: '0'.repeat(64) })
    const { tx, mocks } = createTxMock(prior, false)

    await expect(ensureStandardNativeScale(tx, 'actor-1', buildTriplet(toolKey, '1.1.0'), true)).rejects.toThrow(
      'STANDARD_NATIVE_CONTENT_CHANGED:' + toolKey,
    )
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
