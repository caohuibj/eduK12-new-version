import { describe, expect, it } from 'vitest'
import { canonicalHash } from '../../modules/assessment-runtime/canonical'
import {
  assertCognitiveAbilityAdmission,
  cognitiveAbilityPermissionDigest,
  type CognitiveAbilityAdmissionEvidence,
} from '../../modules/cognitive-ability/contract/admission'
import {
  cognitiveAbilityFormDigest,
  freezeCognitiveAbilityBinding,
  parseFrozenCognitiveAbilityBinding,
  projectCognitiveAbilityBindingMetadata,
  type CognitiveAbilityBinding,
} from '../../modules/cognitive-ability/contract/freeze'
import {
  cognitiveAbilityAgeBandForMonths,
  cognitiveAbilityProducts,
  resolveCognitiveAbilityAgeBand,
} from '../../modules/cognitive-ability/contract/manifest'
import {
  compileCognitiveAbilityRightsApproval,
  type CognitiveAbilityUse,
} from '../../modules/cognitive-ability/contract/rights'

const now = new Date('2026-11-30T00:00:00.000Z')
const hash = (key: string) => canonicalHash(key)
const version = (key: string) => ({ key, version: '1.0.0', sha256: hash(key) })
const bankVersion = version('synthetic-bank')
const bankFiles = [{ fileId: 'materials.json', sha256: hash('synthetic materials') }]
const rightsEvidence = {
  reviewKey: 'synthetic-rights',
  reviewVersion: '1.0.0',
  bankVersion,
  uses: ['CONTROLLED_RESEARCH'] as CognitiveAbilityUse[],
  entryTypes: ['SURVEY'] as CognitiveAbilityBinding['entryType'][],
  locales: ['zh-CN'],
  validFrom: '2026-01-01T00:00:00.000Z',
  validUntil: '2027-01-01T00:00:00.000Z',
  reviewedFiles: [{ ...bankFiles[0], evidenceSha256: hash('synthetic approval') }],
}

function sampledSurveyBinding() {
  const rights = compileCognitiveAbilityRightsApproval({ bankVersion, bankFiles, approvedEvidence: rightsEvidence })
  const form = {
    bankVersion,
    practiceItemIds: ['p1', 'p2', 'p3'],
    itemIds: ['q1', 'q2'],
    permutation: [1, 0],
    optionsPermutation: [{ itemId: 'q2', optionIds: ['a', 'b', 'c'], permutation: [2, 0, 1] }],
  }
  const use = 'CONTROLLED_RESEARCH'
  const binding: CognitiveAbilityBinding = {
    ...form,
    productId: 'ENMR',
    batteryVersion: '1.0.0',
    taskId: 'R01',
    ageBand: 'A3',
    ageMonths: 151,
    entryType: 'SURVEY',
    assignedConfigIdentity: {
      configId: 'synthetic-config',
      testType: 'matrix',
      configVersion: '1.1.0',
      engineVersion: '1.1.0',
      scoringVersion: '1.0.0',
      reportVersion: '1.0.0',
      profile: 'research',
    },
    formVersion: { ...version('form'), sha256: cognitiveAbilityFormDigest(form) },
    protocolVersion: version('matrix/1.1.0/1.0.0'),
    rightsVersion: rights.rightsVersion,
    rubricVersion: null,
    calibrationVersion: null,
    normVersion: null,
    compositeVersion: null,
    reportVersion: version('report'),
    assessorMode: 'SELF',
    deviceMode: 'DESKTOP',
    locale: 'zh-CN',
    consentVersion: 'study-consent-1',
    permissionHash: hash('placeholder permission'),
  }
  const evidence: CognitiveAbilityAdmissionEvidence = {
    sourceStatus: 'PUBLISHED',
    entryType: binding.entryType,
    assignedConfigIdentity: binding.assignedConfigIdentity,
    protocolVersion: binding.protocolVersion,
    allowedDeviceModes: ['DESKTOP'],
    allowedAssessorModes: ['SELF'],
    entryPolicy: { decision: 'APPROVED', paused: false, version: 1 },
    grantHash: hash('grant'),
    consent: { version: binding.consentVersion, hash: hash('prior consent'), guardianHash: hash('guardian consent') },
    examinerGrantHash: null,
    rights,
  }
  binding.permissionHash = cognitiveAbilityPermissionDigest(binding, use, evidence)
  return { binding, use, evidence, now } as const
}

describe('ECAB and ENMR product contracts', () => {
  it('resolves all month-precise cutoffs and uses the existing UTC age calculation', () => {
    const expected = [[47, null], [48, 'A0'], [71, 'A0'], [72, 'A1'], [107, 'A1'], [108, 'A2'], [144, 'A3'],
      [180, 'A4'], [216, 'A5'], [360, 'A6'], [719, 'A6'], [720, 'A7']]
    expect(expected.map(([months, band]) => [months, cognitiveAbilityAgeBandForMonths(months as number)])).toEqual(expected)
    expect(resolveCognitiveAbilityAgeBand('2020-12', now)).toEqual({ ageMonths: 71, ageBand: 'A0' })
    expect(() => resolveCognitiveAbilityAgeBand('2022-12', now)).toThrow('48 months')
    expect(() => resolveCognitiveAbilityAgeBand('2026-12', now)).toThrow()
    expect(cognitiveAbilityProducts.ECAB.childCore.Gwm).toEqual([['T12', 'T13'], ['T17']])
    expect(cognitiveAbilityProducts.ENMR.fixedFormLengths.A7).toBe(30)
  })

  it('reads the older snapshot absence and validates a new immutable binding', () => {
    expect(parseFrozenCognitiveAbilityBinding(undefined)).toBeNull()
    const frozen = freezeCognitiveAbilityBinding(sampledSurveyBinding().binding)
    expect(parseFrozenCognitiveAbilityBinding(JSON.parse(JSON.stringify(frozen)))).toEqual(frozen)
    expect(Object.isFrozen(frozen.optionsPermutation[0].optionIds)).toBe(true)
    expect(() => parseFrozenCognitiveAbilityBinding({ ...frozen, permissionHash: hash('other') })).toThrow('binding hash mismatch')
    expect(projectCognitiveAbilityBindingMetadata(frozen)).toEqual({
      productId: 'ENMR', batteryVersion: '1.0.0', taskId: 'R01', ageBand: 'A3', entryType: 'SURVEY', assessorMode: 'SELF',
      deviceMode: 'DESKTOP', locale: 'zh-CN', reportVersion: '1.0.0', bindingHash: frozen.bindingHash, practiceCount: 3, formalCount: 2,
    })
  })

  it('rejects incompatible tasks, report versions, practice overlap and reordering', () => {
    const { binding } = sampledSurveyBinding()
    expect(() => freezeCognitiveAbilityBinding({ ...binding, taskId: 'T07' })).toThrow('product binding')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, ageBand: 'A4' })).toThrow('Frozen age')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, reportVersion: { ...binding.reportVersion, version: '2.0.0' } })).toThrow('Task report version')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, practiceItemIds: ['q1'] })).toThrow('disjoint')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, permutation: [1, 1] })).toThrow('formal item index')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, permutation: [0, 1] })).toThrow('Form digest')
    const option = binding.optionsPermutation[0]
    expect(() => freezeCognitiveAbilityBinding({ ...binding, optionsPermutation: [{ ...option, permutation: [0, 0, 1] }] })).toThrow('choice order')
    expect(() => freezeCognitiveAbilityBinding({ ...binding, optionsPermutation: [{ ...option, itemId: 'wrong' }] })).toThrow('choice order')
  })

  it('requires exact independently reviewed file hashes at publication', () => {
    expect(() => compileCognitiveAbilityRightsApproval({
      bankFiles: [{ ...bankFiles[0], sha256: hash('modified') }], bankVersion, approvedEvidence: rightsEvidence,
    })).toThrow('exact bank files')
    expect(() => compileCognitiveAbilityRightsApproval({
      bankFiles, bankVersion, approvedEvidence: { ...rightsEvidence, reviewedFiles: [...rightsEvidence.reviewedFiles, ...rightsEvidence.reviewedFiles] },
    })).toThrow('exact bank files')
  })

  it('requires a current exact published config and recipient grant independent of rights', () => {
    const sample = sampledSurveyBinding()
    expect(() => assertCognitiveAbilityAdmission(sample)).not.toThrow()
    expect(() => assertCognitiveAbilityAdmission({ ...sample, evidence: { ...sample.evidence, sourceStatus: 'DRAFT' } })).toThrow('CONFIGURATION_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, evidence: { ...sample.evidence, entryType: 'TEACHER' } })).toThrow('ENTRY_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, evidence: { ...sample.evidence, grantHash: null } })).toThrow('ENTRY_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({
      ...sample, evidence: { ...sample.evidence, entryPolicy: { decision: 'APPROVED', paused: true, version: 1 } },
    })).toThrow('ENTRY_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({
      ...sample, evidence: { ...sample.evidence, entryPolicy: { decision: 'APPROVED', paused: false, version: 2 } },
    })).toThrow('PERMISSION_CHANGED')
  })

  it('enforces consent, scope, expiry and device/assessor constraints on new use only', () => {
    const sample = sampledSurveyBinding()
    const { binding, evidence } = sample
    expect(() => assertCognitiveAbilityAdmission({
      ...sample, evidence: { ...evidence, consent: { version: binding.consentVersion, hash: hash('consent'), guardianHash: null } },
    })).toThrow('CONSENT_REQUIRED')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, binding: { ...binding, assessorMode: 'EXAMINER' } })).toThrow('ENTRY_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, binding: { ...binding, deviceMode: 'PHONE' } })).toThrow('ADMINISTRATION_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, binding: { ...binding, locale: 'en-US' } })).toThrow('RIGHTS_UNAVAILABLE')
    expect(() => assertCognitiveAbilityAdmission({ ...sample, now: new Date(rightsEvidence.validUntil) })).toThrow('RIGHTS_UNAVAILABLE')
    expect(parseFrozenCognitiveAbilityBinding(freezeCognitiveAbilityBinding(binding))).toMatchObject({ taskId: 'R01' })
  })
})
