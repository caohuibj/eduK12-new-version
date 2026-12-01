import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { acceptsBundleWholeAdmission, assessmentReportConfig } from '../../config/assessmentReports'
import { readInstance } from '../../modules/bundle-product/instance'
import { encryptCognitivePayload } from '../../modules/cognitive/cognitive.security'
import { BundleDefinitionProvider, freezeBundleProductionDefinition } from '../../modules/bundle-product/definition-provider'
import { scaffoldPackage } from '../../modules/assessment-bundle/onboarding/template'
import { packageEntry } from '../../modules/assessment-bundle/onboarding/catalog'
import { nativeProfilePackage, type SurveyNativeBundle } from '../../modules/bundle-product/survey-native'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import { createBundleProductService } from '../../modules/bundle-product/service'
import * as packageRelease from '../../modules/bundle-product/package-release'
import { checkOnlineGitScaleRelease } from '../../modules/bundle-product/git-release-dependencies'
import * as contentRepository from '../../modules/measurement-content/repository'
import * as toolEntryPolicy from '../../modules/assessment-governance/tool-entry-policy'
import { runtimePackageFixture } from './runtime-packages.fixture'

describe('PR 876 Bundle runtime hardening', () => {
  beforeAll(() => {
    vi.stubEnv('DATA_ENCRYPTION_KEY', '1'.repeat(64))
  })
  afterAll(() => {
    vi.unstubAllEnvs()
  })

  it('defaults bundleWorkerConcurrency to 4 and gates acceptsBundleWholeAdmission cleanly', () => {
    const env = { ASSESSMENT_REPORT_ASYNC_ENABLED: 'true', ASSESSMENT_WHOLE_SUBMIT_ENABLED: 'true' } as NodeJS.ProcessEnv
    expect(assessmentReportConfig(env).bundleWorkerConcurrency).toBe(4)

    const base = {
      runtimeGeneration: 'UNIFIED_V1',
      deliveryMode: 'FINAL_ONLY',
      assignmentRef: null,
      deliveryCourseId: null,
    }
    expect(acceptsBundleWholeAdmission({
      ...base,
      compositeAssessment: { productKind: 'ASSESSMENT_BUNDLE', reportPackageKey: null, analysisProtocolKey: null },
    }, env)).toBe(true)
    expect(acceptsBundleWholeAdmission({
      ...base,
      compositeAssessment: { productKind: 'ASSESSMENT_BUNDLE', reportPackageKey: 'legacy', analysisProtocolKey: null },
    }, env)).toBe(false)
    expect(acceptsBundleWholeAdmission({
      ...base,
      compositeAssessment: { productKind: 'QUESTIONNAIRE', reportPackageKey: null, analysisProtocolKey: null },
    }, env)).toBe(false)
    expect(acceptsBundleWholeAdmission({
      ...base,
      compositeAssessment: { productKind: 'ASSESSMENT_BUNDLE', reportPackageKey: null, analysisProtocolKey: null },
    }, { ASSESSMENT_REPORT_ASYNC_ENABLED: 'true', ASSESSMENT_WHOLE_SUBMIT_ENABLED: 'false' } as NodeJS.ProcessEnv)).toBe(false)
  })

  it('enforces TRAINING entry policy in bundleProductService.eligible()', async () => {
    const pack = scaffoldPackage('training_entry_check_bundle')
    const provider = new BundleDefinitionProvider([packageEntry(pack)])
    const service = createBundleProductService(provider)
    const admissionSpy = vi.spyOn(packageRelease, 'assertPackageAdmission').mockResolvedValue({} as any)
    try {
      const entry = await service.eligible(
        { userId: '00000000-0000-0000-0000-000000000001', role: 'ADMIN' },
        pack.manifest.definition.bundleKey,
        pack.manifest.definition.bundleVersion,
        {} as any,
      )
      expect(entry.definition.status).toBe('PUBLISHED')
      expect(admissionSpy).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'TRAINING')
    } finally {
      admissionSpy.mockRestore()
    }
  })

  it('caches verified bundle definitions and bindings and rejects tampered ciphertext', () => {
    const pack = scaffoldPackage('cache_verify_bundle')
    const frozen = freezeBundleProductionDefinition(packageEntry(pack), {
      frozenAt: '2026-12-01T00:00:00.000Z',
      sourceReference: 'test',
    })
    const bindings = { schemaVersion: 1 as const, slots: [], context: [] }
    const row = {
      definitionHash: frozen.contentHash,
      definitionEncrypted: encryptCognitivePayload(frozen),
      bindingsHash: canonicalHash(bindings),
      bindingsEncrypted: encryptCognitivePayload(bindings),
    }

    const first = readInstance(row)
    const second = readInstance(row)
    expect(second.frozen).toBe(first.frozen)
    expect(second.bindings).toBe(first.bindings)

    const tamperedBindings = encryptCognitivePayload({
      schemaVersion: 1,
      slots: [{ slotKey: 'tampered', unitType: 'SCALE', itemId: '00000000-0000-0000-0000-000000000000' }],
      context: [],
    })
    expect(() => readInstance({ ...row, bindingsEncrypted: tamperedBindings })).toThrow()
  })

  it('allows generic SELF cognitive tasks and SITUATIONAL slots in schemaVersion 3 survey-native packages', () => {
    const basePack = runtimePackageFixture('B15', true)
    const swapSlot = (unitType: 'COGNITIVE' | 'SITUATIONAL', newKey: string) => {
      const cloned = structuredClone(basePack)
      const slot = cloned.manifest.definition.slots.find(s => s.unitType === 'COGNITIVE')!
      const oldKey = slot.instrumentKey
      slot.unitType = unitType
      slot.instrumentKey = newKey
      cloned.manifest.definition.rightsRequirements.instrumentKeys =
        cloned.manifest.definition.rightsRequirements.instrumentKeys.map(k => (k === oldKey ? newKey : k))
      if (unitType === 'SITUATIONAL') {
        cloned.manifest.cognitiveDependencies = cloned.manifest.cognitiveDependencies.filter(d => d.slotKey !== slot.slotKey)
      }
      return cloned
    }

    for (const pack of [swapSlot('COGNITIVE', 'flanker'), swapSlot('SITUATIONAL', 'peer_conflict_sjt')]) {
      const frozen = freezeBundleProductionDefinition(packageEntry(pack), {
        frozenAt: '2026-12-01T00:00:00.000Z',
        sourceReference: 'test',
      })
      const native: SurveyNativeBundle = {
        schemaVersion: 1,
        source: {
          compositeId: '00000000-0000-0000-0000-000000000001',
          definitionHash: frozen.contentHash,
          bindingsHash: 'a'.repeat(64),
          context: [],
        },
        ownerId: '00000000-0000-0000-0000-000000000002',
        definition: frozen,
        policies: {},
        reportAudiences: {},
      }
      expect(nativeProfilePackage(native).pack.schemaVersion).toBe(3)
    }
  })

  it('allows Git-released Wave-1 scales with static DRAFT releaseStatus when ONLINE in survey_standard_releases', async () => {
    const mockTx = {
      $queryRaw: vi.fn().mockResolvedValue([{
        id: '00000000-0000-4000-8000-000000000099',
        combinationHash: 'b'.repeat(64),
        releaseId: '00000000-0000-4000-8000-000000000100',
        contentHash: 'c'.repeat(64),
      }]),
    } as any
    const contentSpy = vi.spyOn(contentRepository, 'getContentRelease').mockResolvedValue({
      layer: 'MEASUREMENT',
      family: 'SCALE',
      status: 'PUBLISHED',
      contentHash: 'c'.repeat(64),
      content: { instrumentVersion: '1.1.0' },
    } as any)
    const policySpy = vi.spyOn(toolEntryPolicy, 'readToolPolicy').mockResolvedValue({
      decision: 'APPROVED',
      paused: false,
    } as any)
    try {
      const checked = await checkOnlineGitScaleRelease(mockTx, 'who5', '1.1.0', ['TRAINING', 'SCHOOL', 'TEACHER', 'SURVEY'])
      expect(checked).toEqual({ online: true, missingEntries: [] })
      expect(policySpy).toHaveBeenCalledTimes(4)
    } finally {
      contentSpy.mockRestore()
      policySpy.mockRestore()
    }
  })
})
