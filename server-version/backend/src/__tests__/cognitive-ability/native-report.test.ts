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
  for (const replacement of [{ valid: 1.5 }, { correct: 0.5 }, { valid: 2, pendingItems: 1 }]) {
    const malformed = structuredClone(final)
    const fact = malformed.facts.units[slotKey]
    if (fact.unitType === 'COGNITIVE') Object.assign(fact.metrics,replacement)
    expect(() => projectCognitiveAbilityNativeFinal({ ...input, final: malformed })).toThrow('REPORT_NOT_FOUND')
  }
})


it('keeps the combined digit protocol as separate forward and backward results from one FINAL', () => {
  const slotKey = 'cognitive:digits'
  const config = { ...identity, testType:'ecab_auditorydigitpair' }
  const digitForm = { ...form, itemIds:['D1','D2','D3','D4'], permutation:[0,1,2,3] }
  const snapshot = freezeCognitiveAbilityBinding({
    ...digitForm, productId:'ECAB', taskId:'T12', batteryVersion:version, ageBand:'A3', ageMonths:null, entryType:'SCHOOL',
    assignedConfigIdentity:config, formVersion: {...ref, sha256:cognitiveAbilityFormDigest(digitForm)},
    protocolVersion:ref, rightsVersion:ref, rubricVersion:null, calibrationVersion:null, normVersion:null, compositeVersion:null,
    reportVersion:ref, deviceMode:'DESKTOP', assessorMode:'EXAMINER', locale:'zh-CN', consentVersion:version, permissionHash:ref.sha256,
  })
  const plan = { compositeId:'C', slotSetHash:'s', publicationHash:'p', slots:[
    { unitType:'COGNITIVE', itemId:'digits', slotKey, sessionSnapshot:{cognitiveAbilityBinding:snapshot} },
  ] } as unknown as CompositePublicationPlanV1
  const final = { meta:{attemptId:'A',attemptEpoch:1,organizationId:'O',compositeId:'C'},
    facts:{publicationHash:'p',slotSetHash:'s',units:{[slotKey]:{unitType:'COGNITIVE',itemId:'digits',...config,
      protocolSignature:ref.sha256,metrics:{forwardNumerator:0,forwardDenominator:2,forwardPlanned:2,
        backwardNumerator:1,backwardDenominator:1,backwardPlanned:2,validItems:3,pendingItems:0},quality:{state:'interpretable'}}}},
  } as unknown as LoadedCompositeFinalFacts
  const authorization={attemptId:'A',attemptEpoch:1,organizationId:'O',audience:'participant' as const,
    permittedSlotKeys:new Set([slotKey])}
  const result = projectCognitiveAbilityNativeFinal({plan,final,authorization})
  expect(result).toMatchObject({complete:false,tasks:[
    {taskId:'T12',state:'descriptive',numerator:0,denominator:2,validTrials:2,plannedTrials:2,limited:false},
    {taskId:'T13',state:'descriptive',numerator:1,denominator:1,validTrials:1,plannedTrials:2,limited:true},
  ]})
  const narrowed = projectCognitiveAbilityNativeFinal({plan,final,authorization:{
    ...authorization,audience:'professional',permittedMetricsBySlot: new Map([[slotKey,new Set(['backwardNumerator','backwardDenominator'])]]),
  }})
  expect(narrowed.tasks).toMatchObject([
    {taskId:'T12',state:'not_available',numerator:null,denominator:null,validTrials:null},
    {taskId:'T13',state:'descriptive',numerator:1,denominator:1,validTrials:1},
  ])
})


it('overlays a verified exact-version reasoning score only in a permitted professional projection', () => {
  const slotKey = 'cognitive:language'
  const config = { ...identity, testType:'ecab_conceptabstraction' }
  const reviewedBinding = freezeCognitiveAbilityBinding({
    batteryVersion: version, productId:'ECAB', taskId:'T01', ageBand:'A3', ageMonths:null, entryType:'SCHOOL',
    assignedConfigIdentity:config, ...form, formVersion:{...ref,sha256:cognitiveAbilityFormDigest(form)},
    protocolVersion:ref, rightsVersion:ref, rubricVersion:ref, calibrationVersion:null, normVersion:null,
    compositeVersion:null, reportVersion:ref, deviceMode:'DESKTOP', assessorMode:'EXAMINER',
    locale:'zh-CN',consentVersion:version,permissionHash:ref.sha256,
  })
  const plan = { compositeId:'C',slotSetHash:'s',publicationHash:'p',slots:[
    {unitType:'COGNITIVE',itemId:'language',slotKey,sessionSnapshot:{cognitiveAbilityBinding:reviewedBinding}},
  ] } as unknown as CompositePublicationPlanV1
  const metrics={numerator:null,denominator:null,validItems:0,pendingItems:2}
  const final = { meta:{attemptId:'A',attemptEpoch:1,organizationId:'O',compositeId:'C'},
    facts:{publicationHash:'p',slotSetHash:'s',units:{[slotKey]:{unitType:'COGNITIVE',itemId:'language',...config,
      protocolSignature:ref.sha256,metrics,quality:{state:'limited',flags:{pending:true,missing:false}}}}},
  } as unknown as LoadedCompositeFinalFacts
  const authorization={attemptId:'A',attemptEpoch:1,organizationId:'O',audience:'professional' as const,
    permittedSlotKeys:new Set([slotKey]),permittedMetricsBySlot:new Map([[slotKey,new Set(['numerator','denominator','pendingItems','validItems'])]])}
  const review={taskId:'T01',bindingHash:reviewedBinding.bindingHash,status:'VALID',pendingItems:0,validItems:2,numerator:0,denominator:4}
  const input={plan,final,authorization}
  expect(projectCognitiveAbilityNativeFinal(input).tasks[0]).toMatchObject({state:'pending_rating',numerator:null})
  expect(projectCognitiveAbilityNativeFinal({...input,reviewedScores:new Map([[slotKey,review]])}).tasks[0]).toMatchObject({
    state:'descriptive',numerator:0,denominator:4,limited:false,
  })
  expect(metrics).toEqual({numerator:null,denominator:null,validItems:0,pendingItems:2})
  expect(()=>projectCognitiveAbilityNativeFinal({...input,reviewedScores:new Map([[slotKey,{...review,bindingHash:'other'}]])}))
    .toThrow('REPORT_NOT_FOUND')
  expect(()=>projectCognitiveAbilityNativeFinal({...input,authorization:{...authorization,audience:'participant'},
    reviewedScores:new Map([[slotKey,review]])})).toThrow('REPORT_NOT_FOUND')
})


it('counts T24 as incomplete until each recall and recognition phase meets coverage', () => {
  const slotKey = 'cognitive:association'
  const config = { ...identity, testType:'ecab_symbolmeaninglink' }
  const snapshot = freezeCognitiveAbilityBinding({
    ...form, productId:'ECAB', taskId:'T24', batteryVersion:version, ageBand:'A3', ageMonths:null, entryType:'SCHOOL',
    assignedConfigIdentity:config, formVersion:{ ...ref, sha256:cognitiveAbilityFormDigest(form) },
    protocolVersion:ref, rightsVersion:ref, rubricVersion:null, calibrationVersion:null, normVersion:null, compositeVersion:null,
    reportVersion:ref, deviceMode:'DESKTOP', assessorMode:'EXAMINER', locale:'zh-CN', consentVersion:version, permissionHash:ref.sha256,
  })
  const plan = { compositeId:'C', slotSetHash:'s', publicationHash:'p', slots:[
    { unitType:'COGNITIVE', itemId:'association', slotKey, sessionSnapshot:{cognitiveAbilityBinding:snapshot} },
  ] } as unknown as CompositePublicationPlanV1
  const metrics = { numerator:0, denominator:2, validItems:2, pendingItems:0, delayedCorrect:null as number|null,
    delayedValid:null as number|null, recognitionCorrect:2, recognitionValid:2 }
  const final = { meta:{attemptId:'A',attemptEpoch:1,organizationId:'O',compositeId:'C'},
    facts:{publicationHash:'p',slotSetHash:'s',units:{[slotKey]:{unitType:'COGNITIVE',itemId:'association',...config,
      protocolSignature:ref.sha256,metrics,quality:{state:'interpretable'}}}},
  } as unknown as LoadedCompositeFinalFacts
  const authorization={attemptId:'A',attemptEpoch:1,organizationId:'O',audience:'participant' as const,
    permittedSlotKeys:new Set([slotKey])}
  const input={plan,final,authorization}
  expect(projectCognitiveAbilityNativeFinal(input)).toMatchObject({complete:false,tasks:[
    { taskId:'T24', numerator:0, denominator:2, limited:true, measures:[{label:'再认',numerator:2,denominator:2}] },
  ]})
  metrics.delayedCorrect=0;metrics.delayedValid=2
  expect(projectCognitiveAbilityNativeFinal(input)).toMatchObject({complete:true,tasks:[
    { taskId:'T24', limited:false, measures:[{label:'延迟回忆',numerator:0,denominator:2},{label:'再认',numerator:2,denominator:2}] },
  ]})
})
