import { expect, it } from 'vitest'
import type { CompositePublicationPlanV1 } from '../../modules/assessment-runtime/composite-publication-plan'
import type { LoadedCompositeFinalFacts } from '../../modules/assessment-runtime/composite-final.reader'
import { cognitiveAbilityFormDigest, freezeCognitiveAbilityBinding } from '../../modules/cognitive-ability/contract/freeze'
import { projectCognitiveAbilityNativeFinal } from '../../modules/cognitive-ability/report/native-final'

const version = '1.0.0'
const ref = { key: 'snapshot', version, sha256: 'a'.repeat(64) }
const form = { itemIds: ['M01', 'M02'], bankVersion: ref, practiceItemIds: [], permutation: [1, 0], optionsPermutation: [] }
const identity = { configId: 'fixture-config', testType: 'enmr_choice', configVersion: version,
  engineVersion: version, scoringVersion: version, reportVersion: version, profile: 'research' as const }
const binding = freezeCognitiveAbilityBinding({
  batteryVersion: version, productId: 'ENMR', taskId: 'R01', ageBand: 'A3', ageMonths: null, entryType: 'SCHOOL',
  assignedConfigIdentity: identity, ...form, formVersion: { ...ref, sha256: cognitiveAbilityFormDigest(form) },
  protocolVersion: ref, rightsVersion: ref, rubricVersion: null, calibrationVersion: null, normVersion: null,
  compositeVersion: null, reportVersion: ref, deviceMode: 'DESKTOP', assessorMode: 'SELF',
  locale: 'zh-CN', consentVersion: version, permissionHash: ref.sha256,
})

it('reads immutable scoped facts with a valid zero and an allowlisted participant projection', () => {
  const slotKey = 'cognitive:item'
  const plan = { compositeId: 'C', slotSetHash: 's', publicationHash: 'p', slots: [
    { unitType: 'COGNITIVE', itemId: 'item', slotKey, sessionSnapshot: { cognitiveAbilityBinding: binding } },
  ] } as unknown as CompositePublicationPlanV1
  const final = {
    meta: { attemptId: 'A', attemptEpoch: 2, organizationId: 'O', compositeId: 'C' },
    facts: { publicationHash: 'p', slotSetHash: 's', units: {
      [slotKey]: { unitType: 'COGNITIVE', itemId: 'item', ...identity, protocolSignature: ref.sha256,
        metrics: { correct: 0, valid: 2, medianRtMs: 300, key: 'never-returned' }, quality: { state: 'interpretable' } },
    } },
  } as unknown as LoadedCompositeFinalFacts
  const authorization = { attemptId: 'A', attemptEpoch: 2, organizationId: 'O',
    audience: 'participant' as const, permittedSlotKeys: new Set([slotKey]) }
  const input = { plan, final, authorization }
  const report = projectCognitiveAbilityNativeFinal(input)
  expect(report).toMatchObject({ referenceMode: 'none', standardScore: null,
    tasks: [{ taskId: 'R01', state: 'descriptive', numerator: 0, denominator: 2, validTrials: 2 }] })
  expect(JSON.stringify(report)).not.toMatch(/never-returned|fixture-config|responseTimeMedianMs/)
  expect(() => projectCognitiveAbilityNativeFinal({ ...input,
    authorization: { ...authorization, organizationId: 'foreign' } })).toThrow('REPORT_NOT_FOUND')
  expect(() => projectCognitiveAbilityNativeFinal({ ...input,
    authorization: { ...authorization, permittedSlotKeys: new Set() } })).toThrow('REPORT_NOT_FOUND')
})
