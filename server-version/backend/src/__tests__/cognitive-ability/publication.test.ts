import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildCognitiveProfileArtifact } from '../../modules/assessment-authorization/cognitive-profile-artifact'
import { sealSelectedConfigurationBinding } from '../../modules/assessment-authorization/selected-configuration'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { projectWholeV2Template, type CompositePublicationCognitiveSlot } from '../../modules/assessment-runtime/composite-publication-plan'
import { compositeItemSlotKey } from '../../modules/assessment-runtime/slot-set'
import { requireCognitiveRegistryEntry } from '../../modules/cognitive/cognitive.registry'
import { cognitiveSeeds } from '../../modules/cognitive/generated/seeds'
import { getCognitiveV2TaskDefinition } from '../../modules/cognitive/v2/registry'
import { createSessionConfigSnapshot, parseSessionConfigSnapshot } from '../../modules/cognitive/v2/session-snapshot'
import { cognitiveAbilityPermissionDigest, type CognitiveAbilityAdmissionEvidence } from '../../modules/cognitive-ability/contract/admission'
import { cognitiveAbilityFormDigest, type CognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { compileCognitiveAbilityRightsApproval } from '../../modules/cognitive-ability/contract/rights'
import { selectCognitiveAbilityBattery } from '../../modules/cognitive-ability/runtime/battery-plan'
import { compileCognitiveAbilityPublication } from '../../modules/cognitive-ability/runtime/publication'

const id = (part: number) => '00000000-0000-4000-8000-' + String(part).padStart(12, '0')
const hash = (label: string) => canonicalHash(label)
const ref = (key: string) => ({ key, version: '1.0.0', sha256: hash(key) })
const now = new Date('2026-11-30T00:00:00Z')
const scope = { product: 'SCHOOL' as const, recipientId: id(10), organizationId: id(11) }
const selection = { productId: 'ENMR', variant: 'choice', ageBand: 'A2', form: 'A' } as const

function sourceFixture() {
  const seed = cognitiveSeeds.find(row => row.testType === 'matrix' && row.configVersion === '1.1.0')!
  const entry = requireCognitiveRegistryEntry(seed.testType, seed.engineVersion, seed.scoringVersion)
  const definition = getCognitiveV2TaskDefinition(seed.testType, seed.engineVersion, seed.scoringVersion)!
  const artifact = buildCognitiveProfileArtifact({
    config: { ...seed, id: id(20) },
    profile: 'research',
    entry,
    measurement: { releaseId: id(21), contentHash: hash('test release') },
  })
  const compiledRuntime = artifact.execution!.compiledRuntime
  const snapshot = createSessionConfigSnapshot({
    definition, configVersion: seed.configVersion, config: artifact.resolvedConfig,
    runtime: { runtimeGeneration: 'UNIFIED_V1', compiledRuntime }, frozenAt: now,
  })
  const config = artifact.identity
  const selectedConfiguration = sealSelectedConfigurationBinding({
    product: scope.product,
    configuration: config,
    authorization: {
      kind: 'EDUCATION_SOURCE_USE', id: id(22), revision: 1, issuerId: id(23), recipientId: scope.recipientId,
      organizationId: scope.organizationId, authority: [{ kind: 'ENTRY_ADMIN', id: id(24), revision: 1 }],
    },
  })
  const form = {
    bankVersion: ref('test-bank'), practiceItemIds: ['test-practice'],
    itemIds: Array.from({ length: 24 }, (_, i) => 'test-item-' + i),
    permutation: Array.from({ length: 24 }, (_, i) => i),
    optionsPermutation: [],
  }
  const use = 'CONTROLLED_RESEARCH' as const
  const bankFile = { fileId: 'test.json', sha256: hash('test file') }
  const rights = compileCognitiveAbilityRightsApproval({
    bankVersion: form.bankVersion,
    bankFiles: [bankFile],
    approvedEvidence: {
      reviewKey: 'test-rights', reviewVersion: '1.0.0', bankVersion: form.bankVersion,
      uses: [use], entryTypes: ['SCHOOL'], locales: ['zh-CN'],
      validFrom: '2026-01-01T00:00:00Z', validUntil: '2027-01-01T00:00:00Z',
      reviewedFiles: [{ ...bankFile, evidenceSha256: hash('test review') }],
    },
  })
  const abilityBinding: CognitiveAbilityBinding = {
    ...form, productId: selection.productId, batteryVersion: '1.0.0', ageBand: selection.ageBand, ageMonths: 113,
    taskId: 'R01', entryType: scope.product,
    assignedConfigIdentity: {
      testType: config.testType, configId: config.configId, configVersion: config.configVersion,
      engineVersion: config.engineVersion, scoringVersion: config.scoringVersion, profile: config.profile,
      reportVersion: config.reportDefinitionVersion,
    },
    formVersion: { ...ref('test-form'), sha256: cognitiveAbilityFormDigest(form) },
    protocolVersion: { key: snapshot.protocol.key, version: snapshot.protocol.version, sha256: snapshot.protocolSignature },
    rightsVersion: rights.rightsVersion, rubricVersion: null, calibrationVersion: null, normVersion: null, compositeVersion: null,
    reportVersion: { key: 'test-report', version: config.reportDefinitionVersion, sha256: config.reportHash },
    assessorMode: 'SELF', deviceMode: 'DESKTOP', locale: 'zh-CN', consentVersion: 'test-consent',
    permissionHash: hash('placeholder'),
  }
  const admission: CognitiveAbilityAdmissionEvidence = {
    sourceStatus: 'PUBLISHED', entryType: scope.product, entryPolicy: { decision: 'APPROVED', paused: false, version: 1 },
    assignedConfigIdentity: abilityBinding.assignedConfigIdentity, protocolVersion: abilityBinding.protocolVersion,
    allowedAssessorModes: ['SELF'], allowedDeviceModes: ['DESKTOP'], grantHash: selectedConfiguration.bindingHash,
    consent: { version: 'test-consent', hash: hash('test consent'), guardianHash: hash('test guardian consent') },
    examinerGrantHash: null, rights,
  }
  abilityBinding.permissionHash = cognitiveAbilityPermissionDigest(abilityBinding, use, admission)
  const slot: CompositePublicationCognitiveSlot = {
    slotKey: compositeItemSlotKey(id(30), 'COGNITIVE'), unitType: 'COGNITIVE', itemId: id(30), testType: config.testType,
    title: '合成矩阵试验', required: false, position: 3, definitionHash: snapshot.configHash,
    profile: config.profile, resolvedConfigHash: config.resolvedConfigHash, sessionSnapshot: snapshot, compiledRuntime,
    frozenReport: artifact.resolvedReport,
  }
  // Synthetic authority only, with a genuine native profile to exercise the boundary.
  return { form: selection.form, expectedEnvelopeCount: 24, abilityBinding, selectedConfiguration, artifact, admission, slot }
}

function planFixture() {
  const battery = selectCognitiveAbilityBattery(selection)
  const release = {
    status: 'PUBLISHED' as const, compositeId: id(1), entryType: scope.product,
    productId: battery.productId, batteryVersion: battery.batteryVersion, blueprintHash: battery.blueprintHash,
  }
  return { selection, scope, release, compositeId: release.compositeId, use: 'CONTROLLED_RESEARCH' as const, now }
}

beforeEach(() => vi.stubEnv('DATA_ENCRYPTION_KEY', 'a'.repeat(64)))
afterEach(() => vi.unstubAllEnvs())

describe('ECAB/ENMR exact native publication boundary', () => {
  it('binds the authorized native slot and leaves the participant template free of authority and item identifiers', async () => {
    const source = sourceFixture()
    const plan = await compileCognitiveAbilityPublication({ ...planFixture(), resolveSlot: async () => source })
    expect(plan.slots).toHaveLength(1)
    const [slot] = plan.slots
    if (slot.unitType !== 'COGNITIVE') throw new Error('non cognitive slot')
    expect(slot).toMatchObject({ slotKey: source.slot.slotKey, position: 0, required: true })
    expect(parseSessionConfigSnapshot(slot.sessionSnapshot).cognitiveAbilityBinding).toMatchObject({
      taskId: 'R01', permissionHash: source.abilityBinding.permissionHash,
      itemIds: source.abilityBinding.itemIds, protocolVersion: source.abilityBinding.protocolVersion,
    })
    const [unit] = projectWholeV2Template(plan).units
    expect(unit).not.toHaveProperty('cognitiveAbilityBinding')
    expect(JSON.stringify(unit)).not.toContain('test-item-')
    expect(JSON.stringify(unit)).not.toContain(source.admission.grantHash)
    expect(plan.publicationHash).toMatch(/^[a-f0-9]{64}$/)
  })

  it('fails closed for draft, retired and missing releases before resolving any child', async () => {
    const plan = planFixture()
    const resolveSlot = vi.fn(async () => sourceFixture())
    for (const status of ['DRAFT', 'RETIRED'] as const) {
      await expect(compileCognitiveAbilityPublication({
        ...plan, release: { ...plan.release, status }, resolveSlot,
      })).rejects.toThrow('BATTERY_RELEASE_UNAVAILABLE')
    }
    await expect(compileCognitiveAbilityPublication({ ...plan, release: null, resolveSlot })).rejects.toThrow('BATTERY_RELEASE_UNAVAILABLE')
    expect(resolveSlot).not.toHaveBeenCalled()
  })

  it('rejects cross-recipient selection, missing grant and invalid frozen report', async () => {
    const source = sourceFixture()
    const plan = planFixture()
    await expect(compileCognitiveAbilityPublication({ ...plan, scope: { ...scope, recipientId: id(99) }, resolveSlot: async () => source }))
      .rejects.toThrow('SELECTED_CONFIGURATION_CONTEXT_MISMATCH')
    await expect(compileCognitiveAbilityPublication({ ...plan, resolveSlot: async () => null })).rejects.toThrow('SLOT_SOURCE_UNAVAILABLE:R01')
    await expect(compileCognitiveAbilityPublication({
      ...plan, resolveSlot: async () => ({ ...source, slot: { ...source.slot, frozenReport: null } }),
    })).rejects.toThrow('SLOT_IDENTITY_MISMATCH:R01')
    await expect(compileCognitiveAbilityPublication({
      ...plan, resolveSlot: async () => ({ ...source, expectedEnvelopeCount: 25 }),
    })).rejects.toThrow('SLOT_IDENTITY_MISMATCH:R01')
  })

  it('rejects an unimplemented dual auditory protocol and keeps Survey on its native quota path', async () => {
    const plan = planFixture()
    const resolveSlot = vi.fn(async () => sourceFixture())
    const selection = { productId: 'ECAB', variant: 'core', ageBand: 'A1', form: 'A' } as const
    const battery = selectCognitiveAbilityBattery(selection)
    await expect(compileCognitiveAbilityPublication({
      ...plan, selection, release: {
        ...plan.release, productId: battery.productId, blueprintHash: battery.blueprintHash,
      }, resolveSlot,
    })).rejects.toThrow('COMBINED_PROTOCOL_UNAVAILABLE:T12-T13')
    await expect(compileCognitiveAbilityPublication({ ...plan, scope: { ...scope, product: 'SURVEY' }, resolveSlot }))
      .rejects.toThrow('NATIVE_ENTRY_REQUIRED')
    expect(resolveSlot).not.toHaveBeenCalled()
  })
})
